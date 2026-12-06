CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE public.coin_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name text NOT NULL DEFAULT 'Omicoin',
  symbol text NOT NULL DEFAULT 'OMI',
  price_cents int NOT NULL DEFAULT 100,
  fee_rate numeric NOT NULL DEFAULT 0.005,
  starting_cash_cents bigint NOT NULL DEFAULT 1000000,
  max_amount int NOT NULL DEFAULT 1000000
);
GRANT SELECT ON public.coin_config TO anon, authenticated;
GRANT ALL ON public.coin_config TO service_role;
ALTER TABLE public.coin_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "config is public" ON public.coin_config FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.coin_config (id) VALUES (1);

CREATE TABLE public.wallets (
  address text PRIMARY KEY,
  secret_hash text NOT NULL,
  coins bigint NOT NULL DEFAULT 0,
  cash_cents bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.wallets TO service_role;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ledger (
  idx int PRIMARY KEY,
  txid text UNIQUE NOT NULL,
  type text NOT NULL CHECK (type IN ('GENESIS','BUY','SELL')),
  wallet text NOT NULL,
  amount bigint NOT NULL,
  price_cents int NOT NULL,
  fee_cents bigint NOT NULL,
  total_cents bigint NOT NULL,
  coins_after bigint NOT NULL,
  cash_after_cents bigint NOT NULL,
  "timestamp" text NOT NULL,
  prev_hash text NOT NULL
);
CREATE INDEX ledger_wallet_idx ON public.ledger (wallet);
GRANT SELECT ON public.ledger TO anon, authenticated;
GRANT ALL ON public.ledger TO service_role;
ALTER TABLE public.ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ledger is public" ON public.ledger FOR SELECT TO anon, authenticated USING (true);

CREATE OR REPLACE FUNCTION public.ledger_block_changes() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'The ledger is append-only'; END $$;
CREATE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE ON public.ledger FOR EACH ROW EXECUTE FUNCTION public.ledger_block_changes();

-- Exact text hashed into a txid; matches JS JSON.stringify of the same array.
CREATE OR REPLACE FUNCTION public.ledger_preimage(l public.ledger) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT '[' || l.idx || ',' || to_json(l.type)::text || ',' || to_json(l.wallet)::text || ',' || l.amount || ',' ||
    l.price_cents || ',' || l.fee_cents || ',' || l.total_cents || ',' || l.coins_after || ',' || l.cash_after_cents || ',' ||
    to_json(l."timestamp")::text || ',' || to_json(l.prev_hash)::text || ']'
$$;

CREATE OR REPLACE FUNCTION public.ledger_append(p_type text, p_wallet text, p_amount bigint, p_price int, p_fee bigint,
  p_total bigint, p_coins_after bigint, p_cash_after bigint) RETURNS public.ledger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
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
  INSERT INTO public.ledger SELECT rec.*;
  RETURN rec;
END $$;
REVOKE ALL ON FUNCTION public.ledger_append(text,text,bigint,int,bigint,bigint,bigint,bigint) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_wallet() RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE addr text := 'OMI' || encode(gen_random_bytes(20), 'hex');
        secret text := encode(gen_random_bytes(24), 'hex');
        cfg public.coin_config;
BEGIN
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  INSERT INTO public.wallets (address, secret_hash, coins, cash_cents)
    VALUES (addr, encode(digest(secret, 'sha256'), 'hex'), 0, cfg.starting_cash_cents);
  RETURN json_build_object('address', addr, 'secret', secret, 'coins', 0, 'cash_cents', cfg.starting_cash_cents, 'created_at', now());
END $$;

CREATE OR REPLACE FUNCTION public.get_wallet(p_address text) RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT json_build_object('address', address, 'coins', coins, 'cash_cents', cash_cents, 'created_at', created_at)
  FROM public.wallets WHERE address = p_address
$$;

CREATE OR REPLACE FUNCTION public.trade(p_address text, p_secret text, p_type text, p_amount bigint) RETURNS public.ledger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE w public.wallets; cfg public.coin_config; gross bigint; fee bigint; total bigint; c bigint; cash bigint;
BEGIN
  SELECT * INTO cfg FROM public.coin_config WHERE id = 1;
  IF p_type NOT IN ('BUY','SELL') THEN RAISE EXCEPTION 'Unknown order type.'; END IF;
  IF p_amount IS NULL OR p_amount < 1 OR p_amount > cfg.max_amount THEN
    RAISE EXCEPTION 'Amount must be a whole number from 1 to %.', cfg.max_amount; END IF;
  PERFORM pg_advisory_xact_lock(778899);
  SELECT * INTO w FROM public.wallets WHERE address = p_address FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wallet not found.'; END IF;
  IF w.secret_hash <> encode(digest(coalesce(p_secret,''), 'sha256'), 'hex') THEN RAISE EXCEPTION 'This wallet does not belong to you.'; END IF;
  gross := p_amount * cfg.price_cents;
  fee := round(gross * cfg.fee_rate);
  c := w.coins; cash := w.cash_cents;
  IF p_type = 'BUY' THEN
    total := gross + fee;
    IF cash < total THEN RAISE EXCEPTION 'Not enough cash in wallet.'; END IF;
    c := c + p_amount; cash := cash - total;
  ELSE
    total := gross - fee;
    IF c < p_amount THEN RAISE EXCEPTION 'Not enough OMI in wallet.'; END IF;
    c := c - p_amount; cash := cash + total;
  END IF;
  UPDATE public.wallets SET coins = c, cash_cents = cash WHERE address = p_address;
  RETURN public.ledger_append(p_type, p_address, p_amount, cfg.price_cents, fee, total, c, cash);
END $$;

CREATE OR REPLACE FUNCTION public.verify_ledger() RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE r public.ledger; prev text := repeat('0', 64); n int := 0;
BEGIN
  FOR r IN SELECT * FROM public.ledger ORDER BY idx LOOP
    IF r.prev_hash <> prev THEN RETURN json_build_object('ok', false, 'checked', n, 'badIndex', r.idx, 'reason', 'Previous-hash link broken'); END IF;
    IF '0x' || encode(digest(public.ledger_preimage(r), 'sha256'), 'hex') <> r.txid THEN
      RETURN json_build_object('ok', false, 'checked', n, 'badIndex', r.idx, 'reason', 'Record contents do not match its transaction ID'); END IF;
    prev := substr(r.txid, 3); n := n + 1;
  END LOOP;
  RETURN json_build_object('ok', true, 'checked', n);
END $$;

CREATE OR REPLACE FUNCTION public.ledger_stats() RETURNS json
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT json_build_object(
    'transactions', count(*) FILTER (WHERE type <> 'GENESIS'),
    'bought', COALESCE(sum(amount) FILTER (WHERE type='BUY'),0),
    'sold', COALESCE(sum(amount) FILTER (WHERE type='SELL'),0),
    'circulating', COALESCE(sum(amount) FILTER (WHERE type='BUY'),0) - COALESCE(sum(amount) FILTER (WHERE type='SELL'),0),
    'feesCents', COALESCE(sum(fee_cents),0),
    'wallets', (SELECT count(*) FROM public.wallets))
  FROM public.ledger
$$;

GRANT EXECUTE ON FUNCTION public.create_wallet(), public.get_wallet(text), public.trade(text,text,text,bigint),
  public.verify_ledger(), public.ledger_stats() TO anon, authenticated;

SELECT public.ledger_append('GENESIS', 'OMI-GENESIS', 0, 100, 0, 0, 0, 0);