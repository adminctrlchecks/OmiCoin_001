import { queryOptions } from "@tanstack/react-query";
import { getConfigFn, getMyWalletFn, getStatsFn, getTxFn, listCurrenciesFn, listIntegrityFn, listLedgerFn, myLedgerFn, type CurrencyRow } from "@/server/data-fns";
import type { CoinConfig, OwnTx, PublicTx } from "./omi";

export interface Stats { transactions: number; bought: number; sold: number; circulating: number; maxSupply: number; treasury: number; feesCents: number; wallets: number }
/** balances: minor units per currency code, USD included (from cash_cents). */
export interface Wallet { address: string; coins: number; cash_cents: number; created_at: string; balances: Record<string, number> }
export interface VerifyResult { ok: boolean; checked: number; badIndex?: number; reason?: string }

const LIVE = 5000;

export const configQuery = queryOptions({
  queryKey: ["config"],
  queryFn: (): Promise<CoinConfig> => getConfigFn(),
  staleTime: 5_000,
  refetchInterval: 10_000,
});

/** Currencies in display order, each with its current rate (minor units per 1 US dollar). */
export const currenciesQuery = queryOptions({
  queryKey: ["currencies"],
  queryFn: (): Promise<CurrencyRow[]> => listCurrenciesFn(),
  staleTime: 5_000,
  refetchInterval: 10_000,
});

export const statsQuery = queryOptions({
  queryKey: ["stats"],
  queryFn: async (): Promise<Stats> => (await getStatsFn()) as unknown as Stats,
  refetchInterval: LIVE,
});

export type LedgerFilter = { q?: string; type?: "BUY" | "SELL"; wallet?: string; limit?: number };

export const ledgerQuery = (f: LedgerFilter = {}) =>
  queryOptions({
    queryKey: ["ledger", f],
    queryFn: (): Promise<PublicTx[]> => listLedgerFn({ data: {
      ...(f.q ? { q: f.q } : {}), ...(f.type ? { type: f.type } : {}), ...(f.wallet ? { wallet: f.wallet } : {}), limit: f.limit ?? 200,
    } }),
    refetchInterval: LIVE,
  });

/** The signed-in user's own transactions, including balances after each one. */
export const myLedgerQuery = (limit: number) =>
  queryOptions({
    queryKey: ["my-ledger", limit],
    queryFn: (): Promise<OwnTx[]> => myLedgerFn({ data: { limit } }),
    refetchInterval: LIVE,
  });

export const txQuery = (txid: string) =>
  queryOptions({
    queryKey: ["tx", txid],
    queryFn: () => getTxFn({ data: { txid } }),
    refetchInterval: LIVE,
  });

export async function fetchMyWallet(): Promise<Wallet | null> {
  const w = await getMyWalletFn();
  return w ? { ...w, balances: { ...(w.balances ?? {}), USD: w.cash_cents } } : null;
}

// The detail fields arrive only for admins.
export interface IntegrityRow { id: number; checked_at: string; ok: boolean; checked: number; bad_index?: number | null; reason?: string | null; head_txid?: string | null; source?: string }

export const integrityQuery = queryOptions({
  queryKey: ["integrity_checks"],
  queryFn: async (): Promise<IntegrityRow[]> => (await listIntegrityFn()) as unknown as IntegrityRow[],
  refetchInterval: LIVE,
});
