# Project overview

> [Tiếng Việt](../vi/project-overview.md) · [Docs index](../README.md) · Last checked against the code: 2026-11-25

**Vaultfolio** (vault + portfolio) is a private website for tracking one person's wealth in Vietnam: investments, cash, cards and debts, all valued in VND.

## Goals

- One net worth figure across every asset and liability.
- Correct cost basis, profit and income, computed from a transaction ledger.
- Fast daily income and expense entry, mainly on a phone.
- Prices that update on a schedule, with manual entry when a source fails.

## Not goals

- **No realtime prices.** Each source is read about once a day.
- **No trading.** Exchange and broker access is read-only; no orders, OTP or trading tokens.
- **No bank sync and no receipt scanning**, to limit exposure of personal data.
- **No foreign-currency wallets** yet; wallets are VND only.

## Who uses it

The owner. Everything is behind login. Data is already scoped per user, but instruments, prices and the job log are shared and any signed-in user can change them. An admin role is needed before opening it to more people.

## What it tracks

| Area | Examples | Price source |
|---|---|---|
| Vietnamese stocks | HOSE, HNX, UPCoM | DNSE |
| Open-ended funds | VMEEF, VCBF-AIF | Fmarket NAV |
| Crypto | BTC, ETH, USDT | CoinGecko |
| Gold | SJC bars, 9999 rings, per shop | Manual entry today |
| Savings | Term deposits | Computed |
| Cash | Cash, bank, e-wallet, credit card | Computed from entries |
| Debts | Lent and borrowed money | Computed from entries |

## Screens

| Menu | Route | Purpose |
|---|---|---|
| Tổng quan | `/admin` | Net worth, changes, allocation, history, VN-Index comparison |
| Thu chi | `/admin/cashbook` | Entries, wallets, budgets, reports, debts, recurring rules, events |
| Danh mục | `/admin/portfolio` | Holdings and profit by class; fund lots and net proceeds |
| Giao dịch | `/admin/transactions` | Investment ledger, CSV, Fmarket and BingX import |
| Tiết kiệm | `/admin/savings` | Deposits, maturity, interest |
| Báo cáo | `/admin/reports` | Snapshot history, monthly performance, income, CSV |
| Giá & dữ liệu | `/admin/prices` | Price review, overrides, job log, BingX card |
| Cài đặt | `/admin/settings` | Accounts, instruments, fees, categories, password, 2FA |

The quick-entry button (shortcut `N`) is on every admin page. The app can be installed as a PWA and opens on the cashbook.

## Status

| Phase | Content | Status |
|---|---|---|
| P0–P3 | Sources, manual MVP, automatic prices, history and reports | Done; gold still manual, no Finhay key |
| P5a–P5d | Cashbook, budgets, debts, recurring, PWA | Done, except MISA import (needs a sample file) |
| P6 | Open-ended funds (steps 16–18) | Done; recurring fund purchases (step 19) not built |
| P7a | BingX read-only sync | Built 2026-11-24; some items still unverified |
| P4 | Alerts, DNSE account sync, multi-user, rebalancing, Telegram | Not started |

## Principles

1. Holdings and balances are **computed, never stored**.
2. Money is **integer VND** (`bigint`). Floats are never used for money in the ledger.
3. Calculations are **pure functions** with tests written first.
4. Every price records its **source, fetch time** and `stale` / `needs_review` flags.
5. A manual price is **never overwritten** by a job.
6. Secrets stay **on the server**.

## Read next

[System overview](system-overview.md) → [Data flow](data-flow.md) → [Integrations](integrations.md). Decisions and their reasons are in [CONTEXT.md](../CONTEXT.md), the project's source of truth.
