// Pure coin math and hashing helpers. Money is always integer cents.
export type TxType = "GENESIS" | "BUY" | "SELL";

export interface LedgerRow {
  idx: number;
  txid: string;
  type: string;
  wallet: string;
  amount: number;
  price_cents: number;
  fee_cents: number;
  total_cents: number;
  coins_after: number;
  cash_after_cents: number;
  timestamp: string;
  prev_hash: string;
}

/** A ledger record as the public pages get it: no hash link and no wallet balances. */
export type PublicTx = Omit<LedgerRow, "coins_after" | "cash_after_cents" | "prev_hash">;
/** The signed-in owner's own record: includes the balances after it, still no hash link. */
export type OwnTx = Omit<LedgerRow, "prev_hash">;

export interface CoinConfig {
  name: string;
  symbol: string;
  price_cents: number;
  fee_bps: number;
  price_version_id: number;
  max_supply: number;
  trading_enabled: boolean;
  paused_reason?: string | null;
  starting_cash_cents: number;
  max_amount: number;
}

export const GENESIS_PREV = "0".repeat(64);

/** Fee in basis points (50 = 0.5%), rounded half up, like the database's trade(). */
export const feeFor = (subtotal: number, feeBps: number) => Math.floor((subtotal * feeBps + 5000) / 10000);

export function quote(type: "BUY" | "SELL", amount: number, priceCents: number, feeBps: number) {
  const subtotal = amount * priceCents;
  const fee = feeFor(subtotal, feeBps);
  const total = type === "BUY" ? subtotal + fee : subtotal - fee;
  return { subtotal, fee, total };
}

/** Largest whole amount the wallet can buy (fee included) or sell. */
export function maxAmount(type: "BUY" | "SELL", coins: number, cashCents: number, priceCents: number, feeBps: number, cap: number) {
  if (type === "SELL") return Math.min(coins, cap);
  let n = Math.min(cap, Math.floor(cashCents / priceCents));
  while (n > 0 && quote("BUY", n, priceCents, feeBps).total > cashCents) n--;
  return n;
}

/** The exact text hashed into a transaction ID (same as the database's ledger_preimage). */
export function preimage(t: LedgerRow): string {
  return JSON.stringify([t.idx, t.type, t.wallet, t.amount, t.price_cents, t.fee_cents,
    t.total_cents, t.coins_after, t.cash_after_cents, t.timestamp, t.prev_hash]);
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface ChainResult { ok: boolean; checked: number; badIndex?: number; reason?: string }

/**
 * Re-checks records in the browser, in ascending idx order: each txid must equal the SHA-256 of its
 * preimage, and each prev_hash must equal the previous txid without "0x". If the first record is not
 * the genesis, its own link to an earlier record can't be checked here, only its hash.
 */
export async function verifyRows(rows: LedgerRow[]): Promise<ChainResult> {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.idx === 0 && r.prev_hash !== GENESIS_PREV) return { ok: false, checked: i, badIndex: r.idx, reason: "genesis has the wrong previous hash" };
    if (i > 0) {
      const prev = rows[i - 1]!;
      if (r.idx !== prev.idx + 1) return { ok: false, checked: i, badIndex: r.idx, reason: "record numbers are not consecutive" };
      if (r.prev_hash !== prev.txid.replace(/^0x/, "")) return { ok: false, checked: i, badIndex: r.idx, reason: "previous hash does not match the earlier record" };
    }
    if (`0x${await sha256Hex(preimage(r))}` !== r.txid) return { ok: false, checked: i, badIndex: r.idx, reason: "transaction ID does not match the record contents" };
  }
  return { ok: true, checked: rows.length };
}

export const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
export const num = (n: number) => new Intl.NumberFormat("en-US").format(n);
export const short = (h: string, a = 10, b = 6) => (h.length > a + b + 3 ? `${h.slice(0, a)}…${h.slice(-b)}` : h);
export const pct = (bps: number) => `${(bps / 100).toFixed(1)}%`;
/** Short ID for sharing: "0x" + the first 16 hex characters of the transaction ID. The full ID stays the real record. */
export const shortId = (txid: string) => txid.slice(0, 18);

/** Parse a decimal string ("1.25") to integer units of 10^-places ("125" cents) without floats. */
export function parseScaled(input: string, places: number): number | null {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(input.trim());
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > places) return null;
  return Number(m[1]) * 10 ** places + Number(frac.padEnd(places, "0") || "0");
}

export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return new Date(iso).toLocaleDateString("en-US");
}
