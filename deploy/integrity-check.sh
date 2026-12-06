#!/usr/bin/env bash
# Records one scheduled hash-chain integrity check (public.integrity_checks) as the database owner.
# Run daily from omicoin's crontab:  17 3 * * *  /var/www/omicoin/app/deploy/integrity-check.sh >> /var/www/omicoin/logs/integrity.log 2>&1
set -euo pipefail
. "$(dirname "$0")/lib-db.sh"
"${PSQL_CMD[@]}" -v ON_ERROR_STOP=1 -q -tA <<'SQL'
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) as _claim \gset
select 'integrity ok=' || ok || ' checked=' || checked from public.record_integrity_check('scheduled');
commit;
SQL
