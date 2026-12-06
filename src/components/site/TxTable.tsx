import { Link } from "@tanstack/react-router";
import { num, short, timeAgo, usd, type LedgerRow } from "@/lib/omi";

export function TypeBadge({ type }: { type: string }) {
  const cls = type === "BUY" ? "bg-buy-soft text-buy" : type === "SELL" ? "bg-sell-soft text-sell" : "bg-accent text-accent-foreground";
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${cls}`}>{type}</span>;
}

export function TxTable({ rows, showWallet = true, empty = "No transactions yet." }: { rows: LedgerRow[]; showWallet?: boolean; empty?: string }) {
  if (!rows.length) return <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">{empty}</div>;
  const th = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground";
  const r = "text-right";
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-soft">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="border-b bg-muted"><tr>
          <th className={th}>Transaction ID</th><th className={th}>Type</th>{showWallet && <th className={th}>Wallet</th>}
          <th className={`${th} ${r}`}>Amount</th><th className={`${th} ${r}`}>Price</th><th className={`${th} ${r}`}>Fee</th><th className={`${th} ${r}`}>Total</th><th className={th}>Time</th>
        </tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.txid} className="border-b last:border-0 hover:bg-muted/60">
              <td className="px-4 py-3"><Link to="/tx/$txid" params={{ txid: t.txid }} className="font-mono text-primary hover:underline" title={t.txid}>{short(t.txid)}</Link></td>
              <td className="px-4 py-3"><TypeBadge type={t.type} /></td>
              {showWallet && <td className="px-4 py-3 font-mono text-muted-foreground" title={t.wallet}>{short(t.wallet, 7, 5)}</td>}
              <td className={`px-4 py-3 ${r}`}><b>{num(t.amount)}</b> OMI</td>
              <td className={`px-4 py-3 ${r}`}>{usd(t.price_cents)}</td>
              <td className={`px-4 py-3 ${r}`}>{usd(t.fee_cents)}</td>
              <td className={`px-4 py-3 ${r} font-semibold`}>{usd(t.total_cents)}</td>
              <td className="px-4 py-3 text-muted-foreground" title={new Date(t.timestamp).toLocaleString("en-US")}>{timeAgo(t.timestamp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  return (
    <button type="button" onClick={() => { void navigator.clipboard.writeText(text).then(() => import("sonner").then((m) => m.toast.success("Copied to clipboard"))); }}
      className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold hover:bg-muted">{label}</button>
  );
}
