# Local backend (Docker)

A small Supabase-compatible stack so the app runs on your machine instead of the hosted backend.

| Container | Role | URL / port |
| --- | --- | --- |
| omicoin-db | Postgres 15 (Supabase image: roles, `auth` schema, `extensions`) | `127.0.0.1:54322` |
| omicoin-auth | GoTrue (sign-up, sign-in, email confirmation) | via gateway `/auth/v1` |
| omicoin-rest | PostgREST (tables + `rpc/*` functions) | via gateway `/rest/v1` |
| omicoin-gateway | nginx, one URL for the browser | `http://localhost:54321` |
| omicoin-mail | Mailpit: catches confirmation / reset emails | `http://localhost:54324` |

## First-time setup
Run from the `docker` folder:
```powershell
node gen-keys.mjs                         # creates docker/.env and ../.env (local secrets, git-ignored)
docker compose --env-file .env up -d      # pulls images and starts everything
powershell -File migrate.ps1              # applies drizzle/migrations/*.sql in order
```
Then, from the project root (`D:\Omicoin`): install dependencies (`bun install`, or `pnpm install`) and run `vite dev`.

## Daily use
```powershell
docker compose --env-file .env up -d      # start
docker compose --env-file .env down       # stop (data is kept in the omicoin-db-data volume)
```

## First admin
Sign up in the app, confirm the email in Mailpit (http://localhost:54324), then:
```powershell
docker exec -i omicoin-db psql -U postgres -d postgres -c "INSERT INTO public.user_roles (user_id, role) SELECT id, 'admin' FROM auth.users WHERE email = 'YOUR@EMAIL' ON CONFLICT (user_id, role) DO NOTHING;"
```

## Reset (erases all local data)
`docker compose --env-file .env down -v` removes the database volume. Then repeat first-time setup (re-run `gen-keys.mjs --force` is optional).

## Notes
- Migrations in `drizzle/` are managed in the project, not edited here; this stack only applies them, never edits them.
- This is for local development. The keys are generated on your machine and are not valid anywhere else.
- Docker Desktop keeps its disk image on C:. Keep several GB free there or it fails with "read-only file system".
