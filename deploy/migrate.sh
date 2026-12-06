#!/usr/bin/env bash
# Applies ONLY approved SQL migrations (deploy/migration-manifest.txt: sha256  filename) in order.
#  - refuses any migration file that is not in the manifest, or whose sha256 differs
#  - skips files already recorded in public.schema_migrations (never re-runs a file)
#  - takes a pg_dump backup first when something is pending
#  - runs as the container's `postgres` role (not a superuser), stops at the first error
# Run from the repo root as the deploy user:  bash deploy/migrate.sh
set -euo pipefail
cd "$(dirname "$0")/.."
MAN=deploy/migration-manifest.txt
PSQL=(docker exec -i omicoin-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -tA)

for i in $(seq 1 40); do
  [ "$("${PSQL[@]}" -c "select to_regclass('auth.users') is not null" 2>/dev/null || true)" = "t" ] && break
  sleep 3
done
[ "$("${PSQL[@]}" -c "select to_regclass('auth.users') is not null")" = "t" ] || { echo "auth.users missing: start the auth container first" >&2; exit 1; }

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

# 3. backup, then apply
bash deploy/backup.sh
for f in "${pending[@]}"; do
  echo "applying $(basename "$f") ..."
  docker exec -i omicoin-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$f"
  "${PSQL[@]}" -c "insert into public.schema_migrations (name) values ('$(basename "$f")')"
done
echo "migrations applied"
