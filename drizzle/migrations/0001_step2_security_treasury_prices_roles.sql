-- coin settings
ALTER TABLE public.coin_config
  ADD COLUMN max_supply bigint NOT NULL DEFAULT 100000000 CHECK (max_supply > 0),
  ADD COLUMN trading_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.coin_config ADD CONSTRAINT coin_config_singleton CHECK (id = 1);
COMMENT ON COLUMN public.coin_config.fee_rate IS 'DEPRECATED: replaced by price_versions.fee_bps';
COMMENT ON COLUMN public.coin_config.price_cents IS 'DEPRECATED: replaced by price_versions.price_cents';

-- roles
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role));
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
CREATE POLICY "read own roles or admin" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- profiles
CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text CHECK (char_length(display_name) <= 60),
  created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, UPDATE (display_name) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own profile or admin" ON public.profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "update own profile" ON public.profiles FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
    VALUES (NEW.id, left(NEW.raw_user_meta_data->>'display_name', 60)) ON CONFLICT DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user') ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- price versions
CREATE TABLE public.price_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  price_cents integer NOT NULL CHECK (price_cents >= 1),
  fee_bps integer NOT NULL CHECK (fee_bps BETWEEN 0 AND 1000),
  effective_from timestamptz NOT NULL DEFAULT clock_timestamp(),
  set_by uuid,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500));
CREATE INDEX price_versions_effective_idx ON public.price_versions (effective_from DESC, id DESC);
GRANT SELECT ON public.price_versions TO anon, authenticated;
GRANT ALL ON public.price_versions TO service_role;
ALTER TABLE public.price_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "price history is public" ON public.price_versions FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.price_versions (price_cents, fee_bps, reason)
  SELECT price_cents, round(fee_rate * 10000)::int, 'Initial price (migrated from coin settings)' FROM public.coin_config WHERE id = 1;

CREATE OR REPLACE FUNCTION public.current_price() RETURNS public.price_versions
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.price_versions ORDER BY effective_from DESC, id DESC LIMIT 1
$$;

-- treasury
CREATE TABLE public.treasury (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  coins bigint NOT NULL CHECK (coins >= 0));
GRANT SELECT ON public.treasury TO anon, authenticated;
GRANT ALL ON public.treasury TO service_role;
ALTER TABLE public.treasury ENABLE ROW LEVEL SECURITY;
CREATE POLICY "treasury is public" ON public.treasury FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.treasury (id, coins)
  SELECT 1, c.max_supply - COALESCE((SELECT sum(coins) FROM public.wallets), 0) FROM public.coin_config c WHERE c.id = 1;

-- audit log
CREATE TABLE public.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid,
  action text NOT NULL,
  before jsonb,
  after jsonb,
  ip_hint text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX audit_log_created_idx ON public.audit_log (created_at DESC);
GRANT SELECT ON public.audit_log TO authenticated;
GRANT ALL ON public.audit_log TO service_role;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read audit log" ON public.audit_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- wallets: owner link + checks + owner/admin read
ALTER TABLE public.wallets ADD COLUMN user_id uuid UNIQUE;
ALTER TABLE public.wallets ADD CONSTRAINT wallets_coins_nonneg CHECK (coins >= 0),
  ADD CONSTRAINT wallets_cash_nonneg CHECK (cash_cents >= 0);
GRANT SELECT ON public.wallets TO authenticated;
GRANT ALL ON public.wallets TO service_role;
CREATE POLICY "owner or admin reads wallet" ON public.wallets FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- ledger: non-hashed metadata, checks, indexes
ALTER TABLE public.ledger ADD COLUMN price_version_id bigint REFERENCES public.price_versions(id),
  ADD COLUMN created_by uuid;
ALTER TABLE public.ledger ADD CONSTRAINT ledger_type_valid CHECK (type IN ('GENESIS','BUY','SELL')),
  ADD CONSTRAINT ledger_amount_valid CHECK (type = 'GENESIS' OR amount >= 1),
  ADD CONSTRAINT ledger_nonneg CHECK (coins_after >= 0 AND cash_after_cents >= 0 AND fee_cents >= 0 AND total_cents >= 0);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_idx_key ON public.ledger (idx);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_txid_key ON public.ledger (txid);
CREATE INDEX IF NOT EXISTS ledger_wallet_idx ON public.ledger (wallet);
CREATE INDEX IF NOT EXISTS ledger_timestamp_idx ON public.ledger ("timestamp");
CREATE INDEX IF NOT EXISTS ledger_price_version_idx ON public.ledger (price_version_id);
COMMENT ON COLUMN public.ledger.price_version_id IS 'Not hashed: metadata only';
COMMENT ON COLUMN public.ledger.created_by IS 'Not hashed: metadata only';

-- append-only everywhere it matters (applies to function owners too)
CREATE OR REPLACE FUNCTION public.block_changes() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER price_versions_append_only BEFORE UPDATE OR DELETE ON public.price_versions
  FOR EACH ROW EXECUTE FUNCTION public.block_changes();
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.block_changes();

-- no browser writes anywhere (belt and braces on top of RLS)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.ledger, public.wallets, public.coin_config, public.treasury,
  public.price_versions, public.audit_log, public.user_roles FROM anon, authenticated, public;
REVOKE INSERT, DELETE, TRUNCATE ON public.profiles FROM anon, authenticated, public;

-- ledger_append gains metadata params
DROP FUNCTION public.ledger_append(text, text, bigint, integer, bigint, bigint, bigint, bigint);
CREATE FUNCTION public.ledger_append(p_type text, p_wallet text, p_amount bigint, p_price integer, p_fee bigint,
  p_total bigint, p_coins_after bigint, p_cash_after bigint, p_price_version bigint DEFAULT NULL, p_created_by uuid DEFAULT NULL)
RETURNS public.ledger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE last_row public.ledger; rec public.ledger;
BEGIN
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO last_row FROM public.ledger ORDER BY idx DESC LIMIT 1;
  rec.idx := COALESCE(last_row.idx + 1, 0);
  rec.type := p_type; rec.wallet := p_wallet; rec.amount := p_amount; rec.price_cents := p_price;
  rec.fee_cents := p_fee; rec.total_cents := p_total; rec.coins_after := p_coins_after; rec.cash_after_cents := p_cash_after;
  rec."timestamp" := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  rec.prev_hash := CASE WHEN last_row.txid IS NULL THEN repeat('0', 64) ELSE substr(last_row.txid, 3) END;
  rec.txid := '0x' || encode(digest(public.ledger_preimage(rec), 'sha256'), 'hex');
  rec.price_version_id := p_price_version; rec.created_by := p_created_by;
  INSERT INTO public.ledger SELECT rec.*;
  RETURN rec;
END $$;

-- trade: current price version, half-up bps fee, trading switch, treasury
CREATE OR REPLACE FUNCTION public.trade(p_address text, p_secret text, p_type text, p_amount bigint)
RETURNS public.ledger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE w public.wallets; cfg public.coin_config; pv public.price_versions; t public.treasury;
        gross bigint; fee bigint; total bigint; c bigint; cash bigint;
BEGIN
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  IF NOT cfg.trading_enabled THEN RAISE EXCEPTION 'Trading is paused.'; END IF;
  IF p_type NOT IN ('BUY','SELL') THEN RAISE EXCEPTION 'Unknown order type.'; END IF;
  IF p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RAISE EXCEPTION 'Amount must be a whole number from 1 to %.', cfg.max_amount; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  pv := public.current_price();
  SELECT * INTO w FROM public.wallets WHERE address = p_address FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found.'; END IF;
  IF w.secret_hash <> encode(digest(coalesce(p_secret,''), 'sha256'), 'hex') THEN RAISE EXCEPTION 'This wallet does not belong to you.'; END IF;
  SELECT * INTO t FROM public.treasury WHERE id = 1 FOR UPDATE;
  gross := p_amount * pv.price_cents;
  fee := (gross * pv.fee_bps + 5000) / 10000;  -- round half up (all values >= 0)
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
  UPDATE public.wallets SET coins = c, cash_cents = cash WHERE address = p_address;
  RETURN public.ledger_append(p_type, p_address, p_amount, pv.price_cents, fee, total, c, cash, pv.id, auth.uid());
END $$;

-- admin-only price change (audited)
CREATE OR REPLACE FUNCTION public.set_price(p_price_cents integer, p_fee_bps integer, p_reason text)
RETURNS public.price_versions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.price_versions; nv public.price_versions;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admins only.'; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  old := public.current_price();
  INSERT INTO public.price_versions (price_cents, fee_bps, set_by, reason)
    VALUES (p_price_cents, p_fee_bps, auth.uid(), p_reason) RETURNING * INTO nv;
  INSERT INTO public.audit_log (actor, action, before, after) VALUES (auth.uid(), 'price.set', to_jsonb(old), to_jsonb(nv));
  RETURN nv;
END $$;

CREATE OR REPLACE FUNCTION public.ledger_stats() RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT json_build_object(
    'transactions', count(*) FILTER (WHERE type <> 'GENESIS'),
    'bought', COALESCE(sum(amount) FILTER (WHERE type='BUY'),0),
    'sold', COALESCE(sum(amount) FILTER (WHERE type='SELL'),0),
    'maxSupply', (SELECT max_supply FROM public.coin_config WHERE id = 1),
    'treasury', (SELECT coins FROM public.treasury WHERE id = 1),
    'circulating', (SELECT max_supply FROM public.coin_config WHERE id = 1) - (SELECT coins FROM public.treasury WHERE id = 1),
    'feesCents', COALESCE(sum(fee_cents),0),
    'wallets', (SELECT count(*) FROM public.wallets))
  FROM public.ledger
$$;

-- function execute rights
REVOKE EXECUTE ON FUNCTION public.ledger_append(text, text, bigint, integer, bigint, bigint, bigint, bigint, bigint, uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_price(integer, integer, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_price(integer, integer, text) TO authenticated;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE roles && array['public','anon']::name[]
             AND concat(qual, ' ', with_check) ~ '(^|[^A-Za-z0-9_.]|public\.)has_role\(') THEN
    RAISE EXCEPTION 'a policy that calls has_role still applies to anon'; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;