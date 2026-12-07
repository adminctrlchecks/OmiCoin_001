import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, Briefcase, Code2, Hash, Link2, ShieldCheck, User, Zap } from "lucide-react";
import { CoinLogo } from "@/components/site/CoinLogo";
import { TxTable } from "@/components/site/TxTable";
import { configQuery, ledgerQuery, statsQuery } from "@/lib/omi-queries";
import { num, pct, usd } from "@/lib/omi";

const latest = ledgerQuery({ limit: 9 });

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Omicoin (OMI) — a new digital coin for a transparent market" },
      { name: "description", content: "Create a demo wallet, buy and sell OMI at a fixed price, and see every transaction in a public, verifiable ledger." },
      { property: "og:title", content: "Omicoin — a transparent demo digital coin" },
      { property: "og:description", content: "Every purchase and sale gets its own SHA-256 transaction ID in a public ledger." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context: { queryClient } }) =>
    Promise.all([queryClient.ensureQueryData(configQuery), queryClient.ensureQueryData(statsQuery), queryClient.ensureQueryData(latest)]),
  component: Home,
});

function Home() {
  const { data: cfg } = useSuspenseQuery(configQuery);
  const { data: s } = useSuspenseQuery(statsQuery);
  const { data: rows } = useSuspenseQuery(latest);
  const txs = rows.filter((r) => r.type !== "GENESIS").slice(0, 8);

  return (
    <>
      <section className="bg-hero overflow-hidden text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 lg:grid-cols-[1.15fr_.85fr] lg:py-28">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm text-navy-foreground">
              <span className="size-2 rounded-full bg-teal" /> Live ledger · every transaction verifiable
            </div>
            <h1 className="text-4xl font-extrabold leading-[1.05] sm:text-5xl lg:text-6xl">A new digital coin for a <span className="text-gradient">transparent</span> market</h1>
            <p className="mt-6 max-w-xl text-lg text-navy-foreground">Omicoin is a digital currency with a fixed value, a built-in wallet and a public ledger. Every purchase and sale gets its own unique transaction ID, so nothing happens in the dark.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/trade" className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 font-semibold shadow-lift transition hover:bg-primary/90">Get started with OMI <ArrowRight className="size-4" /></Link>
              <Link to="/wallet" className="rounded-xl border border-white/25 bg-white/10 px-6 py-3.5 font-semibold transition hover:bg-white/20">Open your wallet</Link>
            </div>
          </div>
          <div className="mt-12 rounded-3xl border border-white/20 bg-white/10 p-7 shadow-2xl backdrop-blur-md lg:mt-0">
            <div className="-mt-20 mb-3 flex justify-center"><CoinLogo className="animate-float size-36 drop-shadow-2xl" /></div>
            <div className="text-center text-4xl font-extrabold">{usd(cfg.price_cents)}</div>
            <div className="mb-4 text-center text-sm text-navy-foreground">Current price per OMI</div>
            {[["Network fee", pct(cfg.fee_bps)], ["Total transactions", num(s.transactions)], ["In circulation", `${num(s.circulating)} OMI`], ["Treasury", `${num(s.treasury)} of ${num(s.maxSupply)} OMI`]].map(([k, v]) => (
              <div key={k} className="flex justify-between border-t border-white/15 py-3 text-sm text-navy-foreground"><span>{k}</span><b className="text-white">{v}</b></div>
            ))}
          </div>
        </div>
      </section>

      <div className="mx-auto -mt-10 max-w-6xl px-5">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border shadow-soft lg:grid-cols-4">
          {[["Price", usd(cfg.price_cents)], ["Transactions", num(s.transactions)], ["Coins in circulation", num(s.circulating)], ["Active wallets", num(s.wallets)]].map(([l, v]) => (
            <div key={l} className="bg-card p-6"><div className="text-sm text-muted-foreground">{l}</div><div className="mt-1 text-2xl font-extrabold">{v}</div></div>
          ))}
        </div>
      </div>

      <section className="mx-auto max-w-6xl px-5 py-24">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          <div className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Get a quick overview</div>
          <h2 className="mt-3 text-3xl font-extrabold sm:text-4xl">Built for everyone</h2>
          <p className="mt-4 text-lg text-muted-foreground">Whether you are buying your first coins, running a business or building on the ledger, Omicoin keeps the same clear, auditable record.</p>
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          <Audience icon={<User />} title="Individuals" to="/wallet" cta="Open wallet">Create a wallet in one click, buy or sell any amount and keep track of your balance and history.</Audience>
          <Audience icon={<Briefcase />} title="Businesses" to="/ledger" cta="Audit the ledger">Every payment has a unique, permanent transaction ID that can be searched, audited and reconciled.</Audience>
          <Audience icon={<Code2 />} title="Developers" to="/learn" cta="See how IDs work">Every ID is reproducible: the exact hashed text is published, so anyone can recompute it.</Audience>
        </div>
      </section>

      <section className="bg-muted py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Why Omicoin</div>
          <h2 className="mt-3 mb-12 text-3xl font-extrabold sm:text-4xl">Simple, fast and fully traceable</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {([[<Zap key="z" />, "Instant settlement", "Buys and sells are confirmed and written to the ledger immediately."],
              [<Hash key="h" />, "Unique IDs", "Each transaction ID is a SHA-256 fingerprint of that transaction's details."],
              [<Link2 key="l" />, "Chained records", "Each record includes the hash of the one before it, forming an unbroken chain."],
              [<ShieldCheck key="s" />, "Tamper-evident", "Change any old record and the verifier shows exactly where the chain breaks."]] as const).map(([i, t, d]) => (
              <div key={t} className="rounded-2xl border bg-card p-6 shadow-soft">
                <div className="mb-4 grid size-11 place-items-center rounded-xl bg-accent text-accent-foreground [&_svg]:size-5">{i}</div>
                <h3 className="font-bold">{t}</h3><p className="mt-2 text-sm text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-24">
        <div className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Live from the ledger</div>
        <h2 className="mt-3 mb-8 text-3xl font-extrabold sm:text-4xl">Latest transactions</h2>
        <TxTable rows={txs} empty="No transactions yet. Be the first to buy." />
        <Link to="/ledger" className="mt-6 inline-flex items-center gap-2 rounded-xl border bg-card px-5 py-3 font-semibold hover:bg-muted">View full ledger <ArrowRight className="size-4" /></Link>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="bg-gradient-brand flex flex-col items-start justify-between gap-6 rounded-3xl p-10 text-white md:flex-row md:items-center">
          <div><h2 className="text-3xl font-extrabold">Omicoin: the coin of the universe</h2><p className="mt-2 text-white/85">Create a free account, get $10,000 in play money and make your first trade in minutes.</p></div>
          <Link to="/trade" className="rounded-xl bg-white px-6 py-3.5 font-semibold text-foreground hover:bg-white/90">Buy your first OMI</Link>
        </div>
      </section>
    </>
  );
}

function Audience({ icon, title, to, cta, children }: { icon: React.ReactNode; title: string; to: "/wallet" | "/ledger" | "/learn"; cta: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-7 shadow-soft transition hover:-translate-y-1 hover:shadow-lift">
      <div className="mb-5 grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground [&_svg]:size-5">{icon}</div>
      <h3 className="text-xl font-bold">{title}</h3>
      <p className="mt-2 text-muted-foreground">{children}</p>
      <Link to={to} className="mt-5 inline-flex items-center gap-1.5 font-semibold text-primary">{cta} <ArrowRight className="size-4" /></Link>
    </div>
  );
}
