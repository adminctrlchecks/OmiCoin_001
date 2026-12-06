COMMENT ON COLUMN public.wallets.secret_hash IS 'DEPRECATED: browser-secret ownership retired in Step 3; ownership is wallets.user_id';
ALTER TABLE public.wallets ALTER COLUMN secret_hash SET DEFAULT '';

ALTER TABLE public.profiles ADD CONSTRAINT profiles_display_name_len CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 40);

REVOKE SELECT ON public.wallets FROM anon, authenticated, public;
GRANT SELECT (address, coins, cash_cents, created_at, user_id) ON public.wallets TO authenticated;
GRANT ALL ON public.wallets TO service_role;

REVOKE UPDATE ON public.profiles FROM anon, authenticated, public;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (display_name) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

DROP FUNCTION IF EXISTS public.get_wallet(text);
DROP FUNCTION IF EXISTS public.trade(text, text, text, bigint);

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
  SELECT * INTO w FROM public.wallets WHERE user_id = uid;
  IF NOT FOUND THEN
    SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
    INSERT INTO public.wallets (address, secret_hash, coins, cash_cents, user_id)
      VALUES ('OMI' || encode(gen_random_bytes(20), 'hex'), '', 0, cfg.starting_cash_cents, uid)
      RETURNING * INTO w;
    created := true;
  END IF;
  RETURN json_build_object('address', w.address, 'coins', w.coins, 'cash_cents', w.cash_cents, 'created_at', w.created_at, 'created', created);
END $$;

CREATE FUNCTION public.trade(p_type text, p_amount bigint)
RETURNS public.ledger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions'
AS $$
DECLARE uid uuid := auth.uid(); w public.wallets; cfg public.coin_config; pv public.price_versions; t public.treasury;
        gross bigint; fee bigint; total bigint; c bigint; cash bigint;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Please sign in to trade.'; END IF;
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  IF NOT cfg.trading_enabled THEN RAISE EXCEPTION 'Trading is paused.'; END IF;
  IF p_type NOT IN ('BUY','SELL') THEN RAISE EXCEPTION 'Unknown order type.'; END IF;
  IF p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RAISE EXCEPTION 'Amount must be a whole number from 1 to %.', cfg.max_amount; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  pv := public.current_price();
  SELECT * INTO w FROM public.wallets WHERE user_id = uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'You do not have a wallet yet.'; END IF;
  SELECT * INTO t FROM public.treasury WHERE id = 1 FOR UPDATE;
  gross := p_amount * pv.price_cents;
  fee := (gross * pv.fee_bps + 5000) / 10000;
  c := w.coins; cash := w.cash_cents;
  IF p_type = 'BUY' THEN
    total := gross + fee;
    IF cash < total THEN RAISE EXCEPTION 'Not enough cash in wallet.'; END IF;
    IF t.coins < p_amount THEN RAISE EXCEPTION 'Not enough OMI left in the treasury.'; END IF;
    c := c + p_amount; cash := cash - total;
    UPDATE public.treasury SET coins = coins - p_amount WHERE id = 1;
  ELSE
    total := gross - fee;
    IF c < p_amount THEN RAISE EXCEPTION 'Not enough OMI in wallet.'; END IF;
    c := c - p_amount; cash := cash + total;
    UPDATE public.treasury SET coins = coins + p_amount WHERE id = 1;
  END IF;
  UPDATE public.wallets SET coins = c, cash_cents = cash WHERE address = w.address;
  RETURN public.ledger_append(p_type, w.address, p_amount, pv.price_cents, fee, total, c, cash, pv.id, uid);
END $$;

REVOKE EXECUTE ON FUNCTION public.create_wallet() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.trade(text, bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_wallet() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.trade(text, bigint) TO authenticated, service_role;