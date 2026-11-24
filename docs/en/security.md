# Security

> [Tiếng Việt](../vi/security.md) · [Docs index](../README.md) · Last checked against the code: 2026-11-25

## What is protected

| Asset | Worst case | Main protection |
|---|---|---|
| Financial data | Disclosure | Login, 2FA, ownership checks, no offline cache |
| DNSE key | Could **place trades** | Server-only; market-data endpoints only |
| BingX key | Disclosure of balances | Read permission, allowed GET paths, one owner |
| `AUTH_SECRET` | Forged sessions, readable 2FA secrets | Server-only, different per environment |
| `CRON_SECRET` | Someone else can trigger jobs | Server-only, constant-time comparison |

## Login

- Passwords: bcrypt cost 12, at least 10 characters. An unknown email is compared with a dummy hash so timing does not reveal accounts.
- TOTP: one step of clock drift allowed; each code works once. Secrets are AES-256-GCM encrypted with a key derived from `AUTH_SECRET`.
- Lockout: 15 minutes after 5 failures for an email or 20 for an IP. A missing 2FA code is not a failure.
- Sessions: 7-day JWT. Changing the password or 2FA ends all of them.
- After login, redirects only go to `/admin` paths.

## Authorization

- `requireUser()` runs in every page, action and export. `src/proxy.ts` is a convenience only.
- Queries on user data include the owner; ids from forms are checked through `getOwned…` helpers.
- **Accepted gap:** `instruments`, `prices` and `job_runs` are shared, and any signed-in user can edit prices or run jobs. Fix this before adding users.
- BingX is limited to `BINGX_OWNER_EMAIL`, or to the only user if it is empty. The shared log shows counts, not balances.

## Web

- `X-Frame-Options: DENY`, CSP (`frame-ancestors`, `base-uri`, `form-action`, `object-src`), `nosniff`, HSTS, Referrer-Policy, Permissions-Policy. The CSP does **not** restrict scripts on normal pages.
- CSV exports guard against formula injection. Imports are limited to 2 MB and server action bodies to 2.1 MB.
- The service worker caches only `/_next/static`, `/icons` and the offline page.

## Rules for contributors

1. No `NEXT_PUBLIC_` secrets. Commit only `.env.example`.
2. Never call DNSE OTP, trading-token or order endpoints.
3. Never add a non-GET or write path to the BingX allowlist.
4. Never log signed URLs, keys or balances.
5. Keep real data out of the repository: `data/private/` and `docs/samples/` are ignored.
6. Do not paste keys into chat, including AI tools.

## If a secret leaks

| Secret | Action |
|---|---|
| DNSE | Revoke and recreate in DNSE webtrading; check order history |
| BingX | Delete the key on BingX, create a Read-only one |
| `AUTH_SECRET` | Replace it, following the [runbook](runbook.md#rotating-auth_secret) because 2FA is affected |
| `CRON_SECRET` | Replace it and redeploy |
| Database URL | Reset the Neon role password, update Vercel, redeploy |
| Password | Change it in **Cài đặt**; all sessions end |

Financial records are sensitive personal data. CONTEXT.md notes Vietnam's personal data protection law 91/2025/QH15 as a factor before multi-user.
