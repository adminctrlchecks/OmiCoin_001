#!/usr/bin/env bash
# Confirms one account's email by hand (for use until SMTP is configured, or if an email never arrives).
# Usage: bash deploy/confirm-user.sh someone@example.com     (run as omicoin; prints only whether a row changed)
set -euo pipefail
. "$(dirname "$0")/lib-db.sh"
EMAIL="$(printf '%s' "${1:?usage: confirm-user.sh email}" | tr 'A-Z' 'a-z')"
"${PSQL[@]}" -v e="$EMAIL" <<'SQL'
update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where email = :'e' returning 'confirmed: ' || email;
SQL
