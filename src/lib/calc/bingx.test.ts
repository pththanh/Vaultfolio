import { describe, expect, it } from "vitest";
import {
  exactBuy,
  exactSell,
  planSync,
  reconcile,
  type BingxTrade,
  type BingxTransfer,
  type Held,
  type PlannedTx,
} from "./bingx";
import { parseDecimal, qtyToString } from "./decimal";
import { computeHoldings, cashFlow } from "./holdings";

const q = parseDecimal;
const PRICE: Record<string, bigint> = { USDT: 26_000n, XRP: 22_000n };
const priceOf = (asset: string) => PRICE[asset] ?? null;
const held = (rows: Record<string, [string, bigint]> = {}): Map<string, Held> =>
  new Map(
    Object.entries(rows).map(([k, [n, cost]]) => [
      k,
      { account: q(n), quantity: q(n), cost },
    ]),
  );
const calc = (rows: PlannedTx[], open: Map<string, Held>) =>
  computeHoldings([
    ...[...open].map(([asset, h]) => ({
      id: `open-${asset}`,
      instrumentId: asset,
      type: "buy" as const,
      ...exactBuy(h.quantity, h.cost),
      quantity: h.quantity,
      tax: 0n,
      tradeDate: "2026-01-01",
    })),
    ...rows.map((r) => ({
      ...r,
      id: r.externalId,
      instrumentId: r.asset,
      tax: 0n,
      tradeDate: r.date,
    })),
  ]);
const T = Date.UTC(2026, 10, 21, 18);
const trade = (t: Partial<BingxTrade>): BingxTrade => ({
  kind: "trade",
  id: "XRP-USDT:1",
  time: T,
  base: "XRP",
  quote: "USDT",
  side: "buy",
  qty: q("100"),
  quoteQty: q("85"),
  fee: q("0.1"),
  feeAsset: "XRP",
  ...t,
});
const transfer = (t: Partial<BingxTransfer>): BingxTransfer => ({
  kind: "deposit",
  id: "0xa",
  time: T,
  asset: "USDT",
  amount: q("10"),
  fee: 0n,
  ...t,
});

describe("exact totals with whole-đồng prices", () => {
  it.each([
    ["7000", 771n],
    ["0.00001", 25_123n],
    ["33.33333333", 1_000_003n],
    ["1", 0n],
  ])("%s for %s", (n, total) => {
    const b = { ...exactBuy(q(n), total), quantity: q(n), tax: 0n };
    const s = { ...exactSell(q(n), total), quantity: q(n), tax: 0n };
    expect(b.fee).toBeGreaterThanOrEqual(0n);
    expect(s.fee).toBeGreaterThanOrEqual(0n);
    const base = { id: "x", instrumentId: "x", tradeDate: "2026-01-01" };
    expect(cashFlow({ ...base, ...b, type: "buy" })).toBe(-total);
    expect(cashFlow({ ...base, ...s, type: "sell" })).toBe(total);
  });
});

describe("planSync", () => {
  it("buy: fee in the coin received lowers the quantity, not the cost", () => {
    const open = held({ USDT: ["200", 5_200_000n] });
    const { rows, warnings } = planSync([trade({})], { held: open, priceOf });
    expect(warnings).toEqual([]);
    expect(rows.map((r) => [r.type, r.asset])).toEqual([
      ["sell", "USDT"],
      ["buy", "XRP"],
    ]);
    const h = calc(rows, held({ USDT: ["200", 5_200_000n] }));
    expect(qtyToString(h.get("XRP")!.quantity)).toBe("99.9");
    expect(h.get("XRP")!.costBasis).toBe(2_210_000n);
    expect(qtyToString(h.get("USDT")!.quantity)).toBe("115");
    expect(h.get("USDT")!.realizedPnl).toBe(0n);
    // 18:00 UTC is already the next day in Vietnam.
    expect(rows[0].date).toBe("2026-11-22");
  });

  it("sell: fee in USDT, quantities match the exchange", () => {
    const { rows } = planSync(
      [trade({ side: "sell", fee: q("0.085"), feeAsset: "USDT" })],
      { held: held({ XRP: ["100", 2_000_000n] }), priceOf },
    );
    const h = calc(rows, held({ XRP: ["100", 2_000_000n] }));
    expect(h.get("XRP")!.quantity).toBe(0n);
    expect(h.get("XRP")!.realizedPnl).toBe(210_000n);
    expect(qtyToString(h.get("USDT")!.quantity)).toBe("84.915");
  });

  it("fee in a third coin is a separate sale at zero", () => {
    const { rows } = planSync([trade({ fee: q("0.01"), feeAsset: "BNB" })], {
      held: held({ USDT: ["85", 2_210_000n], BNB: ["1", 15_000_000n] }),
      priceOf,
    });
    const h = calc(
      rows,
      held({ USDT: ["85", 2_210_000n], BNB: ["1", 15_000_000n] }),
    );
    expect(qtyToString(h.get("BNB")!.quantity)).toBe("0.99");
    expect(h.get("BNB")!.realizedPnl).toBe(-150_000n);
    expect(qtyToString(h.get("XRP")!.quantity)).toBe("100");
  });

  it("replays the fills seen in P0 to the exact balance", () => {
    const fill = (id: string, side: "buy" | "sell", qty: string, fee: string) =>
      trade({
        id,
        side,
        qty: q(qty),
        quoteQty: (q(qty) * 87n) / 100n,
        fee: q(fee),
        feeAsset: side === "buy" ? "XRP" : "USDT",
        time: T + Number(id),
      });
    const { rows } = planSync(
      [
        fill("5", "sell", "38.3", "0.03"),
        fill("1", "buy", "3.2", "0.0032"),
        fill("2", "buy", "32.7", "0.0327"),
        fill("3", "buy", "44.5", "0.0445"),
        fill("4", "sell", "11.7", "0.01"),
      ],
      { held: held({ USDT: ["100", 2_600_000n] }), priceOf },
    );
    const h = calc(rows, held({ USDT: ["100", 2_600_000n] }));
    expect(qtyToString(h.get("XRP")!.quantity)).toBe("30.3196");
  });

  it("covers a sale that exceeds the booked quantity", () => {
    const { rows, warnings } = planSync([trade({})], {
      held: held({ USDT: ["35", 910_000n] }),
      priceOf,
    });
    expect(rows[0]).toMatchObject({
      type: "buy",
      asset: "USDT",
      quantity: q("50"),
      externalId: "bingx:trade:XRP-USDT:1:quote:cover",
    });
    expect(warnings).toHaveLength(1);
    const h = calc(rows, held({ USDT: ["35", 910_000n] }));
    expect(h.get("USDT")!).toMatchObject({ quantity: 0n, realizedPnl: 0n });
  });

  it("deposit is a buy at the day's price", () => {
    const { rows, warnings } = planSync(
      [transfer({}), transfer({ id: "0xb", asset: "NEW" })],
      { held: held(), priceOf },
    );
    expect(rows[0]).toMatchObject({
      externalId: "bingx:dep:0xa",
      type: "buy",
      price: 26_000n,
      fee: 0n,
    });
    expect(rows[1]).toMatchObject({ asset: "NEW", price: 0n, fee: 0n });
    expect(warnings).toEqual([expect.stringContaining("NEW")]);
  });

  it("withdrawal leaves at average cost; the network fee is a loss", () => {
    const open = { XRP: ["10", 100_003n] } as Record<string, [string, bigint]>;
    const { rows } = planSync(
      [
        transfer({
          kind: "withdraw",
          id: "9",
          asset: "XRP",
          amount: q("6"),
          fee: q("1"),
        }),
      ],
      { held: held(open), priceOf },
    );
    const h = calc(rows, held(open));
    expect(qtyToString(h.get("XRP")!.quantity)).toBe("3");
    const loss = h.get("XRP")!.realizedPnl;
    expect(loss).toBeGreaterThanOrEqual(-10_001n);
    expect(loss).toBeLessThanOrEqual(-9_999n);
  });

  it("stops when the quote coin has no price", () => {
    expect(() =>
      planSync([trade({})], { held: held(), priceOf: () => null }),
    ).toThrow("USDT");
  });
});

describe("reconcile", () => {
  it("compares balances with the books and ignores dust", () => {
    const diffs = reconcile({
      actual: new Map([
        ["USDT", q("150")],
        ["XRP", q("30.1")],
        ["PEPE", q("7000")],
        ["NEW", q("1")],
      ]),
      booked: new Map([
        ["USDT", q("100")],
        ["XRP", q("30")],
        ["BTC", q("0.01")],
      ]),
      ignored: new Map([["PEPE", q("7000")]]),
      priceOf,
    });
    expect(diffs).toEqual([
      { asset: "BTC", diff: q("-0.01"), valueVnd: null },
      { asset: "NEW", diff: q("1"), valueVnd: null },
      { asset: "USDT", diff: q("50"), valueVnd: 1_300_000n },
    ]);
  });
});
