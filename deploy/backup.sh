#!/usr/bin/env bash
# pg_dump (custom format) of the Omicoin database into /var/www/omicoin/backups, mode 0600, 14-day retention.
# Prints only the file name and size. Never prints data or credentials.
# NOTE: backups on the same disk do not protect against losing the server; keep an off-server copy too.
set -euo pipefail
. "$(dirname "$0")/lib-db.sh"
DIR="${OMI_BACKUP_DIR:-/var/www/omicoin/backups}"
umask 077
OUT="$DIR/omicoin-$(date +%Y%m%dT%H%M%S).dump"
"${DUMP_CMD[@]}" -Fc > "$OUT"
[ -s "$OUT" ] || { echo "backup is empty: aborting" >&2; rm -f "$OUT"; exit 1; }
"${RESTORE_CMD[@]}" -l < "$OUT" > /dev/null    # proves the dump is readable
echo "backup ok: $(basename "$OUT") $(du -h "$OUT" | cut -f1)"
find "$DIR" -maxdepth 1 -name 'omicoin-*.dump' -mtime +14 -delete
