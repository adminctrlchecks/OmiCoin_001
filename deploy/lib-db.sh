# Shared by the deploy scripts (sourced, not run). Reads the database login from an env file that only the
# omicoin account can read, so no password is ever on a command line or in a log.
#   OMI_DB_ENV   env file with PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD (default /var/www/omicoin/env/db.env)
#   OMI_PSQL / OMI_PGDUMP / OMI_PGRESTORE   optional command overrides (used by the local test run)
set -euo pipefail
OMI_DB_ENV="${OMI_DB_ENV:-/var/www/omicoin/env/db.env}"
if [ -z "${OMI_PSQL:-}" ]; then
  [ -r "$OMI_DB_ENV" ] || { echo "cannot read $OMI_DB_ENV" >&2; exit 1; }
  set -a; . "$OMI_DB_ENV"; set +a
fi
read -ra PSQL_CMD <<< "${OMI_PSQL:-psql}"
read -ra DUMP_CMD <<< "${OMI_PGDUMP:-pg_dump}"
read -ra RESTORE_CMD <<< "${OMI_PGRESTORE:-pg_restore}"
PSQL=("${PSQL_CMD[@]}" -v ON_ERROR_STOP=1 -q -tA)
