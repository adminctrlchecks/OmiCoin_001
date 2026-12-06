import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CoinConfig, LedgerRow } from "./omi";

export interface Stats { transactions: number; bought: number; sold: number; circulating: number; maxSupply: number; treasury: number; feesCents: number; wallets: number }
export interface Wallet { address: string; coins: number; cash_cents: number; created_at: string }
export interface VerifyResult { ok: boolean; checked: number; badIndex?: number; reason?: string }

const LIVE = 5000;

export const configQuery = queryOptions({
  queryKey: ["config"],
  queryFn: async (): Promise<CoinConfig> => {
    const [c, p] = await Promise.all([
      supabase.from("coin_config").select("name,symbol,starting_cash_cents,max_amount,max_supply,trading_enabled,paused_reason").eq("id", 1).single(),
      supabase.from("price_versions").select("id,price_cents,fee_bps").order("effective_from", { ascending: false }).order("id", { ascending: false }).limit(1).single(),
    ]);
    if (c.error) throw c.error;
    if (p.error) throw p.error;
    return { ...c.data, price_cents: p.data.price_cents, fee_bps: p.data.fee_bps, price_version_id: p.data.id };
  },
  staleTime: 5_000,
  refetchInterval: 10_000,
});

export const statsQuery = queryOptions({
  queryKey: ["stats"],
  queryFn: async (): Promise<Stats> => {
    const { data, error } = await supabase.rpc("ledger_stats");
    if (error) throw error;
    return data as unknown as Stats;
  },
  refetchInterval: LIVE,
});

export type LedgerFilter = { q?: string; type?: "BUY" | "SELL"; wallet?: string; limit?: number };

export const ledgerQuery = (f: LedgerFilter = {}) =>
  queryOptions({
    queryKey: ["ledger", f],
    queryFn: async (): Promise<LedgerRow[]> => {
      let q = supabase.from("ledger").select("*").order("idx", { ascending: false }).limit(f.limit ?? 200);
      if (f.wallet) q = q.eq("wallet", f.wallet);
      if (f.type) q = q.eq("type", f.type);
      const term = (f.q ?? "").replace(/[^A-Za-z0-9-]/g, "");
      if (term) q = q.or(`txid.ilike.%${term}%,wallet.ilike.%${term}%`);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
    refetchInterval: LIVE,
  });

export const txQuery = (txid: string) =>
  queryOptions({
    queryKey: ["tx", txid],
    queryFn: async () => {
      const { data, error } = await supabase.from("ledger").select("*").eq("txid", txid).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const { data: next } = await supabase.from("ledger").select("txid").eq("idx", data.idx + 1).maybeSingle();
      return { tx: data as LedgerRow, nextTxid: next?.txid ?? null, prevTxid: data.idx > 0 ? `0x${data.prev_hash}` : null };
    },
    refetchInterval: LIVE,
  });

export async function fetchMyWallet(userId: string): Promise<Wallet | null> {
  const { data, error } = await supabase.from("wallets").select("address, coins, cash_cents, created_at").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export interface IntegrityRow { id: number; checked_at: string; ok: boolean; checked: number; bad_index: number | null; reason: string | null; head_txid: string | null; source: string }

type LooseDb = { from: (t: string) => { select: (c: string) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown[] | null; error: { message: string } | null }> } } } };

export const integrityQuery = queryOptions({
  queryKey: ["integrity_checks"],
  queryFn: async (): Promise<IntegrityRow[]> => {
    const { data, error } = await (supabase as unknown as LooseDb).from("integrity_checks").select("*").order("id", { ascending: false }).limit(20);
    if (error) throw new Error(error.message);
    return (data ?? []) as IntegrityRow[];
  },
  refetchInterval: LIVE,
});
