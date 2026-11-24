import "server-only";
import type { BingxTrade, BingxTransfer } from "@/lib/calc/bingx";
import {
  COUNTED_WALLETS,
  parseBalances,
  parseBingxJson,
  parseDeposits,
  parseOverview,
  parseTrades,
  parseWithdrawals,
} from "@/lib/providers/bingx/parse";
import { assertAllowed, bingxQuery } from "@/lib/providers/bingx/sign";
import { ProviderError, sleep } from "../prices/http";

/** The second domain is only tried when the first cannot be reached. */
const BASES = ["https://open-api.bingx.com", "https://open-api.bingx.pro"];
const TIMEOUT_MS = 10_000;
const GAP_MS = 250;
const RETRIES = 3;
const RATE_LIMIT_CODES = new Set(["100410", "429"]);

export function bingxConfigured(): boolean {
  return !!(process.env.BINGX_API_KEY && process.env.BINGX_API_SECRET);
}

async function request(path: string, query: () => string, key: string) {
  let networkError: unknown;
  for (const base of BASES) {
    try {
      const res = await fetch(`${base}${path}?${query()}`, {
        method: "GET",
        headers: { "X-BX-APIKEY": key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      return { status: res.status, ok: res.ok, text: await res.text() };
    } catch (err) {
      networkError = err;
    }
  }
  throw new ProviderError(
    `Lỗi mạng BingX: ${(networkError as Error).message}`,
    true,
  );
}

/** Signed GET of an allowed path. Error messages never include the signed URL. */
async function get(
  path: string,
  params: Record<string, string | number> = {},
): Promise<unknown> {
  assertAllowed(path);
  const key = process.env.BINGX_API_KEY;
  const secret = process.env.BINGX_API_SECRET;
  if (!key || !secret)
    throw new ProviderError("Thiếu BINGX_API_KEY hoặc BINGX_API_SECRET");
  for (let attempt = 1; ; attempt++) {
    await sleep(GAP_MS);
    const res = await request(
      path,
      // Signed again on every attempt: the timestamp must be fresh.
      () =>
        bingxQuery(secret, {
          ...params,
          timestamp: Date.now(),
          recvWindow: 10_000,
        }),
      key,
    );
    let body: unknown;
    let code: string | undefined;
    let message = `HTTP ${res.status}`;
    try {
      body = parseBingxJson(res.text);
      const env = body as { code?: string; msg?: string } | null;
      code = env?.code;
      if (code !== undefined) message = `BingX ${code}: ${env?.msg ?? ""}`;
    } catch {
      if (res.ok)
        throw new ProviderError("BingX trả về dữ liệu không phải JSON");
    }
    if (res.ok && (code === undefined || code === "0")) return body;
    const limited =
      res.status === 429 || (code !== undefined && RATE_LIMIT_CODES.has(code));
    if (!limited || attempt > RETRIES)
      throw new ProviderError(message.slice(0, 200), limited);
    await sleep(500 * 2 ** attempt);
  }
}

/**
 * Read a whole window. A full page is split in half because the paging
 * parameters of these endpoints are not documented reliably.
 */
async function window<T extends { time: number }>(
  fetchPage: (
    start: number,
    end: number,
  ) => Promise<{ rows: T[]; full: boolean }>,
  start: number,
  end: number,
): Promise<T[]> {
  const { rows, full } = await fetchPage(start, end);
  if (!full) return rows.filter((r) => r.time >= start && r.time <= end);
  if (end - start < 1000)
    throw new ProviderError("BingX trả quá nhiều dòng trong một giây");
  const mid = Math.floor((start + end) / 2);
  return [
    ...(await window(fetchPage, start, mid)),
    ...(await window(fetchPage, mid + 1, end)),
  ];
}

const count = (body: unknown): number => {
  const d = Array.isArray(body) ? body : (body as { data?: unknown })?.data;
  const list = Array.isArray(d) ? d : (d as { fills?: unknown[] })?.fills;
  return list?.length ?? 0;
};

export interface BingxClient {
  /** Spot + Funding (including open orders) + USDT futures wallets. */
  balances(): Promise<Map<string, bigint>>;
  untracked(): Promise<{ type: string; usdt: bigint }[]>;
  deposits(start: number, end: number): Promise<BingxTransfer[]>;
  withdrawals(start: number, end: number): Promise<BingxTransfer[]>;
  trades(symbol: string, start: number, end: number): Promise<BingxTrade[]>;
}

const paged =
  <T extends { time: number }>(
    path: string,
    limit: number,
    parse: (body: unknown) => T[],
  ) =>
  (start: number, end: number, extra: Record<string, string> = {}) =>
    window<T>(
      async (startTime, endTime) => {
        const body = await get(path, { ...extra, startTime, endTime, limit });
        return { rows: parse(body), full: count(body) >= limit };
      },
      start,
      end,
    );

const deposits = paged(
  "/openApi/api/v3/capital/deposit/hisrec",
  1000,
  parseDeposits,
);
const withdrawals = paged(
  "/openApi/api/v3/capital/withdraw/history",
  1000,
  parseWithdrawals,
);
const trades = paged("/openApi/spot/v1/trade/myTrades", 500, parseTrades);

const wallets = async () =>
  parseOverview(await get("/openApi/account/v1/allAccountBalance"));

export const bingxClient: BingxClient = {
  async balances() {
    const out = parseBalances(await get("/openApi/spot/v1/account/balance"));
    const funding = parseBalances(
      await get("/openApi/fund/v1/account/balance"),
    );
    for (const [asset, n] of funding)
      out.set(asset, (out.get(asset) ?? 0n) + n);
    for (const w of await wallets())
      if (COUNTED_WALLETS.includes(w.type))
        out.set("USDT", (out.get("USDT") ?? 0n) + w.usdt);
    return out;
  },
  async untracked() {
    return (await wallets()).filter((w) => !COUNTED_WALLETS.includes(w.type));
  },
  deposits,
  withdrawals,
  trades: (symbol, start, end) => trades(start, end, { symbol }),
};
