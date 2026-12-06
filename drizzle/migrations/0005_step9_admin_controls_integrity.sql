-- Step 9: admin controls (pause trading, freeze wallets, supply), admin read helpers,
-- and Step 5: integrity check history. Every admin write is a SECURITY DEFINER function
-- that checks has_role(auth.uid(), 'admin') and writes to the append-only audit_log.

-- ---- columns -------------------------------------------------------------
ALTER TABLE public.wallets ADD COLUMN IF NOT EXISTS frozen boolean NOT NULL DEFAULT false;
ALTER TABLE public.wallets ADD COLUMN IF NOT EXISTS frozen_reason text;
ALTER TABLE public.coin_config ADD COLUMN IF NOT EXISTS paused_reason text;
GRANT SELECT (frozen) ON public.wallets TO authenticated;
GRANT SELECT (paused_reason) ON public.coin_config TO anon, authenticated;

-- ---- integrity check history (public, append-only) ------------------------
CREATE TABLE IF NOT EXISTS public.integrity_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  checked_at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL,
  checked bigint NOT NULL,
  bad_index bigint,
  reason text,
  head_txid text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'scheduled')),
  checked_by uuid
);
CREATE INDEX IF NOT EXISTS integrity_checks_at_idx ON public.integrity_checks (checked_at DESC);
GRANT SELECT ON public.integrity_checks TO anon, authenticated;
GRANT ALL ON public.integrity_checks TO service_role;
ALTER TABLE public.integrity_checks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "integrity history is public" ON public.integrity_checks;
CREATE POLICY "integrity history is public" ON public.integrity_checks FOR SELECT TO anon, authenticated USING (true);
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.integrity_checks FROM anon, authenticated, public;
DROP TRIGGER IF EXISTS integrity_checks_append_only ON public.integrity_checks;
CREATE TRIGGER integrity_checks_append_only BEFORE UPDATE OR DELETE ON public.integrity_checks
  FOR EACH ROW EXECUTE FUNCTION public.block_changes();

-- Runs the full chain check and records it. Admins call it from the console;
-- a scheduler (service role) can call it with source = 'scheduled'.
CREATE OR REPLACE FUNCTION public.record_integrity_check(p_source text DEFAULT 'manual')
RETURNS public.integrity_checks LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; head text; row public.integrity_checks; is_service boolean := COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role' OR COALESCE(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role';
BEGIN
  IF NOT is_service AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF p_source NOT IN ('manual', 'scheduled') THEN RAISE EXCEPTION 'Invalid source.'; END IF;
  r := public.verify_ledger()::jsonb;
  SELECT txid INTO head FROM public.ledger ORDER BY idx DESC LIMIT 1;
  INSERT INTO public.integrity_checks (ok, checked, bad_index, reason, head_txid, source, checked_by)
    VALUES ((r->>'ok')::boolean, COALESCE((r->>'checked')::bigint, 0), (r->>'badIndex')::bigint, r->>'reason', head, p_source, auth.uid())
    RETURNING * INTO row;
  RETURN row;
END $$;
REVOKE EXECUTE ON FUNCTION public.record_integrity_check(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_integrity_check(text) TO authenticated, service_role;

-- ---- trading pause --------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_trading(p_enabled boolean, p_reason text)
RETURNS public.coin_config LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.coin_config; nv public.coin_config;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF p_enabled IS NULL OR char_length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'A reason is required.'; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO old FROM public.coin_config WHERE id = 1 FOR UPDATE;
  UPDATE public.coin_config SET trading_enabled = p_enabled, paused_reason = CASE WHEN p_enabled THEN NULL ELSE btrim(p_reason) END
    WHERE id = 1 RETURNING * INTO nv;
  INSERT INTO public.audit_log (actor, action, before, after)
    VALUES (auth.uid(), CASE WHEN p_enabled THEN 'trading.resume' ELSE 'trading.pause' END,
            jsonb_build_object('trading_enabled', old.trading_enabled),
            jsonb_build_object('trading_enabled', nv.trading_enabled, 'reason', btrim(p_reason)));
  RETURN nv;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_trading(boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_trading(boolean, text) TO authenticated;

-- ---- freeze / unfreeze a wallet ------------------------------------------
CREATE OR REPLACE FUNCTION public.set_wallet_frozen(p_address text, p_frozen boolean, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.wallets;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF p_frozen IS NULL OR char_length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'A reason is required.'; END IF;
  SELECT * INTO old FROM public.wallets WHERE address = p_address FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found.'; END IF;
  UPDATE public.wallets SET frozen = p_frozen, frozen_reason = CASE WHEN p_frozen THEN btrim(p_reason) ELSE NULL END WHERE address = p_address;
  INSERT INTO public.audit_log (actor, action, before, after)
    VALUES (auth.uid(), CASE WHEN p_frozen THEN 'wallet.freeze' ELSE 'wallet.unfreeze' END,
            jsonb_build_object('address', p_address, 'frozen', old.frozen),
            jsonb_build_object('address', p_address, 'frozen', p_frozen, 'reason', btrim(p_reason)));
END $$;
REVOKE EXECUTE ON FUNCTION public.set_wallet_frozen(text, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_wallet_frozen(text, boolean, text) TO authenticated;

-- ---- supply: issue (positive) or burn (negative) -------------------------
-- Moves max_supply and the treasury together, so circulating supply never changes.
CREATE OR REPLACE FUNCTION public.adjust_supply(p_delta bigint, p_reason text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cfg public.coin_config; t public.treasury;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  IF p_delta IS NULL OR p_delta = 0 OR abs(p_delta) > 1000000000 THEN RAISE EXCEPTION 'Enter a non-zero amount up to 1,000,000,000.'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'A reason is required.'; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1 FOR UPDATE;
  SELECT * INTO t FROM public.treasury WHERE id = 1 FOR UPDATE;
  IF t.coins + p_delta < 0 THEN RAISE EXCEPTION 'Cannot burn more than the treasury holds (% OMI).', t.coins; END IF;
  IF cfg.max_supply + p_delta < 1 THEN RAISE EXCEPTION 'Max supply must stay above zero.'; END IF;
  UPDATE public.coin_config SET max_supply = max_supply + p_delta WHERE id = 1;
  UPDATE public.treasury SET coins = coins + p_delta WHERE id = 1;
  INSERT INTO public.audit_log (actor, action, before, after)
    VALUES (auth.uid(), CASE WHEN p_delta > 0 THEN 'supply.issue' ELSE 'supply.burn' END,
            jsonb_build_object('max_supply', cfg.max_supply, 'treasury', t.coins),
            jsonb_build_object('max_supply', cfg.max_supply + p_delta, 'treasury', t.coins + p_delta, 'reason', btrim(p_reason)));
  RETURN json_build_object('max_supply', cfg.max_supply + p_delta, 'treasury', t.coins + p_delta);
END $$;
REVOKE EXECUTE ON FUNCTION public.adjust_supply(bigint, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.adjust_supply(bigint, text) TO authenticated;

-- ---- admin read helpers ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_stats() RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  RETURN (SELECT json_build_object(
    'tx_24h', count(*) FILTER (WHERE type <> 'GENESIS' AND timestamp::timestamptz > now() - interval '24 hours'),
    'omi_volume_24h', COALESCE(sum(amount) FILTER (WHERE type <> 'GENESIS' AND timestamp::timestamptz > now() - interval '24 hours'), 0),
    'cash_volume_24h_cents', COALESCE(sum(total_cents) FILTER (WHERE type <> 'GENESIS' AND timestamp::timestamptz > now() - interval '24 hours'), 0),
    'fees_24h_cents', COALESCE(sum(fee_cents) FILTER (WHERE type <> 'GENESIS' AND timestamp::timestamptz > now() - interval '24 hours'), 0),
    'active_wallets_24h', count(DISTINCT wallet) FILTER (WHERE type <> 'GENESIS' AND timestamp::timestamptz > now() - interval '24 hours'),
    'wallets', (SELECT count(*) FROM public.wallets),
    'frozen_wallets', (SELECT count(*) FROM public.wallets WHERE frozen)
  ) FROM public.ledger);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_stats() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_stats() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_wallets(p_search text DEFAULT '', p_limit integer DEFAULT 50)
RETURNS TABLE (address text, email text, coins bigint, cash_cents bigint, created_at timestamptz, frozen boolean, frozen_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE term text := '%' || regexp_replace(coalesce(p_search, ''), '[^A-Za-z0-9@._-]', '', 'g') || '%';
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  RETURN QUERY
    SELECT w.address, u.email::text, w.coins, w.cash_cents, w.created_at, w.frozen, w.frozen_reason
    FROM public.wallets w LEFT JOIN auth.users u ON u.id = w.user_id
    WHERE w.address ILIKE term OR u.email ILIKE term
    ORDER BY w.created_at DESC LIMIT least(greatest(p_limit, 1), 200);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_wallets(text, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_wallets(text, integer) TO authenticated;

-- ---- execute_trade: reject frozen wallets (only change: the WALLET_FROZEN line) ----
CREATE OR REPLACE FUNCTION public.execute_trade(p_type text, p_amount bigint, p_price_version_id bigint, p_idempotency_key text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $$
DECLARE uid uuid := auth.uid(); cfg public.coin_config; pv public.price_versions; w public.wallets; t public.treasury;
        prior public.trade_requests; q json; row public.ledger; res jsonb; n integer;
        gross bigint; fee bigint; total bigint; c bigint; cash bigint;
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
  pv := public.current_price();
  IF p_price_version_id IS DISTINCT FROM pv.id THEN
    q := public.get_quote(p_type, p_amount);
    RETURN json_build_object('ok', false, 'code', 'PRICE_CHANGED', 'quote', q);
  END IF;
  SELECT * INTO w FROM public.wallets WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RETURN json_build_object('ok', false, 'code', 'NO_WALLET'); END IF;
  IF w.frozen THEN RETURN json_build_object('ok', false, 'code', 'WALLET_FROZEN'); END IF;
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
