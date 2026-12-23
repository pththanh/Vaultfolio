import { z } from "zod";
import { parseDecimal } from "@/lib/calc/decimal";
import type { DnseOrder } from "@/lib/calc/dnse";

/** Read-only endpoints; nothing else may be called. */
const ALLOWED_PATHS =
  /^\/accounts(\/[A-Za-z0-9]+\/(positions|orders\/history))?$/;

export function assertDnseAllowed(path: string): void {
  if (!ALLOWED_PATHS.test(path))
    throw new Error("Path DNSE không nằm trong danh sách chỉ đọc");
}

const id = z.union([z.string(), z.number()]).transform(String);
const decimal = z.number().nonnegative();

const accountsSchema = z.object({ accounts: z.array(z.object({ id })).min(1) });

const positionsSchema = z.object({
  positions: z.array(z.object({ symbol: z.string(), openQuantity: decimal })),
});

const ordersSchema = z.object({
  total: z.number().optional(),
  data: z.array(
    z.object({
      id,
      symbol: z.string(),
      side: z.enum(["NB", "NS"]),
      orderStatus: z.string(),
      fillQuantity: decimal,
      averagePrice: decimal,
      transDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      createdDate: z.string(),
    }),
  ),
});

function parse<T>(schema: z.ZodType<T>, body: unknown, what: string): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new Error(`DNSE ${what}: dữ liệu không đúng định dạng`);
  return r.data;
}

export function parseAccountIds(body: unknown): string[] {
  return parse(accountsSchema, body, "accounts").accounts.map((a) => a.id);
}

/** Shares held per symbol, including those not yet settled. */
export function parsePositions(body: unknown): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const p of parse(positionsSchema, body, "positions").positions) {
    const n = parseDecimal(String(p.openQuantity));
    if (n !== 0n) out.set(p.symbol, (out.get(p.symbol) ?? 0n) + n);
  }
  return out;
}

/** Account endpoints quote prices in đồng, unlike /price/*. */
export function parseOrders(body: unknown): DnseOrder[] {
  const { total, data } = parse(ordersSchema, body, "orders/history");
  if (total !== undefined && total > data.length)
    throw new Error(`DNSE chỉ trả ${data.length}/${total} lệnh`);
  return data.map((o) => ({
    id: o.id,
    symbol: o.symbol,
    side: o.side === "NB" ? "buy" : "sell",
    status: o.orderStatus,
    filled: parseDecimal(String(o.fillQuantity)),
    averagePrice: parseDecimal(String(o.averagePrice)),
    date: o.transDate,
    time: Date.parse(o.createdDate),
  }));
}
