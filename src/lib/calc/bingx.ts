import { todayVN } from "../format";
import { QTY_SCALE, divRound, mulQty, qtyToString } from "./decimal";

/** Differences worth less than this are not reported (VND). */
export const DUST_VND = 10_000n;

export interface BingxTrade {
  kind: "trade";
  /** "<symbol>:<fill id>" */
  id: string;
  time: number;
  base: string;
  quote: string;
  side: "buy" | "sell";
  /** Quantities are scaled by QTY_SCALE; fee is positive. */
  qty: bigint;
  quoteQty: bigint;
  fee: bigint;
  feeAsset: string;
}

export interface BingxTransfer {
  kind: "deposit" | "withdraw";
  id: string;
  time: number;
  asset: string;
  amount: bigint;
  fee: bigint;
}

export type BingxEvent = BingxTrade | BingxTransfer;

/** A transaction to book; `price` and `fee` are whole đồng. */
export interface PlannedTx {
  externalId: string;
  asset: string;
  type: "buy" | "sell";
  quantity: bigint;
  price: bigint;
  fee: bigint;
  date: string;
  note: string;
}

export interface Held {
  /** Held in the BingX account. */
  account: bigint;
  /** Held across all accounts: average cost is per coin, not per account. */
  quantity: bigint;
  cost: bigint;
}

/**
 * Prices are whole đồng per unit, too coarse for cheap coins and tiny
 * quantities. Round the price in the direction that leaves a remainder ≥ 0 and
 * carry it in `fee`, so the total is always exact.
 */
export function exactBuy(quantity: bigint, total: bigint) {
  const price = (total * QTY_SCALE) / quantity;
  return { price, fee: total - mulQty(quantity, price) };
}

export function exactSell(quantity: bigint, total: bigint) {
  const price = (total * QTY_SCALE + quantity - 1n) / quantity;
  return { price, fee: mulQty(quantity, price) - total };
}

/**
 * Turn exchange events into transactions. Coins in are buys and coins out are
 * sells; events that arrive without a matching booked balance (moved from
 * futures, P2P…) get a zero-profit covering buy so the books never go negative.
 */
export function planSync(
  events: readonly BingxEvent[],
  ctx: {
    held: ReadonlyMap<string, Held>;
    /** VND per coin on a date. */
    priceOf: (asset: string, date: string) => bigint | null;
  },
): { rows: PlannedTx[]; warnings: string[] } {
  const rows: PlannedTx[] = [];
  const warnings: string[] = [];
  const held = new Map([...ctx.held].map(([k, h]) => [k, { ...h }]));
  const get = (asset: string) => {
    let h = held.get(asset);
    if (!h) held.set(asset, (h = { account: 0n, quantity: 0n, cost: 0n }));
    return h;
  };

  for (const e of [...events].sort((a, b) => a.time - b.time)) {
    const date = todayVN(new Date(e.time));
    const buy = (
      externalId: string,
      asset: string,
      quantity: bigint,
      total: bigint,
      note: string,
    ) => {
      if (quantity <= 0n) return;
      const h = get(asset);
      h.account += quantity;
      h.quantity += quantity;
      h.cost += total;
      rows.push({
        externalId,
        asset,
        type: "buy",
        quantity,
        ...exactBuy(quantity, total),
        date,
        note,
      });
    };
    const cover = (
      externalId: string,
      asset: string,
      quantity: bigint,
      total: bigint,
    ) => {
      const short = quantity - get(asset).account;
      if (short <= 0n) return;
      const cost = divRound(total * short, quantity);
      buy(
        `${externalId}:cover`,
        asset,
        short,
        cost,
        "BingX bù thiếu: số dư vào không có trong lịch sử API",
      );
      if (cost >= DUST_VND)
        warnings.push(`bù thiếu ${qtyToString(short)} ${asset}`);
    };
    const sell = (
      externalId: string,
      asset: string,
      quantity: bigint,
      total: bigint,
      note: string,
    ) => {
      if (quantity <= 0n) return;
      cover(externalId, asset, quantity, total);
      const h = get(asset);
      h.cost -= divRound(h.cost * quantity, h.quantity);
      h.account -= quantity;
      h.quantity -= quantity;
      rows.push({
        externalId,
        asset,
        type: "sell",
        quantity,
        ...exactSell(quantity, total),
        date,
        note,
      });
    };

    if (e.kind === "trade") {
      const rate = ctx.priceOf(e.quote, date);
      if (rate === null)
        throw new Error(
          `Chưa có giá ${e.quote} theo VND để quy đổi lệnh BingX`,
        );
      const id = `bingx:trade:${e.id}`;
      const note = `BingX trade ${e.id} · 1 ${e.quote} = ${rate} ₫`;
      const total = mulQty(e.quoteQty, rate);
      const [out, inn] =
        e.side === "buy"
          ? [
              { leg: "quote", asset: e.quote, qty: e.quoteQty },
              { leg: "base", asset: e.base, qty: e.qty },
            ]
          : [
              { leg: "base", asset: e.base, qty: e.qty },
              { leg: "quote", asset: e.quote, qty: e.quoteQty },
            ];
      sell(`${id}:${out.leg}`, out.asset, out.qty, total, note);
      const feeInReceived = e.feeAsset === inn.asset;
      buy(
        `${id}:${inn.leg}`,
        inn.asset,
        feeInReceived ? inn.qty - e.fee : inn.qty,
        total,
        note,
      );
      if (!feeInReceived)
        sell(`${id}:fee`, e.feeAsset, e.fee, 0n, `${note} · phí`);
      continue;
    }

    const market = ctx.priceOf(e.asset, date);
    if (e.kind === "deposit") {
      if (market === null)
        warnings.push(`nạp ${e.asset}: chưa có giá, giá vốn tạm bằng 0`);
      buy(
        `bingx:dep:${e.id}`,
        e.asset,
        e.amount,
        mulQty(e.amount, market ?? 0n),
        `BingX nạp ${e.id}`,
      );
    } else {
      const id = `bingx:wd:${e.id}`;
      const note = `BingX rút ${e.id}`;
      const all = e.amount + e.fee;
      cover(id, e.asset, all, mulQty(all, market ?? 0n));
      const h = get(e.asset);
      const atCost = h.quantity ? divRound(h.cost * e.amount, h.quantity) : 0n;
      sell(id, e.asset, e.amount, atCost, note);
      sell(`${id}:fee`, e.asset, e.fee, 0n, `${note} · phí`);
    }
  }
  return { rows, warnings };
}

export interface BingxDiff {
  asset: string;
  /** Exchange balance minus books, scaled. */
  diff: bigint;
  /** Absolute value; null without a price. */
  valueVnd: bigint | null;
}

/** Books vs exchange per coin; `ignored` are balances left out of the opening import. */
export function reconcile(input: {
  actual: ReadonlyMap<string, bigint>;
  booked: ReadonlyMap<string, bigint>;
  ignored: ReadonlyMap<string, bigint>;
  priceOf: (asset: string) => bigint | null;
}): BingxDiff[] {
  const assets = new Set([
    ...input.actual.keys(),
    ...input.booked.keys(),
    ...input.ignored.keys(),
  ]);
  return [...assets].sort().flatMap((asset) => {
    const diff =
      (input.actual.get(asset) ?? 0n) -
      (input.booked.get(asset) ?? 0n) -
      (input.ignored.get(asset) ?? 0n);
    if (diff === 0n) return [];
    const price = input.priceOf(asset);
    const valueVnd =
      price === null ? null : mulQty(diff < 0n ? -diff : diff, price);
    return valueVnd !== null && valueVnd < DUST_VND
      ? []
      : [{ asset, diff, valueVnd }];
  });
}

/** Stored as JSON on the sync state; quantities are decimal strings. */
export interface BingxSyncData {
  /** Balances left out of the opening import, per coin. */
  ignored: Record<string, string>;
  last?: {
    at: string;
    newTx: number;
    diffs: { asset: string; diff: string; valueVnd: string | null }[];
    untracked: { type: string; usdt: string }[];
    warnings: string[];
  };
}
