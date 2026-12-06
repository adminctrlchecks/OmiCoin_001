# Applies the project's SQL migrations (drizzle/migrations/*.sql) to the LOCAL Docker database, in order,
# as the same non-superuser owner role the server uses. Run from anywhere:  powershell -File docker\migrate.ps1
# Safe to run repeatedly: applied files are recorded in public.schema_migrations and skipped.
# Stops at the first error and says which file failed. (The server uses deploy/migrate.sh, which also
# checks every file against deploy/migration-manifest.txt and takes a backup first.)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$dir  = Join-Path $root "drizzle\migrations"
$psql = @("exec", "-i", "-e", "PGPASSWORD=dev-owner-password", "omicoin-pg", "psql", "-h", "127.0.0.1", "-U", "omicoin_owner", "-d", "omicoin", "-v", "ON_ERROR_STOP=1", "-q")

function Psql($sql) { $sql | docker @psql -tA }
Psql "create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())" | Out-Null
Get-ChildItem $dir -Filter "*.sql" | Sort-Object Name | ForEach-Object {
  $done = (Psql "select 1 from public.schema_migrations where name = '$($_.Name)'") -match "1"
  if ($done) { Write-Host "Skipping $($_.Name) (already applied)"; return }
  Write-Host "Applying $($_.Name) ..."
  $sql = (Get-Content $_.FullName -Raw) + "`nINSERT INTO public.schema_migrations (name) VALUES ('$($_.Name)');`n"
  $sql | docker @psql -1 -o /dev/null
  if ($LASTEXITCODE -ne 0) { throw "Migration failed: $($_.Name)" }
}
Write-Host "All migrations applied."
