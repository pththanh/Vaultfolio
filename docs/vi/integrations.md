# Tích hợp

> [English](../en/integrations.md) · [Mục lục](../README.md) · Đối chiếu với code lần cuối: 2026-11-25

## Tóm tắt

| Dịch vụ | Dùng cho | Xác thực | Trạng thái |
|---|---|---|---|
| [DNSE OpenAPI](#dnse) | Cổ phiếu, VN-Index | Key + HMAC | Đang chạy |
| [CoinGecko Demo](#coingecko) | Giá crypto, tìm coin | Key | Đang chạy |
| [Binance](#binance) | Dự phòng crypto | Không cần | Đang chạy |
| [Fmarket](#fmarket) | NAV quỹ | Không cần | Đang chạy; API không chính thức |
| [Vietcombank](#vietcombank) | USD/VND | Không cần | Đang chạy; không có dự phòng |
| [BingX](#bingx) | Đồng bộ tài khoản crypto | Key chỉ đọc + HMAC | Đã làm; còn mục chưa xác minh |
| [Finhay](#finhay) | Vàng | Key | **Chưa cài đặt** |
| Neon / Vercel | Database, hosting, cron | Nền tảng | Xem [DEPLOY.md](../DEPLOY.md) |

Màn hình có ghi `vnstock-js` và `AllRatesToday` là dự phòng. Đó mới là dự định; **chưa có code nào gọi**.

## Quy tắc chung

- Chỉ gọi từ server, key lấy từ `process.env`.
- `fetchWithRetry` (`src/server/prices/http.ts`): timeout 15 s, thử lại 3 lần, backoff khi lỗi mạng, 429 và 5xx. Tuân theo `Retry-After`, tối đa 10 s.
- Provider trả về giá, lỗi theo từng mã và ghi chú. Bộ chạy job lo dự phòng, kiểm tra và lưu.
- BingX có client riêng vì URL đã ký không được lộ trong thông báo lỗi.

## DNSE

| | |
|---|---|
| Base URL | `https://openapi.dnse.com.vn` (sandbox không có REST giá) |
| Biến | `DNSE_API_KEY`, `DNSE_API_SECRET` |
| Endpoint | `GET /price/ohlc`, `GET /price/{symbol}/secdef`, `GET /accounts`, `GET /accounts/{no}/positions`, `/balances`, `/orders/history` |
| Code | `src/lib/providers/dnse-sign.ts`, `src/server/prices/providers.ts` |

- HMAC-SHA256, base64 rồi URL-encode, trên `(request-target): get <path>`, `date` và `nonce`. Path không gồm query. Đồng hồ server lệch không quá ±1 phút, mỗi lần thử lại đều ký lại.
- **Giá cổ phiếu tính bằng nghìn đồng: ×1000.** Điểm chỉ số lưu ×100.
- **Không gọi được từ Vercel** (timeout ở mọi region đã thử): dùng `npm run sync:dnse` trên máy cá nhân.
- Gọi tuần tự, cách nhau 200 ms. `403 OA-401` là hết hạn mức ngày, job dừng.
- Không có nến hôm nay nghĩa là ngày không giao dịch: job `skipped`.
- ⚠️ Cùng cặp key này đặt lệnh được. Không bao giờ gọi endpoint OTP, trading token hay đặt lệnh.

## CoinGecko

| | |
|---|---|
| Base URL | `https://api.coingecko.com/api/v3` |
| Biến | `COINGECKO_API_KEY`, gửi qua `x-cg-demo-api-key` |
| Endpoint | `/simple/price`, `/coins/{id}/market_chart`, `/search` |

- Giá trực tiếp bằng VND, một lượt gọi cho mọi coin. Coin phải có CoinGecko id ở **Cài đặt → Mã tài sản**.
- Backfill: mỗi coin một lượt gọi, tối đa 365 ngày, cách nhau 2,5 s.
- Gói Demo có 10.000 lượt/tháng tại thời điểm chọn và bắt buộc ghi nguồn.

## Binance

`GET https://data-api.binance.vision/api/v3/ticker/price`, chỉ cho coin mà CoinGecko không trả giá, không dùng khi backfill. Giá USDT nhân với tỷ giá Vietcombank mới nhất đã lưu, nên cần ít nhất một lần chạy `fx` thành công.

## Fmarket

| | |
|---|---|
| Endpoint | `POST https://api.fmarket.vn/res/product/get-nav-history` |
| Mã quỹ | Fmarket product id dạng số trong `provider_ref` |

- Mỗi lần chạy đọc lại 10 ngày để lấy NAV đăng trễ hoặc được sửa; backfill đọc toàn bộ lịch sử.
- Giá lưu theo **ngày NAV**, tính trên **100 CCQ**: NAV 14.557,13 → `1455713`.
- Khi lỗi thì gắn `stale` vào NAV cuối, không chép sang hôm nay; bản chép sẽ che NAV đăng trễ.
- API không chính thức, có thể đổi bất cứ lúc nào. Đã thử từ Node trên máy local; cần kiểm tra trên Vercel sau khi deploy.
- Lịch sử lệnh nhập bằng CSV. Vaultfolio không bao giờ đăng nhập Fmarket.

## Vietcombank

`GET https://portal.vietcombank.com.vn/UserControls/TVPortal.TyGia/pXML.aspx`. Đọc tỷ giá USD **chuyển khoản** từ XML và lưu là `USD/VND`. Nếu lỗi, job báo lỗi và tiếp tục dùng tỷ giá cuối.

## BingX

| | |
|---|---|
| Base URL | `https://open-api.bingx.com`; chỉ dùng `.pro` khi không kết nối được |
| Biến | `BINGX_API_KEY`, `BINGX_API_SECRET`, tuỳ chọn `BINGX_OWNER_EMAIL` |
| Code | `src/lib/providers/bingx/`, `src/lib/calc/bingx.ts`, `src/server/bingx/` |

Chỉ cho phép các path GET sau, có test kiểm tra:

- `/openApi/account/v1/allAccountBalance`
- `/openApi/spot/v1/account/balance`
- `/openApi/fund/v1/account/balance`
- `/openApi/api/v3/capital/deposit/hisrec`
- `/openApi/api/v3/capital/withdraw/history`
- `/openApi/spot/v1/trade/myTrades`

Cách hoạt động:

- Tạo key chỉ có quyền **Read**.
- HMAC-SHA256 dạng hex trên tham số đã sắp xếp. Gọi cách nhau 250 ms, timeout 10 s.
- Theo dõi: ví Spot, Funding và Futures USDT (`stdFutures`, `USDTMPerp`). Coin-M, Copy, Grid chỉ cảnh báo.
- Đồng bộ bắt đầu sau khi **Giao dịch → Nhập từ BingX** ghi số dư đầu kỳ, rồi chạy sau mỗi job crypto hằng ngày hoặc chạy tay.
- Chỉ quét cặp `X-USDT`. Lãi/lỗ Futures và cặp khác hiện là chênh lệch.
- Định dạng lệnh rút chưa xác minh bằng dữ liệu thật.

Thiết kế đầy đủ: [BINGX.md](../BINGX.md).

## Finhay

`FINHAY_API_KEY` là biến để dành. Chưa có key thì job vàng `skipped`. **Điền key lúc này sẽ làm job lỗi**, vì API chưa được xác minh và cài đặt. Hãy nhập giá vàng bằng tay, theo giá mua vào của tiệm.

## Định dạng file

| Import | Cột | Dòng trùng |
|---|---|---|
| Giao dịch | `date,type,asset_class,symbol,account,quantity,price,fee,tax,note` | Không nhận diện |
| Thu chi | `date,type,direction,amount,wallet,to_wallet,to_account,savings,category_parent,category,fee,note,exclude_from_report,event` | Bỏ qua sau khi xem trước |
| Lệnh Fmarket | `order_date,match_date,fund,type,units,nav,value,fee,tax,program` | Bỏ qua sau khi xem trước |

Tối đa 2 MB. Trong file giao dịch, vàng tính bằng chỉ, quỹ dùng CCQ và NAV/CCQ. File export chống công thức bảng tính bằng tiền tố `'`, import sẽ gỡ lại.

## Biến môi trường

| Biến | Cần cho |
|---|---|
| `DATABASE_URL` | App (production dùng URL pooled) |
| `DATABASE_URL_UNPOOLED` | Migration, tuỳ chọn |
| `AUTH_SECRET` | Phiên đăng nhập và khoá mã hoá 2FA |
| `CRON_SECRET` | Route cron; thiếu thì mọi request cron bị từ chối |
| `DNSE_*`, `COINGECKO_API_KEY`, `BINGX_*`, `FINHAY_API_KEY` | Các dịch vụ ở trên |
| `SEED_OWNER_EMAIL`, `SEED_OWNER_PASSWORD` | Chỉ để seed local |
| `TEST_DATABASE_URL` | Test database |

## Kiểm tra và thêm nguồn

```bash
npm run check:sources   # các nguồn giá
npm run check:bingx     # BingX, chỉ đọc
```

Để thêm một nguồn:

1. Xác minh response thật trong `scripts/check-sources.ts`: đơn vị, ngày, giới hạn.
2. Viết parser trong `src/lib/providers/`, test trước.
3. Cài đặt `PriceProvider` trong `src/server/prices/providers.ts`.
4. Nối vào `runner.ts` và thêm nhãn ở `src/server/sources.ts`.
5. Nếu là job mới, thêm cron vào `vercel.json`.
6. Cập nhật `.env.example`, [DEPLOY.md](../DEPLOY.md), nhật ký quyết định trong [CONTEXT.md](../CONTEXT.md) và trang này ở cả hai ngôn ngữ.
