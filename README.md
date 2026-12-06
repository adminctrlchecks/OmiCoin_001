# Omicoin

A simulated demo coin (OMI) with a public, tamper-evident ledger.
**Omicoin is a simulated demo coin. No real money is involved and it is not an investment.**

Stack: TanStack Start + React + Tailwind, Postgres (local Docker or hosted). Tests: `bunx vitest run`.

## Data model
| Table | Purpose | Browser access |
| --- | --- | --- |
| coin_config | singleton: name, symbol, max_supply, starting cash, max order, trading_enabled | read |
| price_versions | append-only price + fee (basis points) history; newest row = current | read |
| treasury | singleton: unsold OMI. circulating = max_supply − treasury | read |
| ledger | append-only, hash-chained transactions (+ non-hashed price_version_id, created_by) | read |
| wallets | balances; owner (user_id) or admin may read | none / own row |
| profiles | display name | own row (read, edit name) |
| user_roles | admin / user | own rows (read) |
| audit_log | append-only admin and system actions | admins read |
| trade_requests | original successful order result, keyed by user + idempotency key | none |
| trade_rate | private per-user UTC-minute attempt counters | none |

Core coin writes go through SECURITY DEFINER functions: `create_wallet`, `execute_trade`, `set_price` (admin only). Fee = `(subtotal × fee_bps + 5000) div 10000` (half up). Profiles retain the owner-only display-name edit introduced in Step 3.

## Source ZIP and local setup
The source archive includes the app, dependency lockfile, database migrations and tests, not a database backup. It excludes `.env`, private credentials, sessions, repository internals, dependencies and build output. Existing Cloud users and records remain hosted; they are not inside the archive.

Install with `bun install`, configure the environment using `.env.example`, then run `bun run dev`. Cloud-specific authentication, managed email sending and database functions require the configured the hosted backend services. Do not run the manual demo reset on a populated database unless you intend to erase its trading history.

## Quote then execute (Step 4)
`get_quote(p_type,p_amount)` is read-only and returns price version, integer price/fee/subtotal/total, basis points and a 30-second `valid_until`. The screen refreshes quotes every 25 seconds and refuses to submit an expired quote until the refreshed values are reviewed.

`execute_trade(p_type,p_amount,p_price_version_id,p_idempotency_key)` authorizes by the confirmed account, locks the financial rows and shared ledger tail, rejects stale versions with a new quote, and atomically stores the ledger row and original result. Successful retries return the same result even after prices change or the rate limit is reached. The old one-step `trade` function is retired.

Rate limit: **30 new execution attempts per user per UTC calendar minute**. Failed attempts with a valid key count, completed-order retries do not, and quotes do not count. This custom persisted fixed-window limit can allow bursts at minute boundaries. It is not an IP/device or infrastructure-wide rate limiter.

See `STEP4-ACCEPTANCE.md` for the before/after comparison, test results, cleanup proof and limitations.

## First admin (one-time, run manually with full database rights)
The person must have signed up first. Replace the email:
```sql
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin' FROM auth.users WHERE email = 'owner@example.com'
ON CONFLICT (user_id, role) DO NOTHING;
```

## Reset demo data
`supabase/reset-demo-data.sql` (manual only, never a UI button).

## Security checklist
| Attack | Blocked by | Test (anon or signed-in key) | Expected |
| --- | --- | --- | --- |
| Forge / edit / delete ledger rows | no INSERT/UPDATE/DELETE grants + RLS | `POST /rest/v1/ledger`, `PATCH /rest/v1/ledger?idx=eq.0`, `DELETE …` | 401 permission denied |
| Edit ledger even with full rights | `ledger_append_only` trigger | `UPDATE ledger SET amount=5 WHERE idx=0;` | "The ledger is append-only" |
| Call the raw ledger writer | EXECUTE revoked on `ledger_append` | `POST /rest/v1/rpc/ledger_append` | permission denied |
| Edit someone's wallet balance | no write grants on wallets | `PATCH /rest/v1/wallets?address=neq.x` | permission denied |
| Read someone else's wallet | RLS: owner or admin only | `GET /rest/v1/wallets` | `[]` (own row only once signed in) |
| Trade from another wallet | `execute_trade` uses only the signed-in user's wallet (`auth.uid()`); no address/secret parameter exists | old `rpc/trade` with `p_address`/`p_secret` | 404 function not found |
| Read other wallets / secret hash | owner-or-admin RLS + column grant without `secret_hash` | signed in: `GET /wallets?select=address`; `select=secret_hash` | only own row; 403 |
| Edit own balance | no UPDATE grant on wallets | signed in: `PATCH /wallets` | 403 permission denied |
| Second wallet | `create_wallet()` idempotent per user (advisory lock + unique `user_id`) | call `rpc/create_wallet` twice | same address both times |
| Grant self admin | no INSERT grant on user_roles | signed in: `POST /user_roles` | 403 permission denied |
| Change profile owner / others' names | column grant on `display_name` only + own-row policy | `PATCH /profiles` | 403 / 0 rows |
| Trade or create wallet without signing in | EXECUTE revoked from anon | anon `rpc/execute_trade`, `rpc/create_wallet` | 403 permission denied |
| Grant yourself admin | no write grants on user_roles; roles never on profiles | `POST /rest/v1/user_roles {role:"admin"}` | permission denied |
| Change price without admin | `set_price` checks `has_role(auth.uid(),'admin')` | `rpc/set_price` as anon / normal user | permission denied / "Admins only." |
| Rewrite price history or audit log | append-only triggers | `UPDATE/DELETE price_versions …` | "price_versions is append-only" |
| Over-buy / negative balances | CHECK coins ≥ 0, cash ≥ 0, treasury ≥ 0; locked trade | buy more than cash or treasury | rejected |
| Duplicate / out-of-order ledger rows | one advisory lock + unique idx and txid | concurrent trades | sequential idx, valid chain |
| Tampered history | `verify_ledger()` and in-browser recompute | `rpc/verify_ledger` | `{ok:true}` |

Replayed requests: a successful `(user_id, idempotency_key)` always returns the original transaction, including under concurrent retries. The screen retains an unresolved order's key across a tab reload and locks new-order controls until its result is resolved.

Tests: `bunx vitest run --maxWorkers=2`; rollback-only database tests in `src/test/step4-database.sql`; real signed-in and concurrent flow in `src/test/step4-flow.py` (temporary accounts only). The Python test writes session-independent screenshots to `/tmp/browser/step4`, never to the source tree.

## Local setup (Docker)
```powershell
cd docker
docker compose --env-file .env up -d
powershell -File migrate.ps1      # applies drizzle/migrations in order; safe to re-run
cd ..
pnpm install
node_modules/.bin/vite dev        # http://localhost:3000
```
Sign-up emails arrive in Mailpit at http://localhost:54324. `docker/gen-keys.mjs` writes `.env` (run once).

## Admin runbook
The admin console is at `/admin`. Grant the first admin by SQL only (never from the UI):
```sql
INSERT INTO public.user_roles (user_id, role) SELECT id,'admin' FROM auth.users WHERE email='you@example.com' ON CONFLICT DO NOTHING;
```
| Task | Where | What happens |
| --- | --- | --- |
| Change price or fee | Price & fee | New immutable `price_versions` row; old ledger records keep their price; open quotes get `PRICE_CHANGED`. Moves over 20% need typing CONFIRM. |
| Pause or resume trading | Trading | `execute_trade` returns `TRADING_PAUSED`; a public banner shows the reason. |
| Freeze a wallet | Wallets | `execute_trade` returns `WALLET_FROZEN`. Balances cannot be edited. |
| Issue or burn supply | Supply | Moves max supply and the treasury together; circulating supply is unchanged. Needs CONFIRM. |
| Verify the ledger | Integrity | Recomputes every hash, stores the result and head hash (public history). |
| Review actions | Audit log | Every admin action with actor, time, reason, before and after. |

All admin writes are SECURITY DEFINER functions that check `has_role(auth.uid(),'admin')` and write to the append-only `audit_log`.

## Tests
- `node_modules/.bin/vitest run`: money math, hash test vectors, browser-side chain verification and tamper detection, CSV export.
- Concurrency test (`node src/test/step4-concurrency.mjs`, needs the Docker stack): 50 simultaneous buys, 5 simultaneous same-key retries, a stale price, failures, 48 mixed trades, then coin/cash conservation. It uses temporary confirmed accounts and ends with a guarded tail-only cleanup that aborts unless the original rows are byte-for-byte unchanged.
- Database acceptance tests (each rolls back): `src/test/step4-database.sql`, `src/test/step9-database.sql`:
  `Get-Content src	eststep9-database.sql -Raw | docker exec -i omicoin-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q`

## Known gaps
- Price changes take effect immediately; scheduled (future-dated) changes are not built.
- Admin actions are not re-authentication-gated and there is no session timeout or 2FA hook.
- No scheduler runs integrity checks automatically; run them from the Integrity tab (or call `record_integrity_check('scheduled')` from your own scheduler with the service role).
- Live updates use 5 s polling, not realtime (project rule).
- No automated accessibility or Lighthouse runs have been done yet.
- `sitemap.xml` is not included because it needs the production domain.
