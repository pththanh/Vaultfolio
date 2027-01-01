# Mô hình dữ liệu

> [English](../en/data-model.md) · [Mục lục](../README.md) · Đối chiếu với code lần cuối: 2027-01-01

Schema nằm ở `src/db/schema.ts`; trang này giải thích. Có 23 bảng.

## Đầu tư

```mermaid
erDiagram
  users ||--o{ accounts : "sở hữu"
  users ||--o| user_settings : "có"
  users ||--o{ portfolio_snapshots : "có"
  accounts ||--o{ transactions : "chứa"
  accounts ||--o{ savings_deposits : "chứa"
  accounts ||--o{ sync_state : "đồng bộ qua"
  instruments ||--o{ transactions : "được giao dịch"
  instruments ||--o{ prices : "có"
  instruments ||--o{ fund_fee_schedules : "có"
```

## Sổ thu chi

```mermaid
erDiagram
  users ||--o{ wallets : "sở hữu"
  users ||--o{ categories : "sở hữu"
  users ||--o{ budgets : "đặt"
  users ||--o{ events : "sở hữu"
  users ||--o{ counterparties : "sở hữu"
  users ||--o{ recurring_rules : "sở hữu"
  counterparties ||--o{ debts : "có"
  categories ||--o{ categories : "cha của"
  categories ||--o{ budgets : "giới hạn"
  wallets ||--o{ cash_entries : "nguồn hoặc đích"
  accounts ||--o{ cash_entries : "chuyển đến hoặc đi"
  savings_deposits ||--o{ cash_entries : "nguồn tiền"
  categories ||--o{ cash_entries : "phân loại"
  debts ||--o{ cash_entries : "thu hoặc trả"
  events ||--o{ cash_entries : "gom nhóm"
  recurring_rules ||--o{ cash_entries : "sinh ra"
```

## Các bảng

| Bảng | Chứa | Quy tắc chính |
|---|---|---|
| `users` | Đăng nhập, 2FA, session version | Email duy nhất |
| `login_attempts` | Lần đăng nhập đúng và sai | Dùng để khoá |
| `user_settings` | Phí, thuế, ví mặc định | Mỗi user một dòng |
| `accounts` | Công ty chứng khoán, sàn, ngân hàng, nơi cất giữ | `cash_opening` và `cash_from` cùng có hoặc cùng trống |
| `instruments` | Cổ phiếu, coin, loại vàng, quỹ, chỉ số | **Dùng chung**; duy nhất (loại, mã) |
| `fund_fee_schedules` | Bậc phí quỹ theo thời gian nắm giữ | Có ngày hiệu lực |
| `transactions` | Sổ đầu tư | Duy nhất (tài khoản, external id) |
| `sync_state` | Con trỏ và kết quả đồng bộ sàn | Khoá: tài khoản, provider, stream |
| `savings_deposits` | Sổ tiết kiệm | Lãi suất theo bps |
| `prices` | Giá hằng ngày của mã | **Dùng chung**; một giá mỗi mã mỗi ngày |
| `fx_rates` | Tỷ giá | **Dùng chung**; một dòng mỗi ngày mỗi cặp |
| `portfolio_snapshots` | Giá trị và giá vốn theo loại mỗi ngày | Một dòng mỗi ngày, user, loại |
| `job_runs` | Nhật ký job | **Dùng chung**; không ghi số tiền cá nhân |
| `wallets` | Tiền mặt, ngân hàng, ví điện tử, thẻ | Không lưu số dư |
| `categories` | Hạng mục thu chi | Hai cấp; hạng mục hệ thống được bảo vệ |
| `cash_entries` | Dòng tiền | Số tiền luôn dương; CHECK theo loại |
| `budgets` | Hạn mức theo đoạn tháng | Hạng mục trống = tổng chi |
| `counterparties` | Đối tượng vay nợ | Tên duy nhất mỗi user |
| `debts` | Khoản cho vay hoặc đi vay | `principal` là số gốc |
| `events` | Chuyến đi, sự kiện | Tên duy nhất mỗi user |
| `recurring_rules` | Ghi chép định kỳ | Mỗi rule mỗi ngày một ghi chép |
| `entry_templates` | Mẫu ghi chép | Tên duy nhất mỗi user; chỉ điền form |
| `journal_entries` | Nhật ký cảm xúc | Một dòng mỗi ngày; không liên kết bảng tiền nào; không ghi nội dung vào log |

## Đơn vị

| Giá trị | Cách lưu | Ví dụ |
|---|---|---|
| Tiền | `bigint` VND | 1.234.567 ₫ → `1234567` |
| Số lượng | `numeric(30,8)`; trong code là `bigint` ×1e8 | 0,5 BTC → `0.50000000` |
| Lãi suất, phí | Basis point | 4,6% → `460` |
| Giá cổ phiếu | VND mỗi cổ phiếu | DNSE `21.25` → `21250` |
| VN-Index | Điểm ×100 | 1.675,50 → `167550` |
| Vàng | Số lượng theo **chỉ**, giá mỗi chỉ | 1 lượng → `10` |
| Quỹ | Số lượng theo **trăm CCQ**, giá mỗi 100 CCQ | 123,45 CCQ → `1.2345` |
| Ngày | Ngày theo giờ Việt Nam | `2026-11-24` |
| Tháng hạn mức | Chuỗi `yyyy-mm` | `2026-11` |

## Quy tắc dễ bỏ sót

- Giao dịch `deposit` và `withdraw` đổi **tiền**, không đổi số lượng coin. Coin vào là `buy`, coin ra là `sell`.
- `transactions` và `savings_deposits` không có `user_id`; quyền sở hữu đi qua `accounts`.
- Giá vốn bình quân tính theo mã, **gộp mọi tài khoản**. Lô quỹ (FIFO) chỉ dùng để tính phí và thuế.
- App từ chối xoá tài khoản còn giao dịch, sổ hoặc chuyển khoản (riêng khoá ngoại thì sẽ xoá theo). Mã đang dùng thì không xoá được.
- `recurring_rules.template` là JSON nên tiền trong đó là chuỗi số.

## Đổi schema

1. Sửa `src/db/schema.ts`.
2. `npm run db:generate` và đọc SQL.
3. `npm run db:migrate` ở local, rồi `npm run test:db:setup` và `npm run test:db`.
4. Ở production, migrate **trước** khi deploy code cần thay đổi đó.
