# Applies the project's SQL migrations (drizzle/migrations/*.sql) to the local database, in order.
# Run from anywhere:  powershell -File docker\migrate.ps1
# Safe to run repeatedly: applied files are recorded in public.schema_migrations and skipped.
# On a database that already has the ledger but no record yet, files up to 0004 count as applied.
# It stops at the first error and tells you which file failed.
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$dir  = Join-Path $root "drizzle\migrations"

# Wait for the sign-in service to create the auth schema (migration 0001 reads auth.users).
for ($i = 0; $i -lt 40; $i++) {
  $ok = docker exec omicoin-db psql -U postgres -d postgres -tAc "select to_regclass('auth.users') is not null" 2>$null
  if ($ok -match "t") { break }
  Start-Sleep -Seconds 3
}
if ($ok -notmatch "t") { throw "auth.users does not exist yet. Check: docker logs omicoin-auth" }

function Psql($sql) { $sql | docker exec -i omicoin-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -tA }
$hadTable = (Psql "select to_regclass('public.schema_migrations') is not null") -match "t"
Psql "create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())" | Out-Null
if (-not $hadTable -and ((Psql "select to_regclass('public.ledger') is not null") -match "t")) {
  Get-ChildItem $dir -Filter "*.sql" | Where-Object { $_.Name -lt "0005" } | ForEach-Object {
    Psql "insert into public.schema_migrations (name) values ('$($_.Name)') on conflict do nothing" | Out-Null
  }
}
Get-ChildItem $dir -Filter "*.sql" | Sort-Object Name | ForEach-Object {
  $done = (Psql "select 1 from public.schema_migrations where name = '$($_.Name)'") -match "1"
  if ($done) { Write-Host "Skipping $($_.Name) (already applied)"; return }
  Write-Host "Applying $($_.Name) ..."
  Get-Content $_.FullName -Raw | docker exec -i omicoin-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q
  if ($LASTEXITCODE -ne 0) { throw "Migration failed: $($_.Name)" }
  Psql "insert into public.schema_migrations (name) values ('$($_.Name)')" | Out-Null
}
Write-Host "All migrations applied."
Write-Host "Check: " -NoNewline
docker exec omicoin-db psql -U postgres -d postgres -tAc "select 'tables=' || count(*) from information_schema.tables where table_schema='public'"
