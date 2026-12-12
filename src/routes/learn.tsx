import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { PageHead } from "@/components/site/SiteLayout";

export const Route = createFileRoute("/learn")({
  head: () => ({
    meta: [
      { title: "How Omicoin works — from your first order to the public ledger" },
      { name: "description", content: "Open a wallet, place an order and find every transaction on the public Omicoin ledger, step by step." },
      { property: "og:title", content: "How Omicoin works" },
      { property: "og:description", content: "From your first order to a permanent record on the public ledger, step by step." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Learn,
});

const STEPS = [
  ["Open your wallet", "Create an account and your wallet is ready instantly, with its own address starting with OMI."],
  ["Place an order", "Choose how much OMI to buy or sell, and pay or be paid in US dollars or another supported currency. You see the full cost before you confirm."],
  ["Get a transaction ID", "Your order is confirmed straight away and gets its own unique transaction ID."],
  ["Recorded permanently", "The transaction is added to the public ledger and stays exactly as it is. It can never be edited or deleted."],
  ["Look it up anytime", "Find any transaction on the ledger by its ID or by wallet address."],
];

function Learn() {
  return (
    <>
      <PageHead crumb="Learn" title="How Omicoin works">From your first order to a permanent record on the public ledger, step by step.</PageHead>
      <section className="mx-auto max-w-6xl px-5 py-16">
        <ol className="grid gap-5 md:grid-cols-5">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border bg-card p-6 shadow-soft">
              <div className="bg-gradient-brand mb-4 grid size-9 place-items-center rounded-full text-sm font-bold text-white">{i + 1}</div>
              <h3 className="font-bold">{t}</h3><p className="mt-2 text-sm text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>
        <Link to="/ledger" className="mt-10 inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 font-semibold text-primary-foreground hover:bg-primary/90">Explore the live ledger <ArrowRight className="size-4" /></Link>
      </section>
    </>
  );
}
