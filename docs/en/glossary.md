# Glossary

> [Tiếng Việt](../vi/glossary.md) · [Docs index](../README.md) · Last checked against the code: 2026-11-25

The interface is Vietnamese, the code is English. This page links the two.

## Screens and cashbook

| Vietnamese | English | In code |
|---|---|---|
| Tổng quan | Overview | `/admin` |
| Danh mục | Portfolio | `portfolio` |
| Giao dịch | Transaction | `transactions` |
| Sổ thu chi / Thu chi | Cashbook | `cashbook` |
| Ghi chép | Cash entry | `cash_entries` |
| Ghi chép nhanh | Quick entry | `quick-entry` |
| Ví | Wallet | `wallets` |
| Hạng mục | Category | `categories` |
| Hạn mức | Budget | `budgets` |
| Chuyển khoản | Transfer | `transfer` |
| Điều chỉnh số dư | Balance adjustment | `adjustment` |
| Vay nợ | Debt | `debts` |
| Cho vay / Thu nợ | Lend / Collect | `lend` / `collect` |
| Đi vay / Trả nợ | Borrow / Repay | `borrow` / `repay` |
| Đối tượng | Counterparty | `counterparties` |
| Định kỳ | Recurring | `recurring_rules` |
| Sự kiện, chuyến đi | Event | `events` |

## Investments

| Vietnamese | English | In code |
|---|---|---|
| Cổ phiếu | Stock | `stock` |
| Quỹ mở | Open-ended fund | `fund` |
| CCQ (chứng chỉ quỹ) | Fund unit | `ccq` |
| NAV | Net asset value per unit | `nav` |
| Lô mua | Purchase lot | `FundLot` |
| Ngày khớp | Match date | `matchDate` |
| Thực nhận nếu bán hôm nay | Net proceeds if sold today | `net` |
| Vàng | Gold | `gold` |
| Lượng, chỉ | 1 lượng = 10 chỉ = 37.5 g | `luong`, `chi` |
| Sổ tiết kiệm | Term deposit | `savings_deposits` |
| Đáo hạn | Maturity | `maturity` |
| Tái tục | Rollover | `rollover` |
| Tất toán | Close | `closedDate` |
| Lãi không kỳ hạn | Demand rate | `demandRateBps` |
| Giá vốn | Cost basis | `costBasis` |
| Bình quân gia quyền | Weighted average | `averageCost` |
| Lãi/lỗ đã chốt | Realized profit/loss | `realizedPnl` |
| Lãi/lỗ chưa chốt | Unrealized profit/loss | `unrealized` |
| Cổ tức tiền mặt | Cash dividend | `dividend_cash` |
| Cổ tức cổ phiếu | Stock dividend | `dividend_stock` |
| Cổ phiếu thưởng | Bonus shares | `bonus_share` |
| Tài sản ròng | Net worth | `fullNetWorthAt` |
| Phải thu / Nợ | Receivable / Liability | `receivable` / `liability` |

## Prices and sync

| Term | Meaning |
|---|---|
| Stale | An old price used because the source gave no new one |
| Needs review | A price held back until approved |
| Trần / sàn | Daily ceiling / floor price |
| Carry-forward | Use the latest earlier price |
| Backfill | Load price history |
| Snapshot | Saved daily valuation by class |
| Simple Dietz | Return adjusted for money added or removed |
| FIFO | Oldest lot sold first |
| bps | Basis point: 0.01% |
| Dust (bụi) | Difference below 10,000 ₫, ignored by BingX reconciliation |
| Số dư đầu kỳ | Opening balance |
| Đối chiếu | Reconciliation |
| Bù thiếu | Covering buy that keeps the ledger from going negative |
