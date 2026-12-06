-- Omicoin database roles. Run ONCE as the cluster superuser, connected to the "postgres" database.
-- Idempotent. Passwords are NOT set here (set them with ALTER ROLE ... PASSWORD from a secret file). No third-party auth or API services are used.
--   omicoin_owner  owns the database and every object in it; runs the approved migrations. No superuser.
--   omicoin_app    the only login the web server uses. Holds no table rights itself; per request it does
--                  SET LOCAL ROLE anon|authenticated so the database's own grants and RLS apply.
--   anon, authenticated   internal NOLOGIN roles that the migrations grant to (signed out / signed in).
--   service_role   internal NOLOGIN compatibility role named by the migrations; nobody can log in as it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'omicoin_owner') THEN
    CREATE ROLE omicoin_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'omicoin_app') THEN
    CREATE ROLE omicoin_app LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 30;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

-- omicoin_app may switch to anon/authenticated, but never inherits their rights and never gets service_role.
GRANT anon, authenticated TO omicoin_app WITH INHERIT FALSE, SET TRUE;
