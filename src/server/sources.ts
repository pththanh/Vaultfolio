/** Price sources and scheduled jobs (CONTEXT.md §4). Providers are wired in step 6. */
export const SOURCE_LABEL: Record<string, string> = {
  dnse: "DNSE",
  coingecko: "CoinGecko",
  binance: "Binance",
  finhay: "Finhay",
  vnstock_js: "vnstock-js",
  vcb: "Vietcombank",
  fmarket: "Fmarket",
  manual: "Nhập tay",
};

export type JobKey = "stock" | "fund" | "crypto" | "gold" | "fx" | "snapshot";

export const JOBS: Record<
  JobKey,
  {
    kind: string;
    name: string;
    schedule: string;
    fallback: string;
    label: string;
  }
> = {
  stock: {
    kind: "Cổ phiếu VN",
    name: "DNSE OpenAPI",
    schedule: "Chạy từ máy: sync:dnse",
    fallback: "Nhập tay",
    label: "Cổ phiếu VN",
  },
  fund: {
    kind: "Quỹ mở",
    name: "Fmarket",
    schedule: "09:30 hằng ngày",
    fallback: "Nhập tay",
    label: "NAV quỹ mở",
  },
  crypto: {
    kind: "Crypto",
    name: "CoinGecko Demo",
    schedule: "07:00 hằng ngày",
    fallback: "Binance public",
    label: "Crypto",
  },
  gold: {
    kind: "Vàng",
    name: "Finhay Open API",
    schedule: "16:00 hằng ngày",
    fallback: "vnstock-js / nhập tay",
    label: "Giá vàng",
  },
  fx: {
    kind: "Tỷ giá",
    name: "Vietcombank XML",
    schedule: "07:00 hằng ngày",
    fallback: "AllRatesToday",
    label: "Tỷ giá",
  },
  snapshot: {
    kind: "Báo cáo",
    name: "Snapshot danh mục",
    schedule: "17:00 hằng ngày",
    fallback: "Tính lại từ giao dịch",
    label: "Snapshot",
  },
};

export const JOB_KEYS = Object.keys(JOBS) as JobKey[];
