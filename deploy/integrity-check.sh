#!/usr/bin/env bash
# Daily scheduled ledger verification. Records the result in public.integrity_checks (source 'scheduled').
# No service-role key is used: the scheduled identity is a transaction-local claim set by the DB admin session.
set -euo pipefail
docker exec -i omicoin-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -tA <<'SQL'
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) as _claim \gset
select 'integrity ok=' || ok || ' checked=' || checked from public.record_integrity_check('scheduled');
commit;
SQL
