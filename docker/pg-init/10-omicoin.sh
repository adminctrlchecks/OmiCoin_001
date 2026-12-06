#!/bin/bash
# Runs once when the local database volume is first created (superuser, local socket).
set -euo pipefail
P="psql -v ON_ERROR_STOP=1 -U postgres"
$P -d postgres -f /native/00-roles.sql
$P -d postgres -c "ALTER ROLE omicoin_owner PASSWORD '${OMI_OWNER_PASSWORD}'" -c "ALTER ROLE omicoin_app PASSWORD '${OMI_APP_PASSWORD}'"
$P -d postgres -c "CREATE DATABASE omicoin OWNER omicoin_owner ENCODING 'UTF8'"
$P -d omicoin -f /native/01-database.sql
