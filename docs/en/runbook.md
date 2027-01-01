# Runbook

> [Tiếng Việt](../vi/runbook.md) · [Docs index](../README.md) · Last checked against the code: 2026-11-25

Day-to-day operation and fixes. First-time deployment is in [DEPLOY.md](../DEPLOY.md).

## Regular checks

| When | Check |
|---|---|
| Daily or weekly | **Giá & dữ liệu**: failed jobs, prices to review, BingX differences |
| Weekly | Gold prices entered; recurring entries confirmed |
| Monthly | Export transactions, cashbook and report CSV; check that Neon restore history is available |
| After each deploy | Sign in, run one job, open Tổng quan and Báo cáo |

## Job statuses

| Status | Meaning | Action |
|---|---|---|
| `success` | Done | None |
| `retry` | Worked, with notes such as retries | None unless frequent |
| `skipped` | Nothing to do, or source not set up | Usually none |
| `warning` | Partial failure, review needed, or fallback used | Read the detail |
| `error` | Nothing useful written | See below |
| `running` for a long time | Process probably stopped or timed out | Run it again |

## Common problems

| Symptom | Likely cause | Fix |
|---|---|---|
| Cron returns 401 | `CRON_SECRET` missing or different | Set it in Vercel, redeploy |
| DNSE signature or date error | Wrong key, or clock off by over 1 minute | Check the key; sync the clock |
| DNSE `403 OA-401` | Daily limit | Wait until tomorrow; prices are `stale` |
| Stock job skipped on a weekday | Holiday, or DNSE has no daily bar yet | Run again later |
| `thiếu CoinGecko id` | Coin not mapped | Set it in **Cài đặt → Mã tài sản** |
| Binance: no exchange rate | `fx` has never worked | Run `fx`, then `crypto` |
| Fund: no NAV in 10 days | Wrong product id, or Fmarket changed | `npm run check:sources`; enter the NAV by hand |
| Gold job error | `FINHAY_API_KEY` is set but not implemented | Remove it, enter prices by hand |
| Price not applied | It is `needs_review` | Compare with the market, approve or override |
| "Bán vượt quá số lượng" | Missing, misdated or duplicate transaction | Fix the earlier rows for that asset |
| Duplicates after CSV import | General import does not detect them | Delete the copies |
| BingX difference | Futures profit, P2P, non-USDT pair | Find the cause, then **Tạo giao dịch điều chỉnh** |
| History chart wrong after an edit | Snapshots are old | **Báo cáo → Tính lại snapshot** |

## Update stocks

DNSE does not answer Vercel's servers, so run this on your own machine after 15:00 (needs `.env.neon` and the DNSE keys in `.env.local`):

```bash
npm run sync:dnse -- --dry-run   # list missing prices, write nothing
npm run sync:dnse                # sync orders, fill the last 30 days for the stocks you hold + VN-Index, redo snapshots
```

## Run a job by hand

Use **Chạy lại ngay**, or:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/fx
```

Jobs: `fx`, `crypto`, `fund`, `gold`, `snapshot`.

## Backfill

```bash
npm run prices:backfill                  # 365 days: fx (today only), stock, fund, crypto
npm run prices:backfill -- 90 stock      # 90 days of stocks
npm run prices:backfill -- 500 snapshot  # rebuild snapshots
```

It writes to the database in `DATABASE_URL`, so check which one is set. Run it on production only on purpose.

## Locked out or lost 2FA

Wait 15 minutes after too many attempts. To reset:

```bash
NEW_PASSWORD='…' npm run user:create -- you@example.com --reset-password
```

With production database variables, this resets the production user. It **turns off 2FA** and signs out every session. Turn 2FA back on afterwards.

## Rotating AUTH_SECRET

Stored 2FA secrets are encrypted with a key derived from `AUTH_SECRET`. After a change they cannot be decrypted and 2FA users cannot sign in. So:

1. Turn 2FA off in **Cài đặt** (or use the reset above after the change).
2. Replace `AUTH_SECRET` in Vercel and redeploy. Everyone is signed out.
3. Sign in and set up 2FA again.

## Restoring data

1. Use Neon point-in-time restore to a **new branch** first; the available window depends on the plan.
2. Check it by pointing a local app at that branch.
3. Switch `DATABASE_URL` and `DATABASE_URL_UNPOOLED` in Vercel, then redeploy.

CSV exports are a partial backup: they do not contain every setting or relation.

⚠️ Never run `npm run db:seed` on production: it wipes all tables.

## Before merging

```bash
npm run lint && npm run typecheck && npm test
npm run test:db   # when the database or server code changed
```
