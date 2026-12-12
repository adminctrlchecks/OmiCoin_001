import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { listPriceVersionsFn } from "@/server/data-fns";
import { PageHead } from "@/components/site/SiteLayout";
import { PriceChart } from "@/components/site/PriceChart";
import { configQuery, currenciesQuery, statsQuery } from "@/lib/omi-queries";
import { money, num, pct, unitPrice, usd } from "@/lib/omi";

export const Route = createFileRoute("/coin")({
  head: () => ({
    meta: [
      { title: "Omicoin (OMI) — price, fees and supply" },
      { name: "description", content: "Current Omicoin price, fee schedule, supply, exchange rates and the full price history." },
      { property: "og:title", content: "Omicoin (OMI) coin info" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: "/coin" }],
  }),
  loader: ({ context: { queryClient } }) => Promise.all([queryClient.ensureQueryData(configQuery), queryClient.ensureQueryData(statsQuery), queryClient.ensureQueryData(currenciesQuery)]),
  component: Coin,
});

function Coin() {
  const { data: cfg } = useSuspenseQuery(configQuery);
  const { data: s } = useSuspenseQuery(statsQuery);
  const { data: currencies } = useSuspenseQuery(currenciesQuery);
  const history = useQuery({
    queryKey: ["price_versions_public"],
    queryFn: () => listPriceVersionsFn({ data: { limit: 50 } }),
    refetchInterval: 10_000,
  });
  const facts: [string, string][] = [
    ["Name and symbol", `${cfg.name} (${cfg.symbol})`],
    ["Current price", usd(cfg.price_cents)],
    ["Trading fee", `${pct(cfg.fee_bps)} per order`],
    ["Maximum order", `${num(cfg.max_amount)} ${cfg.symbol}`],
    ["Max supply", `${num(s.maxSupply)} ${cfg.symbol}`],
    ["Circulating", `${num(s.circulating)} ${cfg.symbol}`],
    ["Treasury", `${num(s.treasury)} ${cfg.symbol}`],
    ["Trading status", cfg.trading_enabled ? "Open" : "Paused"],
    ["Pay with", currencies.filter((c) => c.active).map((c) => c.code).join(", ")],
  ];
  return (
    <>
      <PageHead crumb="Coin" title="Coin information">Price, fees, supply and the full price history, live from the ledger.</PageHead>
      <section className="mx-auto max-w-6xl px-5 py-12">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map(([k, v]) => <div key={k} className="rounded-2xl border bg-card p-5 shadow-soft"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="mt-1 text-lg font-bold">{v}</dd></div>)}
        </dl>
        <h2 className="mt-12 mb-3 text-2xl font-extrabold">Price history</h2>
        <PriceChart rows={history.data ?? []} />
        <div className="mt-4 overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left"><tr><th className="px-4 py-3">Price</th><th className="px-4 py-3">Fee</th><th className="px-4 py-3">Effective from</th></tr></thead>
            <tbody>{(history.data ?? []).map((p) => <tr key={p.id} className="border-t"><td className="px-4 py-3">{usd(p.price_cents)}</td><td className="px-4 py-3">{pct(p.fee_bps)}</td><td className="px-4 py-3">{new Date(p.effective_from).toLocaleString()}</td></tr>)}</tbody>
          </table>
        </div>
        <h2 className="mt-12 mb-3 text-2xl font-extrabold">Exchange rates</h2>
        <p className="text-sm text-muted-foreground">Set by Omicoin. Each order uses the rate shown when it was quoted.</p>
        <div className="mt-4 overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left"><tr><th className="px-4 py-3">Currency</th><th className="px-4 py-3">1 US dollar</th><th className="px-4 py-3">OMI price</th><th className="px-4 py-3">Updated</th></tr></thead>
            <tbody>{currencies.filter((c) => c.active).map((c) => (
              // Fixed locale and time zone: this table is rendered on the server too, so the text must match.
              <tr key={c.code} className="border-t"><td className="px-4 py-3">{c.name} ({c.code})</td><td className="px-4 py-3">{money(c.units_per_usd, c.code)}</td><td className="px-4 py-3">{money(unitPrice(cfg.price_cents, c.units_per_usd), c.code)}</td><td className="px-4 py-3">{new Date(c.effective_from).toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" })}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <Link to="/trade" className="mt-8 inline-block rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:bg-primary/90">Buy / Sell {cfg.symbol}</Link>
      </section>
    </>
  );
}
