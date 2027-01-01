# Data model

> [Tiếng Việt](../vi/data-model.md) · [Docs index](../README.md) · Last checked against the code: 2027-01-01

The schema is `src/db/schema.ts`; this page explains it. There are 23 tables.

## Investments

```mermaid
erDiagram
  users ||--o{ accounts : owns
  users ||--o| user_settings : has
  users ||--o{ portfolio_snapshots : has
  accounts ||--o{ transactions : contains
  accounts ||--o{ savings_deposits : contains
  accounts ||--o{ sync_state : "synced by"
  instruments ||--o{ transactions : "traded in"
  instruments ||--o{ prices : has
  instruments ||--o{ fund_fee_schedules : has
```

## Cashbook

```mermaid
erDiagram
  users ||--o{ wallets : owns
  users ||--o{ categories : owns
  users ||--o{ budgets : sets
  users ||--o{ events : owns
  users ||--o{ counterparties : owns
  users ||--o{ recurring_rules : owns
  counterparties ||--o{ debts : has
  categories ||--o{ categories : "parent of"
  categories ||--o{ budgets : limits
  wallets ||--o{ cash_entries : "source or target"
  accounts ||--o{ cash_entries : "transfer to or from"
  savings_deposits ||--o{ cash_entries : "funded by"
  categories ||--o{ cash_entries : classifies
  debts ||--o{ cash_entries : "paid by"
  events ||--o{ cash_entries : groups
  recurring_rules ||--o{ cash_entries : generates
```

## Tables

| Table | Holds | Key rule |
|---|---|---|
| `users` | Login, 2FA, session version | Unique email |
| `login_attempts` | Failed and successful logins | Used for lockout |
| `user_settings` | Fees, taxes, default wallet | One per user |
| `accounts` | Broker, exchange, bank, physical storage | `cash_opening` and `cash_from` are both set or both null |
| `instruments` | Stock, coin, gold type, fund, index | **Shared**; unique (class, symbol) |
| `fund_fee_schedules` | Fund fee tiers by holding time | Has an effective date |
| `transactions` | Investment ledger | Unique (account, external id) |
| `sync_state` | Exchange cursors and last result | Keyed by account, provider, stream |
| `savings_deposits` | Term deposits | Rate in basis points |
| `prices` | Daily price per instrument | **Shared**; one per instrument and date |
| `fx_rates` | Exchange rates | **Shared**; one per date and pair |
| `portfolio_snapshots` | Daily value and cost by class | One per date, user and class |
| `job_runs` | Job log | **Shared**; keep personal amounts out |
| `wallets` | Cash, bank, e-wallet, card | Balance is not stored |
| `categories` | Income and expense categories | Two levels; system ones are protected |
| `cash_entries` | Cash movements | Amount always positive; CHECKs per type |
| `budgets` | Monthly limits by month range | Null category = total |
| `counterparties` | People in debts | Unique name per user |
| `debts` | Money lent or borrowed | `principal` is the original amount |
| `events` | Trips and occasions | Unique name per user |
| `recurring_rules` | Scheduled entries | One entry per rule and date |
| `entry_templates` | Saved entry forms | Unique name per user; only fills the form |
| `journal_entries` | Mood journal | One row per day; no link to any money table; never log its text |

## Units

| Value | Stored as | Example |
|---|---|---|
| Money | `bigint` VND | 1.234.567 ₫ → `1234567` |
| Quantity | `numeric(30,8)`; `bigint` ×1e8 in code | 0.5 BTC → `0.50000000` |
| Rates and fees | Basis points | 4.6% → `460` |
| Stock price | VND per share | DNSE `21.25` → `21250` |
| VN-Index | Points ×100 | 1,675.50 → `167550` |
| Gold | Quantity in **chỉ**, price per chỉ | 1 lượng → `10` |
| Fund | Quantity in **hundreds of CCQ**, price per 100 CCQ | 123.45 CCQ → `1.2345` |
| Date | Vietnam calendar date | `2026-11-24` |
| Budget month | `yyyy-mm` text | `2026-11` |

## Rules easy to miss

- `deposit` and `withdraw` transactions change **cash**, not coin quantity. A coin arriving is a `buy`, a coin leaving is a `sell`.
- `transactions` and `savings_deposits` have no `user_id`; ownership goes through `accounts`.
- Weighted average cost is per instrument **across all accounts**. Fund lots (FIFO) are used only for fees and tax.
- The app refuses to delete an account that still has transactions, deposits or transfers (the foreign key alone would cascade). An instrument in use cannot be deleted.
- `recurring_rules.template` is JSON, so money in it is a decimal string.

## Changing the schema

1. Edit `src/db/schema.ts`.
2. `npm run db:generate` and read the SQL.
3. `npm run db:migrate` locally, then `npm run test:db:setup` and `npm run test:db`.
4. In production, migrate **before** deploying the code that needs it.
