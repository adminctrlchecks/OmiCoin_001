-- Own sign-in layer (replaces the third-party auth service). Objects live in schema auth, owned by the
-- migration role. Only the web server's login role (omicoin_app) may touch them, with the minimum rights.
-- Passwords are stored as salted scrypt hashes (hashed in the web server, never in SQL). Session and
-- email tokens are random 32-byte values; only their SHA-256 is stored, so a database leak cannot be
-- replayed as a login.

CREATE TABLE auth.sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash   bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON auth.sessions (user_id);
CREATE INDEX sessions_expiry_idx ON auth.sessions (expires_at);

CREATE TABLE auth.tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('confirm', 'recover')),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX tokens_user_kind_idx ON auth.tokens (user_id, kind);

-- Persisted per-key counters for sign-in/sign-up/reset limits (stateless hosting has no safe in-memory limit).
CREATE TABLE auth.throttle (
  bucket       text NOT NULL CHECK (char_length(bucket) <= 200),
  window_start timestamptz NOT NULL,
  hits         integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);

GRANT SELECT, INSERT, DELETE ON auth.sessions TO omicoin_app;
GRANT UPDATE (last_seen_at, expires_at) ON auth.sessions TO omicoin_app;
GRANT SELECT, INSERT, DELETE ON auth.tokens TO omicoin_app;
GRANT UPDATE (used_at) ON auth.tokens TO omicoin_app;
GRANT SELECT, INSERT, DELETE ON auth.throttle TO omicoin_app;
GRANT UPDATE (hits) ON auth.throttle TO omicoin_app;
-- Signed-out and signed-in roles get nothing in schema auth.
