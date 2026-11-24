# Tổng quan dự án

> [English](../en/project-overview.md) · [Mục lục](../README.md) · Đối chiếu với code lần cuối: 2026-11-25

**Vaultfolio** (vault + portfolio) là website riêng tư để theo dõi tài sản của một cá nhân tại Việt Nam: đầu tư, tiền, thẻ và nợ, tất cả quy về VND.

## Mục tiêu

- Một con số tài sản ròng cho mọi tài sản và khoản nợ.
- Giá vốn, lãi/lỗ và thu nhập đúng, tính từ sổ giao dịch.
- Ghi thu chi hằng ngày thật nhanh, chủ yếu trên điện thoại.
- Giá cập nhật theo lịch, nguồn lỗi thì nhập tay.

## Không làm

- **Không có giá realtime.** Mỗi nguồn đọc khoảng một lần mỗi ngày.
- **Không đặt lệnh.** Chỉ đọc từ sàn và công ty chứng khoán; không lệnh, không OTP, không trading token.
- **Không đồng bộ ngân hàng, không quét hoá đơn**, để hạn chế lộ dữ liệu cá nhân.
- **Chưa có ví ngoại tệ**; ví chỉ dùng VND.

## Ai dùng

Chủ sở hữu. Mọi thứ nằm sau đăng nhập. Dữ liệu đã tách theo người dùng, nhưng mã tài sản, giá và nhật ký job là dữ liệu dùng chung, người nào đăng nhập cũng sửa được. Cần có vai trò admin trước khi mở cho nhiều người.

## Theo dõi những gì

| Mảng | Ví dụ | Nguồn giá |
|---|---|---|
| Cổ phiếu Việt Nam | HOSE, HNX, UPCoM | DNSE |
| Quỹ mở | VMEEF, VCBF-AIF | NAV từ Fmarket |
| Crypto | BTC, ETH, USDT | CoinGecko |
| Vàng | Miếng SJC, nhẫn 9999, theo tiệm | Hiện nhập tay |
| Tiết kiệm | Sổ có kỳ hạn | Tự tính |
| Tiền | Tiền mặt, ngân hàng, ví điện tử, thẻ tín dụng | Tính từ ghi chép |
| Vay nợ | Cho vay và đi vay | Tính từ ghi chép |

## Màn hình

| Menu | Đường dẫn | Dùng để |
|---|---|---|
| Tổng quan | `/admin` | Tài sản ròng, thay đổi, phân bổ, lịch sử, so với VN-Index |
| Thu chi | `/admin/cashbook` | Ghi chép, ví, hạn mức, báo cáo, vay nợ, định kỳ, sự kiện |
| Danh mục | `/admin/portfolio` | Tài sản nắm giữ và lãi/lỗ theo loại; lô quỹ và tiền thực nhận |
| Giao dịch | `/admin/transactions` | Sổ đầu tư, CSV, nhập từ Fmarket và BingX |
| Tiết kiệm | `/admin/savings` | Sổ, ngày đáo hạn, lãi |
| Báo cáo | `/admin/reports` | Lịch sử snapshot, hiệu quả theo tháng, thu nhập, CSV |
| Giá & dữ liệu | `/admin/prices` | Duyệt giá, ghi đè, nhật ký job, thẻ BingX |
| Cài đặt | `/admin/settings` | Tài khoản, mã tài sản, phí, hạng mục, mật khẩu, 2FA |

Nút Ghi chép nhanh (phím tắt `N`) có ở mọi trang admin. App cài được dạng PWA và mở thẳng vào Thu chi.

## Trạng thái

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| P0–P3 | Nguồn giá, MVP nhập tay, giá tự động, lịch sử và báo cáo | Xong; vàng vẫn nhập tay vì chưa có key Finhay |
| P5a–P5d | Sổ thu chi, hạn mức, vay nợ, định kỳ, PWA | Xong, trừ nhập MISA (cần file mẫu) |
| P6 | Quỹ mở (bước 16–18) | Xong; mua định kỳ quỹ (bước 19) chưa làm |
| P7a | Đồng bộ BingX chỉ đọc | Đã làm 2026-11-24; còn vài mục chưa xác minh |
| P4 | Cảnh báo, đồng bộ tài khoản DNSE, multi-user, tái cân bằng, Telegram | Chưa làm |

## Nguyên tắc

1. Số lượng nắm giữ và số dư **luôn được tính, không lưu cứng**.
2. Tiền là **số nguyên VND** (`bigint`). Sổ không dùng float cho tiền.
3. Tính toán là **hàm thuần**, viết test trước.
4. Mỗi giá lưu **nguồn, thời điểm lấy** và cờ `stale` / `needs_review`.
5. Job **không bao giờ ghi đè** giá nhập tay.
6. Secret chỉ nằm **phía server**.

## Đọc tiếp

[Tổng quan hệ thống](system-overview.md) → [Luồng dữ liệu](data-flow.md) → [Tích hợp](integrations.md). Các quyết định và lý do nằm ở [CONTEXT.md](../CONTEXT.md), nguồn sự thật của dự án.
