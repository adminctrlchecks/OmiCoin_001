import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarCheck, Coins, Eye, History, ShieldCheck, Tag, Zap } from "lucide-react";
import { CoinLogo } from "@/components/site/CoinLogo";
import { TxTable } from "@/components/site/TxTable";
import { configQuery, ledgerQuery, statsQuery } from "@/lib/omi-queries";
import { num, pct, usd } from "@/lib/omi";

const latest = ledgerQuery({ limit: 9 });

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Omicoin (OMI) — a secure digital coin for a transparent market" },
      { name: "description", content: "Buy, hold and sell Omicoin (OMI). Fixed supply, clear pricing and a public ledger where every transaction can be verified." },
      { property: "og:title", content: "Omicoin (OMI) — a secure digital coin" },
      { property: "og:description", content: "Every OMI transaction is recorded on a public, tamper-evident ledger that anyone can verify." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context: { queryClient } }) =>
    Promise.all([queryClient.ensureQueryData(configQuery), queryClient.ensureQueryData(statsQuery), queryClient.ensureQueryData(latest)]),
  component: Home,
});

const eyebrow = "text-xs font-bold uppercase tracking-[0.12em] text-primary";

function Home() {
  const { data: cfg } = useSuspenseQuery(configQuery);
  const { data: s } = useSuspenseQuery(statsQuery);
  const { data: rows } = useSuspenseQuery(latest);
  const txs = rows.filter((r) => r.type !== "GENESIS").slice(0, 8);

  const pillars = [
    [<Zap key="z" />, "Instant settlement", "Orders confirm in seconds and appear on the public ledger straight away."],
    [<Coins key="c" />, "Fixed supply", `${num(s.maxSupply)} OMI in total. Every coin in circulation is accounted for on the ledger.`],
    [<Tag key="t" />, "Clear pricing", `One published price and a flat ${pct(cfg.fee_bps)} fee. You see the full cost before you confirm.`],
    [<ShieldCheck key="s" />, "Tamper-evident", "Each record is chained to the one before it, so any change to past records is detected."],
  ] as const;

  const steps = [
    ["Create your account", "Sign up with your email. Your wallet and its OMI address are ready instantly."],
    ["Buy OMI", "Choose an amount, check the price and fee, and confirm your order."],
    ["Track every transaction", "Each order gets its own ID that you can look up and verify on the ledger."],
  ] as const;

  const openness = [
    [<Eye key="e" />, "Public ledger", "Every buy and sell can be viewed by anyone, without an account."],
    [<History key="h" />, "Recorded price history", "Each price or fee change is a new, permanent entry. Nothing is edited in place."],
    [<CalendarCheck key="d" />, "Daily integrity checks", "The full chain is re-verified every day and the result is published."],
  ] as const;

  return (
    <>
      <section className="bg-hero overflow-hidden text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 lg:grid-cols-[1.15fr_.85fr] lg:py-28">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm text-navy-foreground">
              <span className="size-2 rounded-full bg-teal" /> Live ledger · every transaction verifiable
            </div>
            <h1 className="text-4xl font-extrabold leading-[1.05] sm:text-5xl lg:text-6xl">A secure digital coin for a <span className="text-gradient">transparent</span> market</h1>
            <p className="mt-6 max-w-xl text-lg text-navy-foreground">Buy, hold and sell OMI in seconds. Every transaction is recorded on a public, tamper-evident ledger that anyone can verify.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/trade" className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 font-semibold shadow-lift transition hover:bg-primary/90">Get started <ArrowRight className="size-4" /></Link>
              <Link to="/ledger" className="rounded-xl border border-white/25 bg-white/10 px-6 py-3.5 font-semibold transition hover:bg-white/20">Explore the ledger</Link>
            </div>
          </div>
          <div className="mt-12 rounded-3xl border border-white/20 bg-white/10 p-7 shadow-2xl backdrop-blur-md lg:mt-0">
            <div className="-mt-20 mb-3 flex justify-center"><CoinLogo className="animate-float size-36 drop-shadow-2xl" /></div>
            <div className="text-center text-4xl font-extrabold">{usd(cfg.price_cents)}</div>
            <div className="mb-4 text-center text-sm text-navy-foreground">OMI price</div>
            {[["Trading fee", pct(cfg.fee_bps)], ["Total transactions", num(s.transactions)], ["Circulating supply", `${num(s.circulating)} OMI`], ["Treasury reserve", `${num(s.treasury)} of ${num(s.maxSupply)} OMI`]].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-t border-white/15 py-3 text-sm text-navy-foreground"><span>{k}</span><b className="text-right text-white">{v}</b></div>
            ))}
          </div>
        </div>
      </section>

      <div className="mx-auto -mt-10 max-w-6xl px-5">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border shadow-soft lg:grid-cols-4">
          {[["Max supply", num(s.maxSupply)], ["Circulating supply", num(s.circulating)], ["Transactions", num(s.transactions)], ["Wallets", num(s.wallets)]].map(([l, v]) => (
            <div key={l} className="bg-card p-6"><div className="text-sm text-muted-foreground">{l}</div><div className="mt-1 text-lg font-extrabold tabular-nums sm:text-2xl">{v}</div></div>
          ))}
        </div>
      </div>

      <section className="bg-muted py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className={eyebrow}>Why Omicoin</div>
          <h2 className="mt-3 mb-12 text-3xl font-extrabold sm:text-4xl">Built to be trusted</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {pillars.map(([i, t, d]) => (
              <div key={t} className="rounded-2xl border bg-card p-6 shadow-soft">
                <div className="mb-4 grid size-11 place-items-center rounded-xl bg-accent text-accent-foreground [&_svg]:size-5">{i}</div>
                <h3 className="font-bold">{t}</h3><p className="mt-2 text-sm text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-24">
        <div className={eyebrow}>Get started</div>
        <h2 className="mt-3 mb-12 text-3xl font-extrabold sm:text-4xl">Your first OMI in three steps</h2>
        <ol className="grid gap-6 md:grid-cols-3">
          {steps.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border bg-card p-6 shadow-soft">
              <div className="bg-gradient-brand mb-4 grid size-9 place-items-center rounded-full text-sm font-bold text-white">{i + 1}</div>
              <h3 className="font-bold">{t}</h3><p className="mt-2 text-sm text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>
        <Link to="/auth" className="mt-8 inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 font-semibold text-primary-foreground hover:bg-primary/90">Create your account <ArrowRight className="size-4" /></Link>
      </section>

      <section className="bg-muted py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className={eyebrow}>Transparency</div>
          <h2 className="mt-3 text-3xl font-extrabold sm:text-4xl">Open by default</h2>
          <p className="mt-3 mb-12 max-w-2xl text-lg text-muted-foreground">You don't have to take our word for it. Everything that matters is public and can be checked.</p>
          <div className="grid gap-6 md:grid-cols-3">
            {openness.map(([i, t, d]) => (
              <div key={t} className="rounded-2xl border bg-card p-6 shadow-soft">
                <div className="mb-4 grid size-11 place-items-center rounded-xl bg-accent text-accent-foreground [&_svg]:size-5">{i}</div>
                <h3 className="font-bold">{t}</h3><p className="mt-2 text-sm text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/coin" className="rounded-xl border bg-card px-5 py-3 font-semibold hover:bg-background">Coin information</Link>
            <Link to="/developers" className="rounded-xl border bg-card px-5 py-3 font-semibold hover:bg-background">For developers</Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-24">
        <div className={eyebrow}>Live from the ledger</div>
        <h2 className="mt-3 mb-8 text-3xl font-extrabold sm:text-4xl">Latest transactions</h2>
        <TxTable rows={txs} empty="No transactions yet. Be the first to buy." />
        <Link to="/ledger" className="mt-6 inline-flex items-center gap-2 rounded-xl border bg-card px-5 py-3 font-semibold hover:bg-muted">View full ledger <ArrowRight className="size-4" /></Link>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="bg-gradient-brand flex flex-col items-start justify-between gap-6 rounded-3xl p-10 text-white md:flex-row md:items-center">
          <h2 className="text-3xl font-extrabold">Omicoin: the coin of the universe</h2>
          <Link to="/trade" className="rounded-xl bg-white px-6 py-3.5 font-semibold text-foreground hover:bg-white/90">Buy your first OMI</Link>
        </div>
      </section>
    </>
  );
}
