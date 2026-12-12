import { createFileRoute, Link, notFound, redirect, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { PageHead } from "@/components/site/SiteLayout";
import { CopyButton, TypeBadge } from "@/components/site/TxTable";
import { txQuery } from "@/lib/omi-queries";
import { CURRENCY_INFO, money, num, shortId } from "@/lib/omi";

export const Route = createFileRoute("/tx/$txid")({
  loader: async ({ context: { queryClient }, params }) => {
    const d = await queryClient.ensureQueryData(txQuery(params.txid));
    if (!d) throw notFound();
    // A short sharing ID (or different letter case) resolves to the one full record; send the browser to its canonical address.
    if (params.txid !== d.tx.txid) throw redirect({ to: "/tx/$txid", params: { txid: d.tx.txid }, replace: true });
    return { txid: d.tx.txid, type: d.tx.type, amount: d.tx.amount };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.type} ${num(loaderData.amount)} OMI · Transaction ${loaderData.txid.slice(0, 12)}… · Omicoin` },
          { name: "description", content: `Omicoin transaction ${loaderData.txid}: type, wallet, amount, currency, price, fee, total and time.` },
          { property: "og:title", content: `Omicoin transaction ${loaderData.txid.slice(0, 12)}…` },
          { property: "og:description", content: "Type, amount, price, fee, total and time of this OMI transaction." },
          { property: "og:type", content: "article" },
          { name: "twitter:card", content: "summary_large_image" },
        ]
      : [{ title: "Transaction · Omicoin" }, { name: "robots", content: "noindex" }],
  }),
  component: TxPage,
  notFoundComponent: TxNotFound,
  errorComponent: TxError,
});

function TxNotFound() {
  const { txid } = Route.useParams();
  return (
    <div className="mx-auto max-w-xl px-5 py-24 text-center">
      <h1 className="text-3xl font-extrabold">Transaction not found</h1>
      <p className="mt-3 break-all font-mono text-sm text-muted-foreground">{txid}</p>
      <Link to="/ledger" className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground">Back to ledger</Link>
    </div>
  );
}

function TxError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-xl px-5 py-24 text-center">
      <h1 className="text-2xl font-bold">This transaction didn't load</h1>
      <button type="button" className="mt-6 rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground" onClick={() => { void router.invalidate(); reset(); }}>Try again</button>
    </div>
  );
}

function TxPage() {
  const { txid } = Route.useParams();
  const { data } = useSuspenseQuery(txQuery(txid));
  if (!data) return <TxNotFound />;
  const { tx, prevTxid, nextTxid } = data;

  // Only what describes the transaction itself: no internal record numbers, hashes or the wallet's balances.
  const fields: [string, React.ReactNode][] = [
    ["Status", <span key="s" className="inline-flex items-center gap-1.5 font-semibold text-buy"><CheckCircle2 className="size-4" /> Confirmed</span>],
    ["Type", <TypeBadge key="t" type={tx.type} />],
    ["Wallet", <span key="w" className="break-all font-mono">{tx.wallet}</span>],
    ["Amount", `${num(tx.amount)} OMI`],
    ["Currency", `${CURRENCY_INFO[tx.currency]?.name ?? tx.currency} (${tx.currency})`],
    ["Price", money(tx.price_cents, tx.currency)],
    ["Fee", money(tx.fee_cents, tx.currency)],
    ["Total", money(tx.total_cents, tx.currency)],
    // Fixed locale and time zone, so the server and the browser render the same text.
    ["Time", `${new Date(tx.timestamp).toLocaleString("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "medium" })} UTC`],
  ];

  return (
    <>
      <PageHead crumb="Transaction" title="Transaction details" />
      <section className="mx-auto max-w-6xl px-5 py-12">
        <div className="rounded-2xl border bg-card p-6 shadow-soft">
          <div className="text-xs font-semibold text-muted-foreground">Short ID (easy to share)</div>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex">
            <code className="min-w-0 break-all font-mono text-2xl font-extrabold text-primary sm:flex-1">{shortId(tx.txid)}</code>
            <CopyButton text={shortId(tx.txid)} label="Copy short ID" />
          </div>
          <div className="mt-5 text-xs font-semibold text-muted-foreground">Full transaction ID</div>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex">
            <code className="min-w-0 break-all font-mono text-sm text-muted-foreground sm:flex-1">{tx.txid}</code>
            <CopyButton text={tx.txid} label="Copy full ID" />
          </div>
          <dl className="mt-6 divide-y">
            {fields.map(([k, v]) => (
              <div key={k} className="grid gap-1 py-3 sm:grid-cols-[180px_minmax(0,1fr)]"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="min-w-0 text-sm">{v}</dd></div>
            ))}
          </dl>
          <div className="mt-6 flex flex-wrap justify-between gap-3">
            {prevTxid ? <Link to="/tx/$txid" params={{ txid: prevTxid }} className="rounded-xl border px-4 py-2 text-sm font-semibold hover:bg-muted">← Previous transaction</Link> : <span />}
            {nextTxid && <Link to="/tx/$txid" params={{ txid: nextTxid }} className="rounded-xl border px-4 py-2 text-sm font-semibold hover:bg-muted">Next transaction →</Link>}
          </div>
        </div>

      </section>
    </>
  );
}
