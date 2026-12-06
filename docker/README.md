# Local database

The app needs one thing locally: PostgreSQL 16. Nothing else (no third-party auth or API services).

```powershell
docker compose -f docker/docker-compose.yml up -d     # first start runs deploy/native/00-roles.sql and 01-database.sql
powershell -File docker\migrate.ps1                    # applies drizzle/migrations in order
pnpm dev                                               # app on http://127.0.0.1:3000, reads .env
```

`.env` for local development (gitignored; throwaway values for 127.0.0.1 only):

```
DATABASE_URL=postgres://omicoin_app:dev-app-password@127.0.0.1:54322/omicoin
SITE_URL=http://localhost:3000
OMI_DEV_MAIL_LOG=1
```

With `OMI_DEV_MAIL_LOG=1` the confirmation and password-reset links are printed in the dev-server console
instead of being emailed. To make a local admin, sign up, then run in `docker exec -it omicoin-pg psql -U postgres -d omicoin`:

```sql
insert into public.user_roles (user_id, role) select id, 'admin' from auth.users where email = 'you@example.com';
```

The same two SQL files in `deploy/native/` create the roles and database on the server, so what runs here is
what runs there. Local container: `omicoin-pg` on `127.0.0.1:54322`; the data lives in the Docker volume
`omicoin-local-pg_omicoin-pg-data` (`docker compose -f docker/docker-compose.yml down -v` deletes it).
