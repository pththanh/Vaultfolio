/**
 * DNSE sync against a real Postgres (npm run test:db). A fake client with
 * made-up numbers; the broker is never called.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { parseDecimal as q, qtyToString } from "@/lib/calc/decimal";
import type { DnseOrder } from "@/lib/calc/dnse";

const url = vi.hoisted(() => {
  const test = process.env.TEST_DATABASE_URL;
  if (test && !/_test(\?|$)/.test(test))
    throw new Error("TEST_DATABASE_URL must name a database ending in _test");
  process.env.DATABASE_URL = test ?? "postgres://unused/unused";
  return test;
});

describe.skipIf(!url)("dnse (database)", async () => {
  const { db } = await import("@/db");
  const s = await import("@/db/schema");
  const { dnseLast, isDnseOwner, matchDnseCash, syncDnse } =
    await import("./sync");
  const { findOrCreateAccount, findOrCreateInstrument } =
    await import("../ledger");
  // Unique symbol: instruments are shared between tests.
  const SYM = `S${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date("2026-01-06T09:00:00Z");

  let a: string;
  let b: string;
  let accountId: string;
  let otherId: string;
  let position = "0";
  let orders: DnseOrder[] = [];
  let cash: bigint | null = 5_000_000n;
  let asked: string[] = [];
  const client = {
    read: async (from: string, to: string) => {
      asked = [from, to];
      return { positions: new Map([[SYM, q(position)]]), orders, cash };
    },
  };
  const order = (o: Partial<DnseOrder>): DnseOrder => ({
    id: "20260105_1",
    symbol: SYM,
    side: "buy",
    status: "Filled",
    filled: q("100"),
    averagePrice: q("10000"),
    date: "2026-01-05",
    time: 1,
    ...o,
  });
  const rows = (id: string) =>
    db.select().from(s.transactions).where(eq(s.transactions.accountId, id));
  const sync = () => syncDnse(a, client, now);

  beforeAll(async () => {
    [a, b] = (
      await db
        .insert(s.users)
        .values(
          [0, 1].map(() => ({
            email: `dnse-${crypto.randomUUID()}@test.local`,
            passwordHash: "x",
          })),
        )
        .returning()
    ).map((u) => u.id);
    accountId = (await findOrCreateAccount(db, a, "DNSE", "stock")).id;
    otherId = (await findOrCreateAccount(db, b, "DNSE", "stock")).id;
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await db.delete(s.users).where(inArray(s.users.id, [a, b]));
    await db.delete(s.instruments).where(eq(s.instruments.symbol, SYM));
  });

  it("refuses an account without imported history", async () => {
    await expect(sync()).rejects.toThrow("chưa có lịch sử");
  });

  it("adopts imported rows instead of booking them again", async () => {
    const i = await findOrCreateInstrument(db, "stock", SYM);
    await db.insert(s.transactions).values({
      accountId,
      instrumentId: i.id,
      type: "buy",
      quantity: "100",
      price: 10000n,
      tradeDate: "2026-01-05",
      note: "DNSE lệnh 20260105_1",
    });
    orders = [order({})];
    position = "100";
    expect(await sync()).toEqual({ newTx: 0, diffs: [], warnings: [] });
    expect(asked).toEqual(["2025-12-22", "2026-01-06"]);
    const all = await rows(accountId);
    expect(all.map((r) => r.externalId)).toEqual(["dnse:order:20260105_1"]);
  });

  it("books new orders once, including partial fills, also concurrently", async () => {
    orders.push(
      order({
        id: "20260106_2",
        side: "sell",
        status: "Expired",
        filled: q("40"),
        averagePrice: q("11000"),
        date: "2026-01-06",
        time: 2,
      }),
    );
    position = "60";
    const [x, y] = await Promise.all([sync(), sync()]);
    expect(x.newTx + y.newTx).toBe(1);
    expect((await sync()).newTx).toBe(0);
    const all = await rows(accountId);
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.type === "sell")).toMatchObject({
      price: 11000n,
      fee: 0n,
      tax: 440n,
      tradeDate: "2026-01-06",
    });
    expect((await dnseLast(a))?.diffs).toEqual([]);
  });

  it("adopts a trade typed in by hand", async () => {
    const i = await findOrCreateInstrument(db, "stock", SYM);
    await db.insert(s.transactions).values({
      accountId,
      instrumentId: i.id,
      type: "buy",
      quantity: "7",
      price: 9000n,
      tradeDate: "2026-01-06",
    });
    orders.push(
      order({
        id: "20260106_3",
        filled: q("7"),
        averagePrice: q("9000"),
        date: "2026-01-06",
        time: 3,
      }),
    );
    position = "67";
    expect(await sync()).toMatchObject({ newTx: 0, diffs: [] });
    expect(await rows(accountId)).toHaveLength(3);
  });

  it("reports a difference without correcting it", async () => {
    position = "70";
    const r = await sync();
    expect(r.diffs.map((d) => [d.symbol, qtyToString(d.diff)])).toEqual([
      [SYM, "3"],
    ]);
    expect(await rows(accountId)).toHaveLength(3);
  });

  it("matches the books to the cash DNSE reported", async () => {
    const tracked = async () => {
      const [x] = await db
        .select()
        .from(s.accounts)
        .where(eq(s.accounts.id, accountId));
      return [x.cashFrom, x.cashOpening];
    };
    await sync();
    expect((await dnseLast(a))?.cash).toEqual({
      at: now.toISOString(),
      amount: "5000000",
    });
    // Sold 440.000 − 440 and bought 63.000 that day.
    await matchDnseCash(a);
    expect(await tracked()).toEqual(["2026-01-06", 4_623_440n]);
    await matchDnseCash(a);
    expect(await tracked()).toEqual(["2026-01-06", 4_623_440n]);
    await expect(matchDnseCash(b)).rejects.toThrow("Chưa có số dư");
  });

  it("keeps the last cash when the balance cannot be read", async () => {
    cash = null;
    const r = await sync();
    expect(r.warnings).toHaveLength(1);
    expect((await dnseLast(a))?.cash?.amount).toBe("5000000");
    cash = 5_000_000n;
  });

  it("rolls back when a sell exceeds the books", async () => {
    const before = await dnseLast(a);
    orders = [
      order({ id: "20260106_9", side: "sell", filled: q("999"), time: 9 }),
    ];
    await expect(sync()).rejects.toThrow();
    expect(await rows(accountId)).toHaveLength(3);
    expect(await dnseLast(a)).toEqual(before);
  });

  it("belongs to one user and never touches the other", async () => {
    vi.stubEnv("DNSE_API_KEY", "x");
    vi.stubEnv("DNSE_API_SECRET", "x");
    vi.stubEnv("DNSE_OWNER_EMAIL", "Me@test.local");
    expect(await isDnseOwner({ id: a, email: "me@test.local" })).toBe(true);
    expect(await isDnseOwner({ id: b, email: "other@test.local" })).toBe(false);
    vi.stubEnv("DNSE_OWNER_EMAIL", "");
    expect(await isDnseOwner({ id: a, email: "me@test.local" })).toBe(false);
    expect(await rows(otherId)).toEqual([]);
  });
});
