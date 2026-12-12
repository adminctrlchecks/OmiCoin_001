-- Currency management from the admin console: an active switch, and adding new currencies. Display rules (symbol
-- before/after the amount, decimals) now live here, so a new currency shows correctly without a code change.
-- A currency's code and decimals never change once it exists (past amounts depend on them), and currencies are
-- never deleted. Only active currencies can be quoted or traded; balances in an inactive one are kept.

-- ---- display rules, active switch, starting-balance rule --------------------------------------------------------
ALTER TABLE public.currencies
  ADD COLUMN active boolean NOT NULL DEFAULT true,
  ADD COLUMN prefix text NOT NULL DEFAULT '' CHECK (char_length(prefix) <= 8),
  ADD COLUMN suffix text NOT NULL DEFAULT '' CHECK (char_length(suffix) <= 8),
  ADD COLUMN grant_new_wallets boolean NOT NULL DEFAULT false,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
-- Symbols as Unicode escapes so the file stays plain ASCII whatever the client encoding.
UPDATE public.currencies SET prefix = '$' WHERE code = 'USD';
UPDATE public.currencies SET prefix = U&'\20B9', grant_new_wallets = true WHERE code = 'INR';
UPDATE public.currencies SET prefix = U&'\20AC', grant_new_wallets = true WHERE code = 'EUR';
UPDATE public.currencies SET suffix = ' USDT', grant_new_wallets = true WHERE code = 'USDT';
UPDATE public.currencies SET suffix = ' BTC', grant_new_wallets = true WHERE code = 'BTC';
ALTER TABLE public.currencies
  ADD CONSTRAINT currencies_usd_always_active CHECK (code <> 'USD' OR active),
  ADD CONSTRAINT currencies_has_symbol CHECK (prefix <> '' OR suffix <> '');

CREATE FUNCTION public.currencies_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Currencies are never deleted. Make the currency inactive instead.'; END IF;
  IF NEW.code <> OLD.code OR NEW.decimals <> OLD.decimals THEN RAISE EXCEPTION 'A currency''s code and decimals never change.'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER currencies_guard BEFORE UPDATE OR DELETE ON public.currencies FOR EACH ROW EXECUTE FUNCTION public.currencies_guard();

-- The current rate of a currency that can be traded right now (none when the currency is inactive).
CREATE FUNCTION public.tradable_fx_rate(p_currency text) RETURNS public.fx_rates
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.* FROM public.fx_rates r JOIN public.currencies c ON c.code = r.currency AND c.active
  WHERE r.currency = p_currency ORDER BY r.effective_from DESC, r.id DESC LIMIT 1
$$;

-- ---- admin: switch a currency on or off (under the ledger tail lock, so never in the middle of an order) --------
CREATE FUNCTION public.set_currency_active(p_code text, p_active boolean, p_reason text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur public.currencies;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF p_active IS NULL OR char_length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'A reason is required.'; END IF;
  IF p_code = 'USD' THEN RAISE EXCEPTION 'The US dollar is always active.'; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO cur FROM public.currencies WHERE code = p_code FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown currency.'; END IF;
  IF cur.active = p_active THEN RAISE EXCEPTION '% is already %.', p_code, CASE WHEN p_active THEN 'active' ELSE 'inactive' END; END IF;
  IF p_active AND (public.current_fx_rate(p_code)).id IS NULL THEN RAISE EXCEPTION 'Set a rate for % first.', p_code; END IF;
  UPDATE public.currencies SET active = p_active WHERE code = p_code;
  INSERT INTO public.audit_log (actor, action, before, after)
    VALUES (auth.uid(), CASE WHEN p_active THEN 'currency.activate' ELSE 'currency.deactivate' END,
            jsonb_build_object('code', p_code, 'active', cur.active),
            jsonb_build_object('code', p_code, 'active', p_active, 'reason', btrim(p_reason)));
  RETURN json_build_object('code', p_code, 'active', p_active);
END $$;
REVOKE EXECUTE ON FUNCTION public.set_currency_active(text, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_currency_active(text, boolean, text) TO authenticated;

-- ---- admin: add a currency. It starts inactive, so its rate can be checked before anyone trades in it ----------
CREATE FUNCTION public.add_currency(p_code text, p_name text, p_decimals integer, p_prefix text, p_suffix text,
  p_units_per_usd bigint, p_grant_wallets boolean, p_reason text) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text := upper(btrim(coalesce(p_code, ''))); v_name text := btrim(coalesce(p_name, ''));
        v_prefix text := coalesce(p_prefix, ''); v_suffix text := coalesce(p_suffix, '');
        fx public.fx_rates; granted integer := 0; start_cash bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'A reason is required.'; END IF;
  IF v_code !~ '^[A-Z]{3,5}$' THEN RAISE EXCEPTION 'The code must be 3 to 5 letters, like GBP.'; END IF;
  IF char_length(v_name) NOT BETWEEN 2 AND 40 THEN RAISE EXCEPTION 'The name must be 2 to 40 characters.'; END IF;
  IF p_decimals IS NULL OR p_decimals NOT BETWEEN 0 AND 8 THEN RAISE EXCEPTION 'Decimals must be between 0 and 8.'; END IF;
  IF char_length(v_prefix) > 8 OR char_length(v_suffix) > 8 OR (v_prefix = '' AND v_suffix = '') THEN
    RAISE EXCEPTION 'Give a symbol to show before or after the amount (up to 8 characters).'; END IF;
  IF p_units_per_usd IS NULL OR p_units_per_usd < 1 OR p_units_per_usd > 100000000 THEN
    RAISE EXCEPTION 'The rate must be between 1 and 100,000,000 minor units per dollar.'; END IF;
  IF p_grant_wallets IS NULL THEN RAISE EXCEPTION 'Choose whether wallets get a starting balance.'; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  IF EXISTS (SELECT 1 FROM public.currencies c WHERE c.code = v_code) THEN RAISE EXCEPTION '% already exists.', v_code; END IF;
  INSERT INTO public.currencies (code, name, decimals, sort, active, prefix, suffix, grant_new_wallets)
    VALUES (v_code, v_name, p_decimals, (SELECT coalesce(max(c.sort), 0) + 1 FROM public.currencies c), false, v_prefix, v_suffix, p_grant_wallets);
  INSERT INTO public.fx_rates (currency, units_per_usd, set_by, reason)
    VALUES (v_code, p_units_per_usd, auth.uid(), btrim(p_reason)) RETURNING * INTO fx;
  IF p_grant_wallets THEN
    SELECT starting_cash_cents INTO start_cash FROM public.coin_config WHERE id = 1;
    INSERT INTO public.wallet_balances (wallet, currency, amount)
      SELECT w.address, v_code, (start_cash * p_units_per_usd) / 100 FROM public.wallets w
      ON CONFLICT (wallet, currency) DO NOTHING;
    GET DIAGNOSTICS granted = ROW_COUNT;
  END IF;
  INSERT INTO public.audit_log (actor, action, before, after)
    VALUES (auth.uid(), 'currency.add', NULL,
            jsonb_build_object('code', v_code, 'name', v_name, 'decimals', p_decimals, 'prefix', v_prefix, 'suffix', v_suffix,
                               'units_per_usd', p_units_per_usd, 'grant_wallets', p_grant_wallets, 'wallets_granted', granted,
                               'reason', btrim(p_reason)));
  RETURN json_build_object('code', v_code, 'active', false, 'fx_rate_id', fx.id, 'wallets_granted', granted);
END $$;
REVOKE EXECUTE ON FUNCTION public.add_currency(text, text, integer, text, text, bigint, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.add_currency(text, text, integer, text, text, bigint, boolean, text) TO authenticated;

-- ---- trading: unchanged from 0009 except that quotes and orders use tradable_fx_rate (active currencies only),
-- and new wallets get a starting balance only in currencies marked grant_new_wallets. Signatures and grants are kept.

CREATE OR REPLACE FUNCTION public.get_quote(p_type text, p_amount bigint, p_currency text DEFAULT 'USD')
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cfg public.coin_config; pv public.price_versions; fx public.fx_rates; unit bigint; gross bigint; fee bigint;
BEGIN
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  IF NOT cfg.trading_enabled THEN RETURN json_build_object('ok', false, 'code', 'TRADING_PAUSED'); END IF;
  IF p_type IS NULL OR p_type NOT IN ('BUY','SELL') OR p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RETURN json_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'max_amount', cfg.max_amount); END IF;
  fx := public.tradable_fx_rate(p_currency);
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

CREATE OR REPLACE FUNCTION public.execute_trade(p_type text, p_amount bigint, p_price_version_id bigint, p_idempotency_key text,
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
  fx := public.tradable_fx_rate(p_currency);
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
    WHERE c.code <> 'USD' AND c.grant_new_wallets AND (public.current_fx_rate(c.code)).id IS NOT NULL
    ON CONFLICT (wallet, currency) DO NOTHING;
  RETURN json_build_object('address', w.address, 'coins', w.coins, 'cash_cents', w.cash_cents, 'created_at', w.created_at, 'created', created);
END $$;
