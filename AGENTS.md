## Project rules
- **Database.** Schema changes are numbered SQL files in `drizzle/migrations/`, applied in order by `docker/migrate.ps1` (local) or `deploy/migrate.sh` (server, manifest-checked). Never edit a migration that has already been applied; add a new one, and add its SHA-256 to `deploy/migration-manifest.txt`.
- **Generated files.** Do not hand-edit `src/routeTree.gen.ts`; `vite build` regenerates it.
- **Secrets.** Keep secret values out of the repo; `.env*` files are gitignored except `.env.example`.
- **Local stack.** Only PostgreSQL 16 runs in Docker (`docker/docker-compose.yml`); the app reads `.env` (`DATABASE_URL`, server-only: there are no `VITE_*` settings and no third-party auth or API services).
- **Data access.** The browser reaches the database only through server functions in `src/server/` (`data-fns.ts`, `auth-fns.ts`); they connect as the low-privilege `omicoin_app` role and switch to `anon`/`authenticated` per request, so grants and RLS apply. Never build SQL from user text, never give `omicoin_app` rights on `public`, and never import `src/server/*.server.ts` from client code.

## Omicoin
- All money and coin balances are integer cents/coins; never floats. Why: exact fees and hashes.
- Core coin writes run only in Postgres SECURITY DEFINER functions (execute_trade, create_wallet, set_price, ledger_append is internal-only); browsers never write coin tables, and write grants stay revoked. Why: atomic, append-only ledger.
- `ledger` is append-only (trigger blocks UPDATE/DELETE); appends go through `ledger_append` under one advisory lock. Why: no duplicate idx or broken chain.
- txid preimage must stay identical in SQL `ledger_preimage` and TS `preimage()` in src/lib/omi.ts (JS JSON.stringify of the field array); `timestamp` is stored as ISO text. Why: browser recompute must match.
- Wallet ownership = `wallets.user_id` (our own sign-in in schema `auth`, email confirmed); `create_wallet()`/`execute_trade()` read `auth.uid()` and never take an address or secret. `secret_hash` is deprecated. Why: authorise by signed-in user only.
- Signed-in pages live under `src/routes/_authenticated/` (client-only gate), admin pages under `_authenticated/_admin/` (has_role); public pages stay top-level. Only `__root.tsx` (`AuthWatcher`) reacts to session changes; deliberate sign-outs call `markManualSignOut()` so any other end of session shows "session expired". Why: one listener, clear expiry UX.
- No anonymous/guest sign-in (no per-device/IP cap available). Why: unlimited throwaway wallets.
- Live updates use 5s query polling, not realtime.
- deploy/reset-demo-data.sql is the manual reset script; never a UI button.
- Passwords are scrypt hashes made in the server; session and email tokens are random and stored only as SHA-256; auth endpoints are rate limited with persisted counters (`auth.throttle`). Email confirmation is on by default; `REQUIRE_EMAIL_CONFIRMATION=false` (server-only, used while there is no mail provider) makes sign-up store the account as confirmed and sign in directly, and the database still checks `email_confirmed_at`. Sign-up asks for the password twice because there is no email recovery; until SMTP exists the owner resets passwords with `deploy/set-password.sh`, and never add a public reset that skips the emailed link. Why: a database leak must not be replayable as logins.
- Current price/fee = newest `price_versions` row (append-only); fee in basis points, rounded half up as `(subtotal*bps+5000) div 10000` in SQL `get_quote`/`execute_trade` and TS `feeFor`. `coin_config.price_cents/fee_rate` are deprecated. Why: auditable price history, identical math.
- Supply: `treasury` singleton; buys debit it, sells credit it; circulating = max_supply − treasury. Why: fixed supply.
- Roles only in `user_roles`, checked via `has_role()`; first admin is granted by manual SQL in README. Why: no privilege escalation.
- `ledger.price_version_id/created_by` are metadata and must never enter the preimage. Why: existing txids stay valid.
- price_versions and audit_log are append-only via `block_changes()` trigger.
- The trade screen consumes Zod-validated server quotes through `use-trade.ts`; preserve an unresolved order's user/type/amount/version/key in tab-scoped storage and retry that same request. Why: lost responses and reloads must not cause a second trade.
- Execution locks account, rate counter, shared ledger tail, config, wallet and treasury in that order; price changes use the same tail lock, and idempotency is keyed by user plus request key. Why: atomic orders, free completed retries and no hash-chain forks.
- Trade limiting uses persisted per-user UTC-minute counters; quotes are read-only and completed retries bypass the counter. Why: stateless hosting cannot provide a reliable in-memory limit.
- Database acceptance tests roll back; concurrency tests use temporary confirmed accounts and guarded tail-only cleanup that preserves original rows byte-for-byte. Why: testing must not erase real transaction history.
