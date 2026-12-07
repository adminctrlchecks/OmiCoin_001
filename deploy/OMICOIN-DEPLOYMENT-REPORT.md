# Omicoin deployment report

Date: 2026-12-07. Site: https://omicoin.org (VPS `orixs`, 187.127.185.105). No secret values appear in this file.

## Release
| Item | Value |
| --- | --- |
| Release ref | GitHub `adminctrlchecks/OmiCoin_001`, branch `main` |
| Approved / deployed SHA | `c2c28a2cf16e539437c8159a92fb1631656ca7c0` |
| Rollback SHA | `919c5666a038d0f5069f86b814bd84542b605534` (previous server release; `da96d9c` is the earlier one) |
| Migrations | 0000 to 0008, applied from `deploy/migration-manifest.txt` as `omicoin_owner` (non-superuser) |
| Backups | `/var/www/omicoin/backups` (190810, 191250, 195626, 20261207T030501 cron, 20261207T032043 pre-reset) |
| Process | `omicoin-web` under the `omicoin` user's own PM2 (persisted by `pm2-omicoin.service`); Postgres 16 own cluster `omicoin-postgres` on 127.0.0.1:5433 |

The deployed-SHA line is the SHA the owner was told to check out. The owner reported running the deploy blocks, but the
printed `git rev-parse HEAD` output has not been seen. Confirm it with:
`runuser -l omicoin -c 'cd /var/www/omicoin/app && git rev-parse HEAD && pm2 status'`.
The live home page does show the changes made in this release (no "Built for everyone" section, no top bar, no footer disclaimer, new banner).

## Changes since the first release (919c566)
Direct sign-up with `REQUIRE_EMAIL_CONFIRMATION=false` and a repeat-password field; short 16-hex transaction ID (full SHA-256 stays the real ID);
clean ledger reset with a new genesis; owner password-reset script `deploy/set-password.sh`; home page copy and layout trims; wallet history fix
(request limit 500, the server maximum, plus an error message instead of an endless placeholder).

## Gates (section 10 of `OMICOIN-SERVER-PLAN.md`)
Status is what this session can support. "Open" means not shown to have passed; it is not a failure.

| # | Gate | Status |
| --- | --- | --- |
| 1 | Deployed SHA equals approved SHA | Open: deploy output not yet seen (see above) |
| 2 | Postgres active, 127.0.0.1:5433 only, scram only, MemoryMax set | Passed earlier in the rollout; the cluster was restarted once after the shared-memory fix (`dynamic_shared_memory_type = mmap`) |
| 3 | Applied migrations equal the manifest | Passed when 0000 to 0008 were applied; no migration since |
| 4 | `integrity-check.sh` ok=true | Scheduled by cron; re-run after the ledger reset was clean; re-run once more after this deploy |
| 5 | `/`, `/ledger`, `/coin`, `/auth` return 200 | `/` confirmed live today; re-check the others after this deploy |
| 6 | Account flow | Sign-up, wallet and a buy work for the owner's account (wallet shows 600 OMI, $9,397.00). Sign-out then sign-in on the real account is still open |
| 7 | Privilege test | Run earlier; migration 0008 later removed leftover `service_role` rights |
| 8 | Existing sites unchanged, `nginx -t` clean | Open: re-run `nginx -t` and the audit-baseline status codes |
| 9 | No secret in bundle, logs or git; env files 0600 | Env files are 0600; no `VITE_*` settings exist; browser-bundle scan not repeated |
| 10 | Backup written; restore test | Backups listed above; restore into a throwaway database not repeated in this session |

## Access
- Admin: `vusalashivakumar@gmail.com` holds the `admin` role (granted by manual SQL, 2026-12-07). `/admin` has not been clicked through yet.
- Other account: `helloclaude21@gmail.com` is a normal user.

## Open items
1. Confirm the deployed SHA and re-run gates 1, 4, 5, 8 and 10.
2. Click through `/admin` and the sign-out/sign-in check.
3. SMTP provider and sender; then set `REQUIRE_EMAIL_CONFIRMATION=true` and the `SMTP_*` values in the server env file.
4. Off-server backup destination (backups currently live only on this VPS).
5. Optional: a sudoers line for the deploy user; cleanup of old local Supabase containers (ask first).
6. Pre-existing and not Omicoin's: world-writable folders under `/var/www` for other apps; `StartLimitIntervalSec` warnings on ctrlchecks units.
7. Known gaps are listed in `README.md` (no 2FA, length-only password rule, per-IP rate limits, no sitemap).

## Rollback
Redeploy the rollback SHA (`git checkout --detach 919c566…`, install, build, `pm2 restart omicoin-web`). For data, restore the pre-change dump from the backups folder;
never run a blanket migration rollback. Full removal steps are in section 11 of `OMICOIN-SERVER-PLAN.md` (only if broken).
