# Omicoin (omicoin.org) — server deployment plan

Status: **PLAN ONLY. Nothing has been changed on the server, GitHub or DNS.** Every step that touches the VPS, GitHub or DNS waits for explicit approval.
Written against: the Git-to-server standard, the AI release protocol, and the existing-server summary supplied in the brief. Where the Laravel helper does not apply, the same principles are kept: Git to server, exact SHA, own resources, gates, rollback, no secrets in output.

## 0. Decisions

**Recorded answers (2026-12-06):** D1 = Docker Compose, Omicoin only (agreed). D4 = sign-up emails set aside for now (no SMTP chosen). D6 = domain omicoin.org is registered at Hostinger; you manage DNS there and will create the records yourself. D2, D3, D5, D7 and D8: D8 (push) approved and done; D2, D3, D5 and D7 still follow my recommendations below until you say otherwise, and **`0006` is not written until you approve it**.

**Consequence of D4:** GoTrue keeps email confirmation ON (project rule), so until an SMTP provider is configured **no new user can confirm an account**. Gate 4 (end-to-end sign-up) stays blocked; the platform can still be deployed and tested with temporary confirmed accounts, but it should not be announced publicly.

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Backend services (DB + auth + REST) | **(a)** native binaries + systemd; **(b)** Docker Compose, Omicoin only | **(b)**, see section 3 |
| D2 | Node 22.12+ for the app (`@tanstack/react-start` requires it) | system-wide upgrade vs Node 22 under the deploy user only | Deploy user only (no change to `orixs-web`) |
| D3 | Where to build | laptop then ship the build; or the server from the exact SHA | Server, from the exact SHA (see section 4) |
| D4 | SMTP provider and sender domain for sign-up emails | set aside by you | Decide later; sign-up is blocked until then |
| D5 | Tighten grants in a new migration `0006` (revoke `service_role` EXECUTE on `ledger_append`) | yes / no | Yes, before production (section 2) |
| D6 | DNS | Hostinger (you hold the domain) | You create the A records in hPanel when I give you the server IP |
| D7 | `www.omicoin.org` | redirect to apex / not used | Redirect to apex |
| D8 | Push the local commit to GitHub now | yes / no | Yes, after you read this plan |

## 1. Release manifest (target declaration)

| Field | Value |
|---|---|
| Application | omicoin (new; not any existing app) |
| Local repository | `D:\Omicoin`, branch `main` |
| Remote | `https://github.com/adminctrlchecks/OmiCoin_001.git` (empty; not yet pushed) |
| Server path / URL | `/var/www/omicoin`, `https://omicoin.org` |
| Candidate | local commit `ab641290e49d2aa95c33574e339d4e693fe36e1e` (plus a docs commit with this plan; the final SHA is recorded before deploy) |
| Database | new, isolated; migrations `0000`–`0005` (manifest in section 5) |
| Rollback | none yet (first deploy): stop and remove only Omicoin resources (section 10) |
| Local gates already passed | typecheck clean; Vitest 30/30; `vite build` OK; Step 4 DB test and Step 9 DB test; 50-concurrency script 22/22; secret-leak scan of `.output` (no server secret in browser or server bundle) |

## 2. Business-logic security review (the SECURITY DEFINER boundary)

Taken from the running local database (same migrations as production). `search_path` shown as set on each function.

| Function | Type | search_path | EXECUTE granted to | Note |
|---|---|---|---|---|
| `execute_trade` | DEFINER | public, extensions | authenticated, service_role | Moves money. Not callable by anon. Derives the user from `auth.uid()` |
| `create_wallet` | DEFINER | public, extensions | authenticated, service_role | Not anon |
| `set_price`, `set_trading`, `set_wallet_frozen`, `adjust_supply` | DEFINER | public | authenticated, service_role | Admin-only inside (`has_role`); tested: non-admin gets "Admins only." |
| `admin_stats`, `admin_wallets`, `record_integrity_check` | DEFINER | public | authenticated, service_role | Admin-only inside; tested |
| `has_role` | DEFINER | public | authenticated, service_role | Read-only |
| `ledger_append` | DEFINER | public, extensions | **service_role only** | Writes the ledger. See finding F1 |
| `handle_new_user` | DEFINER | public | service_role | Auth trigger; not callable by clients |
| `get_quote`, `current_price`, `ledger_stats`, `verify_ledger` | DEFINER | public (+extensions) | **anon**, authenticated, service_role | Read-only; callable by anon by design |
| `ledger_preimage`, `block_changes`, `ledger_block_changes` | invoker | public | PUBLIC | Pure helpers / trigger functions; no writes |

**Result:** no function callable by `anon` moves money or changes the ledger. Every function has an explicit `search_path`.

**Findings to decide**
- **F1 (recommend fixing before production):** `service_role` can call `ledger_append` directly, so anyone holding the service-role key could append arbitrary ledger rows. The app does not need that key at runtime (the built server bundle does not reference it; confirmed by the local secret-leak scan, section 1), and `execute_trade` runs `ledger_append` as its owner. Proposed new migration `0006`: `REVOKE EXECUTE ON FUNCTION ledger_append(...) FROM service_role;` and **do not provision a service-role key to the web app at all**. Needs your approval because it adds a migration.
- **F2:** `record_integrity_check` treats a `service_role` JWT claim as the scheduled-job identity. Scheduled runs will use `psql` on the server with the claim set for that one statement; no service-role key is issued.
- **F3:** There is no per-IP sign-up limit in the app (no anonymous sign-in by design). Nginx rate limiting on `/auth/v1/` is added in section 8.

## 3. Backend options (D1)

| | (a) Native binaries + systemd | (b) Docker Compose (Omicoin only) |
|---|---|---|
| What runs | Postgres (new cluster), GoTrue binary, PostgREST binary | `supabase/postgres`, `supabase/gotrue`, `postgrest/postgrest` containers, same images as local |
| RAM (estimate) | ~100–200 MB DB + ~40 MB GoTrue + ~30 MB PostgREST | ~350–500 MB total including the Docker daemon |
| Host change | none beyond new users/services | installs Docker (daemon, containerd, iptables rules) on a host serving six production apps |
| Main risks | GoTrue may not publish Linux binaries (unverified: it may be container-only, which would mean building from Go source); a bare Postgres needs a hand-written bootstrap for the Supabase-style roles, `auth.uid()` and an `extensions` schema, which I have **not yet proven**; shared-cluster option risks role-name collisions | Docker on a shared host (mitigated: bind only to 127.0.0.1, memory limits, log rotation, no `--network host`); about 450 MB more RAM |
| Reproducibility | needs a new bootstrap and re-proof | identical to the local stack that all tests ran on |

**Recommendation: (b).** The migrations, roles and `auth.uid()` come from the `supabase/postgres` image exactly as in local acceptance testing, and Omicoin gets its own Postgres in a container on `127.0.0.1:5433`, so the unknown Postgres on 5432 is never touched. If you do not want Docker on this host, the fallback is (a), but it needs one extra local gate first: prove a bare-Postgres bootstrap against a throwaway database with the real migrations and the full test suite.

## 4. Build and runtime

- **Runtime:** `node --env-file=/var/www/omicoin/.env .output/server/index.mjs` under PM2 (`omicoin-web`), `PORT=3012`, `HOST=127.0.0.1`. Nitro preset is `node-server` (confirmed in `.output/nitro.json`).
- **Node:** needs `^20.19 || >=22.12` for Vite/Nitro and `>=22.12` for TanStack Start. Install Node 22 for the deploy user only (nvm or fnm under `$HOME`), and point the PM2 entry at that interpreter. The system Node used by `orixs-web` is not touched. Do not run `pm2 restart all`; only `pm2 start|reload omicoin-web`.
- **Build on the server** from the exact SHA: `pnpm install --frozen-lockfile && pnpm build` with `NODE_OPTIONS=--max-old-space-size=2048` under `nice -n 10`. The server has no swap, so the audit must show at least ~3 GB available first. `VITE_*` values are baked in at this step and are public only: the site URL and the public anon key. **No service-role key and no JWT secret ever goes in a `VITE_*` variable or a browser-visible file.** The local secret-leak scan of the build output must be repeated on the server after the build (names/counts only).
- **Runtime env names** (values created on the server, never printed): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`. Optional: `OMICOIN_CRON_SECRET`, `OMICOIN_CRON_SECRET_PREVIOUS` (unused unless a cron endpoint is added). The web app gets **no** `SUPABASE_SERVICE_ROLE_KEY`.
- **Anon key:** a long-lived JWT with `role=anon`, signed with the server's `JWT_SECRET`. It is minted on the server by a one-line Node command that reads the secret from the env file and prints only the resulting public key.

## 5. Migration manifest (approved list; nothing else may run)

Order matters: `0001` reads `auth.users`, so GoTrue must have started once (it creates the `auth` schema) before any migration runs. The audit gate "auth.users exists" replaces the sleep loop used locally.

| # | File | sha256 (first 16) |
|---|---|---|
| 0000 | `0000_migration.sql` | `5ca3acf5aceefcf9` |
| 0001 | `0001_step2_security_treasury_prices_roles.sql` | `b7f04caffa5aa7e4` |
| 0002 | `0002_step3_account_wallets.sql` | `6d17eb275f4a436f` |
| 0003 | `0003_step4_quote_execute.sql` | `517a52bbccc83fed` |
| 0004 | `0004_step4_serialize_retries_and_config.sql` | `7ac94065ece6d4e2` |
| 0005 | `0005_step9_admin_controls_integrity.sql` | `afe03b8db647d4bd` |
| 0006 | *(proposed, F1; requires your approval)* | not yet written |

Rules: `pg_dump -Fc` backup before every run; run as the `postgres` role of the Omicoin container (not a cluster superuser: `supabase_admin` is the superuser and is not used); migrations are never run from app code; no blanket rollback. Recovery uses the backup after a migration-specific decision. `0000` inserts the genesis ledger row, so a migration run on a populated database is unsafe: never re-run a file already recorded in `public.schema_migrations`.

## 6. Linux identity and layout (DECIDED: `omicoin` is its own account, set up like kpyxal but unprivileged)

- **Account:** real user `omicoin`, private primary group `omicoin` (same name), home `/home/omicoin`, shell `/bin/bash`. Password locked. SSH login is **key-only** with the owner's own public key in `/home/omicoin/.ssh/authorized_keys` (`.ssh` 0700, file 0600). No private key is generated or printed for the owner, and kpyxal's keys are never reused.
- **Role:** owns the Omicoin source, runs the Omicoin PM2 app (own `PM2_HOME=/home/omicoin/.pm2`) and the backend services, and holds the Omicoin GitHub read-only deploy key and SSH host alias in its own `~/.ssh`.
- **No privileges:** no sudo, no root, not in `sudo`, `adm`, `docker` or any other group. It owns only `/var/www/omicoin` and its own services.
- **Isolation:** `omicoin` is not in group `kpyxal`, `kpyxal` is not in group `omicoin`, `www-data` is not added; neither account can read the other's files or keys. Nginx only proxies to localhost ports and has no `root`/`alias` into Omicoin paths.
- **Layout (all `omicoin:omicoin`):** `/var/www/omicoin` 0750; `app/` 0750 (Git checkout); `data/postgres/` 0700; `backups/` 0700; `run/` 0750 (socket, pid); `logs/` 0750; `env/` 0700 with env files 0600 (kept here instead of `/etc/omicoin` so `omicoin` owns everything it needs). Root-owned only: the systemd unit files and the Nginx server block.
- **sudoers line for kpyxal (`kpyxal ALL=(omicoin) NOPASSWD: ALL`): OPTIONAL**, since direct SSH login exists. Only installed if the owner asks.
- **Before anything is created:** the audit script checks that no user, group, directory, PM2 name, systemd unit, nginx file, Postgres database or role named `omicoin*` exists, and lists the UID/GID ranges in use. Creation commands (run as root, one block at a time) come after that output is reviewed.
- **Audit run:** only `deploy/vps_readonly_audit_omicoin.sh` is copied to kpyxal's home; the repo is NOT cloned into kpyxal's home.
- **Database layout:** own Postgres cluster in `data/postgres`, port 5433, systemd unit with `User=omicoin`; details once the GoTrue/PostgREST option (native or hybrid) is chosen.

## 7. Secrets (created on the server; never printed)

```bash
umask 077
install -d -m 0700 ~/omicoin-secrets
openssl rand -hex 32  > ~/omicoin-secrets/jwt_secret          # JWT secret shared by GoTrue + PostgREST
openssl rand -hex 24  > ~/omicoin-secrets/postgres_password
# Build /var/www/omicoin/env/backend.env from these files with a here-doc that references them,
# so the values go file-to-file and never to the terminal or this chat.
```
The env files are listed by **variable name only** in reports. Passwords and the JWT secret are never in the repo, shell history (use files, not command-line arguments), or logs.

## 8. Nginx, TLS and DNS

- **DNS (you do this in Hostinger hPanel > Domains > DNS zone, D6):** `A  omicoin.org -> <server public IPv4>` and `A  www.omicoin.org -> <same>` (or CNAME to the apex). The audit shows whether the names already resolve here.
- **TLS:** the audit lists how the existing sites reference certificates (`ssl_certificate` paths, certbot presence). I will use the same method; I will not assume Let's Encrypt until the audit confirms it.
- **New server block** `/etc/nginx/sites-available/omicoin.org` (symlinked into `sites-enabled`), same-origin gateway like `docker/nginx.conf`:

```nginx
limit_req_zone $binary_remote_addr zone=omicoin_auth:10m rate=10r/m;   # in http{} via conf.d/omicoin-ratelimit.conf

server {
  server_name omicoin.org www.omicoin.org;
  # listen/ssl lines added after the TLS step; HTTP->HTTPS redirect; www -> apex redirect

  location ^~ /auth/v1/admin  { return 403; }                     # never expose the admin API
  location /auth/v1/ {                                            # GoTrue
    limit_req zone=omicoin_auth burst=20 nodelay;
    proxy_pass http://127.0.0.1:9999/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
  }
  location /rest/v1/ {                                            # PostgREST
    proxy_pass http://127.0.0.1:3013/;
    proxy_set_header Host $host;
  }
  location / {                                                    # Nitro under PM2
    proxy_pass http://127.0.0.1:3012;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
  }
  client_max_body_size 1m;
}
```
No CORS headers (same-origin), unlike local. Test with `sudo nginx -t`, then `sudo systemctl reload nginx`. **Never restart.** Ports 3012, 3013 and 9999 are proposals; the audit confirms they are free, and 5433 is used for the Omicoin Postgres container on loopback.

## 9. Services

- **Compose (option b, written and validated locally):** [docker-compose.prod.yml](docker-compose.prod.yml), started with `docker compose -f deploy/docker-compose.prod.yml --env-file /var/www/omicoin/env/backend.env up -d`: no Mailpit, no gateway; pinned image versions; every port bound to `127.0.0.1`; `mem_limit` on each container; `restart: unless-stopped`; json-file log rotation; real SMTP (`GOTRUE_SMTP_*` from your D4 answer); `GOTRUE_SITE_URL` and `API_EXTERNAL_URL` = `https://omicoin.org`; `GOTRUE_MAILER_AUTOCONFIRM=false`, anonymous sign-in off, as local. Data in a named volume.
- **PM2:** one entry `omicoin-web` (cwd `/var/www/omicoin`, port 3012). `pm2 save` only after confirming the saved list still contains the existing apps unchanged.
- **Scheduled jobs:** (1) nightly `pg_dump -Fc` to `/var/backups/omicoin` with 14-day retention; (2) daily integrity check via [integrity-check.sh](integrity-check.sh) (calls `record_integrity_check('scheduled')`). Scripts: [backup.sh](backup.sh), [migrate.sh](migrate.sh) (manifest-gated, backs up first), [migration-manifest.txt](migration-manifest.txt) (full sha256). `migrate.sh` was tested locally: clean run, tampered file refused, unlisted file refused. Both run as the deploy user's crontab; no other cron is touched.

## 10. Phase C commands (run only after approval of each step)

1. **Deploy key + alias:** `ssh-keygen -t ed25519 -f ~/.ssh/omicoin_deploy -N ""`; add a `Host github-omicoin` block (`IdentityFile ~/.ssh/omicoin_deploy`, `IdentitiesOnly yes`); you add `omicoin_deploy.pub` to the repo's **Deploy keys** as read-only. The private key is never printed.
2. **Clone at the exact SHA:** `git clone git@github-omicoin:adminctrlchecks/OmiCoin_001.git /var/www/omicoin && cd /var/www/omicoin && git checkout --detach <reviewed-SHA>`, then `git rev-parse HEAD` must equal the SHA you approved.
3. **Env, start backend, wait for `auth.users`, backup, migrate (manifest only), build, start PM2.**
4. **Nginx enable + reload; certificate.**
5. **Health gates** (section 11), then write `OMICOIN-DEPLOYMENT-REPORT.md`.

## 11. Gates (stop and report on the first failure; no retries, no cache clears)

1. `GET /` returns 200; key public pages (`/ledger`, `/coin`, `/trade`) return 200.
2. An anonymous call to a protected REST endpoint is rejected (for example `POST /rest/v1/rpc/execute_trade` as anon returns an error, and a direct table write returns 401/403).
3. `/auth/v1/admin/*` returns 403 from the public internet.
4. Sign-up sends a real email through the chosen SMTP; confirm; sign-in works.
5. One test trade through `execute_trade` completes; `verify_ledger()` is ok and the wallet/treasury figures balance.
6. The concurrency script (`src/test/step4-concurrency.mjs`) passes against the **new server DB using only temporary accounts**, and its guarded tail-only cleanup restores the ledger byte-for-byte. It is never run against real user data.
7. Logs for Node, GoTrue, PostgREST and Nginx show no errors.
8. No root-owned files in `/var/www/omicoin`; no world-writable paths.
9. Existing sites: status and latency match the audit baseline; `orixs-web` and all other PM2 apps unchanged (compare `pm2 jlist` names/uptimes before and after).
10. Secret-leak scan of the server build output: no server secret in `.output` (counts only).

## 12. Rollback — DO NOT RUN UNLESS BROKEN (removes only the omicoin account and its own paths; confirm each path with ls first)

```bash
sudo -iu omicoin pm2 delete omicoin-web                  # only this entry, in omicoin's own PM2
sudo systemctl disable --now omicoin-postgres omicoin-auth omicoin-rest   # only these units (if present)
sudo rm -f /etc/systemd/system/omicoin-*.service /etc/nginx/sites-enabled/omicoin.org && sudo systemctl daemon-reload
sudo nginx -t && sudo systemctl reload nginx
ls -ld /var/www/omicoin /home/omicoin                    # CONFIRM these are the right paths, then:
sudo pkill -u omicoin; sudo userdel -r omicoin           # removes the user and /home/omicoin (the -r mail spool warning is harmless)
sudo groupdel omicoin
sudo rm -rf /var/www/omicoin
sudo rm -f /etc/sudoers.d/omicoin-run-as                 # only if that optional file was created
```
`/var/www/omicoin/backups` is deleted by this block: copy any backup you want to keep elsewhere first.
Never: reboot, `git reset --hard`, blanket migration rollback, cache flushes, restarting Nginx/Docker/PM2 as a whole, or touching other apps' directories.

## 13. Open items before Phase C

- Your approval or changes for D2, D3, D5 (migration `0006`) and D7.
- The audit output from `deploy/vps_readonly_audit_omicoin.sh` (it also records the baseline latency of the existing sites).
- Approval to push the local commit to GitHub.
