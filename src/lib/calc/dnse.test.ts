import { describe, expect, it } from "vitest";
import { QTY_SCALE } from "./decimal";
import { DEFAULT_FEE_CONFIG } from "./fees";
import {
  diffPositions,
  planDnseOrders,
  syncFrom,
  type DnseOrder,
} from "./dnse";

const q = (n: number) => BigInt(n) * QTY_SCALE;
const order = (o: Partial<DnseOrder>): DnseOrder => ({
  id: "20260105_1",
  symbol: "AAA",
  side: "sell",
  status: "Filled",
  filled: q(100),
  averagePrice: q(18300),
  date: "2026-01-05",
  time: 1,
  ...o,
});
const plan = (orders: DnseOrder[]) =>
  planDnseOrders(orders, DEFAULT_FEE_CONFIG);

describe("planDnseOrders", () => {
  it("books a filled sell with 0,1% tax and no fee", () => {
    expect(plan([order({})]).rows).toEqual([
      {
        externalId: "dnse:order:20260105_1",
        orderId: "20260105_1",
        symbol: "AAA",
        type: "sell",
        quantity: q(100),
        price: 18300n,
        fee: 0n,
        tax: 1830n,
        date: "2026-01-05",
        note: "DNSE lệnh 20260105_1",
      },
    ]);
  });

  it("books a buy without tax", () => {
    expect(plan([order({ side: "buy" })]).rows[0]).toMatchObject({
      type: "buy",
      fee: 0n,
      tax: 0n,
    });
  });

  it("keeps the filled part of expired and canceled orders", () => {
    const { rows } = plan([
      order({ status: "Expired", filled: q(34) }),
      order({ id: "20260105_2", status: "Canceled", filled: q(33) }),
      order({ id: "20260105_3", status: "Expired", filled: 0n }),
    ]);
    expect(rows.map((r) => r.quantity)).toEqual([q(34), q(33)]);
  });

  it("leaves open orders for the next run", () => {
    const r = plan([order({ status: "PartiallyFilled" })]);
    expect(r.rows).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(plan([order({ status: "New", filled: 0n })]).warnings).toEqual([]);
  });

  it("keeps the total exact when the average price is not whole", () => {
    const averagePrice = (q(18300) * 2n + QTY_SCALE) / 2n; // 18300.5
    const buy = plan([order({ side: "buy", averagePrice, filled: q(3) })]);
    expect(buy.rows[0]).toMatchObject({ price: 18300n, fee: 2n });
    const sell = plan([order({ averagePrice, filled: q(3) })]);
    expect(sell.rows[0]).toMatchObject({ price: 18301n, fee: 1n });
  });

  it("orders rows by time", () => {
    const { rows } = plan([order({ id: "b", time: 2 }), order({ id: "a" })]);
    expect(rows.map((r) => r.orderId)).toEqual(["a", "b"]);
  });
});

describe("diffPositions", () => {
  it("reports both directions and ignores matches", () => {
    expect(
      diffPositions(
        new Map([
          ["AAA", q(10)],
          ["BBB", q(5)],
        ]),
        new Map([
          ["AAA", q(10)],
          ["CCC", q(3)],
          ["DDD", 0n],
        ]),
      ),
    ).toEqual([
      { symbol: "BBB", diff: q(5) },
      { symbol: "CCC", diff: -q(3) },
    ]);
  });
});

describe("syncFrom", () => {
  it("re-reads 14 days before the last point", () => {
    expect(syncFrom("2026-01-20", "2026-01-21")).toBe("2026-01-06");
  });
  it("stays inside the year DNSE keeps", () => {
    expect(syncFrom("2024-01-20", "2026-01-21")).toBe("2025-01-22");
  });
});
