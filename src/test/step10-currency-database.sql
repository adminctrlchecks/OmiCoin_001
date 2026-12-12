-- Step 10 acceptance: multi-currency test balances. Runs in one transaction and rolls back.
-- Run with full database rights against a confirmed account with no trades, like step 4: first set
-- omi.test_user to that account's UUID in this same connection. All orders, rates and balances below roll back.
BEGIN;
DO $$
DECLARE
  uid uuid := current_setting('omi.test_user')::uuid;
  addr text; pv public.price_versions; fx_inr public.fx_rates; fx_btc public.fx_rates; vec public.ledger;
  start_cash bigint; q jsonb; r jsonb; unit bigint; fee bigint; total bigint;
  inr_before bigint; btc_before bigint; t_before bigint; usd_total bigint;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);

  -- 1. the built-in currencies' decimals (must match CURRENCY_INFO in src/lib/omi.ts) and rates; admins may add more
  IF (SELECT string_agg(code || ':' || decimals, ',' ORDER BY sort) FROM public.currencies WHERE code IN ('USD','INR','EUR','USDT','BTC')) <> 'USD:2,INR:2,EUR:2,USDT:2,BTC:8' THEN
    RAISE EXCEPTION 'FAIL currencies or decimals differ from CURRENCY_INFO'; END IF;
  IF (public.current_fx_rate('USD')).units_per_usd <> 100 THEN RAISE EXCEPTION 'FAIL the USD rate must be 100'; END IF;
  IF EXISTS (SELECT 1 FROM public.currencies c WHERE (public.current_fx_rate(c.code)).id IS NULL) THEN RAISE EXCEPTION 'FAIL a currency has no rate'; END IF;
  RAISE NOTICE 'PASS currencies, decimals and rates';

  -- 2. every currency starts with the starting cash's worth; USD is unchanged
  PERFORM public.create_wallet();
  SELECT address INTO addr FROM public.wallets WHERE user_id = uid;
  start_cash := (SELECT starting_cash_cents FROM public.coin_config WHERE id = 1);
  IF (SELECT cash_cents FROM public.wallets WHERE address = addr) <> start_cash OR (SELECT coins FROM public.wallets WHERE address = addr) <> 0 THEN
    RAISE EXCEPTION 'Use a fresh test account with no trades'; END IF;
  IF (SELECT count(*) FROM public.wallet_balances WHERE wallet = addr) <> (SELECT count(*) FROM public.currencies WHERE code <> 'USD' AND grant_new_wallets) THEN
    RAISE EXCEPTION 'FAIL the wallet is missing a currency balance'; END IF;
  IF EXISTS (SELECT 1 FROM public.wallet_balances b WHERE b.wallet = addr
             AND b.amount <> start_cash * (public.current_fx_rate(b.currency)).units_per_usd / 100) THEN
    RAISE EXCEPTION 'FAIL a starting balance is not worth the starting cash'; END IF;
  RAISE NOTICE 'PASS starting balances in every currency';

  -- 3. the hashed text matches preimage() in src/lib/omi.ts (same vector as src/test/omi.test.ts)
  vec.idx := 1; vec.txid := ''; vec.type := 'BUY'; vec.wallet := 'OMI' || repeat('a', 40); vec.amount := 100;
  vec.price_cents := 8500; vec.fee_cents := 4250; vec.total_cents := 854250; vec.coins_after := 100; vec.cash_after_cents := 84145750;
  vec."timestamp" := '2026-01-01T00:00:01.000Z'; vec.prev_hash := 'ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14';
  vec.currency := 'INR';
  IF public.ledger_preimage(vec) <> '[1,"BUY","OMIaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",100,8500,4250,854250,100,84145750,"2026-01-01T00:00:01.000Z","ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14","INR"]'
     OR '0x' || encode(extensions.digest(public.ledger_preimage(vec), 'sha256'), 'hex') <> '0xdf98e28661b97605e234c7c0c7b62f17703149d4875bba37383ed2be09020d98' THEN
    RAISE EXCEPTION 'FAIL INR preimage differs from the TypeScript vector: %', public.ledger_preimage(vec); END IF;
  vec.currency := 'USD';
  IF public.ledger_preimage(vec) LIKE '%"USD"]' THEN RAISE EXCEPTION 'FAIL a USD preimage must not include the currency'; END IF;
  RAISE NOTICE 'PASS preimage matches TypeScript; USD records hash as before';

  -- 4. buy in INR: exact amounts, INR debited, USD untouched, rate recorded
  pv := public.current_price(); fx_inr := public.current_fx_rate('INR');
  unit := (pv.price_cents::bigint * fx_inr.units_per_usd + 50) / 100;
  q := public.get_quote('BUY', 100, 'INR')::jsonb;
  IF q->>'currency' <> 'INR' OR (q->>'price_cents')::bigint <> unit OR (q->>'fx_rate_id')::bigint <> fx_inr.id
     OR (q->>'fee_cents')::bigint <> (100 * unit * pv.fee_bps + 5000) / 10000 THEN RAISE EXCEPTION 'FAIL INR quote: %', q; END IF;
  SELECT amount INTO inr_before FROM public.wallet_balances WHERE wallet = addr AND currency = 'INR';
  SELECT coins INTO t_before FROM public.treasury WHERE id = 1;
  r := public.execute_trade('BUY', 100, pv.id, 'step10-inr-buy-0001', 'INR', fx_inr.id)::jsonb;
  IF NOT (r->>'ok')::boolean OR r->'tx'->>'currency' <> 'INR' OR (r->'tx'->>'total_cents')::bigint <> (q->>'total_cents')::bigint THEN
    RAISE EXCEPTION 'FAIL INR buy: %', r; END IF;
  IF (SELECT amount FROM public.wallet_balances WHERE wallet = addr AND currency = 'INR') <> inr_before - (q->>'total_cents')::bigint
     OR (r->'tx'->>'cash_after_cents')::bigint <> inr_before - (q->>'total_cents')::bigint THEN RAISE EXCEPTION 'FAIL INR balance not debited exactly'; END IF;
  IF (SELECT cash_cents FROM public.wallets WHERE address = addr) <> start_cash THEN RAISE EXCEPTION 'FAIL an INR trade changed the USD balance'; END IF;
  IF (SELECT coins FROM public.wallets WHERE address = addr) <> 100 OR (SELECT coins FROM public.treasury WHERE id = 1) <> t_before - 100 THEN
    RAISE EXCEPTION 'FAIL coins or treasury wrong after the INR buy'; END IF;
  IF (SELECT fx_rate_id FROM public.ledger WHERE txid = r->'tx'->>'txid') <> fx_inr.id THEN RAISE EXCEPTION 'FAIL rate not recorded on the record'; END IF;
  RAISE NOTICE 'PASS buy in INR';

  -- 5. the same request key replays without a second trade
  r := public.execute_trade('BUY', 100, pv.id, 'step10-inr-buy-0001', 'INR', fx_inr.id)::jsonb;
  IF NOT coalesce((r->>'replayed')::boolean, false) OR (SELECT coins FROM public.wallets WHERE address = addr) <> 100 THEN
    RAISE EXCEPTION 'FAIL retry was not a replay: %', r; END IF;
  RAISE NOTICE 'PASS retry replays the INR order';

  -- 6. an order at an old rate, or a non-USD order without a rate, is refused with a fresh quote
  INSERT INTO public.fx_rates (currency, units_per_usd, reason) VALUES ('INR', fx_inr.units_per_usd + 100, 'step10 rate change');
  r := public.execute_trade('BUY', 10, pv.id, 'step10-inr-stale-01', 'INR', fx_inr.id)::jsonb;
  IF r->>'code' <> 'PRICE_CHANGED' OR (r->'quote'->>'fx_rate_id')::bigint = fx_inr.id THEN RAISE EXCEPTION 'FAIL stale rate accepted: %', r; END IF;
  r := public.execute_trade('BUY', 10, pv.id, 'step10-inr-norate-1', 'INR', NULL)::jsonb;
  IF r->>'code' <> 'PRICE_CHANGED' THEN RAISE EXCEPTION 'FAIL INR order without a rate accepted: %', r; END IF;
  RAISE NOTICE 'PASS old or missing rate refused';

  -- 7. sell into BTC credits the BTC balance and returns coins to the treasury
  fx_btc := public.current_fx_rate('BTC');
  unit := (pv.price_cents::bigint * fx_btc.units_per_usd + 50) / 100;
  fee := (40 * unit * pv.fee_bps + 5000) / 10000; total := 40 * unit - fee;
  SELECT amount INTO btc_before FROM public.wallet_balances WHERE wallet = addr AND currency = 'BTC';
  r := public.execute_trade('SELL', 40, pv.id, 'step10-btc-sell-001', 'BTC', fx_btc.id)::jsonb;
  IF NOT (r->>'ok')::boolean OR (r->'tx'->>'total_cents')::bigint <> total OR (r->'tx'->>'fee_cents')::bigint <> fee THEN RAISE EXCEPTION 'FAIL BTC sell: %', r; END IF;
  IF (SELECT amount FROM public.wallet_balances WHERE wallet = addr AND currency = 'BTC') <> btc_before + total THEN RAISE EXCEPTION 'FAIL BTC balance not credited exactly'; END IF;
  IF (SELECT coins FROM public.wallets WHERE address = addr) <> 60 OR (SELECT coins FROM public.treasury WHERE id = 1) <> t_before - 60 THEN
    RAISE EXCEPTION 'FAIL coins or treasury wrong after the BTC sell'; END IF;
  RAISE NOTICE 'PASS sell into BTC';

  -- 8. a USD order in the old 4-argument form still works and hashes without a currency
  r := public.execute_trade('BUY', 5, pv.id, 'step10-usd-buy-0001')::jsonb;
  usd_total := 5 * pv.price_cents + (5 * pv.price_cents * pv.fee_bps + 5000) / 10000;
  IF NOT (r->>'ok')::boolean OR r->'tx'->>'currency' <> 'USD' OR (SELECT cash_cents FROM public.wallets WHERE address = addr) <> start_cash - usd_total THEN
    RAISE EXCEPTION 'FAIL USD order: %', r; END IF;
  IF public.ledger_preimage((SELECT l FROM public.ledger l WHERE txid = r->'tx'->>'txid')) LIKE '%"USD"]' THEN RAISE EXCEPTION 'FAIL USD record hashed with its currency'; END IF;
  RAISE NOTICE 'PASS USD orders unchanged';

  -- 9. not enough EUR, and an unknown currency
  r := public.execute_trade('BUY', 1000000, pv.id, 'step10-eur-toomuch1', 'EUR', (public.current_fx_rate('EUR')).id)::jsonb;
  IF r->>'code' <> 'INSUFFICIENT_CASH' OR r->>'currency' <> 'EUR' THEN RAISE EXCEPTION 'FAIL EUR overspend: %', r; END IF;
  q := public.get_quote('BUY', 1, 'XYZ')::jsonb;
  r := public.execute_trade('BUY', 1, pv.id, 'step10-unknown-0001', 'XYZ', NULL)::jsonb;
  IF q->>'code' <> 'CURRENCY_UNAVAILABLE' OR r->>'code' <> 'CURRENCY_UNAVAILABLE' THEN RAISE EXCEPTION 'FAIL unknown currency: % / %', q, r; END IF;
  RAISE NOTICE 'PASS overspend in EUR and unknown currency refused';

  -- 10. only admins set rates; only the owner (or an admin) reads a wallet's balances
  BEGIN PERFORM public.set_fx_rate('INR', 9000, 'not an admin'); RAISE EXCEPTION 'FAIL non-admin set a rate';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'Admins only.' THEN RAISE; END IF; END;
  SET LOCAL ROLE authenticated;
  IF (SELECT count(*) FROM public.wallet_balances WHERE wallet = addr) <> (SELECT count(*) FROM public.currencies WHERE code <> 'USD' AND grant_new_wallets) THEN
    RAISE EXCEPTION 'FAIL the owner cannot read their balances'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  IF EXISTS (SELECT 1 FROM public.wallet_balances WHERE wallet = addr) THEN RAISE EXCEPTION 'FAIL another user can read these balances'; END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS rate changes are admin-only and balances are private';

  -- 11. the chain stays valid with mixed-currency records, and stats still compute
  IF NOT (public.verify_ledger()->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL ledger chain'; END IF;
  PERFORM public.ledger_stats();
  RAISE NOTICE 'PASS chain valid with mixed currencies';
END $$;
SELECT 'PASS: currencies, starting balances, preimage vector, INR buy, retry, stale rate, BTC sell, USD unchanged, overspend, unknown currency, admin-only rates, private balances, valid chain; all rolled back' AS step10_result;
ROLLBACK;
