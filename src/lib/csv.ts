import type { LedgerRow } from "./omi";

const COLUMNS = ["idx", "txid", "type", "amount", "price_cents", "fee_cents", "total_cents", "coins_after", "cash_after_cents", "timestamp"] as const;

const cell = (v: string | number) => {
  let s = String(v);
  // Neutralise spreadsheet formula injection, then quote when needed.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Ledger rows as CSV text. Amounts stay in integer cents and whole coins, exactly as stored. */
export function rowsToCsv(rows: LedgerRow[]): string {
  return [COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}
