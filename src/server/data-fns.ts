// Data server functions: the only way the browser reaches the database. Each one runs fixed SQL (or an
// allowlisted function) inside asRole(), so the database's grants, row-level security and SECURITY
// DEFINER functions decide what is allowed. Nothing here builds SQL from user text.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { CoinConfig, OwnTx, PublicTx } from "@/lib/omi";
import type { Tx } from "./db.server";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type PriceVersionRow = { id: number; price_cents: number; fee_bps: number; effective_from: string; reason: string | null };
export type CurrencyRow = { code: string; name: string; decimals: number; prefix: string; suffix: string; active: boolean; grant_new_wallets: boolean;
  fx_rate_id: number; units_per_usd: number; effective_from: string };
export type FxRateRow = { id: number; currency: string; units_per_usd: number; effective_from: string; reason: string | null };
const currencyCode = z.string().regex(/^[A-Z]{3,5}$/);
type Rows = Record<string, Json>[];

async function run<T>(needUser: boolean, fn: (tx: Tx, userId: string | null) => Promise<T>): Promise<T> {
  const a = await import("./auth.server"); const d = await import("./db.server");
  const u = await a.currentUser();
  if (needUser && !u) throw new a.AuthError("UNAUTHENTICATED");
  try {
    return await d.asRole(u ? "authenticated" : "anon", u?.id ?? null, (tx) => fn(tx, u?.id ?? null));
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === "P0001" && err.message) throw new Error(err.message);              // intentional RAISE EXCEPTION text
    if (err.code === "57014" || err.code === "55P03") throw new Error("The request took too long. Please try again.");
    if (err.code === "42501") throw new Error("You don't have permission to do that.");
    console.error("[db]", err.code, err.message);
    throw new Error("Something went wrong. Please try again.");
  }
}
const one = <T>(rows: readonly unknown[]): T | null => (rows[0] as T | undefined) ?? null;
const isAdmin = async (tx: Tx, uid: string | null) =>
  !!uid && one<{ r: boolean }>(await tx`select public.has_role(${uid}::uuid, 'admin') as r`)?.r === true;

/* ----------------------------------------------------------------------------------------------- public reads */
export const getConfigFn = createServerFn({ method: "GET" }).handler(async (): Promise<CoinConfig> =>
  run(false, async (tx) => {
    const c = one<Record<string, unknown>>(await tx`select name, symbol, starting_cash_cents, max_amount, max_supply, trading_enabled, paused_reason from public.coin_config where id = 1`);
    const p = one<{ id: number; price_cents: number; fee_bps: number }>(await tx`select id, price_cents, fee_bps from public.price_versions order by effective_from desc, id desc limit 1`);
    if (!c || !p) throw new Error("The coin isn't set up yet.");
    return { ...(c as object), price_cents: p.price_cents, fee_bps: p.fee_bps, price_version_id: p.id } as CoinConfig;
  }));

export const getStatsFn = createServerFn({ method: "GET" }).handler(async () =>
  run(false, async (tx) => one<{ r: Json }>(await tx`select public.ledger_stats() as r`)?.r ?? null));

// Public reads return only what the pages show: no hash links and no wallet balances (see myLedgerFn for those).
export const listLedgerFn = createServerFn({ method: "GET" })
  .inputValidator(z.object({ q: z.string().max(80).optional(), type: z.enum(["BUY", "SELL"]).optional(), wallet: z.string().max(100).optional(), limit: z.number().int().min(1).max(500).optional() }))
  .handler(async ({ data }): Promise<PublicTx[]> => run(false, async (tx) => {
    const term = (data.q ?? "").replace(/[^A-Za-z0-9-]/g, "");
    const like = `%${term}%`;
    return await tx`select idx, txid, type, wallet, amount, price_cents, fee_cents, total_cents, "timestamp", currency from public.ledger
      where ${data.wallet ? tx`wallet = ${data.wallet}` : tx`true`}
        and ${data.type ? tx`type = ${data.type}` : tx`true`}
        and ${term ? tx`(txid ilike ${like} or wallet ilike ${like})` : tx`true`}
      order by idx desc limit ${data.limit ?? 200}` as unknown as PublicTx[];
  }));

/** The signed-in user's own transactions with their balances after each one (Wallet page chart and CSV). */
export const myLedgerFn = createServerFn({ method: "GET" })
  .inputValidator(z.object({ limit: z.number().int().min(1).max(500) }))
  .handler(async ({ data }): Promise<OwnTx[]> => run(true, async (tx, uid) =>
    await tx`select idx, txid, type, wallet, amount, price_cents, fee_cents, total_cents, coins_after, cash_after_cents, "timestamp", currency
      from public.ledger where wallet = (select address from public.wallets where user_id = ${uid})
      order by idx desc limit ${data.limit}` as unknown as OwnTx[]));

export const getTxFn = createServerFn({ method: "GET" })
  // Accepts the full ID (0x + 64 hex) or the short sharing ID (0x + 16 hex, its first characters). Hex only, so the
  // value can't carry SQL or LIKE wildcards; the prefix match uses starts_with, not LIKE.
  .inputValidator(z.object({ txid: z.string().trim().toLowerCase().regex(/^0x([0-9a-f]{16}|[0-9a-f]{64})$/) }))
  .handler(async ({ data }) => run(false, async (tx) => {
    const found = await tx`select idx, txid, type, wallet, amount, price_cents, fee_cents, total_cents, "timestamp", currency from public.ledger where starts_with(txid, ${data.txid}) order by idx limit 2`;
    if (found.length > 1) throw Object.assign(new Error("That short ID matches more than one transaction. Use the full ID."), { code: "P0001" });
    const t = one<PublicTx>(found);
    if (!t) return null;
    const next = one<{ txid: string }>(await tx`select txid from public.ledger where idx = ${t.idx + 1}`);
    // The genesis record (idx 0) is a system row, so the first real transaction has no "previous" link.
    const prev = t.idx > 1 ? one<{ txid: string }>(await tx`select txid from public.ledger where idx = ${t.idx - 1}`) : null;
    return { tx: t, nextTxid: next?.txid ?? null, prevTxid: prev?.txid ?? null };
  }));

export const listPriceVersionsFn = createServerFn({ method: "GET" })
  .inputValidator(z.object({ limit: z.number().int().min(1).max(200) }))
  // The reason for a change is an internal note: only admins get it.
  .handler(async ({ data }) => run(false, async (tx, uid) => (await isAdmin(tx, uid)
    ? await tx`select id, price_cents, fee_bps, effective_from, reason from public.price_versions order by id desc limit ${data.limit}`
    : await tx`select id, price_cents, fee_bps, effective_from, null as reason from public.price_versions order by id desc limit ${data.limit}`) as unknown as PriceVersionRow[]));

/** Every currency (active or not) with its display rules and current exchange rate (minor units per 1 US dollar). */
export const listCurrenciesFn = createServerFn({ method: "GET" }).handler(async () =>
  run(false, async (tx) => (await tx`select c.code, c.name, c.decimals, c.prefix, c.suffix, c.active, c.grant_new_wallets, r.id as fx_rate_id, r.units_per_usd, r.effective_from
    from public.currencies c cross join lateral public.current_fx_rate(c.code) r where r.id is not null order by c.sort`) as unknown as CurrencyRow[]));

export const listFxRatesFn = createServerFn({ method: "GET" })
  .inputValidator(z.object({ limit: z.number().int().min(1).max(200) }))
  // Like price changes, the reason for a rate change is an internal note: only admins get it.
  .handler(async ({ data }) => run(false, async (tx, uid) => (await isAdmin(tx, uid)
    ? await tx`select id, currency, units_per_usd, effective_from, reason from public.fx_rates order by id desc limit ${data.limit}`
    : await tx`select id, currency, units_per_usd, effective_from, null as reason from public.fx_rates order by id desc limit ${data.limit}`) as unknown as FxRateRow[]));

// Everyone sees when the ledger was checked and whether it passed; the technical details are for admins.
export const listIntegrityFn = createServerFn({ method: "GET" }).handler(async () =>
  run(false, async (tx, uid) => (await isAdmin(tx, uid)
    ? await tx`select * from public.integrity_checks order by id desc limit 20`
    : await tx`select id, checked_at, ok, checked from public.integrity_checks order by id desc limit 20`) as unknown as Rows));

export const verifyLedgerFn = createServerFn({ method: "POST" }).handler(async () =>
  run(false, async (tx) => {
    const r = one<{ r: { ok: boolean; checked: number } | null }>(await tx`select public.verify_ledger() as r`)?.r;
    return r ? { ok: r.ok, checked: r.checked } : null; // where a failure is, is for admins (integrity panel)
  }));

export const getQuoteFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ type: z.enum(["BUY", "SELL"]), amount: z.number().int().min(1).max(1_000_000_000), currency: currencyCode.default("USD") }))
  .handler(async ({ data }) => run(false, async (tx) => one<{ r: Json }>(await tx`select public.get_quote(${data.type}, ${data.amount}, ${data.currency}::text) as r`)?.r ?? null));

/* ------------------------------------------------------------------------------------------ signed-in reads/writes */
// USD is wallets.cash_cents; the other currencies come from wallet_balances (minor units, keyed by code).
export const getMyWalletFn = createServerFn({ method: "GET" }).handler(async () =>
  run(true, async (tx, uid) => one<{ address: string; coins: number; cash_cents: number; created_at: string; balances: Record<string, number> }>(
    await tx`select w.address, w.coins, w.cash_cents, w.created_at,
      coalesce((select json_object_agg(b.currency, b.amount) from public.wallet_balances b where b.wallet = w.address), '{}'::json) as balances
      from public.wallets w where w.user_id = ${uid}`) ?? null));

export const createWalletFn = createServerFn({ method: "POST" }).handler(async () =>
  run(true, async (tx) => one<{ r: Json }>(await tx`select public.create_wallet() as r`)?.r ?? null));

export const executeTradeFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ type: z.enum(["BUY", "SELL"]), amount: z.number().int().min(1).max(1_000_000_000), priceVersionId: z.number().int().min(1), idempotencyKey: z.string().min(8).max(100),
    currency: currencyCode.default("USD"), fxRateId: z.number().int().min(1).optional() }))
  .handler(async ({ data }) => run(true, async (tx) => one<{ r: Json }>(
    await tx`select public.execute_trade(${data.type}, ${data.amount}, ${data.priceVersionId}, ${data.idempotencyKey}, ${data.currency}::text, ${data.fxRateId ?? null}::bigint) as r`)?.r ?? null));

export const getProfileFn = createServerFn({ method: "GET" }).handler(async () =>
  run(true, async (tx, uid) => one<{ display_name: string | null }>(await tx`select display_name from public.profiles where user_id = ${uid}`) ?? null));

export const updateDisplayNameFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ displayName: z.string().trim().min(1).max(40) }))
  .handler(async ({ data }) => run(true, async (tx, uid) => {
    await tx`update public.profiles set display_name = ${data.displayName} where user_id = ${uid}`;
    return { ok: true as const };
  }));

export const isAdminFn = createServerFn({ method: "GET" }).handler(async () =>
  run(false, async (tx, uid) => isAdmin(tx, uid)));

export const listAuditFn = createServerFn({ method: "GET" })
  .inputValidator(z.object({ limit: z.number().int().min(1).max(500) }))
  .handler(async ({ data }) => run(true, async (tx) => (await tx`select * from public.audit_log order by id desc limit ${data.limit}`) as unknown as Rows));

/* --------------------------------------------------------------------------------------------- admin functions */
const reason = z.string().trim().min(1).max(500);
const ADMIN = {
  admin_stats:            { shape: z.object({}), kind: "one" },
  admin_users:            { shape: z.object({ p_search: z.string().max(100), p_limit: z.number().int().min(1).max(200) }), kind: "rows" },
  admin_user_detail:      { shape: z.object({ p_user_id: z.string().uuid() }), kind: "one" },
  set_user_admin:         { shape: z.object({ p_user_id: z.string().uuid(), p_make_admin: z.boolean(), p_reason: reason }), kind: "one" },
  set_price:              { shape: z.object({ p_price_cents: z.number().int().min(1).max(2_000_000_000), p_fee_bps: z.number().int().min(0).max(1000), p_reason: reason }), kind: "one" },
  set_fx_rate:            { shape: z.object({ p_currency: currencyCode, p_units_per_usd: z.number().int().min(1).max(100_000_000), p_reason: reason }), kind: "one" },
  set_currency_active:    { shape: z.object({ p_code: currencyCode, p_active: z.boolean(), p_reason: reason }), kind: "one" },
  add_currency:           { shape: z.object({ p_code: z.string().trim().min(3).max(5), p_name: z.string().trim().min(2).max(40), p_decimals: z.number().int().min(0).max(8),
                            p_prefix: z.string().max(8), p_suffix: z.string().max(8), p_units_per_usd: z.number().int().min(1).max(100_000_000), p_grant_wallets: z.boolean(), p_reason: reason }), kind: "one" },
  set_trading:            { shape: z.object({ p_enabled: z.boolean(), p_reason: z.string().trim().max(500) }), kind: "one" },
  set_wallet_frozen:      { shape: z.object({ p_address: z.string().min(1).max(100), p_frozen: z.boolean(), p_reason: z.string().trim().max(500) }), kind: "void" },
  adjust_supply:          { shape: z.object({ p_delta: z.number().int().refine((n) => n !== 0), p_reason: reason }), kind: "one" },
  record_integrity_check: { shape: z.object({ p_source: z.string().trim().min(1).max(40) }), kind: "one" },
} as const;
export type AdminFn = keyof typeof ADMIN;

export const adminRpcFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ fn: z.enum(Object.keys(ADMIN) as [AdminFn, ...AdminFn[]]), args: z.record(z.string(), z.unknown()) }))
  .handler(async ({ data }) => {
    const spec = ADMIN[data.fn];
    const args = spec.shape.parse(data.args) as Record<string, unknown>;   // strict per-function validation
    const names = Object.keys(args);                                       // names come from our own static schema
    const call = `public.${data.fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`;
    const values = names.map((n) => args[n] as string | number | boolean);
    return run(true, async (tx) => {
      if (spec.kind === "rows") return await tx.unsafe(`select * from ${call}`, values) as unknown as Rows;
      if (spec.kind === "void") { await tx.unsafe(`select ${call}`, values); return null; }
      return ((await tx.unsafe(`select to_jsonb(${call}) as r`, values))[0]?.["r"] ?? null) as Json;
    });
  });
