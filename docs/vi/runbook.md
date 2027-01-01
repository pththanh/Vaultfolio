# Sổ tay vận hành

> [English](../en/runbook.md) · [Mục lục](../README.md) · Đối chiếu với code lần cuối: 2026-11-25

Vận hành hằng ngày và xử lý sự cố. Deploy lần đầu xem [DEPLOY.md](../DEPLOY.md).

## Kiểm tra định kỳ

| Khi nào | Kiểm tra |
|---|---|
| Hằng ngày hoặc hằng tuần | **Giá & dữ liệu**: job lỗi, giá chờ duyệt, chênh lệch BingX |
| Hằng tuần | Đã nhập giá vàng; đã xác nhận ghi chép định kỳ |
| Hằng tháng | Export CSV giao dịch, thu chi, báo cáo; kiểm tra lịch sử khôi phục của Neon |
| Sau mỗi lần deploy | Đăng nhập, chạy một job, mở Tổng quan và Báo cáo |

## Trạng thái job

| Trạng thái | Ý nghĩa | Việc cần làm |
|---|---|---|
| `success` | Xong | Không |
| `retry` | Chạy được, có ghi chú như đã thử lại | Không, trừ khi lặp lại nhiều |
| `skipped` | Không có gì để làm, hoặc nguồn chưa thiết lập | Thường là không |
| `warning` | Lỗi một phần, có giá chờ duyệt hoặc dùng dự phòng | Đọc chi tiết |
| `error` | Không ghi được gì hữu ích | Xem bên dưới |
| `running` quá lâu | Có thể tiến trình bị dừng hoặc quá thời gian | Chạy lại |

## Lỗi thường gặp

| Hiện tượng | Nguyên nhân có thể | Cách xử lý |
|---|---|---|
| Cron trả 401 | Thiếu hoặc sai `CRON_SECRET` | Đặt trong Vercel, deploy lại |
| DNSE báo lỗi chữ ký hoặc ngày | Sai key, hoặc đồng hồ lệch hơn 1 phút | Kiểm tra key; đồng bộ giờ |
| DNSE `403 OA-401` | Hết hạn mức ngày | Chờ sang ngày; giá mang cờ `stale` |
| Job cổ phiếu bỏ qua vào ngày thường | Ngày nghỉ, hoặc DNSE chưa có nến | Chạy lại sau |
| `thiếu CoinGecko id` | Coin chưa gắn id | Đặt ở **Cài đặt → Mã tài sản** |
| Binance: chưa có tỷ giá | `fx` chưa từng chạy được | Chạy `fx`, rồi `crypto` |
| Quỹ không có NAV trong 10 ngày | Sai product id, hoặc Fmarket đổi API | `npm run check:sources`; nhập NAV tay |
| Job vàng lỗi | Có `FINHAY_API_KEY` nhưng chưa cài đặt | Bỏ biến, nhập giá tay |
| Giá không được áp dụng | Đang `needs_review` | So với thị trường, duyệt hoặc ghi đè |
| "Bán vượt quá số lượng" | Thiếu, sai ngày hoặc trùng giao dịch | Sửa các dòng trước đó của mã |
| Trùng sau khi import CSV | Import chung không nhận diện trùng | Xoá các bản trùng |
| BingX lệch | Lãi/lỗ Futures, P2P, cặp khác USDT | Tìm nguyên nhân, rồi **Tạo giao dịch điều chỉnh** |
| Biểu đồ lịch sử sai sau khi sửa sổ | Snapshot cũ | **Báo cáo → Tính lại snapshot** |

## Cập nhật cổ phiếu

DNSE không trả lời máy chủ Vercel, nên chạy từ máy cá nhân sau 15:00 (cần `.env.neon` và key DNSE trong `.env.local`):

```bash
npm run sync:dnse -- --dry-run   # xem giá còn thiếu, không ghi
npm run sync:dnse                # đồng bộ lệnh, bù phiên thiếu trong 30 ngày cho mã bạn giữ + VN-Index, tính lại snapshot
```

## Chạy job bằng tay

Bấm **Chạy lại ngay**, hoặc:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/fx
```

Job: `fx`, `crypto`, `fund`, `gold`, `snapshot`.

## Backfill

```bash
npm run prices:backfill                  # 365 ngày: fx (chỉ hôm nay), stock, fund, crypto
npm run prices:backfill -- 90 stock      # 90 ngày cổ phiếu
npm run prices:backfill -- 500 snapshot  # tính lại snapshot
```

Lệnh ghi vào database trong `DATABASE_URL`, nên hãy kiểm tra đang trỏ vào đâu. Chỉ chạy trên production khi chủ ý.

## Bị khoá hoặc mất thiết bị 2FA

Sai quá nhiều lần thì chờ 15 phút. Để đặt lại:

```bash
NEW_PASSWORD='…' npm run user:create -- you@example.com --reset-password
```

Dùng biến database production thì lệnh đặt lại user production. Lệnh **tắt 2FA** và đăng xuất mọi phiên. Sau đó hãy bật lại 2FA.

## Thay AUTH_SECRET

Secret 2FA được mã hoá bằng khoá dẫn xuất từ `AUTH_SECRET`. Thay xong thì không giải mã được nữa và người dùng 2FA không đăng nhập được. Vì vậy:

1. Tắt 2FA trong **Cài đặt** (hoặc dùng lệnh đặt lại ở trên sau khi thay).
2. Thay `AUTH_SECRET` trong Vercel và deploy lại. Mọi người bị đăng xuất.
3. Đăng nhập và thiết lập lại 2FA.

## Khôi phục dữ liệu

1. Dùng point-in-time restore của Neon ra một **branch mới** trước; thời gian khôi phục được tuỳ gói.
2. Kiểm tra bằng cách cho app local trỏ vào branch đó.
3. Đổi `DATABASE_URL` và `DATABASE_URL_UNPOOLED` trong Vercel, rồi deploy lại.

CSV chỉ là backup một phần: không chứa mọi cài đặt và liên kết.

⚠️ Không bao giờ chạy `npm run db:seed` trên production: lệnh xoá sạch mọi bảng.

## Trước khi merge

```bash
npm run lint && npm run typecheck && npm test
npm run test:db   # khi sửa database hoặc code server
```
