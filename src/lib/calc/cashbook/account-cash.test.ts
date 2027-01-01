import { describe, expect, it } from "vitest";
import { parseDecimal as q } from "../decimal";
import type { CalcTransaction } from "../types";
import { accountCash, matchAccountCash } from "./balance";

const tx = (o: Partial<CalcTransaction>): CalcTransaction => ({
  id: "t",
  instrumentId: "i",
  accountId: "a",
  type: "sell",
  quantity: q("100"),
  price: 10_000n,
  fee: 0n,
  tax: 1_000n,
  tradeDate: "2026-01-05",
  ...o,
});

describe("matchAccountCash", () => {
  it("starts tracking on the day read, without counting that day twice", () => {
    const txs = [tx({ tradeDate: "2026-01-02" }), tx({})];
    const from = matchAccountCash("a", null, 5_000_000n, txs, [], "2026-01-05");
    expect(from).toEqual({
      cashFrom: "2026-01-05",
      cashOpening: 4_001_000n,
    });
    expect(accountCash({ id: "a", ...from }, txs, [], "2026-01-05")).toBe(
      5_000_000n,
    );
  });

  it("moves the opening balance by the difference and keeps the start", () => {
    const tracked = {
      id: "a",
      cashFrom: "2026-01-01",
      cashOpening: 2_000_000n,
    };
    const txs = [tx({}), tx({ tradeDate: "2026-01-07" })];
    // Books on 05/01: 2.999.000.
    const next = matchAccountCash(
      "a",
      tracked,
      2_995_000n,
      txs,
      [],
      "2026-01-05",
    );
    expect(next).toEqual({ cashFrom: "2026-01-01", cashOpening: 1_996_000n });
    // Matching again changes nothing.
    expect(
      matchAccountCash(
        "a",
        { id: "a", ...next },
        2_995_000n,
        txs,
        [],
        "2026-01-05",
      ),
    ).toEqual(next);
  });

  it("restarts when tracking began after the day read", () => {
    const tracked = { id: "a", cashFrom: "2026-02-01", cashOpening: 1n };
    expect(matchAccountCash("a", tracked, 7n, [], [], "2026-01-05")).toEqual({
      cashFrom: "2026-01-05",
      cashOpening: 7n,
    });
  });
});
