import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { PageHead, TEST_AMOUNT_NOTE } from "@/components/site/SiteLayout";
import { CopyButton, TxTable } from "@/components/site/TxTable";
import { configQuery, currenciesQuery, myLedgerQuery } from "@/lib/omi-queries";
import { useWallet } from "@/lib/use-wallet";
import { money, num, toUsdCents, usd, type OwnTx } from "@/lib/omi";
import { rowsToCsv } from "@/lib/csv";
import { PriceChart } from "@/components/site/PriceChart";

export const Route = createFileRoute("/_authenticated/wallet")({
  head: () => ({
    meta: [
      { title: "My Omicoin wallet" },
      { name: "description", content: "Your Omicoin wallet: balances, address and full transaction history." },
      { property: "og:title", content: "My Omicoin wallet" },
      { property: "og:description", content: "Balances, address and transaction history for your Omicoin wallet." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context: { queryClient } }) => Promise.all([queryClient.ensureQueryData(configQuery), queryClient.ensureQueryData(currenciesQuery)]),
  component: WalletPage,
});

function WalletPage() {
  const { data: cfg } = useSuspenseQuery(configQuery);
  const { data: currencies } = useSuspenseQuery(currenciesQuery);
  const { key, wallet, error } = useWallet();
  const history = useQuery({ ...myLedgerQuery(500), enabled: !!key });
  const holdings = wallet ? wallet.coins * cfg.price_cents : 0;
  // Every currency balance converted to US cents at today's rates, plus the OMI at today's price.
  const cashUsd = wallet ? currencies.reduce((sum, c) => sum + toUsdCents(wallet.balances[c.code] ?? 0, c.units_per_usd), 0) : 0;

  return (
    <>
      <PageHead crumb="Wallet" title="My wallet">Your wallet is linked to your account, so you can use it on any device.</PageHead>
      <section className="mx-auto max-w-6xl px-5 py-12">
        <div className="bg-hero rounded-3xl p-8 text-white shadow-lift">
          {wallet ? (
            <>
              <div className="text-sm text-navy-foreground">Total value <span className="text-xs">· in USD at current rates</span></div>
              <div className="mt-1 text-4xl font-extrabold sm:text-5xl">{usd(cashUsd + holdings)}</div>
              <div className="mt-1 text-xs text-navy-foreground">{TEST_AMOUNT_NOTE}</div>
              <div className="mt-8 grid gap-6 sm:grid-cols-2">
                <div><div className="text-sm text-navy-foreground">OMI holdings</div><div className="text-2xl font-bold">{num(wallet.coins)} OMI</div></div>
                <div><div className="text-sm text-navy-foreground">Value of holdings</div><div className="text-2xl font-bold">{usd(holdings)}</div></div>
              </div>
              <div className="mt-6 text-sm text-navy-foreground">Currency balances</div>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {/* Active currencies, plus any switched-off one the wallet still holds (kept, but not tradable). */}
                {currencies.filter((c) => c.active || (wallet.balances[c.code] ?? 0) > 0).map((c) => {
                  const text = money(wallet.balances[c.code] ?? 0, c.code);
                  return (
                    <div key={c.code} className="min-w-0 rounded-xl bg-white/10 p-3">
                      <div className="text-xs text-navy-foreground">{c.name} · {c.code}{!c.active && " · paused"}</div>
                      <div className="truncate text-lg font-bold" title={text}>{text}</div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-8 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-white/10 p-3 sm:flex">
                <code className="min-w-0 truncate font-mono text-sm sm:flex-1">{wallet.address}</code>
                <span className="text-foreground"><CopyButton text={wallet.address} label="Copy address" /></span>
              </div>
            </>
          ) : error ? <p className="text-navy-foreground">{error}</p> : <div className="h-48 animate-pulse rounded-xl bg-white/10" />}
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/trade" className="rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground hover:bg-primary/90">Buy / Sell</Link>
          <Link to="/account" className="rounded-xl border bg-card px-5 py-3 font-semibold hover:bg-muted">Account</Link>
        </div>
        <h2 className="mt-12 mb-4 text-2xl font-extrabold">Transaction history</h2>
        {history.data ? <History rows={history.data} /> : history.isError ? <p role="alert" className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">Could not load your transactions. Please refresh the page.</p> : <div className="h-32 animate-pulse rounded-2xl bg-muted" />}
      </section>
    </>
  );
}

const PAGE = 25;
const field = "rounded-lg border bg-background px-3 py-2 text-sm";

function History({ rows }: { rows: OwnTx[] }) {
  const [type, setType] = useState<"" | "BUY" | "SELL">("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<"new" | "old" | "big">("new");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const out = rows.filter((r) =>
      (!type || r.type === type) &&
      (!term || r.txid.toLowerCase().includes(term)) &&
      (!from || r.timestamp.slice(0, 10) >= from) &&
      (!to || r.timestamp.slice(0, 10) <= to));
    // Totals are in different currencies, so "largest" compares the OMI amount.
    return out.sort((a, b) => sort === "old" ? a.idx - b.idx : sort === "big" ? b.amount - a.amount : b.idx - a.idx);
  }, [rows, type, q, from, to, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const shown = filtered.slice(cur * PAGE, cur * PAGE + PAGE);
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(0); };

  // OMI held after each of the user's own trades (cash after is in each trade's own currency, so it isn't summed).
  const trend = useMemo(() => [...rows].sort((a, b) => b.idx - a.idx).map((r) => ({ price_cents: r.coins_after })), [rows]);

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([rowsToCsv(filtered)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "omicoin-transactions.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      {rows.length > 1 && (
        <div className="mb-6 rounded-2xl border bg-card p-5">
          <div className="mb-2 text-sm font-semibold">OMI balance after each trade</div>
          <PriceChart rows={trend} label="OMI balance" format={(n) => `${num(n)} OMI`} />
        </div>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="grid gap-1 text-xs font-medium">Type
          <select className={field} value={type} onChange={(e) => reset(setType)(e.target.value as "" | "BUY" | "SELL")}><option value="">All</option><option value="BUY">Buys</option><option value="SELL">Sells</option></select></label>
        <label className="grid gap-1 text-xs font-medium lg:col-span-2">Transaction ID
          <input className={field} value={q} onChange={(e) => reset(setQ)(e.target.value)} placeholder="Search" /></label>
        <label className="grid gap-1 text-xs font-medium">From
          <input type="date" className={field} value={from} onChange={(e) => reset(setFrom)(e.target.value)} /></label>
        <label className="grid gap-1 text-xs font-medium">To
          <input type="date" className={field} value={to} onChange={(e) => reset(setTo)(e.target.value)} /></label>
        <label className="grid gap-1 text-xs font-medium">Sort
          <select className={field} value={sort} onChange={(e) => reset(setSort)(e.target.value as "new" | "old" | "big")}><option value="new">Newest first</option><option value="old">Oldest first</option><option value="big">Largest amount</option></select></label>
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">{num(filtered.length)} of {num(rows.length)} transactions</p>
        <button type="button" onClick={exportCsv} disabled={filtered.length === 0} className="inline-flex items-center gap-2 rounded-xl border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50"><Download className="size-4" />Export CSV</button>
      </div>
      <TxTable rows={shown} showWallet={false} empty={rows.length === 0 ? "No transactions yet. Buy your first OMI to get started." : "No transactions match these filters."} />
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <button type="button" onClick={() => setPage(cur - 1)} disabled={cur === 0} className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50">Previous</button>
          <span>Page {cur + 1} of {pages}</span>
          <button type="button" onClick={() => setPage(cur + 1)} disabled={cur >= pages - 1} className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50">Next</button>
        </div>
      )}
    </div>
  );
}
