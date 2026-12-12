# Omicoin

A simulated demo coin (OMI) with a public, tamper-evident ledger.
**Omicoin is a simulated demo coin. No real money is involved and it is not an investment.**

Stack: TanStack Start (SSR, built with Vite/Nitro) + React + Tailwind, and PostgreSQL 16. There is no third-party
auth or API service: the web server signs users in itself and is the only thing that talks to the database.
Tests: `pnpm test` (unit), plus the database and concurrency tests below.

## How it fits together
```
browser  ──HTTPS──►  Nginx  ──►  Node (Nitro) server  ──►  PostgreSQL 16 (own cluster, 127.0.0.1:5433)
                                  • sign-up / sign-in / sessions / email links (src/server/auth-*.ts)
                                  • server functions = the only data API (src/server/data-fns.ts)
```
- The server logs in to Postgres as **`omicoin_app`**, a role that owns nothing and can read nothing in `public`.
  For every request it opens a transaction, switches to `anon` (signed out) or `authenticated` (signed in), and records the
  verified user id, so the database's grants, row-level security and SECURITY DEFINER functions decide what is allowed.
- Migrations run as **`omicoin_owner`** (owns the database, not a superuser). The cluster superuser is never used by the app.
- Passwords are salted scrypt hashes. Session and email-link tokens are random 32-byte values; only their SHA-256 is stored.
  The session cookie is `httpOnly`, `SameSite=Lax` and `Secure` in production. Sign-in, sign-up and reset are rate limited with
  persisted counters. A wallet needs a confirmed account: with `REQUIRE_EMAIL_CONFIRMATION=true` (default) that means clicking the emailed link; with `false` (used while there is no mail provider) sign-up confirms the account and signs the person straight in.

## Data model
| Table | Purpose | Browser access (through server functions) |
| --- | --- | --- |
| coin_config | singleton: name, symbol, max_supply, starting cash, max order, trading_enabled | read |
| price_versions | append-only price + fee (basis points) history; newest row = current | read |
| treasury | singleton: unsold OMI. circulating = max_supply − treasury | read |
| ledger | append-only, hash-chained transactions (+ non-hashed price_version_id, created_by) | read |
| wallets | balances; owner (user_id) or admin may read | own row |
| profiles | display name | own row (read, edit name) |
| user_roles | admin / user | own rows (read) |
| audit_log | append-only admin and system actions | admins read |
| integrity_checks | append-only results of hash-chain checks | read |
| trade_requests / trade_rate | original order result per idempotency key; per-user UTC-minute counters | none |
| auth.users / sessions / tokens / throttle | accounts, sessions, one-time email links, auth rate limits | none (server only) |

Core coin writes go through SECURITY DEFINER functions: `create_wallet`, `execute_trade`, `set_price` and the admin
functions. Fee = `(subtotal × fee_bps + 5000) div 10000` (half up). Money is always integer cents and coins.

## Quote then execute
`get_quote(p_type,p_amount)` is read-only and returns price version, integer price/fee/subtotal/total, basis points and a
30-second `valid_until`. The screen refreshes quotes every 25 seconds and refuses an expired quote.
`execute_trade(p_type,p_amount,p_price_version_id,p_idempotency_key)` authorizes by the confirmed account, locks the financial
rows and the shared ledger tail, rejects stale versions with a new quote, and atomically stores the ledger row and the original
result. Retries with the same key return the same result. Rate limit: **30 new execution attempts per user per UTC minute**
(failed attempts with a valid key count; completed retries and quotes do not). See `STEP4-ACCEPTANCE.md`.

## Local setup
See [docker/README.md](docker/README.md). In short:
```powershell
docker compose -f docker/docker-compose.yml up -d     # PostgreSQL 16 + the same role/database bootstrap the server uses
powershell -File docker\migrate.ps1                    # applies drizzle/migrations in order
pnpm install; pnpm dev                                 # http://127.0.0.1:3000 (reads .env; see .env.example)
```
With `OMI_DEV_MAIL_LOG=1` confirmation and reset links are printed in the dev-server console instead of emailed.

## First admin (one-time, run manually with full database rights)
The person must have signed up and confirmed their email first:
```sql
INSERT INTO public.user_roles (user_id, role) SELECT id, 'admin' FROM auth.users WHERE email = 'owner@example.com' ON CONFLICT DO NOTHING;
```

## Reset demo data
`deploy/reset-demo-data.sql` (manual only, never a UI button).

## Security checklist (database layer; run these as the roles the server switches to)
| Attack | Blocked by | Expected |
| --- | --- | --- |
| Forge / edit / delete ledger rows | no INSERT/UPDATE/DELETE grants + RLS | permission denied |
| Edit the ledger even with full rights | `ledger_append_only` trigger | "The ledger is append-only" |
| Call the raw ledger writer | EXECUTE revoked on `ledger_append` (also from `service_role`, migration 0006) | permission denied |
| Edit someone's wallet | no write grants on wallets | permission denied |
| Read someone else's wallet | RLS: owner or admin only | own row only |
| Trade from another wallet | `execute_trade` uses only the signed-in user's wallet (`auth.uid()`); no address/secret parameter | n/a |
| Second wallet | `create_wallet()` idempotent per user (advisory lock + unique `user_id`) | same address both times |
| Grant self admin | no write grants on `user_roles` | permission denied |
| Trade or create a wallet without signing in | EXECUTE revoked from `anon` | permission denied |
| Change price without admin | `set_price` checks `has_role(auth.uid(),'admin')` | "Admins only." |
| Rewrite price history or audit log | append-only triggers | "append-only" error |
| Over-buy / negative balances | CHECK constraints; locked trade | rejected |
| Duplicate / out-of-order ledger rows | one advisory lock + unique idx and txid | sequential idx, valid chain |
| Tampered history | `verify_ledger()` and in-browser recompute | `{ok:true}` |
| Read accounts, sessions or password hashes | no grants on schema `auth` for `anon`/`authenticated`; only `omicoin_app` has them | permission denied |
| Log in as another role | `omicoin_app` can switch only to `anon`/`authenticated`, never `service_role` | permission denied |
| Use leftover `service_role` rights | migration 0008 revokes all of its table, sequence and function rights in `public` | none held |

## Admin runbook
The admin console is at `/admin`. Grant the first admin by SQL (see First admin); after that, admins add or remove other admins in the Users tab.
| Task | Where | What happens |
| --- | --- | --- |
| Add a currency | Exchange rates → Add a currency | Code, name, symbol, decimals, starting rate and whether wallets get the starting cash's worth; type the code to confirm. It starts switched off. Code and decimals can never change, and currencies are never deleted. Audited as `currency.add`. |
| Switch a currency on or off | Exchange rates → Currencies | One click (no reason box; the console records "Switched on/off in the admin console"). Off: hidden from Buy / Sell, quotes and orders refused (`CURRENCY_UNAVAILABLE`); balances and past transactions are kept and shown as paused. USD is always on. Audited as `currency.activate` / `currency.deactivate`. |
| Change price or fee | Price & fee | New immutable `price_versions` row; old ledger records keep their price; open quotes get `PRICE_CHANGED`. Moves over 20% need typing CONFIRM. |
| Pause or resume trading | Trading | `execute_trade` returns `TRADING_PAUSED`; a banner shows on every page with an optional message for visitors (default: "We're making updates. Please check back soon."). Resume is one click. |
| See a user's details | Users → View | Account (email, display name, joined, email confirmed, last sign-in, devices signed in), wallet, every balance and the last 10 transactions. Password hashes, session tokens and email links are never returned. |
| Make or remove an admin | Users → View | Making an admin needs a confirmed email and typing that email; removing is one click. You can't change your own role, and the last admin can't be removed. Applies from the user's next action. Audited as `role.grant_admin` / `role.remove_admin`. |
| Freeze a wallet | Users → View | `execute_trade` returns `WALLET_FROZEN`. Balances cannot be edited. |
| Issue or burn supply | Supply | Moves max supply and the treasury together; circulating supply is unchanged. Needs CONFIRM. |
| Verify the ledger | Integrity | Recomputes every hash, stores the result and head hash (public history). |
| Review actions | Audit log | Every admin action with actor, time, a note, before and after. |

Admins don't type reasons: the audit log already records who did what and when, and the console adds a short note itself (for example "Changed in the admin console"). The database functions still require that note, so a change can't be recorded without one. Safety confirmations stay where a mistake is costly: typing CONFIRM for price or rate moves over 20% and for supply changes, typing the code to add a currency, and typing the user's email to make them an admin.

All admin writes are SECURITY DEFINER functions that check `has_role(auth.uid(),'admin')` and write to the append-only
`audit_log`. The browser can only call an allowlist of them (`adminRpcFn`), each with strict argument validation.

## Tests
- `pnpm test`: money math, hash test vectors, browser-side chain verification and tamper detection, CSV export, input validation.
- `node src/test/step4-concurrency.mjs` (needs the local database): 50 simultaneous buys, 5 simultaneous same-key retries, a stale
  price, failures, 48 mixed trades, then coin/cash conservation. It uses temporary confirmed accounts and ends with a guarded
  tail-only cleanup that aborts unless the original rows are byte-for-byte unchanged. Last result: 22/22.
- Database acceptance tests (each rolls back), run as the cluster superuser against the local database:
  `Get-Content src\test\step9-database.sql -Raw | docker exec -i omicoin-pg psql -U postgres -d omicoin -v ON_ERROR_STOP=1 -q`
  (`step9-database.sql` needs one admin user; `step4-database.sql` and `step10-currency-database.sql` need `set omi.test_user = '<uuid of a confirmed account with no trades>';` first).
  `step11-admin-users-database.sql` (no setup needed) covers user management: admin-only access, no secrets in the list or details, grant and removal rules, audit entries, and no direct role writes.
  `step12-currency-management-database.sql` (no setup needed) covers adding currencies and switching them on and off.
  `step10-currency-database.sql` covers the currencies: starting balances, the shared INR preimage vector, buying in INR, selling into BTC, stale or missing rates, private balances and admin-only rate changes.
- Currencies: wallets hold USD (`wallets.cash_cents`) plus INR, EUR, USDT and BTC (`wallet_balances`) as test amounts. Rates are set in the admin console (Exchange rates tab). The first rates are placeholders (₹85.00, €0.92, 1.00 USDT, 0.00001000 BTC per dollar): set real ones before relying on them. Admins can add currencies and switch them on or off in the same tab (see the runbook).

## Deploying
`deploy/OMICOIN-SERVER-PLAN.md` is the written plan and `deploy/native/` holds the cluster config, role/database bootstrap and
systemd unit. `deploy/migrate.sh` applies only the migrations listed in `deploy/migration-manifest.txt` (full SHA-256), after a backup.
Email links need SMTP settings (`.env.example`); until they exist, the server runs with `REQUIRE_EMAIL_CONFIRMATION=false` (no email step, and no password reset by email). `deploy/confirm-user.sh` still confirms an account by hand when confirmation is on.
Forgotten password with no email: the server owner runs `bash deploy/set-password.sh someone@example.com` as `omicoin` (hidden prompt, stores only the hash, signs the account out everywhere, clears its sign-in lockout). There is deliberately no public "change password without the emailed link" page: anyone could use it to take over any account.

## Known gaps
- Price changes take effect immediately; scheduled (future-dated) changes are not built.
- Admin actions are not re-authentication-gated and there is no 2FA.
- Password strength is length-only (8 to 72 characters); there is no breached-password check.
- Rate limits are per client IP (as seen by Nginx) and per email address, in fixed windows.
- Live updates use 5 s polling, not realtime (project rule).
- No automated accessibility or Lighthouse runs have been done yet.
- `sitemap.xml` is not included because it needs the production domain.
