#!/usr/bin/env bash
# Admin password reset for ONE account, for use while the site cannot send email (or when someone is locked out).
# Run on the server as the omicoin user, from the repo root:   bash deploy/set-password.sh someone@example.com
#  - asks for the new password twice with hidden input (nothing is echoed, logged or put on a command line)
#  - stores only the scrypt hash, signs that account out everywhere, and clears its sign-in lockout counters
#  - runs as omicoin_owner through deploy/lib-db.sh; it does not change any other account
set -euo pipefail
cd "$(dirname "$0")/.."
. deploy/lib-db.sh
EMAIL="$(printf '%s' "${1:?usage: set-password.sh email}" | tr 'A-Z' 'a-z')"

FOUND="$("${PSQL[@]}" -v e="$EMAIL" <<'SQL'
select count(*) from auth.users where email = :'e';
SQL
)"
[ "$FOUND" = "1" ] || { echo "No account with that email." >&2; exit 1; }

read -rsp "New password for $EMAIL (8-72 characters): " PW1; echo
read -rsp "Repeat the new password: " PW2; echo
[ "$PW1" = "$PW2" ] || { echo "The two passwords do not match. Nothing changed." >&2; exit 1; }

HASH="$(printf '%s' "$PW1" | node deploy/hash-password.mjs)"
unset PW1 PW2
case "$HASH" in scrypt\$32768\$8\$1\$*) ;; *) echo "Hashing failed. Nothing changed." >&2; exit 1;; esac

"${PSQL_CMD[@]}" -v ON_ERROR_STOP=1 -q -tA -v e="$EMAIL" -v h="$HASH" <<'SQL'
begin;
update auth.users set encrypted_password = :'h', updated_at = now() where email = :'e';
delete from auth.sessions where user_id = (select id from auth.users where email = :'e');
delete from auth.throttle where bucket = 'signin:email:' || left(encode(sha256(convert_to(:'e', 'UTF8')), 'hex'), 32);
select 'password changed for ' || :'e' || '; signed out everywhere';
commit;
SQL
