import { decimal, decimalsOf, type OwnTx } from "./omi";

/** Integer minor units as a plain amount in that currency's decimals ("10050", USD -> "100.50"). No floating point. */
const amount = (minor: number, currency: string) => decimal(minor, decimalsOf(currency));

const COLUMNS: [string, (r: OwnTx) => string | number][] = [
  ["Transaction ID", (r) => r.txid],
  ["Type", (r) => r.type],
  ["Currency", (r) => r.currency],
  ["Amount (OMI)", (r) => r.amount],
  ["Price", (r) => amount(r.price_cents, r.currency)],
  ["Fee", (r) => amount(r.fee_cents, r.currency)],
  ["Total", (r) => amount(r.total_cents, r.currency)],
  ["OMI balance after", (r) => r.coins_after],
  ["Currency balance after", (r) => amount(r.cash_after_cents, r.currency)],
  ["Time (UTC)", (r) => r.timestamp],
];

const cell = (v: string | number) => {
  let s = String(v);
  // Neutralise spreadsheet formula injection, then quote when needed.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The wallet owner's transactions as CSV text: readable headers, amounts in each record's own currency. */
export function rowsToCsv(rows: OwnTx[]): string {
  return [COLUMNS.map(([h]) => h).join(","), ...rows.map((r) => COLUMNS.map(([, get]) => cell(get(r))).join(","))].join("\r\n") + "\r\n";
}
