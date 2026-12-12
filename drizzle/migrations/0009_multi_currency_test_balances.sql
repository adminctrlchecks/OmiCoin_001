-- Multi-currency test balances. Wallets hold USD (still wallets.cash_cents) plus INR, EUR, USDT and BTC
-- (public.wallet_balances), all integer minor units. Exchange rates are admin-set, append-only versions, like
-- price_versions. A trade picks one currency: its ledger amounts are in that currency's minor units, and the
-- currency is appended to the hashed record. USD records hash exactly as before, so every existing txid stays valid.

-- ---- currencies ------------------------------------------------------------------------------------------
CREATE TABLE public.currencies (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{3,5}$'),
  name text NOT NULL,
  decimals smallint NOT NULL CHECK (decimals BETWEEN 0 AND 8),   -- minor units per unit = 10^decimals
  sort smallint NOT NULL UNIQUE);
GRANT SELECT ON public.currencies TO anon, authenticated;
ALTER TABLE public.currencies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "currencies are public" ON public.currencies FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.currencies (code, name, decimals, sort) VALUES
  ('USD', 'US dollar', 2, 1), ('INR', 'Indian rupee', 2, 2), ('EUR', 'Euro', 2, 3), ('USDT', 'Tether', 2, 4), ('BTC', 'Bitcoin', 8, 5);

-- ---- exchange rates: minor units of the currency per 1 US dollar --------------------------------------------
CREATE TABLE public.fx_rates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  currency text NOT NULL REFERENCES public.currencies(code),
  units_per_usd bigint NOT NULL CHECK (units_per_usd BETWEEN 1 AND 100000000),
  effective_from timestamptz NOT NULL DEFAULT clock_timestamp(),
  set_by uuid,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500));
CREATE INDEX fx_rates_current_idx ON public.fx_rates (currency, effective_from DESC, id DESC);
GRANT SELECT ON public.fx_rates TO anon, authenticated;
ALTER TABLE public.fx_rates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rate history is public" ON public.fx_rates FOR SELECT TO anon, authenticated USING (true);
CREATE TRIGGER fx_rates_append_only BEFORE UPDATE OR DELETE ON public.fx_rates FOR EACH ROW EXECUTE FUNCTION public.block_changes();
INSERT INTO public.fx_rates (currency, units_per_usd, reason) VALUES
  ('USD', 100, 'Fixed: 100 cents per dollar'),
  ('INR', 8500, 'Initial rate (placeholder: review in the admin console)'),
  ('EUR', 92, 'Initial rate (placeholder: review in the admin console)'),
  ('USDT', 100, 'Initial rate (placeholder: review in the admin console)'),
  ('BTC', 1000, 'Initial rate (placeholder: review in the admin console)');

CREATE FUNCTION public.current_fx_rate(p_currency text) RETURNS public.fx_rates
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.fx_rates WHERE currency = p_currency ORDER BY effective_from DESC, id DESC LIMIT 1
$$;

-- ---- balances in the non-USD currencies (USD stays in wallets.cash_cents) -----------------------------------
CREATE TABLE public.wallet_balances (
  wallet text NOT NULL REFERENCES public.wallets(address) ON DELETE CASCADE,
  currency text NOT NULL REFERENCES public.currencies(code) CHECK (currency <> 'USD'),
  amount bigint NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (wallet, currency));
GRANT SELECT ON public.wallet_balances TO authenticated;
ALTER TABLE public.wallet_balances ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner or admin reads balances" ON public.wallet_balances FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.wallets w WHERE w.address = wallet_balances.wallet
                 AND (w.user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'))));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.currencies, public.fx_rates, public.wallet_balances FROM anon, authenticated, public;

-- Every wallet holds the starting cash's worth of each currency (existing wallets too; their USD is unchanged).
INSERT INTO public.wallet_balances (wallet, currency, amount)
  SELECT w.address, c.code, (cfg.starting_cash_cents * (public.current_fx_rate(c.code)).units_per_usd) / 100
  FROM public.wallets w CROSS JOIN public.currencies c CROSS JOIN public.coin_config cfg
  WHERE c.code <> 'USD' AND cfg.id = 1
  ON CONFLICT (wallet, currency) DO NOTHING;

-- ---- ledger: the currency of each record (hashed when not USD) and the rate used (metadata, not hashed) ------
ALTER TABLE public.ledger ADD COLUMN currency text NOT NULL DEFAULT 'USD' REFERENCES public.currencies(code),
  ADD COLUMN fx_rate_id bigint REFERENCES public.fx_rates(id);
COMMENT ON COLUMN public.ledger.currency IS 'Hashed only when not USD: appended as the last preimage element';
COMMENT ON COLUMN public.ledger.fx_rate_id IS 'Not hashed: metadata only';
COMMENT ON COLUMN public.ledger.price_cents IS 'Per-OMI price in minor units of ledger.currency (cents for USD); fee/total/cash_after likewise';

-- Same text as before for USD records; other currencies append the currency code. Mirrors preimage() in src/lib/omi.ts.
CREATE OR REPLACE FUNCTION public.ledger_preimage(l public.ledger) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT '[' || l.idx || ',' || to_json(l.type)::text || ',' || to_json(l.wallet)::text || ',' || l.amount || ',' ||
    l.price_cents || ',' || l.fee_cents || ',' || l.total_cents || ',' || l.coins_after || ',' || l.cash_after_cents || ',' ||
    to_json(l."timestamp")::text || ',' || to_json(l.prev_hash)::text ||
    CASE WHEN COALESCE(l.currency, 'USD') <> 'USD' THEN ',' || to_json(l.currency)::text ELSE '' END || ']'
$$;

DROP FUNCTION public.ledger_append(text, text, bigint, integer, bigint, bigint, bigint, bigint, bigint, uuid);
CREATE FUNCTION public.ledger_append(p_type text, p_wallet text, p_amount bigint, p_price integer, p_fee bigint,
  p_total bigint, p_coins_after bigint, p_cash_after bigint, p_price_version bigint DEFAULT NULL, p_created_by uuid DEFAULT NULL,
  p_currency text DEFAULT 'USD', p_fx_rate bigint DEFAULT NULL)
RETURNS public.ledger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE last_row public.ledger; rec public.ledger;
BEGIN
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO last_row FROM public.ledger ORDER BY idx DESC LIMIT 1;
  rec.idx := COALESCE(last_row.idx + 1, 0);
  rec.type := p_type; rec.wallet := p_wallet; rec.amount := p_amount; rec.price_cents := p_price;
  rec.fee_cents := p_fee; rec.total_cents := p_total; rec.coins_after := p_coins_after; rec.cash_after_cents := p_cash_after;
  rec.currency := COALESCE(p_currency, 'USD');
  rec."timestamp" := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  rec.prev_hash := CASE WHEN last_row.txid IS NULL THEN repeat('0', 64) ELSE substr(last_row.txid, 3) END;
  rec.txid := '0x' || encode(digest(public.ledger_preimage(rec), 'sha256'), 'hex');
  rec.price_version_id := p_price_version; rec.created_by := p_created_by; rec.fx_rate_id := p_fx_rate;
  INSERT INTO public.ledger SELECT rec.*;
  RETURN rec;
END $$;
REVOKE ALL ON FUNCTION public.ledger_append(text, text, bigint, integer, bigint, bigint, bigint, bigint, bigint, uuid, text, bigint)
  FROM public, anon, authenticated, service_role;

-- ---- quote: per-OMI price in the chosen currency = (USD cents x units per USD + 50) div 100, then the usual fee
DROP FUNCTION public.get_quote(text, bigint);
CREATE FUNCTION public.get_quote(p_type text, p_amount bigint, p_currency text DEFAULT 'USD')
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cfg public.coin_config; pv public.price_versions; fx public.fx_rates; unit bigint; gross bigint; fee bigint;
BEGIN
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  IF NOT cfg.trading_enabled THEN RETURN json_build_object('ok', false, 'code', 'TRADING_PAUSED'); END IF;
  IF p_type IS NULL OR p_type NOT IN ('BUY','SELL') OR p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RETURN json_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'max_amount', cfg.max_amount); END IF;
  fx := public.current_fx_rate(p_currency);
  IF fx.id IS NULL THEN RETURN json_build_object('ok', false, 'code', 'CURRENCY_UNAVAILABLE'); END IF;
  pv := public.current_price();
  unit := (pv.price_cents::bigint * fx.units_per_usd + 50) / 100;
  IF unit < 1 OR unit > 2147483647 THEN RETURN json_build_object('ok', false, 'code', 'CURRENCY_UNAVAILABLE'); END IF;
  gross := p_amount * unit;
  fee := (gross * pv.fee_bps + 5000) / 10000;
  RETURN json_build_object('ok', true, 'type', p_type, 'amount', p_amount, 'currency', fx.currency,
    'price_version_id', pv.id, 'fx_rate_id', fx.id, 'units_per_usd', fx.units_per_usd,
    'price_cents', unit, 'fee_bps', pv.fee_bps, 'subtotal_cents', gross, 'fee_cents', fee,
    'total_cents', CASE WHEN p_type = 'BUY' THEN gross + fee ELSE gross - fee END,
    'valid_until', to_char((now() + interval '30 seconds') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
END $$;
REVOKE EXECUTE ON FUNCTION public.get_quote(text, bigint, text) FROM public;
GRANT EXECUTE ON FUNCTION public.get_quote(text, bigint, text) TO anon, authenticated;

-- ---- execute_trade: same steps and lock order as 0005, plus the currency's balance (locked with the wallet) and
-- a rate-version check next to the price-version check. Old 4-argument calls still trade in USD.
DROP FUNCTION public.execute_trade(text, bigint, bigint, text);
CREATE FUNCTION public.execute_trade(p_type text, p_amount bigint, p_price_version_id bigint, p_idempotency_key text,
  p_currency text DEFAULT 'USD', p_fx_rate_id bigint DEFAULT NULL)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $$
DECLARE uid uuid := auth.uid(); cfg public.coin_config; pv public.price_versions; fx public.fx_rates; w public.wallets; t public.treasury;
        prior public.trade_requests; q json; row public.ledger; res jsonb; n integer;
        unit bigint; gross bigint; fee bigint; total bigint; c bigint; cash bigint;
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = uid AND email_confirmed_at IS NOT NULL) THEN
    RETURN json_build_object('ok', false, 'code', 'NOT_SIGNED_IN'); END IF;
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 100 THEN
    RETURN json_build_object('ok', false, 'code', 'INVALID_REQUEST'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('omi_execute:' || uid::text, 0));
  SELECT * INTO prior FROM public.trade_requests WHERE user_id = uid AND idem_key = p_idempotency_key;
  IF FOUND THEN RETURN (prior.result || jsonb_build_object('replayed', true))::json; END IF;
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  INSERT INTO public.trade_rate (user_id, minute, calls) VALUES (uid, date_trunc('minute', clock_timestamp()), 1)
    ON CONFLICT (user_id, minute) DO UPDATE SET calls = public.trade_rate.calls + 1 RETURNING calls INTO n;
  DELETE FROM public.trade_rate WHERE user_id = uid AND minute < date_trunc('minute', clock_timestamp()) - interval '1 hour';
  IF n > cfg.trade_rate_per_min THEN RETURN json_build_object('ok', false, 'code', 'RATE_LIMITED', 'limit_per_min', cfg.trade_rate_per_min); END IF;
  IF p_type IS NULL OR p_type NOT IN ('BUY','SELL') OR p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RETURN json_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'max_amount', cfg.max_amount); END IF;
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1 FOR SHARE;
  IF NOT cfg.trading_enabled THEN RETURN json_build_object('ok', false, 'code', 'TRADING_PAUSED'); END IF;
  fx := public.current_fx_rate(p_currency);
  IF fx.id IS NULL THEN RETURN json_build_object('ok', false, 'code', 'CURRENCY_UNAVAILABLE'); END IF;
  pv := public.current_price();
  -- The order must use the price and rate it was quoted at. USD orders may omit the rate (it never changes).
  IF p_price_version_id IS DISTINCT FROM pv.id
     OR (p_fx_rate_id IS NULL AND fx.currency <> 'USD')
     OR (p_fx_rate_id IS NOT NULL AND p_fx_rate_id IS DISTINCT FROM fx.id) THEN
    q := public.get_quote(p_type, p_amount, p_currency);
    RETURN json_build_object('ok', false, 'code', 'PRICE_CHANGED', 'quote', q);
  END IF;
  unit := (pv.price_cents::bigint * fx.units_per_usd + 50) / 100;
  IF unit < 1 OR unit > 2147483647 THEN RETURN json_build_object('ok', false, 'code', 'CURRENCY_UNAVAILABLE'); END IF;
  SELECT * INTO w FROM public.wallets WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'code', 'NO_WALLET'); END IF;
  IF w.frozen THEN RETURN json_build_object('ok', false, 'code', 'WALLET_FROZEN'); END IF;
  IF fx.currency = 'USD' THEN
    cash := w.cash_cents;
  ELSE
    SELECT amount INTO cash FROM public.wallet_balances WHERE wallet = w.address AND currency = fx.currency FOR UPDATE;
    IF NOT FOUND THEN cash := 0; END IF;
  END IF;
  SELECT * INTO t FROM public.treasury WHERE id = 1 FOR UPDATE;
  gross := p_amount * unit;
  fee := (gross * pv.fee_bps + 5000) / 10000;
  c := w.coins;
  IF p_type = 'BUY' THEN
    total := gross + fee;
    IF t.coins < p_amount THEN RETURN json_build_object('ok', false, 'code', 'INSUFFICIENT_SUPPLY', 'available', t.coins); END IF;
    IF cash < total THEN RETURN json_build_object('ok', false, 'code', 'INSUFFICIENT_CASH', 'currency', fx.currency, 'cash_cents', cash, 'needed_cents', total); END IF;
    c := c + p_amount; cash := cash - total;
    UPDATE public.treasury SET coins = coins - p_amount WHERE id = 1;
  ELSE
    total := gross - fee;
    IF c < p_amount THEN RETURN json_build_object('ok', false, 'code', 'INSUFFICIENT_COINS', 'coins', c); END IF;
    c := c - p_amount; cash := cash + total;
    UPDATE public.treasury SET coins = coins + p_amount WHERE id = 1;
  END IF;
  IF fx.currency = 'USD' THEN
    UPDATE public.wallets SET coins = c, cash_cents = cash WHERE address = w.address;
  ELSE
    UPDATE public.wallets SET coins = c WHERE address = w.address;
    INSERT INTO public.wallet_balances (wallet, currency, amount) VALUES (w.address, fx.currency, cash)
      ON CONFLICT (wallet, currency) DO UPDATE SET amount = EXCLUDED.amount;
  END IF;
  row := public.ledger_append(p_type, w.address, p_amount, unit::integer, fee, total, c, cash, pv.id, uid, fx.currency, fx.id);
  res := jsonb_build_object('ok', true, 'tx', to_jsonb(row));
  INSERT INTO public.trade_requests (user_id, idem_key, ledger_idx, result) VALUES (uid, p_idempotency_key, row.idx, res);
  RETURN res::json;
END $$;
REVOKE EXECUTE ON FUNCTION public.execute_trade(text, bigint, bigint, text, text, bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.execute_trade(text, bigint, bigint, text, text, bigint) TO authenticated;

-- ---- create_wallet: also fills any missing currency balance (once; a spent balance stays spent) --------------
CREATE OR REPLACE FUNCTION public.create_wallet()
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $$
DECLARE uid uuid := auth.uid(); u auth.users; w public.wallets; cfg public.coin_config; created boolean := false;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Please sign in first.'; END IF;
  SELECT * INTO u FROM auth.users WHERE id = uid;
  IF NOT FOUND OR u.email_confirmed_at IS NULL THEN RAISE EXCEPTION 'Please confirm your email address first.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('omi_wallet:' || uid::text));
  INSERT INTO public.profiles (user_id, display_name)
    VALUES (uid, left(split_part(coalesce(u.email, 'user'), '@', 1), 40))
    ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  SELECT * INTO w FROM public.wallets WHERE user_id = uid;
  IF NOT FOUND THEN
    INSERT INTO public.wallets (address, secret_hash, coins, cash_cents, user_id)
      VALUES ('OMI' || encode(gen_random_bytes(20), 'hex'), '', 0, cfg.starting_cash_cents, uid)
      RETURNING * INTO w;
    created := true;
  END IF;
  INSERT INTO public.wallet_balances (wallet, currency, amount)
    SELECT w.address, c.code, (cfg.starting_cash_cents * (public.current_fx_rate(c.code)).units_per_usd) / 100
    FROM public.currencies c
    WHERE c.code <> 'USD' AND (public.current_fx_rate(c.code)).id IS NOT NULL
    ON CONFLICT (wallet, currency) DO NOTHING;
  RETURN json_build_object('address', w.address, 'coins', w.coins, 'cash_cents', w.cash_cents, 'created_at', w.created_at, 'created', created);
END $$;

-- ---- admin: set a rate (audited, under the ledger tail lock so it can't interleave with an order) ------------
CREATE FUNCTION public.set_fx_rate(p_currency text, p_units_per_usd bigint, p_reason text) RETURNS public.fx_rates
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.fx_rates; nv public.fx_rates;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF p_currency = 'USD' THEN RAISE EXCEPTION 'The US dollar rate is fixed.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = p_currency) THEN RAISE EXCEPTION 'Unknown currency.'; END IF;
  IF p_units_per_usd IS NULL OR p_units_per_usd < 1 OR p_units_per_usd > 100000000 THEN
    RAISE EXCEPTION 'The rate must be between 1 and 100,000,000 minor units per dollar.'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'A reason is required.'; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  old := public.current_fx_rate(p_currency);
  INSERT INTO public.fx_rates (currency, units_per_usd, set_by, reason)
    VALUES (p_currency, p_units_per_usd, auth.uid(), btrim(p_reason)) RETURNING * INTO nv;
  INSERT INTO public.audit_log (actor, action, before, after) VALUES (auth.uid(), 'fx.set', to_jsonb(old), to_jsonb(nv));
  RETURN nv;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_fx_rate(text, bigint, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_fx_rate(text, bigint, text) TO authenticated;

-- ---- stats: fees in USD value (each fee converted at the rate its trade used; USD records have no rate) -------
CREATE OR REPLACE FUNCTION public.ledger_stats() RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT json_build_object(
    'transactions', count(*) FILTER (WHERE l.type <> 'GENESIS'),
    'bought', COALESCE(sum(l.amount) FILTER (WHERE l.type = 'BUY'), 0),
    'sold', COALESCE(sum(l.amount) FILTER (WHERE l.type = 'SELL'), 0),
    'maxSupply', (SELECT max_supply FROM public.coin_config WHERE id = 1),
    'treasury', (SELECT coins FROM public.treasury WHERE id = 1),
    'circulating', (SELECT max_supply FROM public.coin_config WHERE id = 1) - (SELECT coins FROM public.treasury WHERE id = 1),
    'feesCents', COALESCE(sum(CASE WHEN fx.id IS NULL OR l.currency = 'USD' THEN l.fee_cents
                                    ELSE (l.fee_cents * 100 + fx.units_per_usd / 2) / fx.units_per_usd END), 0),
    'wallets', (SELECT count(*) FROM public.wallets))
  FROM public.ledger l LEFT JOIN public.fx_rates fx ON fx.id = l.fx_rate_id
$$;

CREATE OR REPLACE FUNCTION public.admin_stats() RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  RETURN (SELECT json_build_object(
    'tx_24h', count(*) FILTER (WHERE d.recent),
    'omi_volume_24h', COALESCE(sum(d.amount) FILTER (WHERE d.recent), 0),
    'cash_volume_24h_cents', COALESCE(sum(d.total_usd) FILTER (WHERE d.recent), 0),
    'fees_24h_cents', COALESCE(sum(d.fee_usd) FILTER (WHERE d.recent), 0),
    'active_wallets_24h', count(DISTINCT d.wallet) FILTER (WHERE d.recent),
    'wallets', (SELECT count(*) FROM public.wallets),
    'frozen_wallets', (SELECT count(*) FROM public.wallets WHERE frozen)
  ) FROM (
    SELECT l.wallet, l.amount,
           l.type <> 'GENESIS' AND l."timestamp"::timestamptz > now() - interval '24 hours' AS recent,
           CASE WHEN fx.id IS NULL OR l.currency = 'USD' THEN l.total_cents ELSE (l.total_cents * 100 + fx.units_per_usd / 2) / fx.units_per_usd END AS total_usd,
           CASE WHEN fx.id IS NULL OR l.currency = 'USD' THEN l.fee_cents ELSE (l.fee_cents * 100 + fx.units_per_usd / 2) / fx.units_per_usd END AS fee_usd
    FROM public.ledger l LEFT JOIN public.fx_rates fx ON fx.id = l.fx_rate_id) d);
END $$;
