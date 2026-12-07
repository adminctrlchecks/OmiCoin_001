import { createFileRoute, Link, notFound, redirect, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowDown, CheckCircle2, XCircle } from "lucide-react";
import { PageHead } from "@/components/site/SiteLayout";
import { CopyButton, TypeBadge } from "@/components/site/TxTable";
import { txQuery } from "@/lib/omi-queries";
import { num, preimage, sha256Hex, shortId, usd } from "@/lib/omi";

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
          { name: "description", content: `Omicoin transaction ${loaderData.txid}: all fields and proof of how its ID was created.` },
          { property: "og:title", content: `Omicoin transaction ${loaderData.txid.slice(0, 12)}…` },
          { property: "og:description", content: "All fields and a recomputable SHA-256 proof." },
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
  const [check, setCheck] = useState<{ hash: string; ok: boolean } | null>(null);
  if (!data) return <TxNotFound />;
  const { tx, prevTxid, nextTxid } = data;
  const pre = preimage(tx);

  const fields: [string, React.ReactNode][] = [
    ["Status", <span key="s" className="inline-flex items-center gap-1.5 font-semibold text-buy"><CheckCircle2 className="size-4" /> Confirmed</span>],
    ["Record #", num(tx.idx)],
    ["Type", <TypeBadge key="t" type={tx.type} />],
    ["Wallet", <span key="w" className="break-all font-mono">{tx.wallet}</span>],
    ["Amount", `${num(tx.amount)} OMI`],
    ["Price", usd(tx.price_cents)],
    ["Fee", usd(tx.fee_cents)],
    ["Total", usd(tx.total_cents)],
    ["Coins after", `${num(tx.coins_after)} OMI`],
    ["Cash after", usd(tx.cash_after_cents)],
    ["Timestamp (UTC)", <span key="ts" className="font-mono">{tx.timestamp}</span>],
    ["Previous hash", <span key="p" className="break-all font-mono">{tx.prev_hash}</span>],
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

        <div className="mt-8 rounded-2xl border bg-card p-6 shadow-soft">
          <h2 className="text-xl font-extrabold">Proof</h2>
          <p className="mt-1 text-sm text-muted-foreground">This exact text was hashed with SHA-256 to produce the transaction ID.</p>
          <pre className="mt-4 overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-navy p-5 font-mono text-sm text-navy-foreground">{pre}</pre>
          <div className="my-3 flex items-center justify-center gap-2 text-sm font-semibold text-primary"><ArrowDown className="size-4" /> SHA-256</div>
          <div className="break-all rounded-xl bg-muted p-4 font-mono text-sm font-semibold">{tx.txid}</div>
          <button type="button" className="mt-5 rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground hover:bg-primary/90"
            onClick={async () => { const h = await sha256Hex(pre); setCheck({ hash: h, ok: `0x${h}` === tx.txid }); }}>Recompute in your browser</button>
          <div aria-live="polite">
            {check && (check.ok
              ? <p className="mt-4 flex items-center gap-2 rounded-xl bg-buy-soft px-4 py-3 font-semibold text-buy"><CheckCircle2 className="size-5" /> Match: your browser computed the same ID.</p>
              : <p className="mt-4 flex items-start gap-2 rounded-xl bg-sell-soft px-4 py-3 font-semibold text-sell"><XCircle className="size-5 shrink-0" /> Mismatch: computed 0x{check.hash}</p>)}
          </div>
        </div>
      </section>
    </>
  );
}
