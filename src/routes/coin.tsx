import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHead } from "@/components/site/SiteLayout";
import { PriceChart } from "@/components/site/PriceChart";
import { configQuery, statsQuery } from "@/lib/omi-queries";
import { num, pct, usd } from "@/lib/omi";

export const Route = createFileRoute("/coin")({
  head: () => ({
    meta: [
      { title: "Omicoin (OMI) — price, fees and supply" },
      { name: "description", content: "Current Omicoin price, fee schedule, supply and the full price history, with how price changes are governed." },
      { property: "og:title", content: "Omicoin (OMI) coin info" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: "/coin" }],
  }),
  loader: ({ context: { queryClient } }) => Promise.all([queryClient.ensureQueryData(configQuery), queryClient.ensureQueryData(statsQuery)]),
  component: Coin,
});

function Coin() {
  const { data: cfg } = useSuspenseQuery(configQuery);
  const { data: s } = useSuspenseQuery(statsQuery);
  const history = useQuery({
    queryKey: ["price_versions_public"],
    queryFn: async () => {
      const { data, error } = await supabase.from("price_versions").select("id,price_cents,fee_bps,effective_from").order("id", { ascending: false }).limit(50);
      if (error) throw error;
      return data;
    },
    refetchInterval: 10_000,
  });
  const facts: [string, string][] = [
    ["Name and symbol", `${cfg.name} (${cfg.symbol})`],
    ["Current price", usd(cfg.price_cents)],
    ["Trading fee", `${pct(cfg.fee_bps)} per order, rounded half up to the cent`],
    ["Maximum order", `${num(cfg.max_amount)} ${cfg.symbol}`],
    ["Max supply", `${num(s.maxSupply)} ${cfg.symbol}`],
    ["Circulating", `${num(s.circulating)} ${cfg.symbol}`],
    ["Treasury", `${num(s.treasury)} ${cfg.symbol}`],
    ["Trading status", cfg.trading_enabled ? "Open" : "Paused"],
  ];
  return (
    <>
      <PageHead crumb="Coin" title="Coin information">Price, fees and supply, straight from the live ledger settings.</PageHead>
      <section className="mx-auto max-w-6xl px-5 py-12">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([k, v]) => <div key={k} className="rounded-2xl border bg-card p-5 shadow-soft"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="mt-1 text-lg font-bold">{v}</dd></div>)}
        </dl>
        <h2 className="mt-12 text-2xl font-extrabold">How the price is governed</h2>
        <ul className="mt-3 list-disc space-y-1 pl-6">
          <li>The price and fee are set by an administrator, not by a market.</li>
          <li>Every change is a new, permanent price version. Nothing is edited in place.</li>
          <li>Transactions keep the price they were made at, so history never changes.</li>
          <li>A quote made at an old price is rejected, so nobody trades at a stale price by accident.</li>
          <li>Every change is recorded in an audit log with a reason.</li>
        </ul>
        <h2 className="mt-12 mb-3 text-2xl font-extrabold">Price history</h2>
        <PriceChart rows={history.data ?? []} />
        <div className="mt-4 overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left"><tr><th className="px-4 py-3">Version</th><th className="px-4 py-3">Price</th><th className="px-4 py-3">Fee</th><th className="px-4 py-3">Effective from</th></tr></thead>
            <tbody>{(history.data ?? []).map((p) => <tr key={p.id} className="border-t"><td className="px-4 py-3">{p.id}</td><td className="px-4 py-3">{usd(p.price_cents)}</td><td className="px-4 py-3">{pct(p.fee_bps)}</td><td className="px-4 py-3">{new Date(p.effective_from).toLocaleString()}</td></tr>)}</tbody>
          </table>
        </div>
        <Link to="/trade" className="mt-8 inline-block rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:bg-primary/90">Buy / Sell {cfg.symbol}</Link>
      </section>
    </>
  );
}
