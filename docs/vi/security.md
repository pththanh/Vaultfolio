# Bảo mật

> [English](../en/security.md) · [Mục lục](../README.md) · Đối chiếu với code lần cuối: 2026-11-25

## Bảo vệ những gì

| Tài sản | Trường hợp xấu nhất | Bảo vệ chính |
|---|---|---|
| Dữ liệu tài chính | Bị lộ | Đăng nhập, 2FA, kiểm tra sở hữu, không cache offline |
| Key DNSE | Có thể bị dùng để **đặt lệnh** | Chỉ ở server; chỉ gọi endpoint dữ liệu giá |
| Key BingX | Lộ số dư | Quyền Read, danh sách path GET, một chủ |
| `AUTH_SECRET` | Giả phiên đăng nhập, đọc được secret 2FA | Chỉ ở server, khác nhau mỗi môi trường |
| `CRON_SECRET` | Người khác chạy được job | Chỉ ở server, so sánh thời gian cố định |

## Đăng nhập

- Mật khẩu: bcrypt cost 12, ít nhất 10 ký tự. Email không tồn tại vẫn so với hash giả để thời gian phản hồi không lộ tài khoản.
- TOTP: cho lệch một bước thời gian; mỗi mã dùng một lần. Secret mã hoá AES-256-GCM bằng khoá dẫn xuất từ `AUTH_SECRET`.
- Khoá 15 phút sau 5 lần sai với một email hoặc 20 lần với một IP. Chưa nhập mã 2FA không tính là sai.
- Phiên: JWT 7 ngày. Đổi mật khẩu hoặc 2FA kết thúc mọi phiên.
- Sau đăng nhập chỉ chuyển hướng tới đường dẫn trong `/admin`.

## Phân quyền

- `requireUser()` chạy ở mọi trang, action và export. `src/proxy.ts` chỉ để tiện.
- Truy vấn dữ liệu người dùng luôn kèm chủ sở hữu; id từ form được kiểm tra qua các hàm `getOwned…`.
- **Lỗ hổng đã chấp nhận:** `instruments`, `prices`, `job_runs` dùng chung, ai đăng nhập cũng sửa giá và chạy job được. Phải xử lý trước khi thêm người dùng.
- BingX chỉ dành cho `BINGX_OWNER_EMAIL`, hoặc người dùng duy nhất nếu để trống. Nhật ký chung chỉ ghi số lượng, không ghi số dư.

## Web

- `X-Frame-Options: DENY`, CSP (`frame-ancestors`, `base-uri`, `form-action`, `object-src`), `nosniff`, HSTS, Referrer-Policy, Permissions-Policy. CSP **không** giới hạn script ở các trang thường.
- CSV export chống formula injection. Import tối đa 2 MB, body server action tối đa 2,1 MB.
- Service worker chỉ cache `/_next/static`, `/icons` và trang offline.

## Quy tắc khi sửa code

1. Không đặt secret trong biến `NEXT_PUBLIC_`. Chỉ commit `.env.example`.
2. Không bao giờ gọi endpoint OTP, trading token hay đặt lệnh của DNSE.
3. Không thêm path ghi hoặc path khác GET vào danh sách BingX.
4. Không ghi log URL đã ký, key hay số dư.
5. Không đưa dữ liệu thật vào repo: `data/private/` và `docs/samples/` đã được ignore.
6. Không dán key vào chat, kể cả công cụ AI.

## Nếu lộ secret

| Secret | Xử lý |
|---|---|
| DNSE | Thu hồi và tạo lại trên DNSE webtrading; kiểm tra lịch sử lệnh |
| BingX | Xoá key trên BingX, tạo key chỉ Read |
| `AUTH_SECRET` | Thay theo [sổ tay vận hành](runbook.md#thay-auth_secret) vì ảnh hưởng 2FA |
| `CRON_SECRET` | Thay và deploy lại |
| URL database | Đổi mật khẩu role trên Neon, cập nhật Vercel, deploy lại |
| Mật khẩu | Đổi trong **Cài đặt**; mọi phiên kết thúc |

Dữ liệu tài chính là dữ liệu cá nhân nhạy cảm. CONTEXT.md lưu ý Luật BVDLCN 91/2025/QH15 trước khi làm multi-user.
