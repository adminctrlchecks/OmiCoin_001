import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Link2 } from "lucide-react";
import { PageHead, DISCLAIMER } from "@/components/site/SiteLayout";
import { TypeBadge } from "@/components/site/TxTable";

export const Route = createFileRoute("/learn")({
  head: () => ({
    meta: [
      { title: "How Omicoin works — transaction IDs and the hash chain" },
      { name: "description", content: "From clicking Buy to a permanent, verifiable ledger entry: how Omicoin creates transaction IDs and chains records." },
      { property: "og:title", content: "How Omicoin works" },
      { property: "og:description", content: "SHA-256 transaction IDs and a tamper-evident chain of records, step by step." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Learn,
});

const STEPS = [
  ["Create a wallet", "Opening the site creates a wallet with a unique address starting with OMI. Demo wallets start with play-money cash and 0 coins."],
  ["Buy or sell", "Pick an amount such as 100, 500 or 1,000. Cost is amount × price plus a small fee; selling pays amount × price minus the fee."],
  ["An ID is generated", "The details of the transaction, plus the previous transaction's hash, are fed through SHA-256. The output is the transaction ID."],
  ["It is recorded", "The record is saved to the ledger together with your updated balances. Records can never be edited or deleted."],
  ["Anyone can verify", "The ledger can recompute every hash from the start and report whether anything was changed."],
];

const CHAIN = [
  { n: 1, t: "BUY", prev: "0000…0000", id: "0xb56f…3380a" },
  { n: 2, t: "BUY", prev: "b56f…3380a", id: "0x483b…c0d04" },
  { n: 3, t: "SELL", prev: "483b…c0d04", id: "0x19e8…44f4" },
];

function Learn() {
  return (
    <>
      <PageHead crumb="Learn" title="How Omicoin works">From clicking "Buy" to a permanent, verifiable ledger entry, step by step.</PageHead>
      <section className="mx-auto max-w-6xl px-5 py-16">
        <ol className="grid gap-5 md:grid-cols-5">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border bg-card p-6 shadow-soft">
              <div className="bg-gradient-brand mb-4 grid size-9 place-items-center rounded-full text-sm font-bold text-white">{i + 1}</div>
              <h3 className="font-bold">{t}</h3><p className="mt-2 text-sm text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>
      </section>
      <section id="ids" className="bg-muted py-16">
        <div className="mx-auto max-w-6xl px-5">
          <div className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Transaction IDs</div>
          <h2 className="mt-3 text-3xl font-extrabold">How the ID is created</h2>
          <p className="mt-3 max-w-2xl text-lg text-muted-foreground">The ID is not random: it is a fingerprint of the transaction. Change a single digit and the ID becomes completely different.</p>
          <div className="mt-8 rounded-2xl border bg-card p-6 shadow-soft">
            <h3 className="font-bold">What gets hashed</h3>
            <p className="mt-2 text-sm text-muted-foreground">Record number · type · wallet · amount · price · fee · total · balances after · timestamp · <b className="text-foreground">previous transaction hash</b></p>
            <pre className="mt-4 overflow-x-auto rounded-xl bg-navy p-5 font-mono text-sm text-navy-foreground">{`txid = "0x" + SHA-256( JSON.stringify([
  idx, type, wallet, amount, price_cents, fee_cents,
  total_cents, coins_after, cash_after_cents, timestamp, prev_hash
]) )`}</pre>
          </div>
          <h3 className="mt-12 mb-5 text-xl font-bold">How records chain together</h3>
          <div className="flex flex-col items-stretch gap-3 lg:flex-row lg:items-center">
            {CHAIN.map((b, i) => (
              <div key={b.n} className="contents">
                <div className="flex-1 rounded-2xl border bg-card p-5 shadow-soft">
                  <div className="mb-3 flex items-center justify-between"><b>Record #{b.n}</b><TypeBadge type={b.t} /></div>
                  <div className="text-xs text-muted-foreground">Previous hash</div><div className="font-mono text-sm">{b.prev}</div>
                  <div className="mt-2 text-xs text-muted-foreground">Transaction ID</div><div className="font-mono text-sm font-semibold text-primary">{b.id}</div>
                </div>
                {i < CHAIN.length - 1 && <Link2 className="mx-auto size-6 shrink-0 rotate-90 text-primary lg:rotate-0" aria-hidden="true" />}
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Altering record #1 changes its ID, which no longer matches the "previous hash" stored in record #2, so the break is detected.</p>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="rounded-2xl border border-primary/20 bg-accent p-6 text-accent-foreground">
          <b>Demo notice:</b> {DISCLAIMER} Omicoin runs on a single private ledger; a public cryptocurrency would also need a distributed network, consensus rules and signed transactions.
        </div>
        <Link to="/ledger" className="mt-8 inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 font-semibold text-primary-foreground hover:bg-primary/90">Explore the live ledger <ArrowRight className="size-4" /></Link>
      </section>
    </>
  );
}
