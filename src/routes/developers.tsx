import { createFileRoute } from "@tanstack/react-router";
import { PageHead } from "@/components/site/SiteLayout";
import { CopyButton } from "@/components/site/TxTable";

export const Route = createFileRoute("/developers")({
  head: () => ({
    meta: [
      { title: "Omicoin for developers — read the ledger and recompute IDs" },
      { name: "description", content: "How to read the public Omicoin ledger and recompute any transaction ID yourself, with test vectors." },
      { property: "og:title", content: "Omicoin for developers" }, { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: "/developers" }],
  }),
  component: Developers,
});

const SPEC = `preimage = JSON.stringify([idx, type, wallet, amount, price_cents, fee_cents,
                           total_cents, coins_after, cash_after_cents, timestamp, prev_hash])
txid     = "0x" + lowercase_hex( SHA-256( UTF-8(preimage) ) )
prev_hash = previous record's txid without the "0x" prefix (genesis: 64 zeros)`;

const CODE = `// Browser or Node 20+
async function txid(r) {
  const pre = JSON.stringify([r.idx, r.type, r.wallet, r.amount, r.price_cents, r.fee_cents,
    r.total_cents, r.coins_after, r.cash_after_cents, r.timestamp, r.prev_hash]);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pre));
  return "0x" + [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}`;

const V1 = `[0,"GENESIS","OMI-GENESIS",0,100,0,0,0,0,"2026-01-01T00:00:00.000Z","0000000000000000000000000000000000000000000000000000000000000000"]
→ 0xba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14`;
const V2 = `[1,"BUY","OMIaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",1000,100,500,100500,1000,899500,"2026-01-01T00:00:01.000Z","ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14"]
→ 0x5908c4cc65a42482675da03decf40e7edd4aa4a80f7a29487905a170f901b9b9`;

function Block({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-6">
      <div className="mb-2 flex items-center justify-between"><h3 className="font-bold">{title}</h3><CopyButton text={text} label="Copy" /></div>
      <pre className="overflow-x-auto rounded-xl bg-navy p-4 font-mono text-xs text-navy-foreground sm:text-sm">{text}</pre>
    </div>
  );
}

function Developers() {
  return (
    <>
      <PageHead crumb="Developers" title="Read and verify the ledger">The ledger is public and read-only. You never have to trust our server to check it.</PageHead>
      <section className="mx-auto max-w-4xl px-5 py-12">
        <h2 className="text-2xl font-extrabold">What is public</h2>
        <p className="mt-2">Every ledger record, the price history, supply figures and the integrity check history can be read without signing in. Wallets are identified by address only. Writing is possible only through the trade functions, which sign-in protects.</p>
        <Block title="Transaction ID specification" text={SPEC} />
        <Block title="Recompute a transaction ID" text={CODE} />
        <h2 className="mt-10 text-2xl font-extrabold">Verify the chain</h2>
        <p className="mt-2">Walk records in order of <code>idx</code>. Each record&rsquo;s <code>prev_hash</code> must equal the previous <code>txid</code> without <code>0x</code>, and its recomputed hash must equal its stored <code>txid</code>. Any edited field breaks that record and every record after it.</p>
        <h2 className="mt-10 text-2xl font-extrabold">Test vectors</h2>
        <p className="mt-2">Use these to check your implementation byte for byte.</p>
        <Block title="Genesis record" text={V1} />
        <Block title="First buy" text={V2} />
        <h2 className="mt-10 text-2xl font-extrabold">Limits</h2>
        <p className="mt-2">This chain is run by a single operator. It proves records were not changed quietly. It does not stop the operator from rebuilding the entire chain, as a public blockchain would.</p>
      </section>
    </>
  );
}
