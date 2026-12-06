#!/usr/bin/env bash
# pg_dump (custom format) of the Omicoin database into /var/backups/omicoin, mode 0600, 14-day retention.
# Prints only the file name and size. Never prints data or credentials.
set -euo pipefail
DIR=/var/backups/omicoin
umask 077
OUT="$DIR/omicoin-$(date +%Y%m%dT%H%M%S).dump"
docker exec omicoin-db pg_dump -U postgres -d postgres -Fc > "$OUT"
[ -s "$OUT" ] || { echo "backup is empty: aborting" >&2; rm -f "$OUT"; exit 1; }
docker exec -i omicoin-db pg_restore -l < "$OUT" > /dev/null    # proves the dump is readable
echo "backup ok: $(basename "$OUT") $(du -h "$OUT" | cut -f1)"
find "$DIR" -maxdepth 1 -name 'omicoin-*.dump' -mtime +14 -delete
