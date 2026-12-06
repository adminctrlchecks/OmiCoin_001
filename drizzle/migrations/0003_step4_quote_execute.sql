ALTER TABLE public.coin_config ADD COLUMN trade_rate_per_min integer NOT NULL DEFAULT 30 CHECK (trade_rate_per_min > 0);

CREATE TABLE public.trade_requests (
  user_id uuid NOT NULL,
  idem_key text NOT NULL CHECK (char_length(idem_key) BETWEEN 8 AND 100),
  ledger_idx integer NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idem_key)
);
GRANT ALL ON public.trade_requests TO service_role;
ALTER TABLE public.trade_requests ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.trade_rate (
  user_id uuid NOT NULL,
  minute timestamptz NOT NULL,
  calls integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, minute)
);
GRANT ALL ON public.trade_rate TO service_role;
ALTER TABLE public.trade_rate ENABLE ROW LEVEL SECURITY;

DROP FUNCTION IF EXISTS public.trade(text, bigint);

CREATE OR REPLACE FUNCTION public.get_quote(p_type text, p_amount bigint)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE cfg public.coin_config; pv public.price_versions; gross bigint; fee bigint;
BEGIN
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  IF NOT cfg.trading_enabled THEN RETURN json_build_object('ok', false, 'code', 'TRADING_PAUSED'); END IF;
  IF p_type IS NULL OR p_type NOT IN ('BUY','SELL') OR p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RETURN json_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'max_amount', cfg.max_amount); END IF;
  pv := public.current_price();
  gross := p_amount * pv.price_cents;
  fee := (gross * pv.fee_bps + 5000) / 10000;
  RETURN json_build_object('ok', true, 'type', p_type, 'amount', p_amount,
    'price_version_id', pv.id, 'price_cents', pv.price_cents, 'fee_bps', pv.fee_bps,
    'subtotal_cents', gross, 'fee_cents', fee,
    'total_cents', CASE WHEN p_type = 'BUY' THEN gross + fee ELSE gross - fee END,
    'valid_until', to_char((now() + interval '30 seconds') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
END $$;

CREATE OR REPLACE FUNCTION public.execute_trade(p_type text, p_amount bigint, p_price_version_id bigint, p_idempotency_key text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $$
DECLARE uid uuid := auth.uid(); cfg public.coin_config; pv public.price_versions; w public.wallets; t public.treasury;
        prior public.trade_requests; q json; row public.ledger; res jsonb; n integer;
        gross bigint; fee bigint; total bigint; c bigint; cash bigint;
BEGIN
  IF uid IS NULL THEN RETURN json_build_object('ok', false, 'code', 'NOT_SIGNED_IN'); END IF;
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 100 THEN
    RETURN json_build_object('ok', false, 'code', 'INVALID_REQUEST'); END IF;

  -- A retry of a finished order returns the original result (no rate cost, no second trade).
  SELECT * INTO prior FROM public.trade_requests WHERE user_id = uid AND idem_key = p_idempotency_key;
  IF FOUND THEN RETURN (prior.result || jsonb_build_object('replayed', true))::json; END IF;

  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  INSERT INTO public.trade_rate (user_id, minute, calls) VALUES (uid, date_trunc('minute', now()), 1)
    ON CONFLICT (user_id, minute) DO UPDATE SET calls = public.trade_rate.calls + 1 RETURNING calls INTO n;
  DELETE FROM public.trade_rate WHERE user_id = uid AND minute < date_trunc('minute', now()) - interval '1 hour';
  IF n > cfg.trade_rate_per_min THEN RETURN json_build_object('ok', false, 'code', 'RATE_LIMITED', 'limit_per_min', cfg.trade_rate_per_min); END IF;

  IF NOT cfg.trading_enabled THEN RETURN json_build_object('ok', false, 'code', 'TRADING_PAUSED'); END IF;
  IF p_type IS NULL OR p_type NOT IN ('BUY','SELL') OR p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RETURN json_build_object('ok', false, 'code', 'INVALID_AMOUNT', 'max_amount', cfg.max_amount); END IF;

  -- Ledger tail lock: one writer at a time, so idx and prev_hash can never fork.
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO prior FROM public.trade_requests WHERE user_id = uid AND idem_key = p_idempotency_key;
  IF FOUND THEN RETURN (prior.result || jsonb_build_object('replayed', true))::json; END IF;

  pv := public.current_price();
  IF p_price_version_id IS DISTINCT FROM pv.id THEN
    q := public.get_quote(p_type, p_amount);
    RETURN json_build_object('ok', false, 'code', 'PRICE_CHANGED', 'quote', q);
  END IF;

  SELECT * INTO w FROM public.wallets WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'code', 'NO_WALLET'); END IF;
  SELECT * INTO t FROM public.treasury WHERE id = 1 FOR UPDATE;

  gross := p_amount * pv.price_cents;
  fee := (gross * pv.fee_bps + 5000) / 10000;
  c := w.coins; cash := w.cash_cents;
  IF p_type = 'BUY' THEN
    total := gross + fee;
    IF t.coins < p_amount THEN RETURN json_build_object('ok', false, 'code', 'INSUFFICIENT_SUPPLY', 'available', t.coins); END IF;
    IF cash < total THEN RETURN json_build_object('ok', false, 'code', 'INSUFFICIENT_CASH', 'cash_cents', cash, 'needed_cents', total); END IF;
    c := c + p_amount; cash := cash - total;
    UPDATE public.treasury SET coins = coins - p_amount WHERE id = 1;
  ELSE
    total := gross - fee;
    IF c < p_amount THEN RETURN json_build_object('ok', false, 'code', 'INSUFFICIENT_COINS', 'coins', c); END IF;
    c := c - p_amount; cash := cash + total;
    UPDATE public.treasury SET coins = coins + p_amount WHERE id = 1;
  END IF;
  UPDATE public.wallets SET coins = c, cash_cents = cash WHERE address = w.address;
  row := public.ledger_append(p_type, w.address, p_amount, pv.price_cents, fee, total, c, cash, pv.id, uid);
  res := jsonb_build_object('ok', true, 'tx', to_jsonb(row));
  INSERT INTO public.trade_requests (user_id, idem_key, ledger_idx, result) VALUES (uid, p_idempotency_key, row.idx, res);
  RETURN res::json;
END $$;

REVOKE EXECUTE ON FUNCTION public.execute_trade(text, bigint, bigint, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.execute_trade(text, bigint, bigint, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.get_quote(text, bigint) FROM public;
GRANT EXECUTE ON FUNCTION public.get_quote(text, bigint) TO anon, authenticated, service_role;