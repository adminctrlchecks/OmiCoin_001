-- Step 11 acceptance: admin user management (list, details, grant/remove admin). Runs in one transaction with
-- temporary accounts and rolls back, so no real data changes. Run as the cluster superuser:
--   Get-Content src\test\step11-admin-users-database.sql -Raw | docker exec -i omicoin-pg psql -U postgres -d omicoin -v ON_ERROR_STOP=1 -q
BEGIN;
DO $$
DECLARE a uuid; b uuid; c uuid; r json; n integer; txt text;
BEGIN
  INSERT INTO auth.users (email, encrypted_password, email_confirmed_at) VALUES ('step11-a@example.test', 'not-a-real-hash', now()) RETURNING id INTO a;
  INSERT INTO auth.users (email, encrypted_password, email_confirmed_at) VALUES ('step11-b@example.test', 'not-a-real-hash', now()) RETURNING id INTO b;
  INSERT INTO auth.users (email, encrypted_password) VALUES ('step11-c@example.test', 'not-a-real-hash') RETURNING id INTO c;   -- unconfirmed
  INSERT INTO public.user_roles (user_id, role) VALUES (a, 'admin');                                                       -- the "first admin by SQL"

  -- 1. a non-admin can't use any of the three functions
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.admin_users('', 10); RAISE EXCEPTION 'FAIL list allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.admin_user_detail(a); RAISE EXCEPTION 'FAIL detail allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_user_admin(b, true, 'make myself admin'); RAISE EXCEPTION 'FAIL self-promotion allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS non-admins blocked';

  -- give b a wallet so the details include balances
  PERFORM public.create_wallet();

  -- 2. an admin lists users and reads details, with no secrets in either
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO n FROM public.admin_users('step11-', 50);
  IF n <> 3 THEN RAISE EXCEPTION 'FAIL expected 3 test users, got %', n; END IF;
  IF NOT (SELECT is_admin FROM public.admin_users('step11-a@', 5)) OR (SELECT is_admin FROM public.admin_users('step11-b@', 5)) THEN RAISE EXCEPTION 'FAIL roles listed wrong'; END IF;
  IF (SELECT email_confirmed FROM public.admin_users('step11-c@', 5)) THEN RAISE EXCEPTION 'FAIL unconfirmed shown as confirmed'; END IF;
  SELECT string_agg(to_jsonb(x)::text, ' ') INTO txt FROM public.admin_users('step11-', 50) x;
  IF txt ~* '(encrypted_password|not-a-real-hash|token)' THEN RAISE EXCEPTION 'FAIL list exposes a secret'; END IF;
  r := public.admin_user_detail(b);
  IF r->>'email' <> 'step11-b@example.test' OR (r->>'is_self')::boolean OR r->'wallet' IS NULL
     OR (SELECT count(*) FROM json_object_keys(r->'wallet'->'balances')) <> (SELECT count(*) FROM public.currencies)
     OR (r->'wallet'->'balances'->>'USD')::bigint <> (SELECT cash_cents FROM public.wallets WHERE user_id = b) THEN
    RAISE EXCEPTION 'FAIL details wrong: %', r; END IF;
  IF r::text ~* '(encrypted_password|not-a-real-hash|token_hash)' THEN RAISE EXCEPTION 'FAIL details expose a secret'; END IF;
  IF NOT (public.admin_user_detail(a)->>'is_self')::boolean THEN RAISE EXCEPTION 'FAIL is_self'; END IF;
  RAISE NOTICE 'PASS admin lists users and reads details without secrets';

  -- 3. granting: confirmed email and a reason required; then audited
  BEGIN PERFORM public.set_user_admin(c, true, 'needs access'); RAISE EXCEPTION 'FAIL unconfirmed user made admin';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'This user must confirm their email%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_user_admin(b, true, 'x'); RAISE EXCEPTION 'FAIL no reason accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'A reason is required.' THEN RAISE; END IF; END;
  PERFORM public.set_user_admin(b, true, 'Trusted operator');
  IF NOT public.has_role(b, 'admin') THEN RAISE EXCEPTION 'FAIL grant did not apply'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'role.grant_admin' AND actor = a AND (after->>'user_id')::uuid = b AND after->>'reason' = 'Trusted operator') THEN
    RAISE EXCEPTION 'FAIL grant not audited'; END IF;
  BEGIN PERFORM public.set_user_admin(b, true, 'again'); RAISE EXCEPTION 'FAIL double grant';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'This user is already an admin.' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS grant needs a confirmed email and a reason, and is audited';

  -- 4. nobody changes their own role
  BEGIN PERFORM public.set_user_admin(a, false, 'step down'); RAISE EXCEPTION 'FAIL self-removal allowed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'You can''t change your own role%' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS own role cannot be changed';

  -- 5. another admin removes an admin; the removal is audited and takes effect at once
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  PERFORM public.set_user_admin(a, false, 'Rotating access');
  IF public.has_role(a, 'admin') OR NOT public.has_role(a, 'user') THEN RAISE EXCEPTION 'FAIL removal wrong (admin row gone, user row kept)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'role.remove_admin' AND actor = b AND (after->>'user_id')::uuid = a) THEN RAISE EXCEPTION 'FAIL removal not audited'; END IF;
  BEGIN PERFORM public.set_user_admin(c, false, 'not an admin'); RAISE EXCEPTION 'FAIL removed a non-admin';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'This user is not an admin.' THEN RAISE; END IF; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.admin_users('', 10); RAISE EXCEPTION 'FAIL removed admin still allowed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS another admin removes an admin; audited and immediate';

  -- 6. browsers still cannot write roles directly
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN INSERT INTO public.user_roles (user_id, role) VALUES (c, 'admin'); RAISE EXCEPTION 'FAIL direct role insert';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;
  RAISE NOTICE 'PASS no direct writes to roles';
END $$;
SELECT 'PASS: non-admins blocked, list and details without secrets, grant rules and audit, no self-change, removal audited and immediate, no direct writes; all rolled back' AS step11_result;
ROLLBACK;
