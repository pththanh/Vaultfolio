import { describe, expect, it } from "vitest";
import { assertAllowed, bingxQuery } from "./sign";
import {
  parseBalances,
  parseBingxJson,
  parseDeposits,
  parseOverview,
  parseScaled,
  parseTrades,
  parseWithdrawals,
} from "./parse";

describe("bingxQuery", () => {
  it("sorts the parameters and appends the hex HMAC-SHA256", () => {
    // openssl: printf 'recvWindow=10000&symbol=BTC-USDT&timestamp=1700000000000' | openssl dgst -sha256 -hmac secret
    expect(
      bingxQuery("secret", {
        timestamp: 1700000000000,
        symbol: "BTC-USDT",
        recvWindow: 10000,
      }),
    ).toBe(
      "recvWindow=10000&symbol=BTC-USDT&timestamp=1700000000000&signature=61de343185622077c3b24e401c6dcb603eb3e439eaee9edacb9ad3d9fa9240cd",
    );
  });
});

describe("assertAllowed", () => {
  it("rejects anything outside the read-only list", () => {
    expect(() =>
      assertAllowed("/openApi/spot/v1/account/balance"),
    ).not.toThrow();
    for (const path of [
      "/openApi/spot/v1/trade/order",
      "/openApi/wallets/v1/capital/withdraw/apply",
      "/openApi/api/v3/asset/transfer",
      "/openApi/spot/v1/account/balance/../trade/order",
    ])
      expect(() => assertAllowed(path)).toThrow("danh sách");
  });
});

describe("parse", () => {
  it("keeps every number as its literal text", () => {
    expect(
      parseBingxJson(
        '{"id":12345678901234567890,"q":0.1234567890123,"s":"a:1,\\"2","n":[1e-05,-3],"b":true}',
      ),
    ).toEqual({
      id: "12345678901234567890",
      q: "0.1234567890123",
      s: 'a:1,"2',
      n: ["1e-05", "-3"],
      b: true,
    });
  });

  it("reads exponents and rounds past 8 decimals without floats", () => {
    expect(parseScaled("1e-05")).toBe(1_000n);
    expect(parseScaled("2.5E+3")).toBe(250_000_000_000n);
    expect(parseScaled("-0.0032")).toBe(-320_000n);
    expect(parseScaled("48.75837320908221")).toBe(4_875_837_321n);
    expect(parseScaled("1e-12")).toBe(0n);
    expect(() => parseScaled("1e999999")).toThrow();
  });

  it("adds free and locked and drops empty assets", () => {
    const rows = [
      { asset: "USDT", free: "1.5", locked: "2" },
      { asset: "BTC", free: "0", locked: "0" },
    ];
    expect(parseBalances({ code: "0", data: { balances: rows } })).toEqual(
      new Map([["USDT", 350_000_000n]]),
    );
    expect(parseBalances({ code: "0", data: { assets: rows } }).size).toBe(1);
    expect(() => parseBalances({ code: "0", data: {} })).toThrow();
  });

  it("reads fills; the commission comes back negative", () => {
    const data = {
      fills: [
        {
          symbol: "XRP-USDT",
          id: "7",
          qty: "10",
          quoteQty: "8.5",
          commission: "-0.01",
          commissionAsset: "XRP",
          time: "1700000000000",
          isBuyer: true,
        },
      ],
    };
    expect(parseTrades({ data })).toEqual([
      {
        kind: "trade",
        id: "XRP-USDT:7",
        time: 1700000000000,
        base: "XRP",
        quote: "USDT",
        side: "buy",
        qty: 1_000_000_000n,
        quoteQty: 850_000_000n,
        fee: 1_000_000n,
        feeAsset: "XRP",
      },
    ]);
    expect(parseTrades({ data: { fills: null } })).toEqual([]);
  });

  it("keeps completed deposits and withdrawals only", () => {
    const dep = {
      coin: "USDT",
      amount: "5",
      txId: "0xa",
      insertTime: "1700000000000",
      status: "1",
    };
    expect(
      parseDeposits([dep, { ...dep, txId: "0xb", status: "0" }]),
    ).toMatchObject([
      { kind: "deposit", id: "0xa:USDT:5", amount: 500_000_000n, fee: 0n },
    ]);
    const wd = {
      id: "9",
      coin: "USDT",
      amount: "5",
      transactionFee: "1",
      applyTime: "2026-11-20 01:02:03",
      status: "6",
    };
    expect(
      parseWithdrawals([wd, { ...wd, id: "10", status: "5" }]),
    ).toMatchObject([
      {
        kind: "withdraw",
        id: "9",
        fee: 100_000_000n,
        time: Date.UTC(2026, 10, 20, 1, 2, 3),
      },
    ]);
  });

  it("skips spot/funding and empty wallets in the overview", () => {
    expect(() => parseOverview({ data: { result: [] } })).toThrow();
    expect(
      parseOverview({
        data: [
          { accountType: "sopt", usdtBalance: "4" },
          { accountType: "USDTMPerp", usdtBalance: "59.2" },
          { accountType: "grid", usdtBalance: "0.00" },
        ],
      }),
    ).toEqual([{ type: "USDTMPerp", usdt: 5_920_000_000n }]);
  });
});
