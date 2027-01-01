import { QTY_SCALE, divRound, mulQty } from "./decimal";
import { exactBuy, exactSell } from "./bingx";
import { tradeCharges, type FeeConfig } from "./fees";

const DAY = 86_400_000;
const OVERLAP_DAYS = 14;
/** Order history goes back one year at most. */
const MAX_DAYS = 364;

/** Orders in these states no longer fill; a filled part still counts. */
const FINAL = new Set([
  "filled",
  "expired",
  "canceled",
  "cancelled",
  "rejected",
  "doneforday",
]);

export interface DnseOrder {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  status: string;
  /** Scaled by QTY_SCALE. */
  filled: bigint;
  /** Đồng per share, scaled by QTY_SCALE. */
  averagePrice: bigint;
  /** Trading date "YYYY-MM-DD". */
  date: string;
  time: number;
}

/** A transaction to book; money is whole đồng. */
export interface DnsePlannedTx {
  externalId: string;
  orderId: string;
  symbol: string;
  type: "buy" | "sell";
  quantity: bigint;
  price: bigint;
  fee: bigint;
  tax: bigint;
  date: string;
  note: string;
}

export interface DnseDiff {
  symbol: string;
  /** DNSE minus books, scaled by QTY_SCALE. */
  diff: bigint;
}

/** Stored as JSON on the sync state; quantities are decimal strings. */
export interface DnseSyncData {
  last: {
    at: string;
    newTx: number;
    diffs: { symbol: string; diff: string }[];
    warnings: string[];
    /** Last cash read from DNSE, whole đồng; missing until read once. */
    cash?: { at: string; amount: string };
  };
}

export const orderExternalId = (id: string) => `dnse:order:${id}`;

/** One transaction per finished order with fills. DNSE charges no trading fee. */
export function planDnseOrders(
  orders: readonly DnseOrder[],
  fees: FeeConfig,
): { rows: DnsePlannedTx[]; warnings: string[] } {
  const rows: DnsePlannedTx[] = [];
  const warnings: string[] = [];
  for (const o of [...orders].sort((a, b) => a.time - b.time)) {
    if (o.filled <= 0n) continue;
    if (!FINAL.has(o.status.toLowerCase())) {
      warnings.push(`${o.symbol}: lệnh ${o.id} chưa kết thúc (${o.status})`);
      continue;
    }
    const total = divRound(mulQty(o.filled, o.averagePrice), QTY_SCALE);
    rows.push({
      externalId: orderExternalId(o.id),
      orderId: o.id,
      symbol: o.symbol,
      type: o.side,
      quantity: o.filled,
      ...(o.side === "buy"
        ? exactBuy(o.filled, total)
        : exactSell(o.filled, total)),
      tax: tradeCharges("stock", o.side, total, fees).tax,
      date: o.date,
      note: `DNSE lệnh ${o.id}`,
    });
  }
  return { rows, warnings };
}

/** Quantities that differ between DNSE and the books. */
export function diffPositions(
  actual: ReadonlyMap<string, bigint>,
  booked: ReadonlyMap<string, bigint>,
): DnseDiff[] {
  return [...new Set([...actual.keys(), ...booked.keys()])]
    .sort()
    .flatMap((symbol) => {
      const diff = (actual.get(symbol) ?? 0n) - (booked.get(symbol) ?? 0n);
      return diff === 0n ? [] : [{ symbol, diff }];
    });
}

/** First day to read, given the last day known to be synced. */
export function syncFrom(last: string, today: string): string {
  const from = Math.max(
    Date.parse(last) - OVERLAP_DAYS * DAY,
    Date.parse(today) - MAX_DAYS * DAY,
  );
  return new Date(from).toISOString().slice(0, 10);
}
