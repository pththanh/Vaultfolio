import { createHmac } from "node:crypto";

/** Read-only endpoints; nothing else may be called (docs/BINGX.md 15.2). */
const ALLOWED_PATHS = new Set([
  "/openApi/account/v1/allAccountBalance",
  "/openApi/spot/v1/account/balance",
  "/openApi/fund/v1/account/balance",
  "/openApi/api/v3/capital/deposit/hisrec",
  "/openApi/api/v3/capital/withdraw/history",
  "/openApi/spot/v1/trade/myTrades",
]);

export function assertAllowed(path: string): void {
  if (!ALLOWED_PATHS.has(path))
    throw new Error(`Path BingX không nằm trong danh sách chỉ đọc: ${path}`);
}

/** Query string with the signature: sorted k=v pairs, HMAC-SHA256 hex. */
export function bingxQuery(
  secret: string,
  params: Record<string, string | number>,
): string {
  const qs = Object.keys(params)
    .sort()
    .map((k) => `${k}=${encodeURIComponent(String(params[k]))}`)
    .join("&");
  return `${qs}&signature=${createHmac("sha256", secret).update(qs).digest("hex")}`;
}
