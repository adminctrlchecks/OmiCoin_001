#!/usr/bin/env bash
# READ-ONLY audit of the VPS before adding Omicoin (omicoin.org). Changes nothing.
# Prints no .env values, passwords, keys, tokens or process arguments.
# Run as the deploy user (not root):  bash vps_readonly_audit_omicoin.sh > omicoin_audit.txt 2>&1
# Then paste omicoin_audit.txt back into the chat.
set -u
DOMAIN="omicoin.org"
echo "## time";            date -Is
echo "## identity";        id; echo "passwordless sudo: $(sudo -n true 2>/dev/null && echo yes || echo no)"
echo "## os";              . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"; uname -r
echo "## uptime/load";     uptime
echo "## cpu";             nproc
echo "## memory (MB)";     free -m
echo "## swap";            swapon --show 2>/dev/null || echo "no swap"
echo "## disk";            df -hT -x tmpfs -x devtmpfs -x squashfs 2>/dev/null
echo "## inodes";          df -i / 2>/dev/null | tail -1
echo "## top memory by process name (no arguments)"
ps -eo comm=,rss= | awk '{m[$1]+=$2} END {for (k in m) printf "%8.0f MB  %s\n", m[k]/1024, k}' | sort -rn | head -15
echo "## service states"
for s in nginx apache2 php8.2-fpm mysql postgresql redis-server supervisor docker; do printf "%-14s %s\n" "$s" "$(systemctl is-active $s 2>/dev/null || echo not-found)"; done
echo "## postgres clusters (read-only)"; (command -v pg_lsclusters >/dev/null && pg_lsclusters) || echo "pg_lsclusters not available"
echo "## package versions"; dpkg -l 2>/dev/null | awk '/^ii/ && $2 ~ /^(postgresql(-[0-9]+)?|postgresql-contrib|nginx|certbot|nodejs|docker-ce|docker.io)$/ {print $2, $3}'
echo "## pgcrypto extension files present?"; ls /usr/share/postgresql/*/extension/pgcrypto.control 2>/dev/null || echo "pgcrypto.control not found (postgresql-contrib missing?)"
echo "## node / npm / pm2 / pnpm (deploy user)"; node -v 2>/dev/null || echo "no node on PATH"; npm -v 2>/dev/null || true; pm2 -v 2>/dev/null || echo "no pm2"; pnpm -v 2>/dev/null || echo "no pnpm"; command -v nvm >/dev/null 2>&1 && echo "nvm present" || ls -d "$HOME/.nvm" 2>/dev/null || echo "no nvm"
echo "## pm2 apps (names/status/mem only)"
(command -v pm2 >/dev/null && pm2 jlist 2>/dev/null | python3 -c 'import sys,json
for p in json.load(sys.stdin): print(p["name"], p["pm2_env"]["status"], round(p["monit"]["memory"]/1048576), "MB", "port?", "-")' 2>/dev/null) || echo "pm2 not available to this user"
echo "## listening TCP ports (no process args)"; ss -ltn 2>/dev/null | awk 'NR>1 {print $4}' | sort -u
echo "## candidate ports free? (3012 3013 3014 9998 9999)"
for p in 3012 3013 3014 9998 9999; do ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$p$" && echo "$p IN USE" || echo "$p free"; done
echo "## postgres listen address (port 5432)"; ss -ltn 2>/dev/null | awk '{print $4}' | grep -E "[:.]5432$" || echo "nothing on 5432"
echo "## postgres databases/roles (names only; needs passwordless sudo)"
if sudo -n true 2>/dev/null; then
  sudo -n -u postgres psql -At -c "select datname, pg_size_pretty(pg_database_size(datname)) from pg_database where not datistemplate order by 1" 2>&1 | head -30
  sudo -n -u postgres psql -At -c "select rolname||' login='||rolcanlogin||' super='||rolsuper from pg_roles where rolname !~ '^pg_' order by 1" 2>&1 | head -40
  sudo -n -u postgres psql -At -c "select 'listen='||current_setting('listen_addresses')||' max_conn='||current_setting('max_connections')||' shared_buffers='||current_setting('shared_buffers')" 2>&1
  sudo -n -u postgres psql -At -c "select name||' '||default_version from pg_available_extensions where name in ('pgcrypto') order by 1" 2>&1
else echo "skipped: no passwordless sudo (ask the server owner or run these four queries as root manually)"; fi
echo "## existing nginx sites (server_name / listen / ssl cert PATH / proxy_pass target only)"
grep -rhE "^\s*(server_name|listen|ssl_certificate |proxy_pass|root) " /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | sed -E 's/^\s+//' | sort | uniq -c | sort -rn | head -60
echo "## nginx sites enabled (file names)"; ls /etc/nginx/sites-enabled 2>/dev/null
echo "## nginx version / syntax test"; nginx -v 2>&1; (sudo -n nginx -t 2>&1 | tail -2) || echo "nginx -t needs sudo"
echo "## TLS tooling"; command -v certbot >/dev/null && certbot --version 2>&1 || echo "no certbot"; ls /etc/letsencrypt/live 2>/dev/null || echo "no /etc/letsencrypt/live readable"
echo "## DNS: does $DOMAIN resolve to this server?"
echo "this server addresses: $(hostname -I 2>/dev/null)"
echo "$DOMAIN resolves to: $(getent ahostsv4 $DOMAIN 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ')"
echo "www.$DOMAIN resolves to: $(getent ahostsv4 www.$DOMAIN 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ')"
echo "## groups / users that Omicoin will use"; getent group omicoin || echo "group omicoin: not present"; getent group www-data; getent passwd omicoin-auth omicoin-rest 2>/dev/null || echo "service users omicoin-auth/omicoin-rest: not present"
echo "## /var/www (names, owners, modes)"; ls -ld /var/www /var/www/omicoin 2>&1 | sed 's/^/  /'; ls -l /var/www 2>/dev/null | awk 'NR>1 {print "  "$1, $3":"$4, $9}'
echo "## NAME CHECK for omicoin (read-only; every line should say not present)"
getent passwd omicoin >/dev/null && echo "user omicoin: EXISTS" || echo "user omicoin: not present"
getent group omicoin >/dev/null && echo "group omicoin: EXISTS (members: $(getent group omicoin | cut -d: -f4))" || echo "group omicoin: not present"
echo "kpyxal's groups: $(id -nG kpyxal 2>/dev/null)"
for d in /var/www/omicoin /home/omicoin /etc/omicoin /var/backups/omicoin; do [ -e "$d" ] && echo "$d: EXISTS" || echo "$d: not present"; done
echo "pm2 names starting with omicoin (kpyxal's PM2 only): $( (command -v pm2 >/dev/null && pm2 jlist 2>/dev/null | grep -o '"name":"omicoin[^"]*"') || echo none)"
echo "systemd units named omicoin*: $( (systemctl list-unit-files --no-legend 'omicoin*' 2>/dev/null; systemctl list-units --all --no-legend 'omicoin*' 2>/dev/null) | awk '{print $1}' | sort -u | tr '\n' ' ')"
echo "nginx files mentioning omicoin: $(ls /etc/nginx/sites-available /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | grep -i omicoin | tr '\n' ' ')"
if sudo -n true 2>/dev/null; then
  echo "postgres databases/roles named omicoin*:"; sudo -n -u postgres psql -At -c "select 'db '||datname from pg_database where datname ilike '%omicoin%' union all select 'role '||rolname from pg_roles where rolname ilike '%omicoin%'" 2>&1
else echo "postgres omicoin* names: skipped (no passwordless sudo)"; fi
echo "## UID/GID ranges and numbers in use (numbers and names only)"
grep -E '^(UID_MIN|UID_MAX|SYS_UID_MIN|SYS_UID_MAX|GID_MIN|GID_MAX|SYS_GID_MIN|SYS_GID_MAX)' /etc/login.defs
echo "highest UIDs >=100:"; getent passwd | awk -F: '$3>=100 && $3<65534 {print "  "$3, $1}' | sort -n | tail -12
echo "highest GIDs >=100:"; getent group  | awk -F: '$3>=100 && $3<65534 {print "  "$3, $1}' | sort -n | tail -12
echo "## app dir sizes"; du -sh /var/www/* 2>/dev/null | sort -h | tail -10
echo "## BASELINE: status and latency of the existing public sites (GET /, 10 s timeout)"
for h in $(grep -rhE "^\s*server_name " /etc/nginx/sites-enabled 2>/dev/null | sed -E 's/^\s*server_name\s+//; s/;//' | tr ' ' '\n' | grep -E '^[a-z0-9.-]+\.[a-z]+$' | grep -v "^$DOMAIN$" | sort -u); do
  printf "%-32s " "$h"; curl -s -o /dev/null -m 10 -w "status=%{http_code} time=%{time_total}s\n" "https://$h/" || echo "unreachable"
done
echo "## done (read-only)"
