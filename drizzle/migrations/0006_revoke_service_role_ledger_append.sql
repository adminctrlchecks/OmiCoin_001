-- Defence in depth: only the trade and price functions (owned by the migration role) may append to the
-- ledger. No role can log in as service_role, and PUBLIC already lost EXECUTE in 0000/0001; this makes
-- the intent explicit so a future broad GRANT cannot reopen direct ledger appends.
REVOKE EXECUTE ON FUNCTION public.ledger_append(text, text, bigint, integer, bigint, bigint, bigint, bigint, bigint, uuid)
  FROM service_role;
