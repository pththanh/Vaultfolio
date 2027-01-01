# Tổng quan hệ thống

> [English](../en/system-overview.md) · [Mục lục](../README.md) · Đối chiếu với code lần cuối: 2026-11-25

Vaultfolio là một ứng dụng Next.js duy nhất với một database PostgreSQL. Không có API service, hàng đợi hay cache riêng.

## Bối cảnh

```mermaid
flowchart LR
  user["Chủ sở hữu<br/>trình duyệt hoặc PWA"] -->|HTTPS| app
  cron["Vercel Cron"] -->|"Bearer CRON_SECRET"| app
  subgraph vercel["Vercel, region sin1"]
    app["Ứng dụng Next.js"]
  end
  app -->|"kết nối pooled"| db[("Neon PostgreSQL<br/>ap-southeast-1")]
  app --> dnse["DNSE"]
  app --> cg["CoinGecko"]
  app --> bn["Binance, dự phòng"]
  app --> fm["Fmarket"]
  app --> vcb["Vietcombank"]
  app -->|"chỉ đọc"| bx["BingX"]
```

## Stack

| Lớp | Lựa chọn |
|---|---|
| Framework | Next.js 16.4 App Router, React 19, TypeScript strict |
| Render | Động (`cacheComponents: false`); mọi trang admin phụ thuộc phiên đăng nhập |
| UI | Tailwind CSS 4, shadcn/ui trên Base UI, Recharts, Be Vietnam Pro |
| Database | Local: PostgreSQL 16 (docker compose); production: Neon |
| ORM | Drizzle với driver `postgres` (`prepare: false` cho pooler của Neon) |
| Auth | Auth.js v5 credentials, phiên JWT 7 ngày, TOTP |
| Kiểm tra dữ liệu | Zod |
| Test | Vitest: unit test, kèm test database bật khi cần |
| Hosting | Vercel, dùng Vercel Cron |

## Các lớp

```mermaid
flowchart TB
  proxy["src/proxy.ts<br/>redirect lạc quan"] --> pages
  pages["src/app<br/>trang, server action, route handler"] --> server
  pages --> ui["src/components"]
  server["src/server<br/>kiểm tra sở hữu, truy vấn, job"] --> calc
  server --> prov["src/lib/providers<br/>ký, parse, kiểm tra"]
  server --> dbx["src/db<br/>schema và client"]
  calc["src/lib/calc<br/>hàm thuần"]
  dbx --> pg[("PostgreSQL")]
```

| Thư mục | Nhiệm vụ | Quy tắc |
|---|---|---|
| `src/app/admin` | Màn hình và server action | Gọi `requireUser()` trước tiên |
| `src/app/api/cron/[job]` | Job theo lịch | Kiểm tra `CRON_SECRET` |
| `src/server` | Truy cập dữ liệu, quyền sở hữu, DB transaction | Lọc dữ liệu theo chủ |
| `src/server/prices` | Provider gọi mạng và bộ chạy job | Retry và dự phòng nằm ở đây |
| `src/server/bingx` | Client và đồng bộ BingX | Chỉ các path đọc được cho phép |
| `src/lib/calc` | Giá vốn, định giá, lãi, quỹ, thu chi | Không I/O; có unit test |
| `src/lib/providers` | Ký và parse | Không gọi mạng; có unit test |
| `src/db` | Schema Drizzle | Migration ở `drizzle/` |
| `scripts` | Seed, backfill, tạo user, kiểm tra nguồn | Chạy local bằng `tsx` |

Server action trong `src/app/admin/*` là API ghi của app. Route handler chỉ dùng cho Auth.js, cron và export CSV.

## Module tính toán

| Module | Dùng để |
|---|---|
| `decimal.ts` | Số lượng dạng fixed-point (×1e8) và làm tròn |
| `holdings.ts` | Giá vốn bình quân, lãi đã chốt, thu nhập, dòng tiền |
| `valuation.ts` | Tra giá, giá trị theo loại, lợi nhuận simple Dietz |
| `savings.ts` | Lãi tạm tính, đáo hạn, tái tục, rút trước hạn |
| `gold.ts` | Lượng, chỉ, gram |
| `fees.ts` | Phí và thuế gợi ý |
| `fund/` | Lô FIFO, phí theo thời gian nắm giữ, quy tắc thuế 2 năm |
| `cashbook/` | Số dư, báo cáo, hạn mức, vay nợ, định kỳ, tài sản ròng |
| `bingx.ts` | Chuyển sự kiện sàn thành giao dịch, đối chiếu |

## Job theo lịch

`vercel.json` dùng giờ UTC. Việt Nam là UTC+7.

| Job | Cron UTC | Giờ VN | Việc làm |
|---|---|---|---|
| `fx` | `0 0 * * *` | 07:00 | USD/VND |
| `crypto` | `5 0 * * *` | 07:05 | Giá coin, sau đó đồng bộ BingX |
| `fund` | `30 2 * * *` | 09:30 | NAV quỹ |
| `stock` | không có | Chạy tay | Cổ phiếu và VN-Index: `npm run sync:dnse` trên máy cá nhân |
| `gold` | `0 9 * * *` | 16:00 | Bỏ qua cho tới khi có Finhay |
| `snapshot` | `0 10 * * *` | 17:00 | Ghi chép định kỳ, sau đó snapshot |

Với Vercel Hobby, mỗi cron chạy tối đa một lần/ngày và có thể bắt đầu bất kỳ lúc nào trong giờ đó, nên không bảo đảm `fx` chạy trước `crypto`. Mỗi request chạy tối đa 60 giây.

## Môi trường

| | Local | Test | Production |
|---|---|---|---|
| Database | `vaultfolio` trong Docker | tên phải kết thúc bằng `_test` | Neon |
| Dữ liệu | `npm run db:seed` (**xoá sạch mọi thứ**) | Test tự tạo | Thật; không bao giờ seed |
| Migration | `npm run db:migrate` | `npm run test:db:setup` | `db:migrate` với URL direct, trước khi deploy |
| Service worker | Tắt | — | Bật |

## Giới hạn đã biết

- Job lỗi không gửi cảnh báo; xem ở **Giá & dữ liệu**.
- Mỗi lần mở trang đọc toàn bộ sổ và lịch sử giá của người dùng. Ổn với một người; xem lại nếu dữ liệu tăng nhiều.
- Repo chưa có CI; lint, typecheck và test chạy tay.
- Giá coin lưu theo đồng nguyên nên coin rất rẻ bị mất độ chính xác.
