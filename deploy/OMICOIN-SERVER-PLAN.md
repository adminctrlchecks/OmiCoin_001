# Omicoin: server plan (omicoin.org on the existing Hostinger VPS)

Status: PLAN ONLY. Nothing below has been run on the server except the read-only audit, the creation of the `omicoin`
account/group, the `/var/www/omicoin` folders (owner `omicoin`) and the DNS records. Every step that changes the server,
GitHub or DNS is run by the owner, one block at a time, after approval.

## 1. Hard rules
- Omicoin is a NEW app beside the existing ones. Never change, redeploy, restart or overwrite an existing app; never reboot;
  never touch `/var/www/dev`, `master`, `talent`, `africa`, `insurance`, `construction`, `orixs-web`, `orixs`, `woo-test`.
- Never read or print `.env` values, passwords, keys or secret-bearing logs (variable NAMES only).
- No `chmod -R 777`, no `git reset --hard`, no cache flushes, no blind retries. A failing check is reported, never hidden by
  restarting services or clearing caches.
- Omicoin gets its own directory, account, Postgres cluster, database, roles, env files, Nginx block, port, PM2 entry and domain.
  Nothing is shared with another app's database, and the shared Postgres on 5432 is never touched.
- Back up (`pg_dump`) before every migration run. Migrations run as a non-superuser from the approved manifest, never from app code.
- Reload Nginx with `nginx -t` then `reload`, never `restart`.

## 2. Decisions (recorded)
| # | Decision | Value |
| --- | --- | --- |
| D1 | Domain / DNS | `omicoin.org` (+ `www` CNAME). Hostinger DNS, done: `A @ → 187.127.185.105`, `CNAME www → omicoin.org` |
| D2 | Identity | real user + private group `omicoin` (UID 1001 / GID 1002), `/home/omicoin`, `/bin/bash`, password locked, SSH key login only, no sudo, no extra groups; separate from `kpyxal` in both directions. Done and verified |
| D3 | Database | OWN PostgreSQL 16 cluster in `/var/www/omicoin/data/postgres`, `127.0.0.1:5433`, systemd unit `omicoin-postgres` (`User=omicoin`, `MemoryMax=1G`). The packaged default cluster and port 5432 are not touched |
| D4 | No third-party backend | no Supabase, GoTrue or PostgREST. The Node server signs users in and is the only database client. No Docker on the server |
| D5 | Sign-up email | SMTP provider deferred. Changed after launch testing: `REQUIRE_EMAIL_CONFIRMATION=false` in `env/app.env` makes sign-up store the account as confirmed and sign in directly (no email step; password reset by email does not work yet). Set it back to `true` when SMTP exists; `deploy/confirm-user.sh` confirms an account by hand |
| D6 | Build | on the server from the exact commit, as `omicoin`, with its own pnpm and PM2 (pinned versions installed under `/home/omicoin`, asked before any download) |
| D7 | Release model | reviewed local commit → GitHub → server fetches the exact SHA (read-only deploy key owned by `omicoin`, own SSH host alias) → gates |
| D8 | Migration `0006` | included for the function review below; applied only after the owner approves the review |

## 3. Layout (all `omicoin:omicoin`)
```
/var/www/omicoin            0750
  app/                      0750   Git checkout (Nitro build)
  data/postgres/            0700   PostgreSQL data directory
  backups/                  0700   pg_dump backups
  run/                      0750   PostgreSQL unix socket
  logs/                     0750   PostgreSQL, app, integrity-check logs (rotated)
  env/                      0700   db.env (migrations/backups), app.env (web server): files 0600, never printed
/home/omicoin/.ssh          0700   authorized_keys 0600 (owner's key), deploy key 0600 + host alias
```
Root-owned only: `/etc/systemd/system/omicoin-postgres.service` and the Nginx server block. Nothing under `data/`, `backups/`,
`run/` or `env/` is ever served: Nginx only proxies to a localhost port and has no `root` or `alias` into these folders.
Note: `/var/www` itself is mode 777 on this server (pre-existing); the owner decides separately whether to add the sticky bit.

## 4. Database cluster
- `initdb` as `omicoin`: `--auth-local=scram-sha-256 --auth-host=scram-sha-256 -U postgres --pwfile=<file> --encoding=UTF8 --locale=C.UTF-8 --data-checksums`.
  No `trust`, no `peer`. The superuser password is generated on the server into a 0600 file, never printed.
- [postgresql.omicoin.conf](native/postgresql.omicoin.conf): `listen_addresses='127.0.0.1'`, `port=5433`, socket in `/var/www/omicoin/run`
  (0700), `max_connections=50`, `shared_buffers=256MB`, `effective_cache_size=2GB`, `work_mem=4MB`, `maintenance_work_mem=64MB`,
  `synchronous_commit=on`/`fsync=on` (it is a ledger), logging to `/var/www/omicoin/logs` (daily, 7 days).
  Why these numbers: the server has 16 GB, ~13 GB available and no swap. 256 MB of shared buffers plus 50 connections at 4 MB per sort
  stays well under the unit's hard ceiling `MemoryMax=1G`, and the other apps keep their memory.
- [pg_hba.omicoin.conf](native/pg_hba.omicoin.conf): `scram-sha-256` for the socket and `127.0.0.1/32` only.
- [omicoin-postgres.service](native/omicoin-postgres.service): `User=omicoin`, `Restart=on-failure`, `MemoryHigh=800M`, `MemoryMax=1G`,
  sandboxed (`ProtectSystem=strict`, writes only to its three folders). It does not use the shared `postgresql` service.
- Validated: a throwaway container created with the same `initdb` flags, config and hba accepted scram-only logins, rejected a
  passwordless login, bound to `127.0.0.1:5433`, and ran the bootstrap SQL.

## 5. Roles and bootstrap (run once, as the cluster superuser)
[00-roles.sql](native/00-roles.sql), then `CREATE DATABASE omicoin OWNER omicoin_owner`, then [01-database.sql](native/01-database.sql).
| Role | Login | Purpose |
| --- | --- | --- |
| `postgres` | yes (socket, scram) | cluster superuser, administration only; the app never uses it |
| `omicoin_owner` | yes | owns the database and every object; runs the approved migrations; NOT a superuser |
| `omicoin_app` | yes, NOINHERIT | the only login the web server uses. No rights on `public`; can only `SET ROLE anon`/`authenticated`; limited DML on `auth.*` |
| `anon`, `authenticated` | no | internal roles the migrations grant to (signed out / signed in) |
| `service_role` | no | compatibility name the migrations grant to; nobody can log in as it and `omicoin_app` cannot switch to it |

Passwords for the three login roles are generated on the server, written to 0600 files and applied with `ALTER ROLE` without printing.
Privilege boundaries tested locally: `omicoin_app` cannot read `public`, `anon` cannot read `auth.users`/wallets or call `execute_trade`/`ledger_append`,
`authenticated` cannot read `auth.*`, and `omicoin_app` cannot `SET ROLE service_role`.

## 6. Migrations (manifest-gated)
[migration-manifest.txt](migration-manifest.txt) pins the SHA-256 of `0000` to `0007`. [migrate.sh](migrate.sh) refuses any file not in the
manifest or with a different hash, skips files already recorded in `public.schema_migrations`, takes a backup first, runs each file in one
transaction as `omicoin_owner`, and stops at the first error. No blanket rollback exists or is wanted: restore from the pre-run backup instead.
`0006` revokes `service_role` EXECUTE on `ledger_append`; `0007` adds the sign-in tables `auth.sessions`, `auth.tokens`, `auth.throttle`;
`0008` revokes every right `service_role` still held in `public` (the first migrations had granted it ALL on each table and EXECUTE on five functions; it is NOLOGIN and unreachable, so this removes a latent trap, not a live hole). After 0008 it keeps only the PUBLIC read-only helpers.
Tested locally on plain PostgreSQL 16: a clean run applies all 8, a second run says "nothing pending", a tampered file is refused, an unlisted file is refused.

## 7. SECURITY DEFINER / function review (before the first apply)
Every function in `public` and `auth`, with who can EXECUTE it after migrations `0000`–`0007` on a clean PostgreSQL 16 (owner of all: `omicoin_owner`):
| Function | Kind | EXECUTE | Notes |
| --- | --- | --- | --- |
| `execute_trade`, `create_wallet` | DEFINER | authenticated | sign-in required; use `auth.uid()`, no address/secret parameter; the wallet needs a confirmed email |
| `get_quote` | DEFINER | anon, authenticated | read-only |
| `has_role` | DEFINER | authenticated | |
| `set_price`, `set_trading`, `set_wallet_frozen`, `adjust_supply`, `admin_stats`, `admin_wallets` | DEFINER | authenticated | each checks `has_role(auth.uid(),'admin')` and writes the append-only `audit_log`; non-admins are rejected (tested) |
| `record_integrity_check` | DEFINER | authenticated | admin only, or a scheduled run by the owner role |
| `ledger_append` | DEFINER | nobody (owner only) | reachable only through `execute_trade`/`set_price`/`create_wallet`; `0006` makes the `service_role` revoke explicit (already absent on plain PostgreSQL, so it is defence in depth) |
| `handle_new_user` | DEFINER trigger | nobody | creates the profile and the `user` role on sign-up |
| `ledger_stats`, `verify_ledger`, `current_price` | DEFINER, read-only | PUBLIC | read only already-public data; anon statements are capped at 3 s |
| `ledger_preimage`, `block_changes`, `ledger_block_changes` | invoker | PUBLIC | pure function / append-only triggers |
| `auth.uid()` | invoker | omicoin_app, anon, authenticated | reads the verified user id the server sets per transaction |

No anon-callable function moves money or changes the ledger. Findings open: none.

## 8. Web server, secrets, Nginx, TLS
- **Env files** (names only): `env/db.env` = `PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD` (for `omicoin_owner`: migrations, backups, integrity check);
  `env/app.env` = `DATABASE_URL` (for `omicoin_app`), `SITE_URL`, `PORT`, `HOST`, `NODE_ENV`, and later `SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS MAIL_FROM`.
  There are no `VITE_*` settings; the browser bundle contains no secret (scanned).
- **PM2 (own home):** entry `omicoin-web`, `node --env-file=/var/www/omicoin/env/app.env .output/server/index.mjs`, `PORT=3012`, `HOST=127.0.0.1`,
  run as `omicoin` with `PM2_HOME=/home/omicoin/.pm2`. The existing `orixs-web` entry is never touched.
- **Nginx** (`/etc/nginx/sites-available/omicoin.org`): `server_name omicoin.org www.omicoin.org`; `www` redirects to the apex; port 80 redirects to
  443; `location / { proxy_pass http://127.0.0.1:3012; }` with `proxy_set_header X-Forwarded-For $remote_addr` (overwrites, so a client cannot spoof its
  address for the rate limits), `X-Forwarded-Proto`, `Host`; no `root`/`alias`. Added with `nginx -t` then `reload`.
- **TLS:** Certbot 2.9.0 is installed; as root I will first look at how the existing sites reference certificates and use the same method. DNS already
  points at this server, which a certificate request needs.
- **Logging in as `omicoin`:** direct SSH with its own key (`ssh -i ~/.ssh/omicoin_vps omicoin@<server>`); verified working.
- **Backups:** `deploy/backup.sh` daily at 03:05 from omicoin's crontab → `/var/www/omicoin/backups`, 14-day retention. **A backup on the same disk does not
  protect against losing the server.** An off-server copy is recommended (for example an encrypted push to storage you own); it is NOT set up without your approval.
- **Integrity check:** `deploy/integrity-check.sh` daily at 03:17 from omicoin's crontab.

## 9. Phase C: owner-run blocks, one at a time, after approval (each shown with a line-by-line explanation)
1. Read-only: confirm the `initdb` binary path, port 5433 free, disk and RAM.
2. Copy `deploy/native/` to the server with `scp` (the repo is never cloned into `kpyxal`'s home).
3. As `omicoin`: `initdb`, install conf + hba, set permissions; as root: install the unit, `daemon-reload`, `enable --now omicoin-postgres`.
4. As `omicoin`: generate secrets into 0600 files; run `00-roles.sql`, create the database, `01-database.sql`; set role passwords.
5. Deploy key: generate for `omicoin`, the owner adds the PUBLIC half as a read-only key on the GitHub repo, SSH host alias, test `ssh -T`.
6. As `omicoin`: `git clone` + `git checkout <exact SHA>`; install pinned pnpm/PM2 under `/home/omicoin` (asks first); `pnpm install --frozen-lockfile`; `vite build`.
7. Show the section 7 review again, get approval, then `bash deploy/migrate.sh` (backup → apply). Restore test of the dump into a throwaway database.
8. `pm2 start` the app under omicoin's own PM2; `curl` localhost checks.
9. As root: Nginx block, `nginx -t`, `reload`; certificate; HTTPS checks.
10. Gates (below), then write `OMICOIN-DEPLOYMENT-REPORT.md` with release ref, deployed SHA, rollback SHA, backup location and gate results.

## 10. Gates (stop and report at the first failure)
1. Deployed SHA equals the approved SHA. 2. `omicoin-postgres` active, listening on `127.0.0.1:5433` only, scram only, `MemoryMax` set.
3. Applied migrations equal the manifest. 4. `integrity-check.sh` says `ok=true`. 5. `/`, `/ledger`, `/coin`, `/auth` return 200 locally and over HTTPS.
6. Account flow: sign-up (signs straight in while `REQUIRE_EMAIL_CONFIRMATION=false`, else manual confirm) → wallet → one test buy → ledger verifies → sign-out → sign-in.
7. Privilege test as `omicoin_app`/`anon`/`authenticated` matches section 5. 8. Existing sites return the same status codes as the audit baseline and `nginx -t` is clean.
9. No secret in the browser bundle, logs or git; env files are 0600; no world-writable path created by Omicoin. 10. Backup written; restore into a throwaway database succeeds.

## 11. Rollback: DO NOT RUN UNLESS BROKEN (removes only Omicoin; confirm each path with `ls` first)
```bash
sudo -iu omicoin pm2 delete omicoin-web                   # only this entry, in omicoin's own PM2
sudo systemctl disable --now omicoin-postgres              # stops ONLY Omicoin's database
sudo rm -f /etc/systemd/system/omicoin-postgres.service /etc/nginx/sites-enabled/omicoin.org && sudo systemctl daemon-reload
sudo nginx -t && sudo systemctl reload nginx
ls -ld /var/www/omicoin /home/omicoin                      # CONFIRM these are the right paths, then:
sudo pkill -u omicoin; sudo userdel -r omicoin             # removes the user and /home/omicoin
sudo groupdel omicoin
sudo rm -rf /var/www/omicoin                               # data, backups, logs, env: copy any backup you want to keep elsewhere FIRST
```
Never: reboot, `git reset --hard`, a blanket migration rollback (restore the pre-migration dump instead), cache flushes, restarting Nginx/PM2 as a whole,
or touching other apps' directories.

## 12. Open items
- Owner's go-ahead to push the new commits to GitHub; the owner adds the read-only deploy key on the repo.
- Owner approves the section 7 review (including `0006`).
- SMTP provider and sender (needed for public sign-up).
- Off-server backup destination (optional, never set up without approval).
- Whether to add the sticky bit to `/var/www` and tighten the other world-writable folders (separate, optional, affects other apps).
