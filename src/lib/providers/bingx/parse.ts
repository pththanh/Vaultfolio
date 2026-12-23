import { z } from "zod";
import { parseDecimal, qtyToString } from "@/lib/calc/decimal";
import type { BingxTrade, BingxTransfer } from "@/lib/calc/bingx";

/** JSON.parse with every number kept as its literal text: ids overflow, amounts must not become floats. */
export function parseBingxJson(text: string): unknown {
  return JSON.parse(
    text.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (m) =>
      m.startsWith('"') ? m : `"${m}"`,
    ),
  );
}

/** "0.1", "-3" or "1e-05" → bigint ×1e8. */
export function parseScaled(input: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(input.trim());
  if (!m || Math.abs(Number(m[4] ?? 0)) > 40)
    throw new SyntaxError(`Số không hợp lệ: "${input}"`);
  const [, sign, int, frac = "", exp = "0"] = m;
  const point = int.length + Number(exp);
  const digits = (int + frac).padEnd(Math.max(point, 0), "0");
  return parseDecimal(
    point > 0
      ? `${sign}${digits.slice(0, point)}${digits.length > point ? `.${digits.slice(point)}` : ""}`
      : `${sign}0.${"0".repeat(-point)}${digits}`,
  );
}

const scaled = z.string().transform((v, ctx) => {
  try {
    return parseScaled(v);
  } catch (err) {
    ctx.addIssue({ code: "custom", message: (err as Error).message });
    return z.NEVER;
  }
});
const abs = (v: bigint) => (v < 0n ? -v : v);
const data = (body: unknown): unknown =>
  Array.isArray(body) ? body : (body as { data?: unknown } | null)?.data;
const asset = z
  .string()
  .min(1)
  .transform((s) => s.toUpperCase());

const balanceRows = z.array(z.object({ asset, free: scaled, locked: scaled }));
const balancesSchema = z.union([
  z.object({ balances: balanceRows }).transform((d) => d.balances),
  z.object({ assets: balanceRows }).transform((d) => d.assets),
]);

/** Spot (`balances`) or Funding (`assets`): asset → free + locked. */
export function parseBalances(body: unknown): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const b of balancesSchema.parse(data(body))) {
    const total = b.free + b.locked;
    if (total > 0n) out.set(b.asset, (out.get(b.asset) ?? 0n) + total);
  }
  return out;
}

const tradeSchema = z.object({
  symbol: z.string().regex(/^[^-]+-[^-]+$/),
  id: z.string(),
  qty: scaled,
  quoteQty: scaled,
  commission: scaled,
  commissionAsset: asset,
  time: z.coerce.number(),
  isBuyer: z.boolean(),
});

export function parseTrades(body: unknown): BingxTrade[] {
  const { fills } = z
    .object({ fills: z.array(tradeSchema).nullable() })
    .parse(data(body));
  return (fills ?? []).map((t) => {
    const [base, quote] = t.symbol.toUpperCase().split("-");
    return {
      kind: "trade",
      id: `${t.symbol}:${t.id}`,
      time: t.time,
      base,
      quote,
      side: t.isBuyer ? "buy" : "sell",
      qty: t.qty,
      quoteQty: t.quoteQty,
      fee: abs(t.commission),
      feeAsset: t.commissionAsset,
    };
  });
}

const depositSchema = z.object({
  coin: asset,
  amount: scaled,
  txId: z.string().optional().default(""),
  insertTime: z.coerce.number(),
  status: z.string(),
});

/** Status 1 = credited. */
export function parseDeposits(body: unknown): BingxTransfer[] {
  return z
    .array(depositSchema)
    .parse(data(body) ?? [])
    .filter((d) => d.status === "1")
    .map((d) => ({
      kind: "deposit",
      id: `${d.txId || d.insertTime}:${d.coin}:${qtyToString(d.amount)}`,
      time: d.insertTime,
      asset: d.coin,
      amount: d.amount,
      fee: 0n,
    }));
}

/** "2026-11-20 01:02:03" without a zone is read as UTC. */
const applyTime = z.string().transform((v, ctx) => {
  const ms = /^\d{12,}$/.test(v)
    ? Number(v)
    : Date.parse(
        /(Z|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v.replace(" ", "T")}Z`,
      );
  if (!Number.isFinite(ms)) {
    ctx.addIssue({ code: "custom", message: `Thời gian không hợp lệ: "${v}"` });
    return z.NEVER;
  }
  return ms;
});

const withdrawalSchema = z.object({
  id: z.string(),
  coin: asset,
  amount: scaled,
  transactionFee: scaled.optional().default(0n),
  applyTime,
  status: z.string(),
});

/** Status 6 = completed. */
export function parseWithdrawals(body: unknown): BingxTransfer[] {
  return z
    .array(withdrawalSchema)
    .parse(data(body) ?? [])
    .filter((w) => w.status === "6")
    .map((w) => ({
      kind: "withdraw",
      id: w.id,
      time: w.applyTime,
      asset: w.coin,
      amount: w.amount,
      fee: abs(w.transactionFee),
    }));
}

/** Futures wallets held in USDT: counted as USDT of the account. */
export const COUNTED_WALLETS = ["stdFutures", "USDTMPerp"];

/** Wallets outside Spot and Funding with at least 0.01 USDT. "sopt" (sic) is tracked through the balances. */
export function parseOverview(body: unknown): { type: string; usdt: bigint }[] {
  return z
    .array(z.object({ accountType: z.string(), usdtBalance: scaled }))
    .parse(data(body))
    .filter(
      (r) =>
        r.usdtBalance >= 1_000_000n &&
        !["sopt", "spot", "fund", "funding"].includes(
          r.accountType.toLowerCase(),
        ),
    )
    .map((r) => ({ type: r.accountType, usdt: r.usdtBalance }));
}
