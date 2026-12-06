-- Omicoin database bootstrap. Run ONCE as the cluster superuser, connected to the "omicoin" database
-- (created with: CREATE DATABASE omicoin OWNER omicoin_owner ENCODING 'UTF8'). Idempotent.
-- Creates only what migration 0001 needs before it can run: schema auth with a users table and uid().
REVOKE ALL ON DATABASE omicoin FROM PUBLIC;
GRANT CONNECT ON DATABASE omicoin TO omicoin_owner, omicoin_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO anon, authenticated;

SET ROLE omicoin_owner;   -- everything below is owned by omicoin_owner, not by the superuser

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;   -- trusted extension: allowed for the database owner
CREATE SCHEMA IF NOT EXISTS auth;
REVOKE ALL ON SCHEMA extensions, auth FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO omicoin_app, anon, authenticated;

CREATE TABLE IF NOT EXISTS auth.users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email              text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 255),
  encrypted_password text NOT NULL,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  last_sign_in_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON auth.users (email);

-- The signed-in user's id for this transaction, set by the web server from a verified session
-- (same contract the migrations were written against: request.jwt.claims -> sub).
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
REVOKE ALL ON FUNCTION auth.uid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.uid() TO omicoin_app, anon, authenticated;

GRANT SELECT, INSERT ON auth.users TO omicoin_app;
GRANT UPDATE (encrypted_password, email_confirmed_at, last_sign_in_at, updated_at) ON auth.users TO omicoin_app;
RESET ROLE;
