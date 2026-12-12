import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHead, TEST_AMOUNT_NOTE } from "@/components/site/SiteLayout";
import { CopyButton, TxTable } from "@/components/site/TxTable";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { configQuery, currenciesQuery, ledgerQuery } from "@/lib/omi-queries";
import { useWallet } from "@/lib/use-wallet";
import { useTrade } from "@/lib/use-trade";
import { maxAmount, money, num, pct, shortId, unitPrice, usd } from "@/lib/omi";

export const Route = createFileRoute("/trade")({
  head: () => ({
    meta: [
      { title: "Buy & sell Omicoin (OMI)" },
      { name: "description", content: "Buy or sell OMI in US dollars and other supported currencies at the published price with a flat fee. Every order gets its own transaction ID." },
      { property: "og:title", content: "Buy & sell Omicoin" },
      { property: "og:description", content: "Every OMI order is recorded on the public ledger with its own transaction ID." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context: { queryClient } }) => Promise.all([queryClient.ensureQueryData(configQuery), queryClient.ensureQueryData(currenciesQuery)]),
  component: Trade,
});

function Trade() {
  const { data: cfg } = useSuspenseQuery(configQuery);
  const { data: currencies } = useSuspenseQuery(currenciesQuery);
  const { key, wallet, ready, user, error: walletError } = useWallet();
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [currency, setCurrency] = useState("USD");
  const [raw, setRaw] = useState("100");
  const amount = Number(raw);
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= cfg.max_amount;
  const trade = useTrade(side, amount, valid, user?.id, currency);
  const { quote: q, receipt, setReceipt, error } = trade;
  // An order whose result is unknown is retried in its own currency: show that currency while it is pending.
  useEffect(() => { if (trade.pendingCurrency && trade.pendingCurrency !== currency) setCurrency(trade.pendingCurrency); }, [trade.pendingCurrency, currency]);
  // Only active currencies can be chosen. If the chosen one is switched off, fall back to US dollars.
  const tradable = currencies.filter((c) => c.active);
  useEffect(() => { if (!trade.pendingCurrency && !tradable.some((c) => c.code === currency)) setCurrency("USD"); }, [tradable, currency, trade.pendingCurrency]);
  const history = useQuery({ ...ledgerQuery({ wallet: key?.address ?? "", limit: 5 }), enabled: !!key });

  const rate = currencies.find((c) => c.code === currency);
  const balance = wallet?.balances[currency] ?? 0;
  const max = wallet && rate ? maxAmount(side, wallet.coins, balance, unitPrice(cfg.price_cents, rate.units_per_usd), cfg.fee_bps, cfg.max_amount) : 0;
  const buy = side === "BUY";
  const codes = tradable.map((c) => c.code);
  const codeList = codes.length > 1 ? `${codes.slice(0, -1).join(", ")} or ${codes.at(-1)}` : codes.join("");

  return (
    <>
      <PageHead crumb="Trade" title="Buy & sell Omicoin">Current price <b className="text-foreground">{usd(cfg.price_cents)}</b> per OMI, with a flat {pct(cfg.fee_bps)} fee. Pay with {codeList}.</PageHead>
      <section className="mx-auto grid max-w-6xl gap-6 px-5 py-12 lg:grid-cols-[1.3fr_1fr]">
        <form className="min-w-0 rounded-2xl border bg-card p-6 shadow-soft sm:p-8" onSubmit={(e) => { e.preventDefault(); void trade.submit(); }}>
          <div role="tablist" aria-label="Order type" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
            {(["BUY", "SELL"] as const).map((s) => (
              <Button key={s} type="button" variant="ghost" role="tab" disabled={trade.locked} aria-selected={side === s} onClick={() => { setSide(s); trade.clearError(); }}
                className={`h-auto rounded-lg py-2.5 font-semibold transition ${side === s ? (s === "BUY" ? "bg-buy text-primary-foreground shadow-soft hover:bg-buy/90" : "bg-sell text-primary-foreground shadow-soft hover:bg-sell/90") : "text-muted-foreground hover:text-foreground"}`}>
                {s === "BUY" ? "Buy" : "Sell"}
              </Button>
            ))}
          </div>
          <div id="cur-label" className="mt-6 text-sm font-semibold">{buy ? "Pay with" : "Receive in"}</div>
          <div role="radiogroup" aria-labelledby="cur-label" className="mt-2 flex flex-wrap gap-2">
            {tradable.map((c) => (
              <Button key={c.code} type="button" variant="outline" role="radio" aria-checked={currency === c.code} aria-label={`${c.code} (${c.name})`} disabled={trade.locked}
                onClick={() => { setCurrency(c.code); trade.clearError(); }}
                className={`h-auto rounded-full px-4 py-1.5 text-sm font-semibold hover:bg-muted ${currency === c.code ? "border-primary text-primary" : ""}`}>{c.code}</Button>
            ))}
          </div>
          <label htmlFor="amt" className="mt-6 block text-sm font-semibold">Amount</label>
          <div className="mt-2 flex items-center rounded-xl border bg-background px-4 focus-within:ring-3 focus-within:ring-ring/30">
            <input id="amt" inputMode="numeric" disabled={trade.locked} value={raw} onChange={(e) => { setRaw(e.target.value.replace(/[^0-9]/g, "")); trade.clearError(); }}
              className="w-full bg-transparent py-4 text-3xl font-extrabold outline-hidden" />
            <span className="font-semibold text-muted-foreground">OMI</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {[100, 200, 500, 1000].map((v) => (
              <Button key={v} type="button" variant="outline" disabled={trade.locked} onClick={() => { setRaw(String(v)); trade.clearError(); }} className={`h-auto rounded-full px-4 py-1.5 text-sm font-semibold hover:bg-muted ${amount === v ? "border-primary text-primary" : ""}`}>{num(v)}</Button>
            ))}
            <Button type="button" variant="outline" disabled={trade.locked || !wallet || max < 1} onClick={() => { setRaw(String(max)); trade.clearError(); }} className="h-auto rounded-full px-4 py-1.5 text-sm font-semibold hover:bg-muted disabled:opacity-50">Max</Button>
          </div>
          <dl className="mt-6 space-y-2 rounded-xl bg-muted p-5 text-sm">
            <Row k="Subtotal" v={q ? money(q.subtotal_cents, q.currency) : "—"} />
            <Row k={q ? `Fee (${pct(q.fee_bps)})` : "Fee"} v={q ? `${buy ? "+" : "−"} ${money(q.fee_cents, q.currency)}` : "—"} />
            <div className="flex justify-between border-t pt-3 text-base font-bold"><dt>{buy ? "You pay" : "You receive"}</dt><dd>{q ? money(q.total_cents, q.currency) : "—"}</dd></div>
            {q && <Row k="Quote valid until" v={new Date(q.valid_until).toLocaleTimeString()} />}
          </dl>
          <div aria-live="polite" className="min-h-6">{error && <p className="mt-4 rounded-lg bg-sell-soft px-4 py-3 text-sm font-medium text-sell">{error}</p>}</div>
          {ready && !user ? (
            <Link to="/auth" search={{ redirect: "/trade" }} className="mt-4 block w-full rounded-xl bg-primary py-4 text-center text-lg font-bold text-primary-foreground hover:bg-primary/90">Sign in to trade</Link>
          ) : (
            <Button type="submit" disabled={!key || trade.pending || (!trade.uncertain && trade.quoteLoading)}
              className={`mt-4 h-auto w-full rounded-xl py-4 text-lg font-bold text-primary-foreground transition disabled:opacity-60 ${buy ? "bg-buy hover:bg-buy/90" : "bg-sell hover:bg-sell/90"}`}>
              {trade.pending ? "Confirming…" : trade.uncertain ? "Retry order" : trade.quoteLoading ? "Getting quote…" : `${buy ? "Buy" : "Sell"} ${valid ? num(amount) : ""} OMI`}
            </Button>
          )}
        </form>
        <div className="min-w-0 space-y-6">
          <div className="rounded-2xl border bg-card p-6 shadow-soft">
            <h2 className="font-bold">Your balances</h2>
            {wallet ? (
              <>
                <div className="mt-4 grid grid-cols-2 gap-4">
                  <div><div className="text-sm text-muted-foreground">OMI</div><div className="text-2xl font-extrabold">{num(wallet.coins)}</div></div>
                  <div className="min-w-0"><div className="text-sm text-muted-foreground">{currency} balance</div><div className="truncate text-2xl font-extrabold" title={money(balance, currency)}>{money(balance, currency)}</div></div>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{TEST_AMOUNT_NOTE}</p>
                <div className="mt-4 truncate font-mono text-xs text-muted-foreground" title={wallet.address}>{wallet.address}</div>
                <Link to="/wallet" className="mt-3 inline-block text-sm font-semibold text-primary">Open wallet →</Link>
              </>
            ) : ready && !user ? (
              <p className="mt-4 text-sm text-muted-foreground">Sign in to see your wallet and balances.</p>
            ) : walletError ? <p className="mt-4 text-sm text-sell">{walletError}</p> : <div className="mt-4 h-16 animate-pulse rounded-lg bg-muted" />}
          </div>
          <div>
            <h2 className="mb-3 font-bold">Recent activity</h2>
            {!user && ready ? <p className="text-sm text-muted-foreground">Sign in to see your orders.</p> : history.data ? <TxTable rows={history.data} showWallet={false} empty="No orders yet." /> : <div className="h-24 animate-pulse rounded-2xl bg-muted" />}
          </div>
        </div>
      </section>
      <Dialog open={!!receipt} onOpenChange={(o) => { if (!o) setReceipt(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{receipt?.type === "BUY" ? "Purchase" : "Sale"} confirmed</DialogTitle>
            <DialogDescription>Your order was recorded in the ledger.</DialogDescription>
          </DialogHeader>
          {receipt && (
            <div className="space-y-4">
              <dl className="space-y-2 rounded-xl bg-muted p-4 text-sm">
                <Row k="Amount" v={`${num(receipt.amount)} OMI`} />
                <Row k="Price" v={money(receipt.price_cents, receipt.currency)} />
                <Row k="Fee" v={money(receipt.fee_cents, receipt.currency)} />
                <div className="flex justify-between border-t pt-2 font-bold"><dt>{receipt.type === "BUY" ? "Total paid" : "Total received"}</dt><dd>{money(receipt.total_cents, receipt.currency)}</dd></div>
              </dl>
              <div>
                <div className="text-xs font-semibold text-muted-foreground">Short ID (easy to share)</div>
                <div className="mt-1 flex items-center gap-2"><code className="min-w-0 flex-1 break-all font-mono text-base font-bold">{shortId(receipt.txid)}</code><CopyButton text={shortId(receipt.txid)} label="Copy short ID" /></div>
                <div className="mt-3 text-xs font-semibold text-muted-foreground">Full transaction ID</div>
                <div className="mt-1 flex items-center gap-2"><code className="min-w-0 flex-1 break-all font-mono text-xs text-muted-foreground">{receipt.txid}</code><CopyButton text={receipt.txid} label="Copy full ID" /></div>
              </div>
              <Link to="/tx/$txid" params={{ txid: receipt.txid }} className="block rounded-xl bg-primary py-3 text-center font-semibold text-primary-foreground hover:bg-primary/90">View transaction {shortId(receipt.txid)}</Link>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold">{v}</dd></div>;
}
