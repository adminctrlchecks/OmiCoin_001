-- Step 12 acceptance: adding currencies and switching them on and off. Runs in one transaction with temporary
-- accounts and rolls back, so no real data changes. Run as the cluster superuser:
--   Get-Content src\test\step12-currency-management-database.sql -Raw | docker exec -i omicoin-pg psql -U postgres -d omicoin -v ON_ERROR_STOP=1 -q
BEGIN;
DO $$
DECLARE a uuid; b uuid; c uuid; d uuid; addr_b text; pv public.price_versions; fx public.fx_rates; q jsonb; r jsonb; start_cash bigint; before_bal bigint;
BEGIN
  INSERT INTO auth.users (email, encrypted_password, email_confirmed_at) VALUES ('step12-a@example.test', 'x', now()) RETURNING id INTO a;
  INSERT INTO auth.users (email, encrypted_password, email_confirmed_at) VALUES ('step12-b@example.test', 'x', now()) RETURNING id INTO b;
  INSERT INTO auth.users (email, encrypted_password, email_confirmed_at) VALUES ('step12-c@example.test', 'x', now()) RETURNING id INTO c;
  INSERT INTO auth.users (email, encrypted_password, email_confirmed_at) VALUES ('step12-d@example.test', 'x', now()) RETURNING id INTO d;
  INSERT INTO public.user_roles (user_id, role) VALUES (a, 'admin');
  start_cash := (SELECT starting_cash_cents FROM public.coin_config WHERE id = 1);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  PERFORM public.create_wallet();
  SELECT address INTO addr_b FROM public.wallets WHERE user_id = b;

  -- 1. only admins manage currencies
  BEGIN PERFORM public.add_currency('GBP', 'British pound', 2, U&'\00A3', '', 79, true, 'not an admin'); RAISE EXCEPTION 'FAIL non-admin added';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_currency_active('INR', false, 'not an admin'); RAISE EXCEPTION 'FAIL non-admin switched';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS non-admins blocked';

  -- 2. bad input is refused
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.add_currency('gb1', 'Bad', 2, 'x', '', 79, true, 'bad code'); RAISE EXCEPTION 'FAIL bad code';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The code must be%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.add_currency('GBP', 'British pound', 9, 'x', '', 79, true, 'too many decimals'); RAISE EXCEPTION 'FAIL decimals';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Decimals must be%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.add_currency('GBP', 'British pound', 2, '', '', 79, true, 'no symbol'); RAISE EXCEPTION 'FAIL no symbol';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Give a symbol%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.add_currency('GBP', 'British pound', 2, 'x', '', 0, true, 'zero rate'); RAISE EXCEPTION 'FAIL zero rate';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The rate must be%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.add_currency('INR', 'Rupee again', 2, 'x', '', 8500, true, 'duplicate'); RAISE EXCEPTION 'FAIL duplicate';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'INR already exists.' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS bad input refused';

  -- 3. a new currency starts inactive; existing wallets get the starting worth when chosen
  r := public.add_currency('gbp', 'British pound', 2, U&'\00A3', '', 79, true, 'Launching GBP')::jsonb;
  IF r->>'code' <> 'GBP' OR (r->>'active')::boolean OR (SELECT active FROM public.currencies WHERE code = 'GBP') THEN RAISE EXCEPTION 'FAIL new currency must start inactive: %', r; END IF;
  IF (SELECT amount FROM public.wallet_balances WHERE wallet = addr_b AND currency = 'GBP') <> start_cash * 79 / 100 THEN RAISE EXCEPTION 'FAIL existing wallet not granted'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'currency.add' AND actor = a AND after->>'code' = 'GBP') THEN RAISE EXCEPTION 'FAIL add not audited'; END IF;
  IF (SELECT prefix FROM public.currencies WHERE code = 'GBP') <> U&'\00A3' THEN RAISE EXCEPTION 'FAIL symbol not stored'; END IF;
  RAISE NOTICE 'PASS added inactive, existing wallets granted, audited';

  -- 4. an inactive currency can't be quoted or traded
  q := public.get_quote('BUY', 10, 'GBP')::jsonb;
  IF q->>'code' <> 'CURRENCY_UNAVAILABLE' THEN RAISE EXCEPTION 'FAIL inactive quoted: %', q; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  pv := public.current_price();
  r := public.execute_trade('BUY', 10, pv.id, 'step12-inactive-0001', 'GBP', (public.current_fx_rate('GBP')).id)::jsonb;
  IF r->>'code' <> 'CURRENCY_UNAVAILABLE' THEN RAISE EXCEPTION 'FAIL inactive traded: %', r; END IF;
  RAISE NOTICE 'PASS inactive currency refused';

  -- 5. switched on, it trades and hashes its code into the record
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  PERFORM public.set_currency_active('GBP', true, 'Rate checked');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  fx := public.current_fx_rate('GBP');
  q := public.get_quote('BUY', 10, 'GBP')::jsonb;
  IF NOT (q->>'ok')::boolean OR (q->>'price_cents')::bigint <> (pv.price_cents::bigint * 79 + 50) / 100 THEN RAISE EXCEPTION 'FAIL GBP quote: %', q; END IF;
  SELECT amount INTO before_bal FROM public.wallet_balances WHERE wallet = addr_b AND currency = 'GBP';
  r := public.execute_trade('BUY', 10, pv.id, 'step12-gbp-buy-0001', 'GBP', fx.id)::jsonb;
  IF NOT (r->>'ok')::boolean OR r->'tx'->>'currency' <> 'GBP' THEN RAISE EXCEPTION 'FAIL GBP buy: %', r; END IF;
  IF (SELECT amount FROM public.wallet_balances WHERE wallet = addr_b AND currency = 'GBP') <> before_bal - (q->>'total_cents')::bigint THEN RAISE EXCEPTION 'FAIL GBP balance'; END IF;
  IF public.ledger_preimage((SELECT l FROM public.ledger l WHERE txid = r->'tx'->>'txid')) NOT LIKE '%,"GBP"]' THEN RAISE EXCEPTION 'FAIL GBP code not hashed'; END IF;
  RAISE NOTICE 'PASS active GBP trades; its code is in the record';

  -- 6. new wallets: granted when the currency says so, zero otherwise
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  PERFORM public.add_currency('JPY', 'Japanese yen', 0, U&'\00A5', '', 15000, false, 'Yen starts at zero');
  IF EXISTS (SELECT 1 FROM public.wallet_balances WHERE currency = 'JPY') THEN RAISE EXCEPTION 'FAIL JPY granted although not chosen'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  PERFORM public.create_wallet();
  IF (SELECT amount FROM public.wallet_balances b2 JOIN public.wallets w ON w.address = b2.wallet WHERE w.user_id = c AND b2.currency = 'GBP') <> start_cash * 79 / 100 THEN
    RAISE EXCEPTION 'FAIL new wallet missing GBP grant'; END IF;
  IF EXISTS (SELECT 1 FROM public.wallet_balances b2 JOIN public.wallets w ON w.address = b2.wallet WHERE w.user_id = c AND b2.currency = 'JPY') THEN
    RAISE EXCEPTION 'FAIL new wallet got JPY'; END IF;
  RAISE NOTICE 'PASS new wallets follow each currency''s starting-balance choice';

  -- 7. switched off: no more quotes or orders, balances and records kept
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  PERFORM public.set_currency_active('GBP', false, 'Pausing GBP');
  IF (public.get_quote('SELL', 1, 'GBP')::jsonb)->>'code' <> 'CURRENCY_UNAVAILABLE' THEN RAISE EXCEPTION 'FAIL deactivated still quoted'; END IF;
  IF (SELECT amount FROM public.wallet_balances WHERE wallet = addr_b AND currency = 'GBP') <> before_bal - (q->>'total_cents')::bigint THEN RAISE EXCEPTION 'FAIL balance changed on deactivation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'currency.deactivate' AND after->>'code' = 'GBP')
     OR NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'currency.activate' AND after->>'code' = 'GBP') THEN RAISE EXCEPTION 'FAIL switch not audited'; END IF;
  BEGIN PERFORM public.set_currency_active('GBP', false, 'again'); RAISE EXCEPTION 'FAIL double switch';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'GBP is already inactive.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_currency_active('USD', false, 'turn off dollars'); RAISE EXCEPTION 'FAIL USD switched off';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'The US dollar is always active.' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS deactivation refuses trading, keeps balances, is audited; USD always on';

  -- 8. code and decimals never change, and currencies are never deleted
  BEGIN UPDATE public.currencies SET decimals = 3 WHERE code = 'GBP'; RAISE EXCEPTION 'FAIL decimals changed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'A currency''s code and decimals never change.' THEN RAISE; END IF; END;
  BEGIN DELETE FROM public.currencies WHERE code = 'JPY'; RAISE EXCEPTION 'FAIL currency deleted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Currencies are never deleted%' THEN RAISE; END IF; END;
  IF NOT (public.verify_ledger()->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL ledger chain'; END IF;
  RAISE NOTICE 'PASS code and decimals fixed, no deletes, chain valid';
END $$;
SELECT 'PASS: admin-only, bad input refused, added inactive with grants, inactive refused, active trades and hashes its code, new-wallet grants, deactivation keeps balances, USD always on, fixed decimals, no deletes; all rolled back' AS step12_result;
ROLLBACK;
