import { describe, expect, it } from "vitest";
import { parseDecimal as q } from "@/lib/calc/decimal";
import {
  assertDnseAllowed,
  parseAccountIds,
  parseOrders,
  parsePositions,
} from "./dnse-account";

const raw = {
  id: "20260105_1",
  symbol: "AAA",
  side: "NS",
  orderStatus: "Filled",
  fillQuantity: 100,
  averagePrice: 18300,
  transDate: "2026-01-05",
  createdDate: "2026-01-05T02:48:27.0887Z",
};

describe("dnse account parsing", () => {
  it("reads orders, prices already in đồng", () => {
    expect(parseOrders({ total: 1, data: [raw] })).toEqual([
      {
        id: "20260105_1",
        symbol: "AAA",
        side: "sell",
        status: "Filled",
        filled: q("100"),
        averagePrice: q("18300"),
        date: "2026-01-05",
        time: Date.parse(raw.createdDate),
      },
    ]);
  });

  it("refuses unknown sides and truncated lists", () => {
    expect(() => parseOrders({ data: [{ ...raw, side: "??" }] })).toThrow();
    expect(() => parseOrders({ total: 2, data: [raw] })).toThrow("1/2");
    expect(() => parseOrders({ message: "x" })).toThrow();
  });

  it("sums positions of one symbol across loan packages", () => {
    const body = {
      positions: [
        { symbol: "AAA", openQuantity: 10 },
        { symbol: "AAA", openQuantity: 5 },
        { symbol: "BBB", openQuantity: 0 },
      ],
    };
    expect([...parsePositions(body)]).toEqual([["AAA", q("15")]]);
  });

  it("reads account ids", () => {
    expect(parseAccountIds({ accounts: [{ id: "1" }] })).toEqual(["1"]);
    expect(() => parseAccountIds({ accounts: [] })).toThrow();
  });

  it("allows only the read-only account paths", () => {
    for (const p of [
      "/accounts",
      "/accounts/123/positions",
      "/accounts/123/orders/history",
    ])
      expect(() => assertDnseAllowed(p)).not.toThrow();
    for (const p of [
      "/accounts/123/orders",
      "/accounts/orders",
      "/accounts/1/../orders/history",
      "/registration/trading-token",
    ])
      expect(() => assertDnseAllowed(p)).toThrow();
  });
});
