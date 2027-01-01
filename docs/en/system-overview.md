# System overview

> [Tiếng Việt](../vi/system-overview.md) · [Docs index](../README.md) · Last checked against the code: 2026-11-25

Vaultfolio is a single Next.js application with one PostgreSQL database. There is no separate API service, queue or cache.

## Context

```mermaid
flowchart LR
  user["Owner<br/>browser or PWA"] -->|HTTPS| app
  cron["Vercel Cron"] -->|"Bearer CRON_SECRET"| app
  subgraph vercel["Vercel, region sin1"]
    app["Next.js app"]
  end
  app -->|"pooled connection"| db[("Neon PostgreSQL<br/>ap-southeast-1")]
  app --> dnse["DNSE"]
  app --> cg["CoinGecko"]
  app --> bn["Binance, fallback"]
  app --> fm["Fmarket"]
  app --> vcb["Vietcombank"]
  app -->|"read-only"| bx["BingX"]
```

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16.4 App Router, React 19, TypeScript strict |
| Rendering | Dynamic (`cacheComponents: false`); every admin page depends on the session |
| UI | Tailwind CSS 4, shadcn/ui on Base UI, Recharts, Be Vietnam Pro |
| Database | PostgreSQL 16 locally (docker compose), Neon in production |
| ORM | Drizzle with the `postgres` driver (`prepare: false` for the Neon pooler) |
| Auth | Auth.js v5 credentials, 7-day JWT session, TOTP |
| Validation | Zod |
| Tests | Vitest: unit tests plus opt-in database tests |
| Hosting | Vercel, with Vercel Cron |

## Layers

```mermaid
flowchart TB
  proxy["src/proxy.ts<br/>optimistic redirect"] --> pages
  pages["src/app<br/>pages, server actions, route handlers"] --> server
  pages --> ui["src/components"]
  server["src/server<br/>ownership checks, queries, jobs"] --> calc
  server --> prov["src/lib/providers<br/>signing, parsing, validation"]
  server --> dbx["src/db<br/>schema and client"]
  calc["src/lib/calc<br/>pure functions"]
  dbx --> pg[("PostgreSQL")]
```

| Directory | Responsibility | Rule |
|---|---|---|
| `src/app/admin` | Screens and server actions | Call `requireUser()` first |
| `src/app/api/cron/[job]` | Scheduled jobs | Check `CRON_SECRET` |
| `src/server` | Data access, ownership, database transactions | Scope user data by owner |
| `src/server/prices` | Network providers and job runner | Retries and fallbacks live here |
| `src/server/bingx` | BingX client and sync | Allowed read-only paths only |
| `src/lib/calc` | Cost, valuation, interest, funds, cashbook | No I/O; unit tested |
| `src/lib/providers` | Signing and parsing | No network calls; unit tested |
| `src/db` | Drizzle schema | Migrations in `drizzle/` |
| `scripts` | Seed, backfill, user creation, source checks | Run locally with `tsx` |

`src/app/admin/*` server actions are the write API of the app. Route handlers exist only for Auth.js, cron and CSV export.

## Calculation modules

| Module | Purpose |
|---|---|
| `decimal.ts` | Fixed-point quantities (×1e8) and rounding |
| `holdings.ts` | Weighted average cost, realized profit, income, cash flows |
| `valuation.ts` | Price lookup, class snapshots, simple Dietz return |
| `savings.ts` | Accrual, maturity, rollover, early withdrawal |
| `gold.ts` | Lượng, chỉ and gram |
| `fees.ts` | Suggested fees and taxes |
| `fund/` | FIFO lots, holding-period fees, two-year tax rule |
| `cashbook/` | Balances, reports, budgets, debts, recurring rules, net worth |
| `bingx.ts` | Exchange events to transactions, reconciliation |

## Scheduled jobs

`vercel.json` uses UTC. Vietnam is UTC+7.

| Job | UTC cron | Vietnam | Work |
|---|---|---|---|
| `fx` | `0 0 * * *` | 07:00 | USD/VND |
| `crypto` | `5 0 * * *` | 07:05 | Coin prices, then BingX sync |
| `fund` | `30 2 * * *` | 09:30 | Fund NAV |
| `stock` | none | By hand | Stocks and VN-Index: `npm run sync:dnse` on your own machine |
| `gold` | `0 9 * * *` | 16:00 | Skipped until Finhay exists |
| `snapshot` | `0 10 * * *` | 17:00 | Recurring entries, then snapshots |

On Vercel Hobby a cron runs at most daily and may start any time within its hour, so the order of `fx` and `crypto` is not guaranteed. Each request may run for 60 seconds.

## Environments

| | Local | Test | Production |
|---|---|---|---|
| Database | `vaultfolio` in Docker | name must end in `_test` | Neon |
| Data | `npm run db:seed` (**wipes everything**) | Made by the tests | Real; never seed |
| Migrations | `npm run db:migrate` | `npm run test:db:setup` | `db:migrate` with the direct URL, before deploy |
| Service worker | Off | — | On |

## Known limits

- No alert is sent when a job fails; check **Giá & dữ liệu**.
- Each page load reads the user's full ledger and price history. Fine for one person; revisit if data grows a lot.
- No CI workflow in the repository; lint, typecheck and tests are run by hand.
- Coin prices are stored as whole đồng, so very cheap coins lose precision.
