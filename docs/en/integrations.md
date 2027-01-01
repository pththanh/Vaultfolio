# Integrations

> [Tiếng Việt](../vi/integrations.md) · [Docs index](../README.md) · Last checked against the code: 2026-11-25

## Summary

| Service | Used for | Credentials | Status |
|---|---|---|---|
| [DNSE OpenAPI](#dnse) | Stocks, VN-Index | Key + HMAC | Live |
| [CoinGecko Demo](#coingecko) | Crypto prices, coin search | Key | Live |
| [Binance](#binance) | Crypto fallback | None | Live |
| [Fmarket](#fmarket) | Fund NAV | None | Live; unofficial API |
| [Vietcombank](#vietcombank) | USD/VND | None | Live; no fallback |
| [BingX](#bingx) | Crypto account sync | Read-only key + HMAC | Built; some items unverified |
| [Finhay](#finhay) | Gold | Key | **Not implemented** |
| Neon / Vercel | Database, hosting, cron | Platform | See [DEPLOY.md](../DEPLOY.md) |

The screen also names `vnstock-js` and `AllRatesToday` as fallbacks. They are plans only; **no code calls them**.

## Shared rules

- Calls are made on the server, with keys from `process.env`.
- `fetchWithRetry` (`src/server/prices/http.ts`): 15 s timeout, 3 retries, backoff on network errors, 429 and 5xx. `Retry-After` is honoured up to 10 s.
- Providers return prices, per-instrument failures and notes. The runner handles fallback, validation and storage.
- BingX has its own client because its URLs are signed and must not appear in error messages.

## DNSE

| | |
|---|---|
| Base URL | `https://openapi.dnse.com.vn` (the sandbox has no price REST API) |
| Variables | `DNSE_API_KEY`, `DNSE_API_SECRET` |
| Endpoints | `GET /price/ohlc`, `GET /price/{symbol}/secdef`, `GET /accounts`, `GET /accounts/{no}/positions`, `/balances`, `/orders/history` |
| Code | `src/lib/providers/dnse-sign.ts`, `src/server/prices/providers.ts` |

- HMAC-SHA256, base64 then URL-encoded, over `(request-target): get <path>`, `date` and `nonce`. The path excludes the query. The server clock must be within ±1 minute, and each retry is signed again.
- **Stock prices are in thousands of VND: ×1000.** Index points are stored ×100.
- **Unreachable from Vercel** (timeout in every region tried): use `npm run sync:dnse` on your own machine.
- Calls are sequential, 200 ms apart. `403 OA-401` is the daily limit and stops the run.
- No daily bar today means a non-trading day: the job is `skipped`.
- ⚠️ The same key pair can trade. Never call the OTP, trading-token or order endpoints.

## CoinGecko

| | |
|---|---|
| Base URL | `https://api.coingecko.com/api/v3` |
| Variable | `COINGECKO_API_KEY`, sent as `x-cg-demo-api-key` |
| Endpoints | `/simple/price`, `/coins/{id}/market_chart`, `/search` |

- Priced directly in VND, one call for all coins. A coin needs a CoinGecko id in **Cài đặt → Mã tài sản**.
- Backfill: one call per coin, at most 365 days, 2.5 s apart.
- The Demo plan allowed 10,000 calls a month when chosen, and requires attribution.

## Binance

`GET https://data-api.binance.vision/api/v3/ticker/price`, only for coins CoinGecko did not return, and never for backfill. The USDT price is multiplied by the latest stored Vietcombank rate, so it needs at least one `fx` run.

## Fmarket

| | |
|---|---|
| Endpoint | `POST https://api.fmarket.vn/res/product/get-nav-history` |
| Instrument id | Numeric Fmarket product id in `provider_ref` |

- Each run re-reads 10 days to pick up late or corrected NAVs; backfill reads the full history.
- Prices are saved on the **NAV date**, per **100 CCQ**: NAV 14,557.13 → `1455713`.
- On failure the last NAV is marked `stale`, not copied to today; a copy would hide a NAV published late.
- This unofficial API can change without notice. It has been tested from Node locally; check it on Vercel after deploying.
- Order history is imported from CSV. Vaultfolio never signs in to Fmarket.

## Vietcombank

`GET https://portal.vietcombank.com.vn/UserControls/TVPortal.TyGia/pXML.aspx`. The USD **transfer** rate is read from the XML and stored as `USD/VND`. If it fails, the job is an error and the last rate stays in use.

## BingX

| | |
|---|---|
| Base URLs | `https://open-api.bingx.com`; `.pro` only when the first is unreachable |
| Variables | `BINGX_API_KEY`, `BINGX_API_SECRET`, optional `BINGX_OWNER_EMAIL` |
| Code | `src/lib/providers/bingx/`, `src/lib/calc/bingx.ts`, `src/server/bingx/` |

Only these GET paths are allowed, and a test enforces it:

- `/openApi/account/v1/allAccountBalance`
- `/openApi/spot/v1/account/balance`
- `/openApi/fund/v1/account/balance`
- `/openApi/api/v3/capital/deposit/hisrec`
- `/openApi/api/v3/capital/withdraw/history`
- `/openApi/spot/v1/trade/myTrades`

Behaviour:

- Create the key with **Read** permission only.
- HMAC-SHA256 hex over sorted parameters. Calls are 250 ms apart with a 10 s timeout.
- Tracked: Spot, Funding and USDT futures wallets (`stdFutures`, `USDTMPerp`). Coin-M, Copy and Grid only raise a warning.
- Sync starts after **Giao dịch → Nhập từ BingX** records opening balances, then runs after each daily or manual crypto job.
- Only `X-USDT` pairs are scanned. Futures profit and other pairs appear as differences.
- The withdrawal format is not yet verified with real data.

Full design: [BINGX.md](../BINGX.md).

## Finhay

`FINHAY_API_KEY` is reserved. Without it the gold job is `skipped`. **Setting the key now makes the job fail**, because the API has not been verified or implemented. Enter gold prices by hand, using the shop's buy-in price.

## File formats

| Import | Columns | Duplicates |
|---|---|---|
| Transactions | `date,type,asset_class,symbol,account,quantity,price,fee,tax,note` | Not detected |
| Cashbook | `date,type,direction,amount,wallet,to_wallet,to_account,savings,category_parent,category,fee,note,exclude_from_report,event` | Skipped after preview |
| Fmarket orders | `order_date,match_date,fund,type,units,nav,value,fee,tax,program` | Skipped after preview |

Maximum 2 MB. In the transactions file gold is in chỉ, and funds use CCQ and NAV per CCQ. Exports guard against spreadsheet formulas with a leading `'`, removed on import.

## Environment variables

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | App (pooled in production) |
| `DATABASE_URL_UNPOOLED` | Migrations, optional |
| `AUTH_SECRET` | Sessions and the 2FA encryption key |
| `CRON_SECRET` | Cron routes; without it every cron request is refused |
| `DNSE_*`, `COINGECKO_API_KEY`, `BINGX_*`, `FINHAY_API_KEY` | Services above |
| `SEED_OWNER_EMAIL`, `SEED_OWNER_PASSWORD` | Local seed only |
| `TEST_DATABASE_URL` | Database tests |

## Checking and adding a source

```bash
npm run check:sources   # price sources
npm run check:bingx     # BingX, read-only
```

To add one:

1. Verify the real response in `scripts/check-sources.ts`: units, dates, limits.
2. Write the parser in `src/lib/providers/` with tests first.
3. Implement `PriceProvider` in `src/server/prices/providers.ts`.
4. Wire it in `runner.ts`, and add its label in `src/server/sources.ts`.
5. For a new job, add the cron to `vercel.json`.
6. Update `.env.example`, [DEPLOY.md](../DEPLOY.md), the [CONTEXT.md](../CONTEXT.md) decision log and this page in both languages.
