/**
 * BingX → transactions (docs/BINGX.md). Read-only on the exchange: opening
 * import, incremental sync, reconciliation and confirmed adjustments.
 */
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  accounts,
  fxRates,
  instruments,
  jobRuns,
  prices,
  syncState,
  transactions,
  users,
  type Instrument,
  type JobRun,
} from "@/db/schema";
import {
  DUST_VND,
  exactBuy,
  exactSell,
  planSync,
  reconcile,
  type BingxDiff,
  type BingxEvent,
  type BingxSyncData,
  type Held,
  type PlannedTx,
} from "@/lib/calc/bingx";
import {
  divRound,
  mulQty,
  parseDecimal,
  parseViMoney,
  qtyToString,
} from "@/lib/calc/decimal";
import { computeHoldings } from "@/lib/calc/holdings";
import { todayVN } from "@/lib/format";
import {
  LedgerError,
  assertConsistent,
  findOrCreateAccount,
  findOrCreateInstrument,
} from "../ledger";
import { toCalcTx } from "../portfolio";
import { coinPrices, searchCoins, valueOf } from "../prices/coingecko";
import { bingxClient, bingxConfigured, type BingxClient } from "./client";

const PROVIDER = "bingx";
const ACCOUNT_STREAM = "account";
const ACCOUNT_NAME = "BingX";
const USDT = "USDT";
const USDT_REF = "tether";
const HOUR = 3_600_000;
/** Deposits are listed by creation time but only count once completed. */
const TRANSFER_OVERLAP = 7 * 24 * HOUR;
const TRADE_OVERLAP = HOUR;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Db = Pick<typeof db, "select" | "query">;

// ——— Ownership and state ——————————————————————————————————————

/** The API key belongs to one person: BINGX_OWNER_EMAIL, or the only user. */
export async function isBingxOwner(user: {
  id: string;
  email: string;
}): Promise<boolean> {
  if (!bingxConfigured()) return false;
  const email = process.env.BINGX_OWNER_EMAIL?.trim().toLowerCase();
  if (email) return user.email.toLowerCase() === email;
  const rows = await db.select({ id: users.id }).from(users).limit(2);
  return rows.length === 1 && rows[0].id === user.id;
}

export interface BingxState {
  accountId: string;
  userId: string;
  since: Date;
  data: BingxSyncData;
}

export async function bingxState(
  userId: string,
  tx: Db = db,
): Promise<BingxState | null> {
  const [row] = await tx
    .select({ s: syncState, userId: accounts.userId })
    .from(syncState)
    .innerJoin(accounts, eq(syncState.accountId, accounts.id))
    .where(
      and(
        eq(syncState.provider, PROVIDER),
        eq(syncState.stream, ACCOUNT_STREAM),
        eq(accounts.userId, userId),
      ),
    );
  return row
    ? {
        accountId: row.s.accountId,
        userId: row.userId,
        since: row.s.cursorTime,
        data: (row.s.data as BingxSyncData | null) ?? { ignored: {} },
      }
    : null;
}

const lockUser = (tx: Tx, userId: string) =>
  tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for("update");

// ——— Books and prices ————————————————————————————————————————

async function cryptoBySymbol(tx: Db): Promise<Map<string, Instrument>> {
  const rows = await tx
    .select()
    .from(instruments)
    .where(eq(instruments.assetClass, "crypto"));
  return new Map(rows.map((r) => [r.symbol, r]));
}

async function bookedQuantities(
  tx: Db,
  accountId: string,
): Promise<Map<string, bigint>> {
  const rows = await tx
    .select({ t: transactions, symbol: instruments.symbol })
    .from(transactions)
    .innerJoin(instruments, eq(transactions.instrumentId, instruments.id))
    .where(
      and(
        eq(transactions.accountId, accountId),
        eq(instruments.assetClass, "crypto"),
      ),
    );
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

async function loadHeld(
  tx: Db,
  userId: string,
  accountId: string,
): Promise<Map<string, Held>> {
  const rows = await tx
    .select({ t: transactions, symbol: instruments.symbol })
    .from(transactions)
    .innerJoin(accounts, eq(transactions.accountId, accounts.id))
    .innerJoin(instruments, eq(transactions.instrumentId, instruments.id))
    .where(
      and(eq(accounts.userId, userId), eq(instruments.assetClass, "crypto")),
    )
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt));
  const symbolOf = new Map(rows.map((r) => [r.t.instrumentId, r.symbol]));
  const booked = await bookedQuantities(tx, accountId);
  const out = new Map<string, Held>();
  for (const h of computeHoldings(rows.map((r) => toCalcTx(r.t))).values()) {
    const symbol = symbolOf.get(h.instrumentId)!;
    out.set(symbol, {
      account: booked.get(symbol) ?? 0n,
      quantity: h.quantity,
      cost: h.costBasis,
    });
  }
  return out;
}

/** VND per coin on a date; USDT falls back to the USD/VND rate. */
async function loadPriceOf(tx: Db) {
  const rows = await tx
    .select({
      symbol: instruments.symbol,
      date: prices.date,
      price: prices.price,
    })
    .from(prices)
    .innerJoin(instruments, eq(prices.instrumentId, instruments.id))
    .where(
      and(eq(instruments.assetClass, "crypto"), eq(prices.needsReview, false)),
    )
    .orderBy(asc(prices.date));
  const series = new Map<string, { date: string; price: bigint }[]>();
  for (const r of rows) {
    const list = series.get(r.symbol) ?? [];
    list.push(r);
    series.set(r.symbol, list);
  }
  const fx = await tx
    .select()
    .from(fxRates)
    .where(eq(fxRates.pair, "USD/VND"))
    .orderBy(desc(fxRates.date));
  return (asset: string, date: string): bigint | null => {
    const point = series.get(asset)?.findLast((p) => p.date <= date);
    if (point) return point.price;
    if (asset !== USDT) return null;
    const rate = fx.find((r) => r.date <= date) ?? fx.at(-1);
    return rate
      ? divRound(parseDecimal(rate.rate), 10n ** 8n)
      : (series.get(USDT)?.[0]?.price ?? null);
  };
}

/** Find or create the coin; an unmapped one gets the CoinGecko id if given. */
async function instrumentFor(
  tx: Tx,
  symbol: string,
  ref: string | null,
): Promise<Instrument> {
  const i = await findOrCreateInstrument(tx, "crypto", symbol);
  const wanted = symbol === USDT ? USDT_REF : ref;
  if (i.providerRef || !wanted) return i;
  await tx
    .update(instruments)
    .set({ providerRef: wanted })
    .where(eq(instruments.id, i.id));
  return { ...i, providerRef: wanted };
}

async function book(
  tx: Tx,
  userId: string,
  accountId: string,
  rows: PlannedTx[],
  refs: Map<string, string | null> = new Map(),
): Promise<void> {
  const ids = new Map<string, string>();
  for (const asset of new Set(rows.map((r) => r.asset)))
    ids.set(
      asset,
      (await instrumentFor(tx, asset, refs.get(asset) ?? null)).id,
    );
  const now = Date.now();
  if (rows.length)
    await tx.insert(transactions).values(
      rows.map((r, i) => ({
        accountId,
        instrumentId: ids.get(r.asset)!,
        type: r.type,
        quantity: qtyToString(r.quantity),
        price: r.price,
        fee: r.fee,
        tradeDate: r.date,
        note: r.note,
        externalId: r.externalId,
        // Same-day rows replay in createdAt order.
        createdAt: new Date(now + i),
      })),
    );
  await assertConsistent(tx, userId, [...ids.values()]);
}

// ——— Opening import ——————————————————————————————————————————

export interface BingxPreviewRow {
  asset: string;
  /** Decimal string: exchange balance minus what the account already has. */
  quantity: string;
  booked: string;
  /** Quantity in other accounts, a sign of double counting. */
  elsewhere: string;
  /** CoinGecko id already mapped. */
  ref: string | null;
  candidates: { id: string; name: string; value: string | null }[];
  value: string | null;
  dust: boolean;
}

export interface BingxPreview {
  date: string;
  rows: BingxPreviewRow[];
  untracked: { type: string; usdt: string }[];
}

async function existingAccount(tx: Db, userId: string) {
  const row = await tx.query.accounts.findFirst({
    where: and(eq(accounts.userId, userId), eq(accounts.name, ACCOUNT_NAME)),
  });
  return row ?? null;
}

export async function previewBingx(
  userId: string,
  client: BingxClient = bingxClient,
): Promise<BingxPreview> {
  if (await bingxState(userId))
    throw new LedgerError("BingX đã được nhập, dùng Đồng bộ ngay");
  const actual = await client.balances();
  const untracked = await client.untracked();
  const account = await existingAccount(db, userId);
  const known = await cryptoBySymbol(db);
  const held = await loadHeld(
    db,
    userId,
    account?.id ?? "00000000-0000-0000-0000-000000000000",
  );

  const refs = new Map<string, { id: string; name: string }[]>();
  for (const asset of actual.keys()) {
    if (asset === USDT || known.get(asset)?.providerRef) continue;
    refs.set(asset, await searchCoins(asset));
  }
  const refOf = (asset: string) =>
    asset === USDT
      ? (known.get(USDT)?.providerRef ?? USDT_REF)
      : (known.get(asset)?.providerRef ?? null);
  const price = await coinPrices([
    ...new Set([
      ...[...actual.keys()].flatMap((a) => refOf(a) ?? []),
      ...[...refs.values()].flat().map((c) => c.id),
    ]),
  ]);

  const rows = [...actual].flatMap(([asset, total]): BingxPreviewRow[] => {
    const h = held.get(asset);
    const booked = h?.account ?? 0n;
    const open = total - booked;
    if (open <= 0n) return [];
    const ref = refOf(asset);
    const worth = (id: string | null) => {
      const p = id === null ? undefined : price.get(id);
      return p === undefined ? null : valueOf(open, p);
    };
    const candidates = refs.get(asset) ?? [];
    const guess = worth(ref ?? candidates[0]?.id ?? null);
    return [
      {
        asset,
        quantity: qtyToString(open),
        booked: qtyToString(booked),
        elsewhere: qtyToString((h?.quantity ?? 0n) - booked),
        ref,
        candidates: candidates.map((c) => ({
          ...c,
          value: worth(c.id)?.toString() ?? null,
        })),
        value: worth(ref)?.toString() ?? null,
        dust: guess !== null && guess < DUST_VND,
      },
    ];
  });
  return {
    date: todayVN(),
    rows,
    untracked: untracked.map((u) => ({
      type: u.type,
      usdt: qtyToString(u.usdt),
    })),
  };
}

export const bingxImportSchema = z.object({
  rows: z
    .array(
      z.object({
        asset: z.string().min(1).max(40),
        quantity: z.string().max(60),
        include: z.boolean(),
        ref: z.string().max(120).nullable(),
        cost: z.string().max(40),
      }),
    )
    .max(500),
});

/** Book the opening balance; later events come from syncBingx. */
export async function importBingx(
  userId: string,
  input: z.infer<typeof bingxImportSchema>,
  client: BingxClient = bingxClient,
): Promise<{ imported: number; ignored: number }> {
  const since = new Date();
  const actual = await client.balances();

  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    if (await bingxState(userId, tx))
      throw new LedgerError("BingX đã được nhập, dùng Đồng bộ ngay");
    const account = await findOrCreateAccount(
      tx,
      userId,
      ACCOUNT_NAME,
      "crypto",
    );
    if (account.cashFrom)
      throw new LedgerError(
        `Tài khoản ${ACCOUNT_NAME} đang theo dõi tiền mặt — tắt trong Cài đặt trước khi nhập`,
      );
    const booked = await bookedQuantities(tx, account.id);
    const open = new Map(
      [...actual].flatMap(([asset, n]) => {
        const rest = n - (booked.get(asset) ?? 0n);
        return rest > 0n ? [[asset, rest] as const] : [];
      }),
    );
    const seen = new Map(input.rows.map((r) => [r.asset, r]));
    if (
      seen.size !== open.size ||
      [...open].some(([a, n]) => seen.get(a)?.quantity !== qtyToString(n))
    )
      throw new LedgerError("Số dư BingX vừa thay đổi — mở lại màn xem trước");

    const date = todayVN(since);
    const rows: PlannedTx[] = [];
    const ignored: Record<string, string> = {};
    for (const [asset, quantity] of open) {
      const r = seen.get(asset)!;
      if (!r.include) {
        ignored[asset] = qtyToString(quantity);
        continue;
      }
      let cost: bigint;
      try {
        cost = parseViMoney(r.cost);
      } catch {
        throw new LedgerError(`Tổng vốn ${asset} không hợp lệ`);
      }
      if (cost < 0n) throw new LedgerError(`Tổng vốn ${asset} không được âm`);
      rows.push({
        externalId: `bingx:open:${asset}`,
        asset,
        type: "buy",
        quantity,
        ...exactBuy(quantity, cost),
        date,
        note: "BingX số dư đầu kỳ",
      });
    }
    // A leftover row from an earlier import of this account would collide.
    const stamp = since.getTime();
    for (const r of rows) r.externalId += `:${stamp}`;
    await book(
      tx,
      userId,
      account.id,
      rows,
      new Map(input.rows.map((r) => [r.asset, r.ref])),
    );
    await tx.insert(syncState).values({
      accountId: account.id,
      provider: PROVIDER,
      stream: ACCOUNT_STREAM,
      cursorTime: since,
      data: { ignored },
    });
    return { imported: rows.length, ignored: Object.keys(ignored).length };
  });
}

// ——— Sync ——————————————————————————————————————————————————————

export interface BingxSyncResult {
  newTx: number;
  diffs: BingxDiff[];
  warnings: string[];
}

export async function syncBingx(
  userId: string,
  client: BingxClient = bingxClient,
): Promise<BingxSyncResult> {
  const state = await bingxState(userId);
  if (!state) throw new LedgerError("Chưa nhập số dư đầu kỳ BingX");
  const { accountId } = state;
  const since = state.since.getTime();
  const end = Date.now();
  const cursors = new Map(
    (
      await db
        .select()
        .from(syncState)
        .where(
          and(
            eq(syncState.accountId, accountId),
            eq(syncState.provider, PROVIDER),
          ),
        )
    ).map((r) => [r.stream, r.cursorTime.getTime()]),
  );
  const from = (stream: string, overlap: number) =>
    Math.max(since, (cursors.get(stream) ?? since) - overlap);

  const warnings: string[] = [];
  const done: string[] = [];
  const events: BingxEvent[] = [];
  // Balances first: everything up to `end` is then in the events read below.
  const actual = await client.balances();
  events.push(
    ...(await client.deposits(from("deposits", TRANSFER_OVERLAP), end)),
    ...(await client.withdrawals(from("withdrawals", TRANSFER_OVERLAP), end)),
  );
  done.push("deposits", "withdrawals");

  const booked = await bookedQuantities(db, accountId);
  const symbols = new Set(
    [
      ...actual.keys(),
      ...booked.keys(),
      ...events.flatMap((e) => (e.kind === "trade" ? [] : [e.asset])),
    ]
      .filter((a) => a !== USDT)
      .map((a) => `${a}-${USDT}`),
  );
  for (const stream of cursors.keys())
    if (stream.startsWith("trades:")) symbols.add(stream.slice(7));
  for (const symbol of symbols) {
    const stream = `trades:${symbol}`;
    try {
      events.push(
        ...(await client.trades(symbol, from(stream, TRADE_OVERLAP), end)),
      );
      done.push(stream);
    } catch (err) {
      // Not every coin has a USDT pair; the cursor stays so nothing is lost.
      warnings.push(`${symbol}: ${(err as Error).message}`);
    }
  }
  let untracked: { type: string; usdt: bigint }[] = [];
  try {
    untracked = await client.untracked();
  } catch (err) {
    warnings.push(`ví khác: ${(err as Error).message}`);
  }

  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const fresh = await bingxState(userId, tx);
    if (!fresh || fresh.accountId !== accountId)
      throw new LedgerError("Tài khoản BingX vừa thay đổi, hãy thử lại");
    const priceOf = await loadPriceOf(tx);
    const have = await bookedExternalIds(tx, accountId);
    const plan = planSync(
      events.filter((e) => !isBooked(e, have)),
      { held: await loadHeld(tx, userId, accountId), priceOf },
    );
    warnings.push(...plan.warnings);
    await book(tx, userId, accountId, plan.rows);

    const today = todayVN(new Date(end));
    const diffs = reconcile({
      actual,
      booked: await bookedQuantities(tx, accountId),
      ignored: new Map(
        Object.entries(fresh.data.ignored).map(([a, n]) => [
          a,
          parseDecimal(n),
        ]),
      ),
      priceOf: (a) => priceOf(a, today),
    });
    for (const stream of done)
      await saveCursor(tx, accountId, stream, new Date(end));
    await saveData(tx, accountId, {
      ...fresh.data,
      last: {
        at: new Date(end).toISOString(),
        newTx: plan.rows.length,
        diffs: diffs.map((d) => ({
          asset: d.asset,
          diff: qtyToString(d.diff),
          valueVnd: d.valueVnd?.toString() ?? null,
        })),
        untracked: untracked.map((u) => ({
          type: u.type,
          usdt: qtyToString(u.usdt),
        })),
        warnings,
      },
    });
    return { newTx: plan.rows.length, diffs, warnings };
  });
}

async function bookedExternalIds(tx: Db, accountId: string) {
  const rows = await tx
    .select({ id: transactions.externalId })
    .from(transactions)
    .where(eq(transactions.accountId, accountId));
  return new Set(rows.flatMap((r) => r.id ?? []));
}

/** One event books several rows; any of them marks it as done. */
function isBooked(e: BingxEvent, have: Set<string>): boolean {
  return e.kind === "trade"
    ? have.has(`bingx:trade:${e.id}:base`) ||
        have.has(`bingx:trade:${e.id}:quote`)
    : have.has(`bingx:${e.kind === "deposit" ? "dep" : "wd"}:${e.id}`);
}

async function saveCursor(
  tx: Tx,
  accountId: string,
  stream: string,
  cursorTime: Date,
) {
  await tx
    .insert(syncState)
    .values({ accountId, provider: PROVIDER, stream, cursorTime })
    .onConflictDoUpdate({
      target: [syncState.accountId, syncState.provider, syncState.stream],
      set: { cursorTime, updatedAt: new Date() },
    });
}

async function saveData(tx: Tx, accountId: string, data: BingxSyncData) {
  await tx
    .update(syncState)
    .set({ data, updatedAt: new Date() })
    .where(
      and(
        eq(syncState.accountId, accountId),
        eq(syncState.provider, PROVIDER),
        eq(syncState.stream, ACCOUNT_STREAM),
      ),
    );
}

/**
 * Sync and log a job run. The log is shared, so it carries counts only, no
 * balances; details are on the owner's card.
 */
export async function runBingxSync(
  userId: string,
  client: BingxClient = bingxClient,
): Promise<JobRun> {
  const [run] = await db
    .insert(jobRuns)
    .values({ job: PROVIDER, status: "running" })
    .returning();
  let set: Pick<JobRun, "status" | "detail" | "error">;
  try {
    const r = await syncBingx(userId, client);
    set = {
      status: r.diffs.length || r.warnings.length ? "warning" : "success",
      detail: [
        `${r.newTx} giao dịch mới`,
        r.diffs.length ? `lệch ${r.diffs.length} coin` : "số dư khớp",
        ...(r.warnings.length ? [`${r.warnings.length} cảnh báo`] : []),
      ].join(" · "),
      error: null,
    };
  } catch (err) {
    console.error("[bingx] sync failed:", err);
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

/** Cron: sync the owner's account once it has been imported. */
export async function syncBingxOwner(): Promise<void> {
  if (!bingxConfigured()) return;
  const owners = await db
    .select({ id: users.id, email: users.email })
    .from(syncState)
    .innerJoin(accounts, eq(syncState.accountId, accounts.id))
    .innerJoin(users, eq(accounts.userId, users.id))
    .where(
      and(
        eq(syncState.provider, PROVIDER),
        eq(syncState.stream, ACCOUNT_STREAM),
      ),
    );
  for (const user of owners)
    if (await isBingxOwner(user)) await runBingxSync(user.id);
}

// ——— Adjustment ———————————————————————————————————————————————

/**
 * Book the current difference of one coin. Coins in cost `totalVnd` (default:
 * market value); coins out leave at average cost, so no profit is invented.
 */
export async function adjustBingx(
  userId: string,
  asset: string,
  totalVnd: bigint | null,
  client: BingxClient = bingxClient,
): Promise<{ diff: bigint }> {
  // Fresh numbers: the stored difference may be explained by new events.
  const { diffs } = await syncBingx(userId, client);
  const d = diffs.find((x) => x.asset === asset);
  if (!d) return { diff: 0n };

  await db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const state = await bingxState(userId, tx);
    const last = state?.data.last?.diffs.find((x) => x.asset === asset);
    if (!state || last?.diff !== qtyToString(d.diff))
      throw new LedgerError("Số liệu vừa thay đổi, hãy thử lại");
    const { accountId, data } = state;
    const today = todayVN();
    const row = {
      externalId: `bingx:adj:${asset}:${Date.now()}`,
      asset,
      date: today,
      note: "BingX đối chiếu",
    };
    const ignored = { ...data.ignored };
    const rows: PlannedTx[] = [];
    if (d.diff > 0n) {
      const price = (await loadPriceOf(tx))(asset, today);
      if (totalVnd === null && price === null)
        throw new LedgerError(`Chưa có giá ${asset} — nhập tổng vốn`);
      rows.push({
        ...row,
        type: "buy",
        quantity: d.diff,
        ...exactBuy(d.diff, totalVnd ?? mulQty(d.diff, price!)),
      });
    } else {
      const h = (await loadHeld(tx, userId, accountId)).get(asset);
      const missing = -d.diff;
      const sold =
        h && h.account > 0n ? (missing < h.account ? missing : h.account) : 0n;
      if (sold > 0n)
        rows.push({
          ...row,
          type: "sell",
          quantity: sold,
          ...exactSell(sold, divRound(h!.cost * sold, h!.quantity)),
        });
      // The rest came out of the balance left out of the opening import.
      const left = parseDecimal(ignored[asset] ?? "0") - (missing - sold);
      if (left > 0n) ignored[asset] = qtyToString(left);
      else delete ignored[asset];
    }
    await book(tx, userId, accountId, rows);
    await saveData(tx, accountId, {
      ignored,
      last: data.last && {
        ...data.last,
        diffs: data.last.diffs.filter((x) => x.asset !== asset),
      },
    });
  });
  return { diff: d.diff };
}
