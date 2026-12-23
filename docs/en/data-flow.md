# Data flow

> [Tiếng Việt](../vi/data-flow.md) · [Docs index](../README.md) · Last checked against the code: 2026-11-25

How data enters Vaultfolio, what happens to it, and where each number on screen comes from.

## The big picture

```mermaid
flowchart LR
  subgraph input["Inputs"]
    form["Forms"]
    csv["CSV files"]
    bx["BingX sync"]
    src["Price sources"]
  end
  form --> ledger
  csv --> ledger
  bx --> ledger
  form --> entries["cash_entries"]
  csv --> entries
  form --> sav["savings_deposits"]
  src --> review["Validation"] --> prices[("prices, fx_rates")]
  form -->|"manual price"| prices
  ledger["transactions"] --> calc["src/lib/calc"]
  entries --> calc
  sav --> calc
  prices -->|"approved only"| calc
  calc --> screens["Screens and CSV"]
  calc --> snap[("portfolio_snapshots")]
  snap --> reports["History chart"]
```

Facts are stored; results are computed. The exception is `portfolio_snapshots`, a record of the valuation as known on that day.

## 1. Login

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as Auth.js
  participant D as Database
  U->>A: email and password
  A->>D: count recent failures
  alt 5 for the email or 20 for the IP
    A-->>U: locked
  else allowed
    A->>D: load user, compare bcrypt hash
    opt 2FA is on
      A-->>U: ask for code
      U->>A: password and code
      A->>D: reject a reused step, save the new one
    end
    A-->>U: JWT cookie with user id and session version
  end
```

On each request `requireUser()` re-reads the user and compares the session version. Changing the password, or turning 2FA on or off, increases that version and ends every session. `src/proxy.ts` only redirects early; it is not the security check.

## 2. Saving an investment transaction

```mermaid
sequenceDiagram
  participant F as Form
  participant A as saveTransaction
  participant D as Database
  F->>A: form data
  A->>A: requireUser, Zod, unit conversion
  A->>D: BEGIN
  A->>D: check account ownership, find or create instrument
  A->>A: suggest fee and tax if left empty
  A->>D: insert or update
  A->>D: replay the ledger (assertConsistent)
  alt a sell exceeds the quantity held
    A->>D: ROLLBACK
    A-->>F: error
  else valid
    A->>D: COMMIT
    A-->>F: success, refresh admin pages
  end
```

The replay covers every date, so a backdated edit or deletion that would break a later sale is also refused.

CSV import works the same way and is all-or-nothing. The general transaction import has **no duplicate detection**. The Fmarket and cashbook imports show a preview and skip duplicates.

## 3. Daily prices

```mermaid
flowchart TB
  t["Cron, or Chạy lại ngay"] --> run["job_runs: running"]
  run --> fetch["Provider, with retries"]
  fetch -->|"failed"| fb{"Fallback?"}
  fb -->|"crypto"| bin["Binance USDT × USD/VND"]
  fb -->|"stock, or Binance failed"| carry["Copy last price to today, stale"]
  fb -->|"fund"| mark["Mark last NAV stale"]
  fetch -->|"price"| man{"Manual price that day?"}
  bin --> man
  man -->|"yes"| keep["Keep it"]
  man -->|"no"| same{"Unchanged since last read?"}
  same -->|"yes"| approve["Keep review status"]
  same -->|"no"| check{"Price is 0, outside band,<br/>or moved too far?"}
  check -->|"yes"| held["Save with needs_review"]
  check -->|"no"| ok["Save and apply"]
  carry --> done["job_runs: result"]
  mark --> done
  keep --> done
  approve --> done
  held --> done
  ok --> done
```

- Move limits: **±15%**, funds **±10%**. Stocks are also checked against the day's ceiling and floor.
- `needs_review` prices are excluded from valuation until approved. The previous approved price is used meanwhile.
- A day without a price uses the latest earlier one. An asset that has never had a price is valued **at cost**.
- Backfill skips the review step, but still keeps manual prices.
- `fx` writes directly to `fx_rates`; on failure, the last rate remains in use.

## 4. Snapshot job

1. Post due **automatic recurring entries**. Uniqueness on (rule, date) makes a repeat harmless. A rule whose wallet or category is unavailable stays due and waits for the user.
2. For each user, compute value and cost per investment class, plus cash, receivables and liabilities (stored negative).
3. Upsert eight rows per user per day: `stock`, `savings`, `fund`, `gold`, `crypto`, `cash`, `receivable`, `liability`.

**Tính lại snapshot** recomputes history from today's ledger and prices, so past snapshots can change.

## 5. Cashbook

| Entry type | Wallet | Counted as income/expense |
|---|---|---|
| `expense` / `income` | − / + | Yes |
| `transfer` | Moves between wallets, an investment account or a deposit | No |
| `adjustment` | ± | No by default |
| `lend` / `collect` | − / + | No |
| `borrow` / `repay` | + / − | No |

- Money moved to a broker or exchange is **one** `cash_entries` row. It does not create a transaction.
- Opening or closing a savings deposit can create the linked transfer in the same database transaction.
- A transfer fee becomes a child expense, "Phí ngân hàng".
- Budget alerts appear only when the save just made crosses a limit.

## 6. BingX

```mermaid
sequenceDiagram
  participant J as Crypto job or Đồng bộ ngay
  participant B as BingX
  participant P as planSync
  participant D as Database
  J->>B: balances, then deposits, withdrawals, trades
  J->>D: BEGIN, lock user
  J->>D: drop events already booked (external_id)
  J->>P: new events
  P-->>J: buy and sell rows
  J->>D: insert, replay the ledger
  J->>J: compare books with balances
  J->>D: save cursors, differences and warnings, COMMIT
```

Balances are used to **compare**, never to overwrite. Differences are shown and only booked when the owner confirms. One exception: if coins leave without enough booked balance, a covering buy is added so the ledger does not go negative. Details: [BINGX.md](../BINGX.md).

## Where each number comes from

| On screen | Source |
|---|---|
| Quantity, average cost, profit | `transactions`, replayed |
| Wallet balance | Opening balance + `cash_entries` |
| Account cash | `cash_opening` + trades + wallet transfers, from `cash_from` |
| Savings value | Principal + accrued interest to the date |
| Net worth | Investments + cash + receivables − liabilities |
| Investment return % | Simple Dietz: gain ÷ (start + net flow ÷ 2); wallets excluded |
| Net worth breakdown | Investment gain + (income − expense) + other |
| Overview | Computed live |
| Reports history chart | `portfolio_snapshots` |
| Reports monthly table and income | Computed live |
