-- Run with full database rights against a confirmed TEMPORARY test account.
-- First set omi.test_user to that account's UUID in this same connection.
-- All orders, price changes, rate counters and role changes below roll back.
BEGIN;
DO $$
DECLARE
  uid uuid := current_setting('omi.test_user')::uuid;
  q jsonb; r jsonb; original jsonb; pv bigint; before_count bigint;
  wallet_before jsonb; treasury_before bigint; calls_before bigint;
  amounts bigint[] := ARRAY[100,200,500,1000];
  fees bigint[] := ARRAY[50,100,250,500];
  expected_coins bigint := 0; expected_cash bigint := 1000000;
  baseline_idx integer; i integer; tmp bigint; key text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM public.create_wallet();
  IF (SELECT cash_cents FROM public.wallets WHERE user_id=uid) <> 1000000 OR
     (SELECT coins FROM public.wallets WHERE user_id=uid) <> 0 THEN
    RAISE EXCEPTION 'Use a fresh test wallet with $10,000 demo cash and zero OMI';
  END IF;
  IF (public.current_price()).price_cents <> 100 OR (public.current_price()).fee_bps <> 50 THEN
    RAISE EXCEPTION 'These fixed acceptance vectors require $1.00 / 50 bps';
  END IF;
  SELECT count(*), max(idx) INTO before_count, baseline_idx FROM public.ledger;
  SELECT to_jsonb(w) INTO wallet_before FROM public.wallets w WHERE user_id=uid;
  SELECT coins INTO treasury_before FROM public.treasury WHERE id=1;
  q := public.get_quote('BUY',100);
  IF NOT (q->>'ok')::boolean OR (q->>'subtotal_cents')::bigint <> 10000 OR
     (q->>'fee_cents')::bigint <> 50 OR (q->>'total_cents')::bigint <> 10050 OR
     extract(epoch FROM ((q->>'valid_until')::timestamptz - now())) NOT BETWEEN 29.99 AND 30.01 THEN
    RAISE EXCEPTION 'Quote fields / 30-second lifetime failed: %', q;
  END IF;
  IF (SELECT count(*) FROM public.ledger) <> before_count OR
     (SELECT to_jsonb(w) FROM public.wallets w WHERE user_id=uid) <> wallet_before OR
     (SELECT coins FROM public.treasury WHERE id=1) <> treasury_before OR
     EXISTS (SELECT 1 FROM public.trade_rate WHERE user_id=uid) OR
     EXISTS (SELECT 1 FROM public.trade_requests WHERE user_id=uid) THEN
    RAISE EXCEPTION 'Read-only quote changed state';
  END IF;
  pv := (q->>'price_version_id')::bigint;
  FOR i IN 1..4 LOOP
    key := 'step4-vector-' || i;
    r := public.execute_trade('BUY',amounts[i],pv,key);
    expected_coins := expected_coins + amounts[i];
    expected_cash := expected_cash - (amounts[i]*100 + fees[i]);
    IF NOT (r->>'ok')::boolean OR
       (r->'tx'->>'fee_cents')::bigint <> fees[i] OR
       (r->'tx'->>'coins_after')::bigint <> expected_coins OR
       (r->'tx'->>'cash_after_cents')::bigint <> expected_cash OR
       (r->'tx'->>'idx')::integer <> baseline_idx+i OR
       (r->'tx'->>'created_by')::uuid <> uid THEN
      RAISE EXCEPTION 'Buy % fee/balance/index/owner failed: %', amounts[i], r;
    END IF;
    IF i=1 THEN original := r; END IF;
  END LOOP;
  IF (SELECT count(DISTINCT txid) FROM public.ledger WHERE idx > baseline_idx) <> 4 OR
     (SELECT coins FROM public.treasury WHERE id=1) <> treasury_before-1800 THEN
    RAISE EXCEPTION 'Distinct hashes or exact supply transfer failed';
  END IF;
  SELECT sum(calls) INTO calls_before FROM public.trade_rate WHERE user_id=uid;
  r := public.execute_trade('BUY',100,pv,'step4-vector-1');
  IF r->'tx' <> original->'tx' OR NOT (r->>'replayed')::boolean OR
     (SELECT count(*) FROM public.ledger) <> before_count+4 OR
     (SELECT sum(calls) FROM public.trade_rate WHERE user_id=uid) <> calls_before THEN
    RAISE EXCEPTION 'Retry produced different result or consumed a rate attempt';
  END IF;

  INSERT INTO public.user_roles(user_id,role) VALUES(uid,'admin') ON CONFLICT DO NOTHING;
  PERFORM public.set_price(101,50,'Step 4 rollback-only price test');
  SELECT to_jsonb(w) INTO wallet_before FROM public.wallets w WHERE user_id=uid;
  SELECT coins INTO treasury_before FROM public.treasury WHERE id=1;
  r := public.execute_trade('BUY',100,pv,'step4-price-change');
  IF r->>'code' <> 'PRICE_CHANGED' OR (r->'quote'->>'price_cents')::bigint <> 101 OR
     (SELECT count(*) FROM public.ledger) <> before_count+4 OR
     (SELECT to_jsonb(w) FROM public.wallets w WHERE user_id=uid) <> wallet_before OR
     (SELECT coins FROM public.treasury WHERE id=1) <> treasury_before OR
     EXISTS (SELECT 1 FROM public.trade_requests WHERE user_id=uid AND idem_key='step4-price-change') THEN
    RAISE EXCEPTION 'Stale price rejection changed financial state: %', r;
  END IF;
  PERFORM public.set_price(100,50,'Step 4 rollback-only restore');
  pv := (public.current_price()).id;
  r := public.execute_trade('SELL',1000000,pv,'step4-too-many-coins');
  IF r->>'code' <> 'INSUFFICIENT_COINS' THEN RAISE EXCEPTION 'Oversell not rejected: %',r; END IF;
  r := public.execute_trade('BUY',1000000,pv,'step4-too-little-cash');
  IF r->>'code' <> 'INSUFFICIENT_CASH' THEN RAISE EXCEPTION 'Overspend not rejected: %',r; END IF;
  UPDATE public.treasury SET coins=0 WHERE id=1;
  r := public.execute_trade('BUY',1,pv,'step4-too-little-supply');
  IF r->>'code' <> 'INSUFFICIENT_SUPPLY' OR (SELECT coins FROM public.treasury WHERE id=1) <> 0 THEN
    RAISE EXCEPTION 'Insufficient supply not rejected without a transfer: %',r;
  END IF;
  UPDATE public.treasury SET coins=treasury_before WHERE id=1;
  UPDATE public.coin_config SET trading_enabled=false WHERE id=1;
  r := public.execute_trade('BUY',1,pv,'step4-paused');
  IF r->>'code' <> 'TRADING_PAUSED' THEN RAISE EXCEPTION 'Paused trade not rejected: %',r; END IF;
  UPDATE public.coin_config SET trading_enabled=true WHERE id=1;
  IF (SELECT count(*) FROM public.ledger) <> before_count+4 OR
     (SELECT to_jsonb(w) FROM public.wallets w WHERE user_id=uid) <> wallet_before OR
     (SELECT coins FROM public.treasury WHERE id=1) <> treasury_before OR
     (SELECT count(*) FROM public.trade_requests WHERE user_id=uid) <> 4 THEN
    RAISE EXCEPTION 'A rejected order changed financial state';
  END IF;

  DELETE FROM public.trade_rate WHERE user_id=uid;
  FOR i IN 1..30 LOOP
    r := public.execute_trade('BUY',0,pv,'step4-limit-' || i);
    IF r->>'code' <> 'INVALID_AMOUNT' THEN RAISE EXCEPTION 'Attempt % rejected too early: %',i,r; END IF;
  END LOOP;
  r := public.execute_trade('BUY',1,pv,'step4-limit-31');
  IF r->>'code' <> 'RATE_LIMITED' OR (r->>'limit_per_min')::integer <> 30 OR
     (SELECT count(*) FROM public.ledger) <> before_count+4 THEN
    RAISE EXCEPTION '31st attempt must be rate limited without a trade: %',r;
  END IF;
  r := public.execute_trade('BUY',100,pv,'step4-vector-1');
  IF r->'tx' <> original->'tx' OR NOT (r->>'replayed')::boolean THEN
    RAISE EXCEPTION 'Completed retry was blocked by rate limit';
  END IF;
  IF NOT (public.verify_ledger()->>'ok')::boolean THEN RAISE EXCEPTION 'Ledger chain failed'; END IF;
END $$;
SELECT 'PASS: read-only quote, four buys, exact fees/balances, retry, price change, oversell, overspend, supply, pause, 30/31 limit, valid chain; all rolled back' AS step4_result;
ROLLBACK;