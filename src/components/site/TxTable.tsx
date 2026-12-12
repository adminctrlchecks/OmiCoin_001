import { Link } from "@tanstack/react-router";
import { money, short, shortId, timeAgo, type PublicTx } from "@/lib/omi";
import { CoinAmount } from "./CoinAmount";

export function TypeBadge({ type }: { type: string }) {
  const cls = type === "BUY" ? "bg-buy-soft text-buy" : type === "SELL" ? "bg-sell-soft text-sell" : "bg-accent text-accent-foreground";
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${cls}`}>{type}</span>;
}

// Lists show only what differs per transaction. Price and fee follow from amount and total (the fee is a flat rate),
// and the genesis record is the chain's system starting point, so those stay on the transaction page and in the CSV.
export function TxTable({ rows, showWallet = true, empty = "No transactions yet." }: { rows: PublicTx[]; showWallet?: boolean; empty?: string }) {
  const list = rows.filter((t) => t.type !== "GENESIS");
  if (!list.length) return <div className="rounded-2xl border border-dashed p-10 text-center text-muted-foreground">{empty}</div>;
  const th = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground";
  const r = "text-right";
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-soft">
      <table className="w-full min-w-[600px] text-sm">
        <thead className="border-b bg-muted"><tr>
          <th className={th}>Transaction ID</th><th className={th}>Type</th>{showWallet && <th className={th}>Wallet</th>}
          <th className={`${th} ${r}`}>Amount</th><th className={`${th} ${r}`}>Total</th><th className={th}>Time</th>
        </tr></thead>
        <tbody>
          {list.map((t) => (
            <tr key={t.txid} className="border-b last:border-0 hover:bg-muted/60">
              <td className="px-4 py-3"><Link to="/tx/$txid" params={{ txid: t.txid }} className="font-mono text-primary hover:underline" title={t.txid}>{shortId(t.txid)}</Link></td>
              <td className="px-4 py-3"><TypeBadge type={t.type} /></td>
              {showWallet && <td className="px-4 py-3 font-mono text-muted-foreground" title={t.wallet}>{short(t.wallet, 7, 5)}</td>}
              <td className={`px-4 py-3 ${r}`}><CoinAmount value={t.amount} /></td>
              <td className={`px-4 py-3 ${r} font-semibold`}>{money(t.total_cents, t.currency)}</td>
              <td className="px-4 py-3 text-muted-foreground" title={new Date(t.timestamp).toLocaleString("en-US")}>{timeAgo(t.timestamp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The async Clipboard API is refused in some browsers/contexts (no permission, embedded views, unfocused page), and
// used to fail silently. Fall back to the older select-and-copy path, and always tell the person what happened.
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* fall through to the fallback */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  async function copy() {
    const ok = await copyToClipboard(text);
    const { toast } = await import("sonner");
    if (ok) toast.success("Copied to clipboard");
    else toast.error("Couldn't copy automatically. Select the text and copy it with Ctrl+C.");
  }
  return (
    <button type="button" onClick={() => { void copy(); }}
      className="shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold hover:bg-muted">{label}</button>
  );
}
