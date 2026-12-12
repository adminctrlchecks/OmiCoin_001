import type { OwnTx } from "./omi";

/** Integer cents as a plain dollar amount ("10050" -> "100.50"), by string slicing: no floating point. */
export function dollars(cents: number): string {
  const s = String(Math.abs(cents)).padStart(3, "0");
  return `${cents < 0 ? "-" : ""}${s.slice(0, -2)}.${s.slice(-2)}`;
}

const COLUMNS: [string, (r: OwnTx) => string | number][] = [
  ["Transaction ID", (r) => r.txid],
  ["Type", (r) => r.type],
  ["Amount (OMI)", (r) => r.amount],
  ["Price (USD)", (r) => dollars(r.price_cents)],
  ["Fee (USD)", (r) => dollars(r.fee_cents)],
  ["Total (USD)", (r) => dollars(r.total_cents)],
  ["OMI balance after", (r) => r.coins_after],
  ["USD balance after", (r) => dollars(r.cash_after_cents)],
  ["Time (UTC)", (r) => r.timestamp],
];

const cell = (v: string | number) => {
  let s = String(v);
  // Neutralise spreadsheet formula injection, then quote when needed.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The wallet owner's transactions as CSV text with readable headers and dollar amounts. */
export function rowsToCsv(rows: OwnTx[]): string {
  return [COLUMNS.map(([h]) => h).join(","), ...rows.map((r) => COLUMNS.map(([, get]) => cell(get(r))).join(","))].join("\r\n") + "\r\n";
}
