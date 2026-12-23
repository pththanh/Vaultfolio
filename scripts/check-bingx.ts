/**
 * P0 — kiểm tra đọc tài sản từ BingX (CHỈ ĐỌC), docs/BINGX.md mục 15.2–15.3.
 *   npm run check:bingx
 * Cần trong .env.local (key BingX chỉ bật quyền Read):
 *   BINGX_API_KEY=...
 *   BINGX_API_SECRET=...
 *
 * Script chỉ gọi các endpoint GET trong ALLOWED_PATHS. Không đặt lệnh,
 * không chuyển tiền, không rút tiền. Không in key/secret ra màn hình.
 * Nguồn nào lỗi thì in lỗi và chạy tiếp, giống scripts/check-sources.ts.
 */
import { createHmac } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local" });

const BASES = ["https://open-api.bingx.com", "https://open-api.bingx.pro"];
const API_KEY = process.env.BINGX_API_KEY ?? "";
const SECRET = process.env.BINGX_API_SECRET ?? "";

// Danh sách trắng: chỉ các endpoint đọc dữ liệu.
const ALLOWED_PATHS = new Set([
  "/openApi/swap/v2/server/time",
  "/openApi/account/v1/allAccountBalance",
  "/openApi/spot/v1/account/balance",
  "/openApi/fund/v1/account/balance",
  "/openApi/swap/v3/user/balance",
  "/openApi/swap/v2/user/balance",
  "/openApi/api/v3/capital/deposit/hisrec",
  "/openApi/api/v3/capital/withdraw/history",
  "/openApi/spot/v1/trade/myTrades",
  // POST trên cùng path là lệnh chuyển tiền; get() chỉ gửi GET (đọc lịch sử).
  "/openApi/api/v3/asset/transfer",
]);

/** Response chưa có schema: từng trường được đọc qua num()/String(). */
type Row = Record<string, unknown>;

const STABLE = new Set(["USDT", "USDC", "FDUSD", "BUSD", "DAI"]);

/** JSON.parse nhưng giữ số nguyên lớn (orderId, tradeId…) dạng chuỗi. */
function parseJsonSafe(text: string) {
  return JSON.parse(
    text.replace(/([:\[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"'),
  );
}

function sign(params: Record<string, string | number>): string {
  const qs = Object.keys(params)
    .sort()
    .map((k) => `${k}=${encodeURIComponent(String(params[k]))}`)
    .join("&");
  const signature = createHmac("sha256", SECRET).update(qs).digest("hex");
  return `${qs}&signature=${signature}`;
}

/** data của BingX là mảng, hoặc bọc trong một trong các khoá này. */
function rowsOf(d: unknown, ...keys: string[]): Row[] {
  if (Array.isArray(d)) return d;
  for (const k of keys) {
    const v = (d as Row | null)?.[k];
    if (Array.isArray(v)) return v;
  }
  return [];
}

async function get(
  path: string,
  params: Record<string, string | number> = {},
  signed = true,
) {
  if (!ALLOWED_PATHS.has(path))
    throw new Error(`Path không nằm trong danh sách đọc: ${path}`);
  let lastErr: unknown;
  for (const base of BASES) {
    try {
      const query = signed
        ? sign({ ...params, timestamp: Date.now(), recvWindow: 10000 })
        : new URLSearchParams(params as Record<string, string>).toString();
      const res = await fetch(`${base}${path}${query ? `?${query}` : ""}`, {
        headers: signed ? { "X-BX-APIKEY": API_KEY } : {},
        signal: AbortSignal.timeout(10000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      const json = parseJsonSafe(text);
      if (json.code !== undefined && json.code !== 0) {
        throw new Error(
          `BingX code ${json.code}: ${json.msg ?? text.slice(0, 300)}`,
        );
      }
      return json.data ?? json;
    } catch (e) {
      lastErr = e;
      // Chỉ thử domain dự phòng khi lỗi mạng/timeout, không thử lại khi BingX trả lỗi nghiệp vụ.
      const msg = String((e as Error)?.message ?? e);
      if (msg.startsWith("HTTP") || msg.startsWith("BingX")) break;
    }
  }
  throw lastErr;
}

async function section(title: string, fn: () => Promise<void>) {
  console.log(`\n=== ${title} ===`);
  try {
    await fn();
  } catch (e) {
    console.log(`  ✗ Lỗi: ${(e as Error).message ?? e}`);
  }
}

const num = (v: unknown) => Number(v ?? 0);
const fmtTime = (ms: unknown) =>
  new Date(num(ms)).toISOString().replace("T", " ").slice(0, 19);

/** `-- --probe`: cửa sổ thời gian tối đa và độ sâu lịch sử (tăng dần đến khi lỗi). */
async function probe(end: number) {
  const DAY = 24 * 3600 * 1000;
  const streams: [
    string,
    string,
    Record<string, string | number>,
    string[],
    (r: Row) => number,
  ][] = [
    [
      "deposit",
      "/openApi/api/v3/capital/deposit/hisrec",
      { limit: 1000 },
      ["list"],
      (r) => num(r.insertTime),
    ],
    [
      "withdraw",
      "/openApi/api/v3/capital/withdraw/history",
      { limit: 1000 },
      ["list"],
      (r) => Date.parse(String(r.applyTime)),
    ],
    [
      "myTrades XRP",
      "/openApi/spot/v1/trade/myTrades",
      { symbol: "XRP-USDT", limit: 500 },
      ["fills"],
      (r) => num(r.time),
    ],
    ...["FUND_PFUTURES", "PFUTURES_FUND", "FUND_SFUTURES", "SFUTURES_FUND"].map(
      (type): (typeof streams)[number] => [
        `transfer ${type}`,
        "/openApi/api/v3/asset/transfer",
        { type, current: 1, size: 100 },
        ["rows"],
        (r) => num(r.timestamp),
      ],
    ),
  ];
  for (const [name, path, extra, keys, timeOf] of streams) {
    await section(`Probe ${name}`, async () => {
      let shown = false;
      for (const days of [0, 1, 7, 30, 90, 180, 365, 1095]) {
        const range: Record<string, number> = days
          ? { startTime: end - days * DAY, endTime: end }
          : {};
        try {
          const rows = rowsOf(await get(path, { ...extra, ...range }), ...keys);
          const times = rows
            .map(timeOf)
            .filter(Number.isFinite)
            .sort((a, b) => a - b);
          console.log(
            `  ${days || "mặc định"} ngày: ${rows.length} dòng${times.length ? ` · cũ nhất ${fmtTime(times[0])}` : ""}`,
          );
          if (rows[0] && !shown) {
            // Chỉ in tên và kiểu trường, không in địa chỉ ví / txId.
            console.log(
              "   ",
              JSON.stringify(
                Object.fromEntries(
                  Object.entries(rows[0]).map(([k, v]) => [k, typeof v]),
                ),
              ),
            );
            shown = true;
          }
        } catch (e) {
          console.log(
            `  ${days || "mặc định"} ngày: ✗ ${(e as Error).message.slice(0, 200)}`,
          );
        }
        await new Promise((r) => setTimeout(r, 350));
      }
    });
  }
}

async function main() {
  if (!API_KEY || !SECRET) {
    console.error("Thiếu BINGX_API_KEY hoặc BINGX_API_SECRET trong .env.local");
    process.exit(1);
  }
  console.log(
    `BingX API key: ${API_KEY.slice(0, 4)}…${API_KEY.slice(-4)} (chỉ đọc)`,
  );

  await section("Đồng hồ server", async () => {
    const d = await get("/openApi/swap/v2/server/time", {}, false);
    const drift = num(d.serverTime) - Date.now();
    console.log(
      `  Lệch so với BingX: ${drift} ms ${Math.abs(drift) > 5000 ? "⚠️ cần đồng bộ NTP" : "✓"}`,
    );
  });

  await section(
    "Tổng quan tài sản theo loại tài khoản (allAccountBalance)",
    async () => {
      const rows = rowsOf(await get("/openApi/account/v1/allAccountBalance"));
      console.table(
        rows.map((r) => ({
          accountType: r.accountType,
          usdtBalance: r.usdtBalance,
        })),
      );
    },
  );

  const spotHeld: string[] = [];
  await section("Spot (/openApi/spot/v1/account/balance)", async () => {
    const d = await get("/openApi/spot/v1/account/balance");
    const rows = rowsOf(d, "balances")
      .map((b) => ({
        asset: b.asset,
        free: b.free,
        locked: b.locked,
        total: num(b.free) + num(b.locked),
      }))
      .filter((b) => b.total > 0);
    rows.forEach((r) => spotHeld.push(String(r.asset)));
    console.table(rows);
  });

  await section("Funding (/openApi/fund/v1/account/balance)", async () => {
    const d = await get("/openApi/fund/v1/account/balance");
    const rows = rowsOf(d, "assets", "balances")
      .map((b) => ({
        asset: b.asset,
        free: b.free,
        locked: b.locked,
        total: num(b.free) + num(b.locked),
      }))
      .filter((b) => b.total > 0);
    if (rows.length) console.table(rows);
    else
      console.log(
        "  (trống hoặc khác định dạng)",
        JSON.stringify(d).slice(0, 300),
      );
  });

  await section("Hợp đồng vĩnh cửu USDT-M (swap balance)", async () => {
    let d;
    try {
      d = await get("/openApi/swap/v3/user/balance");
    } catch {
      d = await get("/openApi/swap/v2/user/balance");
    }
    const list: Row[] = Array.isArray(d) ? d : [d.balance ?? d];
    console.table(
      list.map((b) => ({
        asset: b.asset,
        balance: b.balance,
        equity: b.equity,
        unrealizedProfit: b.unrealizedProfit,
      })),
    );
  });

  const end = Date.now();
  const start = end - 89 * 24 * 3600 * 1000;

  await section("Lịch sử nạp 90 ngày", async () => {
    const d = await get("/openApi/api/v3/capital/deposit/hisrec", {
      startTime: start,
      endTime: end,
      limit: 1000,
    });
    const list = rowsOf(d, "list");
    console.log(`  ${list.length} lệnh nạp`);
    console.table(
      list
        .slice(0, 20)
        .map((x) => ({
          time: fmtTime(x.insertTime),
          coin: x.coin,
          amount: x.amount,
          network: x.network,
          status: x.status,
        })),
    );
  });

  await section("Lịch sử rút 90 ngày", async () => {
    const d = await get("/openApi/api/v3/capital/withdraw/history", {
      startTime: start,
      endTime: end,
      limit: 1000,
    });
    const list = rowsOf(d, "list");
    console.log(`  ${list.length} lệnh rút`);
    console.table(
      list
        .slice(0, 20)
        .map((x) => ({
          time: x.applyTime,
          coin: x.coin,
          amount: x.amount,
          fee: x.transactionFee,
          status: x.status,
        })),
    );
  });

  await section(
    "Khớp lệnh spot 7 ngày gần nhất (theo coin đang giữ)",
    async () => {
      const weekAgo = end - 7 * 24 * 3600 * 1000;
      const symbols = spotHeld
        .filter((a) => !STABLE.has(a))
        .map((a) => `${a}-USDT`);
      if (!symbols.length)
        return console.log("  Không có coin spot nào ngoài stablecoin.");
      for (const symbol of symbols) {
        try {
          const d = await get("/openApi/spot/v1/trade/myTrades", {
            symbol,
            startTime: weekAgo,
            endTime: end,
            limit: 500,
          });
          const list = rowsOf(d, "fills", "trades");
          console.log(`  ${symbol}: ${list.length} lần khớp`);
          if (list.length) {
            console.table(
              list.slice(0, 10).map((t) => ({
                time: fmtTime(t.time),
                side: t.isBuyer ? "BUY" : "SELL",
                price: t.price,
                qty: t.qty,
                commission: t.commission,
                commissionAsset: t.commissionAsset,
              })),
            );
          }
        } catch (e) {
          console.log(`  ${symbol}: ✗ ${(e as Error).message}`);
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    },
  );

  if (process.argv.includes("--probe")) await probe(end);

  console.log(
    "\nXong. Script không ghi gì vào DB. Gửi lại kết quả (không kèm key) để cập nhật docs/BINGX.md mục 15.3.",
  );
}

main();
