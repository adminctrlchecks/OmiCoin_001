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

## Release log

### 2026-12-11: `feefc52`, coin icon in tables
| Item | Value |
| --- | --- |
| Deployed SHA | `feefc521b924b95200f5c81663a04ac2b4c66e2b` (server `git rev-parse HEAD` checked after checkout) |
| Rollback SHA | `c2c28a2cf16e539437c8159a92fb1631656ca7c0`, the server HEAD before this release (this also confirms gate 1 for the 12-07 release) |
| What changed | Coin icon + bold number replaces "N OMI" in the transaction table (home, ledger, wallet, trade) and the admin wallets table (`CoinAmount` component); admin column "OMI" renamed "Coins". Also ships `335b3c2` (this report file) |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo; run locally on the exact SHA: `tsc` ok, vitest 36/36, `vite build` ok |
| Build | as `omicoin`, in `/home/omicoin/build-feefc52` from `git archive`, with `corepack pnpm@11.21.0` (the version of the first install); then `.output` swapped in and `pm2 restart omicoin-web` (no env change, so no `--update-env`, no `pm2 save` needed). The site served the old build until the swap |
| Backups | previous build: `/home/omicoin/release-backups/output-c2c28a2/` and `output-c2c28a2-20261211T091457Z.tar.gz`; database: daily dumps (no data change in this release) |
| Checks | before the swap, the new build on `127.0.0.1:3019`: `/ /ledger /coin /auth` 200. After restart: PM2 online, restarts 6 → 7 and steady 16 s later, logs clean; `127.0.0.1:3012` and `https://omicoin.org` `/ /ledger /coin /auth` 200; `www` 301 → apex; 16/16 home-page assets 200; home HTML and a browser view show the coin icon, no console errors |
| Not verified | admin wallets table (needs an admin sign-in); signed-in wallet and trade lists (same component as the home table); gates 4, 8, 10 not re-run (no data, Nginx or backup change) |

Rollback: `cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-c2c28a2 .output && git checkout --detach c2c28a2cf16e539437c8159a92fb1631656ca7c0 && pm2 restart omicoin-web`

Server changes made during this release, besides the code:
- New deploy key `omicoin-deploy` (`SHA256:OUCUsXo0Cpd1QCXn656+0CHZ8yoPX/iVUA7A0Q6vilg`, local `~/.ssh/omicoin_deploy`, passphrase-protected) added to `/home/omicoin/.ssh/authorized_keys` by the owner. The old `omicoin-vps` key (`SHA256:8yaSvC3SlGM7a2miS8WRbXRR9hzuqJgTRn7QhuuOhgg`) is still listed, but its passphrase is lost: remove that line.
- A bare `pnpm -v` during preflight made Corepack download pnpm 12.29.0 and make it the default; reverted (`corepack install -g pnpm@11.21.0`, 12.29.0 removed from the cache). `/usr/bin/pnpm` is the Corepack shim and `package.json` has no `packageManager` pin, so always call `corepack pnpm@11.21.0`.

### 2026-12-11: `2a3dd63`, site copy rewrite
| Item | Value |
| --- | --- |
| Deployed SHA | `2a3dd6364b3a97d10137efda7f17db52afa661f1` (server `git rev-parse HEAD` after checkout) |
| Rollback SHA | `feefc521b924b95200f5c81663a04ac2b4c66e2b` |
| What changed | `c6e0a8f` banner subtitle removed; `0cbd859` hero reads "A secure digital coin for a transparent market"; `3964713` copy rewritten on every screen (home page restructured: hero, supply figures, "Built to be trusted", three-step "Get started", "Open by default" transparency section); `2a3dd63` the test-amount note ("Test amount: not real money and can't be withdrawn.") shows only under the Wallet total and in the Buy / Sell balances box, Terms and Disclaimer keep a factual description. Also ships `1cbb0ab` (release log) |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo; run locally on the same code before each commit: `tsc` ok, vitest 36/36, `vite build` ok |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s` (the deploy key was locked): same method as `feefc52`, i.e. build in `/home/omicoin/build-2a3dd63` from `git archive` with `corepack pnpm@11.21.0`, test run on `127.0.0.1:3019`, then `.output` swapped in and `pm2 restart omicoin-web` |
| Backups | previous build: `/home/omicoin/release-backups/output-feefc52/` and `output-feefc52-20261211T131526Z.tar.gz` |
| Checks | owner's run: test run `/ /ledger /coin /auth` 200; after restart PM2 online, restarts 7 → 8, `127.0.0.1:3012` all four 200. Checked from here: `https://omicoin.org` `/ /ledger /coin /auth /trade /learn /terms /disclaimer` 200, `www` 301 → apex, 16/16 home-page assets 200; home page shows the new hero, sections and banner, no notice wording, footer "© 2026 Omicoin", 4 coin-icon cells; Sign in and Create account show the new text; no console errors |
| Not verified | Wallet page and the Buy / Sell balances box with the test-amount note (need a sign-in); PM2 restart count was not re-checked after the first 8 s |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-feefc52 .output && git checkout --detach feefc521b924b95200f5c81663a04ac2b4c66e2b && pm2 restart omicoin-web'`

### 2026-12-11: `9ab0482`, Buy / Sell summary without the per-OMI price
| Item | Value |
| --- | --- |
| Deployed SHA | `9ab0482359f298413245960b893559592a41273e` (server `git rev-parse HEAD` after checkout) |
| Rollback SHA | `2a3dd6364b3a97d10137efda7f17db52afa661f1` |
| What changed | `9ab0482` removes the "Price" row from the Buy / Sell order summary (one line in `src/routes/trade.tsx`); the per-OMI price stays in the page intro and the confirmation receipt |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo; run locally on the same code before the commit: `tsc` ok, vitest 36/36, `vite build` ok |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s` (deploy key locked), same method as `2a3dd63` (build in `/home/omicoin/build-9ab0482`, test run on `127.0.0.1:3019`, `.output` swapped, `pm2 restart omicoin-web`) |
| Backups | previous build: `/home/omicoin/release-backups/output-2a3dd63/` and `output-2a3dd63-20261211T133446Z.tar.gz` |
| Checks | owner's run: test run `/ /ledger /coin /auth` 200; after restart PM2 online, restarts 8 → 9, `127.0.0.1:3012` all four 200. Checked from here: `https://omicoin.org` `/ /ledger /coin /auth /trade` 200, 17/17 Buy / Sell assets 200; live order summary shows Subtotal, Fee (0.5%), You pay, Quote valid until |
| Known issue (not from this release) | `/trade` logs React hydration error #418 when signed out: the server renders the disabled submit button and the browser renders the "Sign in to trade" link (`ready && !user` from `useSession`, present since `ab64129`). The page recovers by re-rendering on the client; to be fixed separately |
| Not verified | signed-in Buy / Sell and Wallet; PM2 restart count was not re-checked after the first 8 s |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-2a3dd63 .output && git checkout --detach 2a3dd6364b3a97d10137efda7f17db52afa661f1 && pm2 restart omicoin-web'`

### 2026-12-11: `9d5b500`, Buy / Sell hydration fix
| Item | Value |
| --- | --- |
| Deployed SHA | `9d5b500359debac857a4dc85b376288e32f8c499` (server `git rev-parse HEAD` after checkout) |
| Rollback SHA | `9ab0482359f298413245960b893559592a41273e` |
| What changed | `a9232f5` `useSession` reports "not known yet" until the calling component has hydrated (router `useHydrated`), so the browser's first render matches the server HTML; fixes React error #418 on `/trade` when signed out. Also ships `9d5b500` (release log) |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo; run locally before the commit: `tsc` ok, eslint ok, vitest 36/36, `vite build` ok; dev server and local production build loaded fresh several times with no console errors |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s` (deploy key locked), same block as `9ab0482` |
| Sequence | 1) deployed `9d5b500` (backup `output-9ab0482-20261211T134216Z.tar.gz`, test run 200, PM2 online restarts=10, local 200); 2) the rollback command was pasted straight after by mistake: build `9ab0482` restored, HEAD `9ab0482`, PM2 restarted (restarts=11), site served the old bundle `index-BxTkf6zP.js` with #418 again; 3) deploy block re-run (backup `output-9ab0482-20261211T134456Z.tar.gz`, test run `/ /ledger /coin /auth` 200, PM2 online restarts=12, local 200, HEAD `9d5b500`) |
| Backups | previous build: `/home/omicoin/release-backups/output-9ab0482/` and the two `output-9ab0482-*.tar.gz` above |
| Checks | `https://omicoin.org` `/ /ledger /coin /auth /trade /learn` 200, `www` 301, assets 17/17 (home) and 18/18 (`/trade`) 200; new bundle `index-C-qqPZc7.js`; `/trade` signed out shows "Sign in to trade" and the full summary, no console errors from the new bundle over several fresh loads (only #418 entries from earlier loads of the old bundle); request rate normal (one poll per 5 s). Right after the restart the first server-function replies took about 1.1 s and one asset fetch without a timeout stalled; a re-check with timeouts was fast (page 0.6 to 0.9 s, 18/18 assets 200) |
| Not verified | signed-in Buy / Sell and Wallet; PM2 restart count was not re-checked after the first 8 s |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-9ab0482 .output && git checkout --detach 9ab0482359f298413245960b893559592a41273e && pm2 restart omicoin-web'`

### 2026-12-11: `e0cd288`, transaction tables show per-transaction values only
| Item | Value |
| --- | --- |
| Deployed SHA | `e0cd2888b786baf0240bc6a8ce36e2f32d891f2b` |
| Rollback SHA | `9d5b500359debac857a4dc85b376288e32f8c499` |
| What changed | `e0cd288` transaction tables (Ledger, Home, Wallet, Buy / Sell) drop the Price and Fee columns and hide the genesis record; price, fee and balances after stay on the transaction page and in the CSV. Adds `src/test/tx-table.test.tsx`. Also ships `b208d46` (release log) |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo; run locally before the commit: `tsc` ok, eslint ok, vitest 39/39 (3 new; they fail against the old table), `vite build` ok |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s` (deploy key locked), same block as `9d5b500`; expected backup `/home/omicoin/release-backups/output-9d5b500/` plus `output-9d5b500-<UTC>.tar.gz` |
| Checks (from here) | the owner did not share the server output, so PM2 status, restart count, test-run results and server HEAD were not seen. Public site: new bundle `index-DPnEY7bE.js`; `/ /ledger /coin /auth /trade` 200, `www` 301; Ledger table columns Transaction ID, Type, Wallet, Amount, Total, Time with 4 rows and no genesis row; Home table the same columns, 4 rows; no console errors from the new bundle. During the checks this machine's connection was slow (server functions 0.2 to 2.5 s with spikes to 18 s, 394 KB bundle in 2.7 to 7.2 s, some asset fetches hit a 20 s timeout, first `www` check timed out); a reference site (cloudflare.com, 1.4 MB in 4.7 to 8.8 s) was equally slow, so this was not attributed to the server |
| Not verified | server-side output listed above; signed-in Wallet and Buy / Sell tables |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-9d5b500 .output && git checkout --detach 9d5b500359debac857a4dc85b376288e32f8c499 && pm2 restart omicoin-web'`

### 2026-12-11: `cf145ed`, Coin page without the price-governance section
| Item | Value |
| --- | --- |
| Deployed SHA | `cf145ed18c793a42d75106b60939a1b2e07e0719` |
| Rollback SHA | `e0cd2888b786baf0240bc6a8ce36e2f32d891f2b` |
| What changed | `5383725` removes "How the price is governed" from `/coin` and that phrase from its meta description. Also ships `cf145ed` (release log) |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo; run locally before the commit: `tsc` ok, eslint ok, vitest 39/39, `vite build` ok |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s` (deploy key locked), same steps as `e0cd288`; expected backup `/home/omicoin/release-backups/output-e0cd288/` plus `output-e0cd288-<UTC>.tar.gz` |
| Checks (from here) | the owner did not share the server output, so PM2 status, restart count, test-run results and server HEAD were not seen. Public site: new bundle `index-xWU04frl.js`; `/ /ledger /coin /auth /trade` 200, `www` 301, 15/15 `/coin` assets 200; `/coin` has only the "Price history" heading after the facts, no governance text, new meta description, price history shows version 1 ($1.00, 0.5%); Ledger table unchanged (6 columns, 4 rows); no console errors from the new bundle |
| Not verified | server-side output listed above |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-e0cd288 .output && git checkout --detach e0cd2888b786baf0240bc6a8ce36e2f32d891f2b && pm2 restart omicoin-web'`

### 2026-12-12: `6ea1362`, internal system details hidden from public pages and data
| Item | Value |
| --- | --- |
| Deployed SHA | `6ea13628728bc41091ca7d0a71a0df58c3aa9cdd` |
| Rollback SHA | `cf145ed18c793a42d75106b60939a1b2e07e0719` |
| What changed | `faf8ffd`: `/developers` removed (footer link and Home buttons too); How it works without the transaction-ID and chain sections; transaction page without the hash proof, record number, previous hash and balances after; Ledger without the in-browser check, head hash and record numbers; plain wording instead of tamper-evident / SHA-256; Coin page without the version column; readable Wallet CSV. Server functions: public ledger and transaction reads return only displayed fields, new signed-in `myLedgerFn` for the owner's history with balances, price-change reasons and integrity details only for admins, `verifyLedgerFn` returns only ok and count. Also ships `6ea1362` (release log) |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo; run locally before the commit: `tsc` ok, eslint ok, vitest 40/40, `vite build` ok; `myLedgerFn` query tested in a rolled-back transaction as `authenticated` (owner sees own rows with balances, another user sees none) |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s` (deploy key locked), same steps as `cf145ed`; expected backup `/home/omicoin/release-backups/output-cf145ed/` plus `output-cf145ed-<UTC>.tar.gz` |
| Checks (from here) | the owner did not share the server output, so PM2 status, restart count, test-run results and server HEAD were not seen. Public site: new bundle `index-DzST_L99.js`; `/ /learn /ledger /coin /auth /trade /disclaimer` 200, `/developers` 404, `www` 301; no technical wording in page HTML or text; Home has no Open-by-default buttons and no Developers footer link; Ledger shows only Verify ledger and "Last checked … · all records valid"; transaction page shows Status, Type, Wallet, Amount, Price, Fee, Total, Time; Coin page fee "0.5% per order", no version column. Data responses: ledger list fields idx, txid, type, wallet, amount, price_cents, fee_cents, total_cents, timestamp; integrity id, checked_at, ok, checked; price history without the reason text; no console errors from the new bundle |
| Not verified | server-side output listed above; signed-in Wallet page (history, chart, CSV) on the live site |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-cf145ed .output && git checkout --detach cf145ed18c793a42d75106b60939a1b2e07e0719 && pm2 restart omicoin-web'`

### 2026-12-12: `a9d675c`, multi-currency test balances (migration 0009)
| Item | Value |
| --- | --- |
| Deployed SHA | `a9d675c686c572f522e6bf7bdb78a98dda421f2f` |
| Rollback SHA | `6ea13628728bc41091ca7d0a71a0df58c3aa9cdd` (code only; it works with the migrated database: its 2-argument `get_quote` and 4-argument `execute_trade` calls resolve to the new functions' USD defaults, tested by `step4-database.sql` after 0009) |
| What changed | `8db486d`: migration `0009_multi_currency_test_balances.sql` (SHA-256 `b22d8978a572bbdfb5bd604ee3f32661b2358a45e6e05891751f80ec36e6fd33`, in the manifest): `currencies`, append-only `fx_rates` (placeholder rates ₹85.00, €0.92, 1.00 USDT, 0.00001000 BTC per USD; USD fixed), `wallet_balances` (each wallet topped up with the starting cash's worth of INR, EUR, USDT, BTC), `ledger.currency` (hashed only when not USD) and `ledger.fx_rate_id`, currency-aware `get_quote`/`execute_trade`/`create_wallet`, admin `set_fx_rate`, stats in USD value. App: currency picker on Buy / Sell, all balances on Wallet, exchange rates on Coin, admin Exchange rates tab. Also ships `a9d675c` (release log) |
| Approval | migration list and backup plan shown to the owner and approved before the block was given ("yes, approved") |
| Migrations / env / lockfile | 0009 only (0000 to 0008 already applied) / none / unchanged |
| Tests | no CI; locally before the commit: `tsc` ok, eslint ok, vitest 51/51, `vite build` ok; database tests (rolled back) `step4-database.sql` PASS, `step9-database.sql` PASS (temporary admin), new `step10-currency-database.sql` 11/11 PASS; admin `set_fx_rate` rolled-back check PASS; migration applied to the local database with existing record hashes compared before and after (identical); end-to-end on the local site with a test account: INR buy, BTC sell, wallet totals, admin rate change and stale-rate refusal |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s`: checks (server on `6ea1362`, clean, 0008 last applied, chain valid), then `deploy/migrate.sh` from the release archive with `OMI_BACKUP_DIR=/home/omicoin/release-backups/db-before-0009-<UTC>` (own folder, so `backup.sh`'s 14-day cleanup had nothing old to delete), post-migration checks (same record count, chain valid, 4 balances per wallet), then build, test run on `127.0.0.1:3019` (`/ /ledger /coin /trade /auth`), swap and `pm2 restart omicoin-web` |
| Backups | database dump in `/home/omicoin/release-backups/db-before-0009-<UTC>/omicoin-<time>.dump` (exact name not seen); previous build in `/home/omicoin/release-backups/output-6ea1362/` |
| Checks (from here) | the owner did not share the server output, so the migration and backup lines, PM2 status and restart count were not seen. Public site: new bundle `index-C9cUWKir.js`; `/ /learn /ledger /coin /trade /auth /disclaimer` 200, `www` 301; Coin page lists the five currencies and rates (so 0009 is applied); Buy / Sell shows the picker and quotes $100.50 (USD) and ₹8,542.50 (INR) for 100 OMI; Verify ledger: all 5 records valid; the four existing transaction IDs and stats unchanged (4 transactions, 1,200 bought, $6.00 fees); old records show currency USD; no console errors from the new bundle |
| Not verified | server-side output listed above; signed-in trading and Wallet on the live site; the off-server copy of the new dump |
| Follow-up | set real exchange rates in the admin console (the seeded ones are placeholders) |

Rollback (code only): `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-6ea1362 .output && git checkout --detach 6ea13628728bc41091ca7d0a71a0df58c3aa9cdd && pm2 restart omicoin-web'`. Restoring the database dump is a last resort (it would remove anything recorded after the migration) and should be prepared separately.

### 2026-12-12: `ab9d3ea`, admin Users tab (migration 0010)
| Item | Value |
| --- | --- |
| Deployed SHA | `ab9d3ea9a3f384cb16959f8ad9a489e53c761386` |
| Rollback SHA | `a9d675c686c572f522e6bf7bdb78a98dda421f2f` (code only; it doesn't use the new functions) |
| What changed | `a3e1891`: migration `0010_admin_user_management.sql` (SHA-256 `051bcc914804e07c970bc3444fce6b322525de1cf9a706b37ecd0a973a752d43`, in the manifest) adds three admin-only functions, `admin_users`, `admin_user_detail` and `set_user_admin` (reason required, confirmed email to grant, never the caller's own role, never the last admin, advisory lock with re-check, audited as `role.grant_admin` / `role.remove_admin`); no table, column or data change. Admin console: Wallets tab replaced by Users (list, details window, Make / Remove admin, Freeze / Unfreeze). Also ships `ab9d3ea` (release log) |
| Approval | migration list and backup plan shown to the owner and approved ("yes") before the block was given |
| Migrations / env / lockfile | 0010 only / none / unchanged |
| Tests | no CI; locally before the commit: `tsc` ok, eslint ok, vitest 51/51, `vite build` ok; database tests (rolled back) step4, step9 (temporary admin), step10 and new `step11-admin-users-database.sql` (6 checks) PASS; two-session race of admins removing each other left exactly one admin; local site: Users list and details, own-role block, grant by typed email and removal, both audited |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s`, same steps as `a9d675c`: checks (server on `a9d675c`, 0009 last applied, chain valid, admin count recorded), `deploy/migrate.sh` from the release archive with `OMI_BACKUP_DIR=/home/omicoin/release-backups/db-before-0010-<UTC>`, post-migration checks (same record count, chain valid, 3 functions, same admin count), build, test run, swap, `pm2 restart omicoin-web` |
| Backups | database dump in `/home/omicoin/release-backups/db-before-0010-<UTC>/` (exact name not seen); previous build in `/home/omicoin/release-backups/output-a9d675c/` |
| Checks (from here) | the owner did not share the server output, so the migration and backup lines, PM2 status and restart count were not seen. Public site: new bundle `index-B8uvvyuG.js`; `/ /ledger /coin /trade /auth /admin` 200, `www` 301; the deployed admin chunk `admin-Bf_E1Ngn.js` contains the Users tab (Make admin, Remove admin, own-role block, `admin_user_detail`, `set_user_admin`); Verify ledger: all 5 records valid; stats unchanged (4 transactions, 1,200 bought, $6.00 fees); no console errors from the new bundle |
| Not verified | server-side output listed above; the Users tab signed in as the live admin |

Rollback (code only): `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-a9d675c .output && git checkout --detach a9d675c686c572f522e6bf7bdb78a98dda421f2f && pm2 restart omicoin-web'`

### 2026-12-12: `a28f1a2`, currency management (migration 0011)
| Item | Value |
| --- | --- |
| Deployed SHA | `a28f1a262e991f1bbcf02039049b2d467a9cdd1e` |
| Rollback SHA | `ab9d3ea9a3f384cb16959f8ad9a489e53c761386` (code only; it works with the migrated database: same function signatures, all currencies active) |
| What changed | `a28f1a2`: migration `0011_currency_management.sql` (SHA-256 `1afb120b29f2591b8d30d2b258bc05ed173857bf92e0de378d430e75d8da7187`, in the manifest): `currencies` gains `prefix`/`suffix`, `active` (USD always on), `grant_new_wallets`, `created_at`; guard trigger keeps code and decimals fixed and blocks deletes; new admin functions `add_currency` (new currencies start inactive, optional wallet grant) and `set_currency_active` (tail lock), helper `tradable_fx_rate`; `get_quote`/`execute_trade`/`create_wallet` regenerated from 0009 with one changed line each. App: display rules loaded from the database at the root route; Buy / Sell and Coin show active currencies; Wallet shows paused balances; admin Exchange rates tab gains the Currencies list (switches) and Add a currency |
| Approval | migration list and backup plan shown to the owner and approved ("yes") before the block was given |
| Migrations / env / lockfile | 0011 only / none / unchanged |
| Tests | no CI; locally before the commit: `tsc` ok, eslint ok, vitest 52/52, `vite build` ok; database tests (rolled back) step4, step9 (temporary admin), step10 (made robust to admin-added currencies), step11 and new `step12-currency-management-database.sql` (8 checks) PASS; existing record hashes identical across the migration; local site: added a test currency TEST (3 decimals), off then on, bought 10 OMI for 25.125 TEST, off again (hidden from Buy / Sell, balance kept as paused), Verify ledger valid |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s`, same steps as `ab9d3ea`: checks (server on `ab9d3ea`, 0010 last applied, chain valid, currency list recorded), `deploy/migrate.sh` from the release archive with `OMI_BACKUP_DIR=/home/omicoin/release-backups/db-before-0011-<UTC>`, post-migration checks (same record count, chain valid, 3 functions, same 5 currencies all active, INR quote ok), build, test run, swap, `pm2 restart omicoin-web` |
| Backups | database dump in `/home/omicoin/release-backups/db-before-0011-<UTC>/` (exact name not seen); previous build in `/home/omicoin/release-backups/output-ab9d3ea/` |
| Checks (from here) | the owner did not share the server output, so the migration and backup lines, PM2 status and restart count were not seen. Public site: new bundle `index-CYwCsn2F.js`; `/ /ledger /coin /trade /auth /admin` 200, `www` 301; page data carries the new columns (5 currencies active, prefixes $, ₹, €, `grant_new_wallets`), so 0011 is applied; Coin page lists the 5 active currencies; Buy / Sell picker shows the 5 and quotes 100 OMI as 0.00100500 BTC; Verify ledger: all 5 records valid; stats unchanged (4 transactions, 1,200 bought, $6.00 fees); deployed admin chunk `admin-DeSOcJz5.js` contains Add a currency, Switch on/off, `add_currency`, `set_currency_active`; no console errors from the new bundle |
| Not verified | server-side output listed above; the admin Exchange rates tab signed in as the live admin |

Rollback (code only): `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-ab9d3ea .output && git checkout --detach ab9d3ea9a3f384cb16959f8ad9a489e53c761386 && pm2 restart omicoin-web'`

### 2026-12-12: `69da7b8`, admin actions without reason boxes and new "Built to be trusted" cards
| Item | Value |
| --- | --- |
| Deployed SHA | `69da7b81e491b1e59841deb7b264c63dea4dce45` |
| Rollback SHA | `a28f1a262e991f1bbcf02039049b2d467a9cdd1e` |
| What changed | `95d92e5` removes the required reason boxes from admin actions. The console now sends a fixed audit note itself ("Changed / Set / Issued / Burned / Added / Frozen / Unfrozen / Switched on / Switched off … in the admin console", "Made admin" / "Admin removed"). Pausing trading takes an optional visitor message, defaulting to "We're making updates. Please check back soon.", and resuming is one click. The safety confirmations stay: typing CONFIRM for price or rate moves over 20% and for supply changes, typing the code when adding a currency, and typing the email when making an admin. `69da7b8` replaces the Home "Built to be trusted" cards with the owner's text (Instant settlement, Fully transparent, Secured depository, Permanent records), removes the duplicate "Public ledger" card from "Open by default", and rewords "Recorded permanently" on How it works. README and AGENTS updated. Also ships `dbcec56` (release log) |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo. Run locally before the commit: `tsc` ok, eslint ok, vitest 52/52, `vite build` ok, no console errors. Every admin action was tried on the local site without a reason |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s` with the code-only steps (no database step); expected backup `/home/omicoin/release-backups/output-a28f1a2/` plus `output-a28f1a2-<UTC>.tar.gz` |
| Checks (from here) | the owner did not share the server output, so PM2 status, restart count, test-run results and server HEAD were not seen. The next release's block stopped at step 1 with "server is not on a28f1a2", which shows the server had moved on. Public site: bundle `index-BTp5JllP.js`; Home shows the four new cards; deployed admin chunk `admin-CRvFv4fN.js` has no reason inputs; hero button still "Get started" (renamed in the next release) |
| Not verified | the server-side output listed above; the admin console signed in as the live admin |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-a28f1a2 .output && git checkout --detach a28f1a262e991f1bbcf02039049b2d467a9cdd1e && pm2 restart omicoin-web'`

### 2026-12-12: `df13539`, Home hero button "Fast Buy"
| Item | Value |
| --- | --- |
| Deployed SHA | `df13539cfc700d80e52918c3c970576f6af613e3` |
| Rollback SHA | `69da7b81e491b1e59841deb7b264c63dea4dce45` |
| What changed | `df13539` renames the Home hero button from "Get started" to "Fast Buy". It still opens Buy / Sell. One line in `src/routes/index.tsx`. The "Get started" section label above "Your first OMI in three steps" is unchanged |
| Migrations / env / lockfile | none / none / unchanged |
| Tests | no CI in the repo. Run locally before the commit: `tsc` ok, vitest 52/52; the local preview showed the new button |
| How deployed | run by the owner as root through `sudo -iu omicoin bash -s`. The first block assumed rollback `a28f1a2` and stopped at step 1 with "server is not on a28f1a2", changing nothing, because `69da7b8` was already live. It was re-issued with rollback `69da7b8`; expected backup `/home/omicoin/release-backups/output-69da7b8/` plus `output-69da7b8-<UTC>.tar.gz` |
| Checks (from here) | the owner did not share the server output, so PM2 status, restart count, test-run results and server HEAD were not seen. Public site: new bundle `index-8a7vWveE.js`; `/ /ledger /coin /trade /auth /wallet /learn /admin` 200, `www` 301 to `https://omicoin.org/`; hero button reads "Fast Buy" and links to `/trade`; the four "Built to be trusted" cards are present; Verify ledger: all 5 records valid; stats unchanged (4 transactions, 1,200 bought, 0 sold, $6.00 fees); deployed admin chunk `admin-BWeCu8Mm.js` sends the fixed "in the admin console" notes and has no reason inputs ("Reason" appears only as a history-table heading); no console errors on Home |
| Not verified | the server-side output listed above |

Rollback: `sudo -iu omicoin bash -c 'cd /var/www/omicoin/app && rm -rf .output && mv /home/omicoin/release-backups/output-69da7b8 .output && git checkout --detach 69da7b81e491b1e59841deb7b264c63dea4dce45 && pm2 restart omicoin-web'`
