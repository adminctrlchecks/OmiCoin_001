import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Search, ShieldCheck, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHead } from "@/components/site/SiteLayout";
import { TxTable } from "@/components/site/TxTable";
import { integrityQuery, ledgerQuery, statsQuery, type VerifyResult } from "@/lib/omi-queries";
import { num, short, usd, verifyRows, type ChainResult, type LedgerRow } from "@/lib/omi";

type Filter = "ALL" | "BUY" | "SELL";
type LedgerSearch = { q?: string; type?: "BUY" | "SELL" };

function withSearch(p: LedgerSearch, q: string | undefined, type: "BUY" | "SELL" | undefined): LedgerSearch {
  const out: LedgerSearch = {};
  if (q) out.q = q;
  if (type) out.type = type;
  return out;
}

export const Route = createFileRoute("/ledger")({
  validateSearch: (s: Record<string, unknown>): LedgerSearch => {
    const out: LedgerSearch = {};
    if (typeof s["q"] === "string" && s["q"]) out.q = s["q"];
    if (s["type"] === "BUY" || s["type"] === "SELL") out.type = s["type"];
    return out;
  },
  head: () => ({
    meta: [
      { title: "Omicoin ledger explorer" },
      { name: "description", content: "Search every Omicoin transaction by ID or wallet and verify the whole hash chain in one click." },
      { property: "og:title", content: "Omicoin ledger explorer" },
      { property: "og:description", content: "A public, tamper-evident record of every buy and sell." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(statsQuery),
  component: Ledger,
});

function Ledger() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: s } = useSuspenseQuery(statsQuery);
  const [text, setText] = useState(search.q ?? "");
  useEffect(() => setText(search.q ?? ""), [search.q]);
  const filters: { q?: string; type?: "BUY" | "SELL" } = {};
  if (search.q) filters.q = search.q;
  if (search.type === "BUY" || search.type === "SELL") filters.type = search.type;
  const rows = useQuery(ledgerQuery(filters));
  const verify = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("verify_ledger");
      if (error) throw error;
      return data as unknown as VerifyResult;
    },
  });
  const integrity = useQuery(integrityQuery);
  const lastCheck = integrity.data?.[0];
  const local = useMutation({
    mutationFn: async (): Promise<ChainResult> => {
      const { data, error } = await supabase.from("ledger").select("*").order("idx", { ascending: false }).limit(100);
      if (error) throw error;
      return verifyRows((data as LedgerRow[]).reverse());
    },
  });
  const active: Filter = search.type ?? "ALL";

  return (
    <>
      <PageHead crumb="Explorer" title="Ledger">Every buy and sell, in order, each with its own transaction ID.</PageHead>
      <section className="mx-auto max-w-6xl px-5 py-12">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[["Transactions", num(s.transactions)], ["Coins bought", num(s.bought)], ["Coins sold", num(s.sold)], ["Fees collected", usd(s.feesCents)]].map(([l, v]) => (
            <div key={l} className="rounded-2xl border bg-card p-5 shadow-soft"><div className="text-sm text-muted-foreground">{l}</div><div className="mt-1 text-2xl font-extrabold">{v}</div></div>
          ))}
        </div>

        <div className="mt-8 flex flex-col gap-4 lg:flex-row lg:items-center">
          <form className="flex flex-1 items-center gap-2 rounded-xl border bg-card px-4 shadow-soft" role="search"
            onSubmit={(e) => { e.preventDefault(); void navigate({ to: ".", search: (p) => withSearch(p, text.trim() || undefined, p.type) }); }}>
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <label htmlFor="q" className="sr-only">Search by transaction ID or wallet</label>
            <input id="q" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by transaction ID or wallet address" className="w-full bg-transparent py-3 font-mono text-sm outline-hidden" />
          </form>
          <div className="flex gap-2">
            {(["ALL", "BUY", "SELL"] as const).map((f) => (
              <button key={f} type="button" aria-pressed={active === f} onClick={() => void navigate({ to: ".", search: (p) => withSearch(p, p.q, f === "ALL" ? undefined : f) })}
                className={`rounded-full border px-4 py-2 text-sm font-semibold ${active === f ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>
                {f === "ALL" ? "All" : f === "BUY" ? "Buys" : "Sells"}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => verify.mutate()} disabled={verify.isPending}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy px-5 py-3 font-semibold text-white hover:bg-navy/90 disabled:opacity-60">
            <ShieldCheck className="size-4" />{verify.isPending ? "Verifying…" : "Verify ledger"}
          </button>
          <button type="button" onClick={() => local.mutate()} disabled={local.isPending}
            className="inline-flex items-center justify-center gap-2 rounded-xl border bg-card px-5 py-3 font-semibold hover:bg-muted disabled:opacity-60">
            {local.isPending ? "Checking…" : "Verify last 100 in your browser"}
          </button>
        </div>

        {lastCheck && (
          <p className="mt-4 text-sm text-muted-foreground">
            Last verified {new Date(lastCheck.checked_at).toLocaleString()} · {lastCheck.ok ? "valid" : "FAILED"} · {num(lastCheck.checked)} records · head <code className="font-mono">{lastCheck.head_txid ? short(lastCheck.head_txid) : "—"}</code>
          </p>
        )}
        <div aria-live="polite">
          {verify.data && (verify.data.ok ? (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-buy-soft px-4 py-3 font-semibold text-buy"><ShieldCheck className="size-5" /> Ledger verified: {num(verify.data.checked)} records checked.</p>
          ) : (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-sell-soft px-4 py-3 font-semibold text-sell"><ShieldAlert className="size-5" /> Ledger broken at record #{verify.data.badIndex}: {verify.data.reason}.</p>
          ))}
          {local.data && (local.data.ok ? (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-buy-soft px-4 py-3 font-semibold text-buy"><ShieldCheck className="size-5" /> Checked in your browser: the latest {num(local.data.checked)} records hash and link correctly.</p>
          ) : (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-sell-soft px-4 py-3 font-semibold text-sell"><ShieldAlert className="size-5" /> Browser check failed at record #{local.data.badIndex}: {local.data.reason}.</p>
          ))}
          {verify.isError && <p className="mt-4 rounded-xl bg-sell-soft px-4 py-3 text-sell">Could not run the check. Try again.</p>}
        </div>

        <div className="mt-6">
          {rows.data ? <TxTable rows={rows.data} empty={search.q ? "No transactions match your search." : "No transactions yet."} />
            : rows.isError ? <p className="text-sell">Could not load the ledger.</p>
            : <div className="h-64 animate-pulse rounded-2xl bg-muted" />}
          {rows.data && rows.data.length >= 200 && <p className="mt-3 text-sm text-muted-foreground">Showing the latest 200 records. Search to find older ones.</p>}
        </div>
      </section>
    </>
  );
}
