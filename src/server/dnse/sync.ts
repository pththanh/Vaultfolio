/**
 * DNSE filled orders → transactions. Read-only on the broker. Continues the
 * history imported once (CONTEXT.md §12); differences are only reported.
 */
import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  accounts,
  instruments,
  jobRuns,
  syncState,
  transactions,
  users,
  type JobRun,
} from "@/db/schema";
import { accountCash, matchAccountCash } from "@/lib/calc/cashbook/balance";
import { parseDecimal, qtyToString } from "@/lib/calc/decimal";
import {
  diffPositions,
  orderExternalId,
  planDnseOrders,
  syncFrom,
  type DnseDiff,
  type DnseSyncData,
} from "@/lib/calc/dnse";
import { todayVN } from "@/lib/format";
import {
  LedgerError,
  assertConsistent,
  findOrCreateInstrument,
} from "../ledger";
import { getFeeConfig, loadPortfolio, type Portfolio } from "../portfolio";
import { dnseClient, dnseConfigured, type DnseClient } from "./client";

const PROVIDER = "dnse";
const ACCOUNT_STREAM = "account";
const ACCOUNT_NAME = "DNSE";
/** Note on rows of the one-time import, which had no external id. */
const IMPORT_NOTE = /^DNSE lệnh (\d{8}_\d+)$/;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Db = Pick<typeof db, "select">;

/** The API key belongs to one person: DNSE_OWNER_EMAIL, or the only user. */
export async function isDnseOwner(user: {
  id: string;
  email: string;
}): Promise<boolean> {
  if (!dnseConfigured()) return false;
  const email = process.env.DNSE_OWNER_EMAIL?.trim().toLowerCase();
  if (email) return user.email.toLowerCase() === email;
  const rows = await db.select({ id: users.id }).from(users).limit(2);
  return rows.length === 1 && rows[0].id === user.id;
}

/** Result of the last sync, for the owner's card. */
export async function dnseLast(
  userId: string,
): Promise<DnseSyncData["last"] | null> {
  const [row] = await db
    .select({ data: syncState.data })
    .from(syncState)
    .innerJoin(accounts, eq(syncState.accountId, accounts.id))
    .where(
      and(
        eq(syncState.provider, PROVIDER),
        eq(syncState.stream, ACCOUNT_STREAM),
        eq(accounts.userId, userId),
      ),
    );
  return (row?.data as DnseSyncData | null | undefined)?.last ?? null;
}

async function stockRows(tx: Db, accountId: string) {
  return tx
    .select({ t: transactions, symbol: instruments.symbol })
    .from(transactions)
    .innerJoin(instruments, eq(transactions.instrumentId, instruments.id))
    .where(
      and(
        eq(transactions.accountId, accountId),
        eq(instruments.assetClass, "stock"),
      ),
    )
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt));
}
type StockRow = Awaited<ReturnType<typeof stockRows>>[number];

const importedId = (r: StockRow): string | null => {
  const id = IMPORT_NOTE.exec(r.t.note ?? "")?.[1];
  return id ? orderExternalId(id) : null;
};
const isOrder = (r: StockRow) =>
  r.t.externalId?.startsWith("dnse:order:") || importedId(r) !== null;

function bookedQuantities(rows: StockRow[]): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const { t, symbol } of rows) {
    const q = parseDecimal(t.quantity);
    const sign =
      t.type === "sell"
        ? -1n
        : t.type === "buy" ||
            t.type === "bonus_share" ||
            t.type === "dividend_stock"
          ? 1n
          : 0n;
    out.set(symbol, (out.get(symbol) ?? 0n) + sign * q);
  }
  return out;
}

/** The account holding the imported history, with the last day synced. */
async function syncTarget(userId: string) {
  const account = await db.query.accounts.findFirst({
    where: and(eq(accounts.userId, userId), eq(accounts.name, ACCOUNT_NAME)),
  });
  if (!account) return null;
  const [state] = await db
    .select()
    .from(syncState)
    .where(
      and(
        eq(syncState.accountId, account.id),
        eq(syncState.provider, PROVIDER),
        eq(syncState.stream, ACCOUNT_STREAM),
      ),
    );
  const last = state
    ? todayVN(state.cursorTime)
    : (await stockRows(db, account.id)).findLast(isOrder)?.t.tradeDate;
  return last ? { accountId: account.id, last } : null;
}

export interface DnseSyncResult {
  newTx: number;
  diffs: DnseDiff[];
  warnings: string[];
}

export async function syncDnse(
  userId: string,
  client: DnseClient = dnseClient,
  now = new Date(),
): Promise<DnseSyncResult> {
  const target = await syncTarget(userId);
  if (!target)
    throw new LedgerError(`Tài khoản ${ACCOUNT_NAME} chưa có lịch sử lệnh`);
  const { accountId, last } = target;
  const today = todayVN(now);
  const { positions, orders, cash } = await client.read(
    syncFrom(last, today),
    today,
  );
  const plan = planDnseOrders(orders, await getFeeConfig(userId));
  const warnings =
    cash === null
      ? [...plan.warnings, "Không đọc được số dư tiền, giữ số lần trước"]
      : plan.warnings;
  const lastCash =
    cash === null
      ? (await dnseLast(userId))?.cash
      : { at: now.toISOString(), amount: cash.toString() };

  return db.transaction(async (tx) => {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    const rows = await stockRows(tx, accountId);
    const have = new Set(rows.flatMap((r) => r.t.externalId ?? []));
    const adopt = async (r: StockRow, externalId: string) => {
      await tx
        .update(transactions)
        .set({ externalId })
        .where(eq(transactions.id, r.t.id));
      r.t.externalId = externalId;
      have.add(externalId);
    };
    for (const r of rows) {
      const id = importedId(r);
      if (!r.t.externalId && id && !have.has(id)) await adopt(r, id);
    }

    const fresh: typeof plan.rows = [];
    for (const p of plan.rows) {
      if (have.has(p.externalId)) continue;
      // The same trade may already have been typed in by hand.
      const manual = rows.find(
        (r) =>
          !r.t.externalId &&
          r.symbol === p.symbol &&
          r.t.type === p.type &&
          r.t.tradeDate === p.date &&
          r.t.price === p.price &&
          parseDecimal(r.t.quantity) === p.quantity,
      );
      if (manual) await adopt(manual, p.externalId);
      else {
        have.add(p.externalId);
        fresh.push(p);
      }
    }
    await book(tx, userId, accountId, fresh);

    const diffs = diffPositions(
      positions,
      bookedQuantities(await stockRows(tx, accountId)),
    );
    const data: DnseSyncData = {
      last: {
        at: now.toISOString(),
        newTx: fresh.length,
        diffs: diffs.map((d) => ({
          symbol: d.symbol,
          diff: qtyToString(d.diff),
        })),
        warnings,
        ...(lastCash && { cash: lastCash }),
      },
    };
    await tx
      .insert(syncState)
      .values({
        accountId,
        provider: PROVIDER,
        stream: ACCOUNT_STREAM,
        cursorTime: now,
        data,
      })
      .onConflictDoUpdate({
        target: [syncState.accountId, syncState.provider, syncState.stream],
        set: { cursorTime: now, data, updatedAt: new Date() },
      });
    return { newTx: fresh.length, diffs, warnings };
  });
}

/** Last DNSE balance and how far the books were from it (null = not tracked). */
export async function dnseCash(userId: string, p: Portfolio) {
  const cash = (await dnseLast(userId))?.cash;
  if (!cash) return null;
  const at = new Date(cash.at);
  const day = todayVN(at);
  const id = p.accounts.find((a) => a.name === ACCOUNT_NAME)?.id;
  const tracked = p.cash.accounts.find((a) => a.id === id);
  return {
    at,
    amount: BigInt(cash.amount),
    diff: tracked
      ? BigInt(cash.amount) -
        accountCash(tracked, p.input.transactions, p.cash.entries, day)
      : null,
  };
}

/** Start tracking the account's cash, or correct it, from the last DNSE balance. */
export async function matchDnseCash(userId: string): Promise<void> {
  const cash = (await dnseLast(userId))?.cash;
  const p = await loadPortfolio(userId);
  const account = p.accounts.find((a) => a.name === ACCOUNT_NAME);
  if (!cash || !account)
    throw new LedgerError("Chưa có số dư DNSE. Chạy npm run sync:dnse trước");
  await db
    .update(accounts)
    .set(
      matchAccountCash(
        account.id,
        p.cash.accounts.find((a) => a.id === account.id) ?? null,
        BigInt(cash.amount),
        p.input.transactions,
        p.cash.entries,
        todayVN(new Date(cash.at)),
      ),
    )
    .where(eq(accounts.id, account.id));
}

async function book(
  tx: Tx,
  userId: string,
  accountId: string,
  rows: ReturnType<typeof planDnseOrders>["rows"],
): Promise<void> {
  if (!rows.length) return;
  const ids = new Map<string, string>();
  for (const symbol of new Set(rows.map((r) => r.symbol)))
    ids.set(symbol, (await findOrCreateInstrument(tx, "stock", symbol)).id);
  const now = Date.now();
  await tx.insert(transactions).values(
    rows.map((r, i) => ({
      accountId,
      instrumentId: ids.get(r.symbol)!,
      type: r.type,
      quantity: qtyToString(r.quantity),
      price: r.price,
      fee: r.fee,
      tax: r.tax,
      tradeDate: r.date,
      note: r.note,
      externalId: r.externalId,
      // Same-day rows replay in createdAt order.
      createdAt: new Date(now + i),
    })),
  );
  await assertConsistent(tx, userId, [...ids.values()]);
}

/** Sync and log a job run. The log is shared, so it carries counts only. */
export async function runDnseSync(
  userId: string,
  client: DnseClient = dnseClient,
): Promise<JobRun> {
  const [run] = await db
    .insert(jobRuns)
    .values({ job: PROVIDER, status: "running" })
    .returning();
  let set: Pick<JobRun, "status" | "detail" | "error">;
  try {
    const r = await syncDnse(userId, client);
    set = {
      status: r.diffs.length || r.warnings.length ? "warning" : "success",
      detail: [
        `${r.newTx} giao dịch mới`,
        r.diffs.length ? `lệch ${r.diffs.length} mã` : "số lượng khớp",
        ...(r.warnings.length ? [`${r.warnings.length} cảnh báo`] : []),
      ].join(" · "),
      error: null,
    };
  } catch (err) {
    console.error("[dnse] sync failed:", err);
    set = {
      status: "error",
      detail: null,
      error: (err as Error).message.slice(0, 300),
    };
  }
  const [done] = await db
    .update(jobRuns)
    .set({ ...set, finishedAt: new Date() })
    .where(eq(jobRuns.id, run.id))
    .returning();
  return done;
}

/** Users with a DNSE account who may use the key. */
export async function dnseOwners(): Promise<{ id: string; email: string }[]> {
  if (!dnseConfigured()) return [];
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(accounts)
    .innerJoin(users, eq(accounts.userId, users.id))
    .where(eq(accounts.name, ACCOUNT_NAME));
  const owners: typeof rows = [];
  for (const user of rows) if (await isDnseOwner(user)) owners.push(user);
  return owners;
}

/** Sync the owner's account once it has an imported history. */
export async function syncDnseOwner(): Promise<JobRun[]> {
  const runs: JobRun[] = [];
  for (const user of await dnseOwners())
    if (await syncTarget(user.id)) runs.push(await runDnseSync(user.id));
  return runs;
}
