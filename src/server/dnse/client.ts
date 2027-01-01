import "server-only";
import type { DnseOrder } from "@/lib/calc/dnse";
import {
  assertDnseAllowed,
  parseAccountIds,
  parseCash,
  parseOrders,
  parsePositions,
} from "@/lib/providers/dnse-account";
import { dnseHeaders } from "@/lib/providers/dnse-sign";
import { ProviderError, fetchWithRetry } from "../prices/http";

const BASE = "https://openapi.dnse.com.vn";

export function dnseConfigured(): boolean {
  return !!(process.env.DNSE_API_KEY && process.env.DNSE_API_SECRET);
}

/** Signed GET of an allowed path. */
async function get(
  path: string,
  params: Record<string, string> = {},
): Promise<unknown> {
  assertDnseAllowed(path);
  const key = process.env.DNSE_API_KEY;
  const secret = process.env.DNSE_API_SECRET;
  if (!key || !secret)
    throw new ProviderError("Thiếu DNSE_API_KEY hoặc DNSE_API_SECRET");
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  // Signed again on every attempt: the Date header must be fresh.
  const res = await fetchWithRetry(url.toString(), () => ({
    method: "GET",
    headers: dnseHeaders(key, secret, "GET", path),
  }));
  return JSON.parse(res.body) as unknown;
}

export interface DnseAccountData {
  positions: Map<string, bigint>;
  orders: DnseOrder[];
  /** Đồng over all accounts; null when it could not be read. */
  cash: bigint | null;
}

export interface DnseClient {
  /** Positions and orders of every account of the key; dates are inclusive. */
  read(from: string, to: string): Promise<DnseAccountData>;
}

export const dnseClient: DnseClient = {
  async read(from, to) {
    const positions = new Map<string, bigint>();
    const orders: DnseOrder[] = [];
    let cash: bigint | null = 0n;
    for (const id of parseAccountIds(await get("/accounts"))) {
      const marketType = "STOCK";
      // Positions first: their fills are then in the orders read below.
      const held = parsePositions(
        await get(`/accounts/${id}/positions`, { marketType }),
      );
      for (const [s, n] of held) positions.set(s, (positions.get(s) ?? 0n) + n);
      orders.push(
        ...parseOrders(
          await get(`/accounts/${id}/orders/history`, { marketType, from, to }),
        ),
      );
      // Orders matter more: a failed balance must not stop them.
      try {
        const n = parseCash(await get(`/accounts/${id}/balances`));
        if (cash !== null) cash += n;
      } catch (err) {
        console.error("[dnse] balance failed:", err);
        cash = null;
      }
    }
    return { positions, orders, cash };
  },
};
