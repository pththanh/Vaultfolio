/**
 * BingX import, sync and adjustment against a real Postgres (npm run test:db).
 * A fake client with made-up numbers; the exchange is never called.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { parseDecimal as q, qtyToString } from "@/lib/calc/decimal";
import type { BingxTrade } from "@/lib/calc/bingx";

const url = vi.hoisted(() => {
  const test = process.env.TEST_DATABASE_URL;
  if (test && !/_test(\?|$)/.test(test))
    throw new Error("TEST_DATABASE_URL must name a database ending in _test");
  process.env.DATABASE_URL = test ?? "postgres://unused/unused";
  return test;
});

describe.skipIf(!url)("bingx (database)", async () => {
  const { db } = await import("@/db");
  const s = await import("@/db/schema");
  const { adjustBingx, bingxState, importBingx, syncBingx } =
    await import("./sync");
  const { loadPortfolio, holdingsByClass } = await import("../portfolio");
  const { todayVN } = await import("@/lib/format");
  // Unique symbol: instruments are shared between tests.
  const COIN = `T${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const DUST = `D${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  let balance: Record<string, string> = {
    USDT: "100",
    [COIN]: "10",
    [DUST]: "0.5",
  };
  let trades: BingxTrade[] = [];
  const client = {
    balances: async () =>
      new Map(Object.entries(balance).map(([a, n]) => [a, q(n)])),
    untracked: async () => [{ type: "USDTMPerp", usdt: q("59") }],
    deposits: async () => [],
    withdrawals: async () => [],
    trades: async (symbol: string) =>
      trades.filter((t) => symbol === `${t.base}-${t.quote}`),
  };
  const row = (asset: string, include: boolean, cost: string) => ({
    asset,
    quantity: balance[asset],
    include,
    ref: null,
    cost,
  });
  const open = () => ({
    rows: [
      row("USDT", true, "2.600.000"),
      row(COIN, true, "1.000.001"),
      row(DUST, false, ""),
    ],
  });
  let a: string;
  let b: string;
  const held = async () => {
    const p = await loadPortfolio(a);
    return new Map(
      holdingsByClass(p, todayVN()).crypto.rows.map((r) => [
        r.instrument.symbol,
        { n: qtyToString(r.holding.quantity), cost: r.holding.costBasis },
      ]),
    );
  };

  beforeAll(async () => {
    [a, b] = (
      await db
        .insert(s.users)
        .values(
          [0, 1].map(() => ({
            email: `bingx-${crypto.randomUUID()}@test.local`,
            passwordHash: "x",
          })),
        )
        .returning()
    ).map((u) => u.id);
    await db
      .insert(s.fxRates)
      .values({
        date: "2000-01-01",
        pair: "USD/VND",
        rate: "26000",
        source: "test",
      })
      .onConflictDoNothing();
  });
  afterAll(async () => {
    await db.delete(s.users).where(inArray(s.users.id, [a, b]));
    await db
      .delete(s.instruments)
      .where(inArray(s.instruments.symbol, [COIN, DUST]));
    await db.delete(s.fxRates).where(eq(s.fxRates.date, "2000-01-01"));
  });

  it("refuses an import when the balance has moved since the preview", async () => {
    const input = open();
    input.rows[0].quantity = "99";
    await expect(importBingx(a, input, client)).rejects.toThrow("thay đổi");
    expect(await bingxState(a)).toBeNull();
  });

  it("imports once, also when submitted twice at the same time", async () => {
    const r = await Promise.allSettled([
      importBingx(a, open(), client),
      importBingx(a, open(), client),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await held()).toEqual(
      new Map([
        ["USDT", { n: "100", cost: 2_600_000n }],
        [COIN, { n: "10", cost: 1_000_001n }],
      ]),
    );
    expect((await bingxState(a))!.data.ignored).toEqual({ [DUST]: "0.5" });
    expect(await bingxState(b)).toBeNull();
  });

  it("reconciles right after the import, ignoring what was left out", async () => {
    const r = await syncBingx(a, client);
    expect(r).toMatchObject({ newTx: 0, diffs: [], warnings: [] });
    expect((await bingxState(a))!.data.last!.untracked).toEqual([
      { type: "USDTMPerp", usdt: "59" },
    ]);
  });

  it("books a trade once and matches the balance", async () => {
    trades = [
      {
        kind: "trade",
        id: `${COIN}-USDT:1`,
        time: Date.now(),
        base: COIN,
        quote: "USDT",
        side: "buy",
        qty: q("5"),
        quoteQty: q("50"),
        fee: q("0.005"),
        feeAsset: COIN,
      },
    ];
    balance = { USDT: "50", [COIN]: "14.995", [DUST]: "0.5" };
    const [x, y] = await Promise.all([
      syncBingx(a, client),
      syncBingx(a, client),
    ]);
    expect([x.newTx, y.newTx].sort()).toEqual([0, 2]);
    expect(x.diffs).toEqual([]);
    expect((await held()).get(COIN)!.n).toBe("14.995");
    expect((await syncBingx(a, client)).newTx).toBe(0);
  });

  it("reports a difference without fixing it, then adjusts on request", async () => {
    balance = { USDT: "80", [COIN]: "9.995", [DUST]: "0.5" };
    const { diffs } = await syncBingx(a, client);
    expect(diffs.map((d) => [d.asset, qtyToString(d.diff)]).sort()).toEqual(
      [
        [COIN, "-5"],
        ["USDT", "30"],
      ].sort(),
    );
    expect((await held()).get("USDT")!.n).toBe("50");

    const before = (await held()).get("USDT")!.cost;
    await adjustBingx(a, "USDT", 800_000n, client);
    expect((await held()).get("USDT")).toEqual({
      n: "80",
      cost: before + 800_000n,
    });

    const realized = async () =>
      holdingsByClass(await loadPortfolio(a), todayVN()).crypto.realized;
    const r0 = await realized();
    await adjustBingx(a, COIN, null, client);
    expect((await held()).get(COIN)!.n).toBe("9.995");
    expect(await realized()).toBe(r0);
    expect((await syncBingx(a, client)).diffs).toEqual([]);
    expect(await adjustBingx(a, COIN, null, client)).toEqual({ diff: 0n });
  });
});
