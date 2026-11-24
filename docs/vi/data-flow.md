# Luồng dữ liệu

> [English](../en/data-flow.md) · [Mục lục](../README.md) · Đối chiếu với code lần cuối: 2026-11-25

Dữ liệu vào Vaultfolio bằng cách nào, được xử lý ra sao, và mỗi con số trên màn hình lấy từ đâu.

## Bức tranh chung

```mermaid
flowchart LR
  subgraph input["Đầu vào"]
    form["Form"]
    csv["File CSV"]
    bx["Đồng bộ BingX"]
    src["Nguồn giá"]
  end
  form --> ledger
  csv --> ledger
  bx --> ledger
  form --> entries["cash_entries"]
  csv --> entries
  form --> sav["savings_deposits"]
  src --> review["Kiểm tra"] --> prices[("prices, fx_rates")]
  form -->|"giá nhập tay"| prices
  ledger["transactions"] --> calc["src/lib/calc"]
  entries --> calc
  sav --> calc
  prices -->|"chỉ giá đã duyệt"| calc
  calc --> screens["Màn hình và CSV"]
  calc --> snap[("portfolio_snapshots")]
  snap --> reports["Biểu đồ lịch sử"]
```

Dữ kiện thì lưu, kết quả thì tính. Ngoại lệ là `portfolio_snapshots`: bản ghi định giá như đã biết vào ngày đó.

## 1. Đăng nhập

```mermaid
sequenceDiagram
  participant U as Trình duyệt
  participant A as Auth.js
  participant D as Database
  U->>A: email và mật khẩu
  A->>D: đếm số lần sai gần đây
  alt 5 lần với email hoặc 20 lần với IP
    A-->>U: bị khoá
  else được phép
    A->>D: đọc user, so bcrypt hash
    opt đã bật 2FA
      A-->>U: hỏi mã
      U->>A: mật khẩu và mã
      A->>D: từ chối mã đã dùng, lưu mã mới
    end
    A-->>U: cookie JWT gồm user id và session version
  end
```

Ở mỗi request, `requireUser()` đọc lại user và so session version. Đổi mật khẩu, bật hoặc tắt 2FA sẽ tăng version và kết thúc mọi phiên. `src/proxy.ts` chỉ redirect sớm, không phải lớp kiểm tra bảo mật.

## 2. Lưu giao dịch đầu tư

```mermaid
sequenceDiagram
  participant F as Form
  participant A as saveTransaction
  participant D as Database
  F->>A: dữ liệu form
  A->>A: requireUser, Zod, đổi đơn vị
  A->>D: BEGIN
  A->>D: kiểm tra chủ tài khoản, tìm hoặc tạo mã
  A->>A: gợi ý phí và thuế nếu để trống
  A->>D: insert hoặc update
  A->>D: tính lại sổ (assertConsistent)
  alt bán vượt số đang giữ
    A->>D: ROLLBACK
    A-->>F: lỗi
  else hợp lệ
    A->>D: COMMIT
    A-->>F: thành công, làm mới các trang admin
  end
```

Sổ được tính lại ở mọi ngày, nên sửa hoặc xoá giao dịch quá khứ làm hỏng lệnh bán về sau cũng bị từ chối.

Import CSV làm tương tự: nhập tất cả hoặc không nhập gì. Import giao dịch chung **không nhận diện dòng trùng**. Import Fmarket và thu chi có xem trước và bỏ qua dòng trùng.

## 3. Giá hằng ngày

```mermaid
flowchart TB
  t["Cron, hoặc Chạy lại ngay"] --> run["job_runs: running"]
  run --> fetch["Provider, có retry"]
  fetch -->|"lỗi"| fb{"Dự phòng?"}
  fb -->|"crypto"| bin["Binance USDT × USD/VND"]
  fb -->|"cổ phiếu, hoặc Binance lỗi"| carry["Chép giá cuối sang hôm nay, stale"]
  fb -->|"quỹ"| mark["Gắn stale vào NAV cuối"]
  fetch -->|"có giá"| man{"Ngày đó có giá nhập tay?"}
  bin --> man
  man -->|"có"| keep["Giữ nguyên"]
  man -->|"không"| same{"Không đổi so với lần đọc trước?"}
  same -->|"đúng"| approve["Giữ trạng thái duyệt"]
  same -->|"không"| check{"Giá bằng 0, ngoài trần/sàn<br/>hoặc lệch quá nhiều?"}
  check -->|"có"| held["Lưu với needs_review"]
  check -->|"không"| ok["Lưu và áp dụng"]
  carry --> done["job_runs: kết quả"]
  mark --> done
  keep --> done
  approve --> done
  held --> done
  ok --> done
```

- Ngưỡng lệch: **±15%**, quỹ **±10%**. Cổ phiếu còn được so với trần/sàn trong ngày.
- Giá `needs_review` không dùng để định giá cho tới khi duyệt. Trong lúc đó dùng giá đã duyệt trước đó.
- Ngày không có giá dùng giá gần nhất trước đó. Tài sản chưa từng có giá được định giá **theo giá vốn**.
- Backfill bỏ qua bước duyệt nhưng vẫn giữ giá nhập tay.
- `fx` ghi thẳng vào `fx_rates`; nếu lỗi thì tiếp tục dùng tỷ giá cuối.

## 4. Job snapshot

1. Ghi các **ghi chép định kỳ tự động** đến hạn. Ràng buộc duy nhất (rule, ngày) giúp chạy lại không bị trùng. Rule có ví hoặc hạng mục không dùng được thì giữ nguyên kỳ và chờ người dùng.
2. Với từng user, tính giá trị và giá vốn theo loại đầu tư, cùng tiền, phải thu và nợ (lưu số âm).
3. Ghi tám dòng mỗi user mỗi ngày: `stock`, `savings`, `fund`, `gold`, `crypto`, `cash`, `receivable`, `liability`.

**Tính lại snapshot** tính lại lịch sử từ sổ và giá hiện có, nên snapshot cũ có thể thay đổi.

## 5. Sổ thu chi

| Loại ghi chép | Ví | Tính vào thu/chi |
|---|---|---|
| `expense` / `income` | − / + | Có |
| `transfer` | Chuyển giữa ví, tài khoản đầu tư hoặc sổ tiết kiệm | Không |
| `adjustment` | ± | Mặc định không |
| `lend` / `collect` | − / + | Không |
| `borrow` / `repay` | + / − | Không |

- Tiền chuyển sang công ty chứng khoán hoặc sàn là **một** dòng `cash_entries`, không sinh giao dịch.
- Mở hoặc tất toán sổ tiết kiệm có thể tạo chuyển khoản liên kết trong cùng DB transaction.
- Phí chuyển khoản thành một dòng chi con "Phí ngân hàng".
- Chỉ nhắc hạn mức khi chính lần lưu vừa rồi làm vượt ngưỡng.

## 6. BingX

```mermaid
sequenceDiagram
  participant J as Job crypto hoặc Đồng bộ ngay
  participant B as BingX
  participant P as planSync
  participant D as Database
  J->>B: số dư, rồi nạp, rút, khớp lệnh
  J->>D: BEGIN, khoá user
  J->>D: bỏ sự kiện đã ghi (external_id)
  J->>P: sự kiện mới
  P-->>J: các dòng buy và sell
  J->>D: insert, tính lại sổ
  J->>J: so sổ với số dư
  J->>D: lưu con trỏ, chênh lệch, cảnh báo, COMMIT
```

Số dư chỉ để **đối chiếu**, không ghi đè. Chênh lệch được hiện ra và chỉ ghi sổ khi chủ sở hữu xác nhận. Một ngoại lệ: coin ra nhiều hơn số trong sổ thì tự thêm một lệnh mua bù thiếu để sổ không âm. Chi tiết: [BINGX.md](../BINGX.md).

## Mỗi con số lấy từ đâu

| Trên màn hình | Nguồn |
|---|---|
| Số lượng, giá vốn bình quân, lãi/lỗ | `transactions`, tính lại từ đầu |
| Số dư ví | Số dư đầu + `cash_entries` |
| Tiền trong tài khoản đầu tư | `cash_opening` + giao dịch + chuyển khoản ví, từ `cash_from` |
| Giá trị sổ tiết kiệm | Gốc + lãi tạm tính đến ngày xem |
| Tài sản ròng | Đầu tư + tiền + phải thu − nợ |
| % lợi nhuận đầu tư | Simple Dietz: lãi ÷ (đầu kỳ + dòng tiền ròng ÷ 2); không tính ví |
| Phân rã tài sản ròng | Lãi/lỗ đầu tư + (thu − chi) + khác |
| Tổng quan | Tính trực tiếp |
| Biểu đồ lịch sử ở Báo cáo | `portfolio_snapshots` |
| Bảng tháng và thu nhập ở Báo cáo | Tính trực tiếp |
