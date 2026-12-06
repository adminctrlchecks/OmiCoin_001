#!/usr/bin/env bash
# Applies ONLY approved SQL migrations (deploy/migration-manifest.txt: sha256  filename) in order.
#  - refuses any migration file that is not in the manifest, or whose sha256 differs
#  - skips files already recorded in public.schema_migrations (never re-runs a file)
#  - takes a pg_dump backup first when something is pending
#  - runs as omicoin_owner (a non-superuser; the owner of the database), stops at the first error
# Run from the repo root as the omicoin user:  bash deploy/migrate.sh
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/lib-db.sh
MAN=deploy/migration-manifest.txt

[ "$("${PSQL[@]}" -c "select to_regclass('auth.users') is not null")" = "t" ] || { echo "auth.users missing: run the one-time bootstrap (deploy/native/01-database.sql) first" >&2; exit 1; }

# 1. every file on disk must be approved and unchanged
for f in drizzle/migrations/*.sql; do
  n=$(basename "$f"); want=$(awk -v n="$n" '$2==n {print $1}' "$MAN")
  [ -n "$want" ] || { echo "NOT APPROVED (not in manifest): $n" >&2; exit 1; }
  [ "$(sha256sum "$f" | cut -d' ' -f1)" = "$want" ] || { echo "CHECKSUM MISMATCH: $n" >&2; exit 1; }
done

"${PSQL[@]}" -c "create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())"

# 2. what is pending?
pending=()
for f in drizzle/migrations/*.sql; do
  n=$(basename "$f")
  [ "$("${PSQL[@]}" -c "select 1 from public.schema_migrations where name='$n'")" = "1" ] || pending+=("$f")
done
[ ${#pending[@]} -gt 0 ] || { echo "nothing pending"; exit 0; }
echo "pending: $(printf '%s ' "${pending[@]##*/}")"

# 3. backup, then apply (each file in one transaction, so a failure leaves nothing half-applied)
bash deploy/backup.sh
for f in "${pending[@]}"; do
  echo "applying $(basename "$f") ..."
  { cat "$f"; echo; echo "INSERT INTO public.schema_migrations (name) VALUES ('$(basename "$f")');"; } \
    | "${PSQL_CMD[@]}" -v ON_ERROR_STOP=1 -q -1 -o /dev/null
done
echo "migrations applied"
