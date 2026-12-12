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
  /** Currency of price/fee/total/cash_after (minor units). USD records hash without it; others append it. */
  currency: string;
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

export interface CurrencyInfo { name: string; decimals: number; prefix?: string; suffix?: string }

/** Built-in display rules for the first five currencies, used until the list from public.currencies has loaded
 *  (and as a fallback). Decimals must match public.currencies (minor units = 10^decimals per unit). */
export const CURRENCY_INFO: Record<string, CurrencyInfo> = {
  USD: { name: "US dollar", decimals: 2, prefix: "$" },
  INR: { name: "Indian rupee", decimals: 2, prefix: "₹" },
  EUR: { name: "Euro", decimals: 2, prefix: "€" },
  USDT: { name: "Tether", decimals: 2, suffix: " USDT" },
  BTC: { name: "Bitcoin", decimals: 8, suffix: " BTC" },
};
// Display rules from the database (public.currencies), so a currency an admin adds later shows correctly. Filled by
// the root route from its loader data on the server and in the browser alike, so both render the same text.
const registry = new Map<string, CurrencyInfo>();
export function registerCurrencies(rows: readonly ({ code: string } & CurrencyInfo)[]) {
  if (!rows.length) return;
  registry.clear();
  for (const { code, name, decimals, prefix, suffix } of rows) registry.set(code, { name, decimals, prefix: prefix ?? "", suffix: suffix ?? "" });
}
const infoFor = (code: string): CurrencyInfo => registry.get(code) ?? CURRENCY_INFO[code] ?? { name: code, decimals: 2, suffix: ` ${code}` };
export const decimalsOf = (code: string) => infoFor(code).decimals;
export const currencyName = (code: string) => infoFor(code).name;
/** Currency codes in display order (database order once loaded). */
export const currencyOrder = () => (registry.size ? [...registry.keys()] : Object.keys(CURRENCY_INFO));

/** Integer minor units as a plain decimal string ("8500", 2 -> "85.00"), by string slicing: no floating point. */
export function decimal(minor: number, decimals: number): string {
  const s = String(Math.abs(minor)).padStart(decimals + 1, "0");
  const int = decimals ? s.slice(0, -decimals) : s;
  return `${minor < 0 ? "-" : ""}${int}${decimals ? `.${s.slice(-decimals)}` : ""}`;
}

/** Money in any supported currency, from integer minor units: "$1,234.50", "₹85.00", "0.00100000 BTC". */
export function money(minor: number, code = "USD"): string {
  return formatMoney(minor, infoFor(code));
}

/** Integer minor units with explicit display rules (also used to preview a currency before it is added). */
export function formatMoney(minor: number, c: Pick<CurrencyInfo, "decimals" | "prefix" | "suffix">): string {
  const [int, frac] = decimal(Math.abs(minor), c.decimals).split(".");
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${minor < 0 ? "-" : ""}${c.prefix ?? ""}${grouped}${frac ? `.${frac}` : ""}${c.suffix ?? ""}`;
}

/** Per-OMI price in a currency's minor units: (USD cents x units per USD + 50) div 100, like SQL get_quote. */
export const unitPrice = (priceCents: number, unitsPerUsd: number) => Math.floor((priceCents * unitsPerUsd + 50) / 100);

/** Minor units of a currency converted to US cents at a rate (rounded down), for showing a total value. */
export const toUsdCents = (minor: number, unitsPerUsd: number) => Math.floor((minor * 100) / unitsPerUsd);

/** Fee in basis points (50 = 0.5%), rounded half up, like the database's trade(). */
export const feeFor = (subtotal: number, feeBps: number) => Math.floor((subtotal * feeBps + 5000) / 10000);

/** Order maths in a currency's minor units. unitsPerUsd = 100 (the default) is USD, where the unit price is the price. */
export function quote(type: "BUY" | "SELL", amount: number, priceCents: number, feeBps: number, unitsPerUsd = 100) {
  const subtotal = amount * unitPrice(priceCents, unitsPerUsd);
  const fee = feeFor(subtotal, feeBps);
  const total = type === "BUY" ? subtotal + fee : subtotal - fee;
  return { subtotal, fee, total };
}

/** Largest whole amount the wallet can buy (fee included) or sell. Cash and unit price in the same currency's minor units. */
export function maxAmount(type: "BUY" | "SELL", coins: number, cashMinor: number, unitPriceMinor: number, feeBps: number, cap: number) {
  if (type === "SELL") return Math.min(coins, cap);
  let n = Math.min(cap, Math.floor(cashMinor / unitPriceMinor));
  while (n > 0 && quote("BUY", n, unitPriceMinor, feeBps).total > cashMinor) n--;
  return n;
}

/** The exact text hashed into a transaction ID (same as the database's ledger_preimage). USD records keep the
 *  original 11 fields, so their IDs never change; records in another currency append the currency code. */
export function preimage(t: LedgerRow): string {
  const fields: (string | number)[] = [t.idx, t.type, t.wallet, t.amount, t.price_cents, t.fee_cents,
    t.total_cents, t.coins_after, t.cash_after_cents, t.timestamp, t.prev_hash];
  if (t.currency && t.currency !== "USD") fields.push(t.currency);
  return JSON.stringify(fields);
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
