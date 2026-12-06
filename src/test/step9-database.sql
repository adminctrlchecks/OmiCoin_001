-- Step 9 acceptance: admin gating, pause, freeze, supply, integrity history.
-- Runs in one transaction and rolls back, so no real data changes.
-- Run:  Get-Content src\test\step9-database.sql -Raw | docker exec -i omicoin-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q
BEGIN;
DO $$
DECLARE admin_id uuid; other_id uuid := gen_random_uuid(); r json; addr text; pv bigint; before_sup bigint; ok boolean;
BEGIN
  SELECT u.id INTO admin_id FROM auth.users u JOIN public.user_roles ur ON ur.user_id = u.id AND ur.role = 'admin' LIMIT 1;
  IF admin_id IS NULL THEN RAISE EXCEPTION 'Test needs one admin user.'; END IF;
  SELECT address INTO addr FROM public.wallets WHERE user_id = admin_id;
  SET LOCAL ROLE authenticated;

  -- 1. non-admin cannot call any admin function
  PERFORM set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.set_trading(false, 'x y z'); RAISE EXCEPTION 'FAIL set_trading allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.set_wallet_frozen(addr, true, 'x y z'); RAISE EXCEPTION 'FAIL freeze allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.adjust_supply(10, 'x y z'); RAISE EXCEPTION 'FAIL supply allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.admin_stats(); RAISE EXCEPTION 'FAIL stats allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.admin_wallets('', 5); RAISE EXCEPTION 'FAIL wallets allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  BEGIN PERFORM public.record_integrity_check(); RAISE EXCEPTION 'FAIL integrity allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS non-admin blocked from all 6 admin functions';

  -- 2. admin: pause blocks trades, resume restores them
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  SELECT id INTO pv FROM public.price_versions ORDER BY effective_from DESC, id DESC LIMIT 1;
  PERFORM public.set_trading(false, 'acceptance test pause');
  r := public.execute_trade('BUY', 1, pv, 'step9-pause-' || gen_random_uuid());
  IF r->>'code' <> 'TRADING_PAUSED' THEN RAISE EXCEPTION 'FAIL pause: %', r; END IF;
  PERFORM public.set_trading(true, 'acceptance test resume');
  RAISE NOTICE 'PASS pause blocks execute_trade';

  -- 3. freeze blocks the wallet, unfreeze restores it
  PERFORM public.set_wallet_frozen(addr, true, 'acceptance test freeze');
  r := public.execute_trade('BUY', 1, pv, 'step9-freeze-' || gen_random_uuid());
  IF r->>'code' <> 'WALLET_FROZEN' THEN RAISE EXCEPTION 'FAIL freeze: %', r; END IF;
  PERFORM public.set_wallet_frozen(addr, false, 'acceptance test unfreeze');
  r := public.execute_trade('BUY', 1, pv, 'step9-ok-' || gen_random_uuid());
  IF (r->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL trade after unfreeze: %', r; END IF;
  RAISE NOTICE 'PASS freeze blocks trades, unfreeze restores them';

  -- 4. supply issue and burn keep circulating constant; burn is bounded
  SELECT max_supply INTO before_sup FROM public.coin_config WHERE id = 1;
  PERFORM public.adjust_supply(5000, 'acceptance test issue');
  IF (SELECT max_supply FROM public.coin_config WHERE id = 1) <> before_sup + 5000 THEN RAISE EXCEPTION 'FAIL issue'; END IF;
  PERFORM public.adjust_supply(-5000, 'acceptance test burn');
  BEGIN PERFORM public.adjust_supply(-999999999, 'too big burn'); RAISE EXCEPTION 'FAIL oversize burn allowed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Cannot burn%' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS supply issue/burn bounded';

  -- 5. integrity check recorded, chain valid, and every action audited
  IF NOT (public.record_integrity_check()).ok THEN RAISE EXCEPTION 'FAIL chain invalid'; END IF;
  IF (SELECT count(*) FROM public.audit_log WHERE action IN ('trading.pause','trading.resume','wallet.freeze','wallet.unfreeze','supply.issue','supply.burn')
        AND created_at >= now() - interval '1 minute') < 6 THEN RAISE EXCEPTION 'FAIL audit entries missing'; END IF;
  RAISE NOTICE 'PASS integrity recorded and all admin actions audited';
END $$;
ROLLBACK;
