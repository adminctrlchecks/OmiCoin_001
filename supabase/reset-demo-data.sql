-- Reset demo data: wipes every wallet and transaction, refills the treasury, writes a fresh GENESIS record.
-- Run manually with full database rights. TRUNCATE bypasses the row-level append-only triggers.
-- Price history and the audit log are kept on purpose (they are the record of admin actions).
BEGIN;
SELECT pg_advisory_xact_lock(778899);
-- Old retry results must not refer to transactions removed by this deliberate reset.
TRUNCATE public.trade_requests, public.trade_rate;
TRUNCATE public.ledger;
DELETE FROM public.wallets;
UPDATE public.treasury SET coins = (SELECT max_supply FROM public.coin_config WHERE id = 1) WHERE id = 1;
SELECT public.ledger_append('GENESIS', 'OMI-GENESIS', 0, (public.current_price()).price_cents, 0, 0, 0, 0, (public.current_price()).id, NULL);
INSERT INTO public.audit_log (action, after) VALUES ('demo.reset', '{"by":"manual SQL"}');
COMMIT;
