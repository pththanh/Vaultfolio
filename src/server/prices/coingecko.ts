/** CoinGecko lookups for mapping exchange symbols to ids. */
import { parseScaled } from "@/lib/providers/bingx/parse";
import { divRound, mulQty } from "@/lib/calc/decimal";
import { ProviderError, fetchWithRetry } from "./http";

const BASE = "https://api.coingecko.com/api/v3";
const MAX_CANDIDATES = 5;

function headers(): RequestInit {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new ProviderError("Thiếu biến môi trường COINGECKO_API_KEY");
  return { headers: { "x-cg-demo-api-key": key, accept: "application/json" } };
}

/** Coins whose symbol matches exactly, largest market cap first. */
export async function searchCoins(
  symbol: string,
): Promise<{ id: string; name: string }[]> {
  const res = await fetchWithRetry(
    `${BASE}/search?query=${encodeURIComponent(symbol)}`,
    headers,
  );
  const body = JSON.parse(res.body) as {
    coins?: { id: string; name: string; symbol: string }[];
  };
  return (body.coins ?? [])
    .filter((c) => c.symbol.toUpperCase() === symbol)
    .slice(0, MAX_CANDIDATES)
    .map(({ id, name }) => ({ id, name }));
}

/** id → VND per coin ×1e8: cheap coins are worth less than one đồng. */
export async function coinPrices(ids: string[]): Promise<Map<string, bigint>> {
  if (!ids.length) return new Map();
  const res = await fetchWithRetry(
    `${BASE}/simple/price?ids=${encodeURIComponent(ids.join(","))}&vs_currencies=vnd`,
    headers,
  );
  const body = JSON.parse(res.body) as Record<string, { vnd?: number }>;
  return new Map(
    Object.entries(body).flatMap(([id, p]) =>
      p.vnd === undefined ? [] : [[id, parseScaled(String(p.vnd))] as const],
    ),
  );
}

/** quantity (scaled) × price (scaled) → VND. */
export function valueOf(quantity: bigint, scaledPrice: bigint): bigint {
  return divRound(mulQty(quantity, scaledPrice), 10n ** 8n);
}
