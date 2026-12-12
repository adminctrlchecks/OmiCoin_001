import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminRpcFn, listAuditFn, listFxRatesFn, listPriceVersionsFn, type AdminFn, type FxRateRow } from "@/server/data-fns";
import { configQuery, currenciesQuery, integrityQuery, statsQuery } from "@/lib/omi-queries";
import { PriceChart } from "@/components/site/PriceChart";
import { CoinAmount } from "@/components/site/CoinAmount";
import { decimal, decimalsOf, money, num, parseScaled, pct, short, usd } from "@/lib/omi";

const input = "w-full min-w-0 rounded-lg border bg-background px-3 py-2";
const btn = "rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const dangerBtn = "rounded-full bg-sell px-5 py-2 text-sm font-semibold text-white disabled:opacity-50";
const CHANGE_CONFIRM_PCT = 20; // price moves above this need a typed confirmation

function Card({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <section className="mb-8 rounded-2xl border bg-card p-6">
      <h2 className="text-xl font-bold">{title}</h2>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Status({ ok, text }: { ok: boolean; text: string }) {
  return <span role="status" className={`text-sm ${ok ? "text-buy" : "text-sell"}`}>{text}</span>;
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return <div className="rounded-xl bg-muted p-4"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-xl font-bold">{value}</div></div>;
}

function useAdminCall<T extends unknown[]>(run: (...a: T) => Promise<unknown>, invalidate: string[], success: string, after?: () => void) {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const m = useMutation({
    mutationFn: async (a: T) => { await run(...a); },
    onSuccess: () => { setMsg({ ok: true, text: success }); for (const k of invalidate) void qc.invalidateQueries({ queryKey: [k] }); after?.(); },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });
  return { go: (...a: T) => { setMsg(null); m.mutate(a); }, pending: m.isPending, msg, clear: () => setMsg(null) };
}

async function rpc(fn: AdminFn, args: Record<string, unknown>) {
  return adminRpcFn({ data: { fn, args } });
}

export interface PriceRow { id: number; price_cents: number; fee_bps: number; effective_from: string; reason: string | null }

/* ---------------------------------------------------------------- Overview */
export function OverviewPanel() {
  const cfg = useQuery(configQuery);
  const stats = useQuery(statsQuery);
  const admin = useQuery({
    queryKey: ["admin_stats"],
    queryFn: async () => (await rpc("admin_stats", {})) as unknown as { tx_24h: number; omi_volume_24h: number; cash_volume_24h_cents: number; fees_24h_cents: number; active_wallets_24h: number; wallets: number; frozen_wallets: number },
    refetchInterval: 5000,
  });
  const integrity = useQuery(integrityQuery);
  const last = integrity.data?.[0];
  const a = admin.data;
  return (
    <Card title="Overview" hint="Live figures, refreshed every few seconds.">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Price" value={cfg.data ? usd(cfg.data.price_cents) : "…"} />
        <Stat label="Fee" value={cfg.data ? pct(cfg.data.fee_bps) : "…"} />
        <Stat label="Trading" value={cfg.data ? (cfg.data.trading_enabled ? "Open" : "Paused") : "…"} />
        <Stat label="Wallets" value={a ? `${num(a.wallets)} (${a.frozen_wallets} frozen)` : "…"} />
        <Stat label="Transactions (24 h)" value={a ? num(a.tx_24h) : "…"} />
        <Stat label="Volume (24 h)" value={a ? `${num(a.omi_volume_24h)} OMI · ${usd(a.cash_volume_24h_cents)}` : "…"} />
        <Stat label="Fees (24 h)" value={a ? usd(a.fees_24h_cents) : "…"} />
        <Stat label="Active wallets (24 h)" value={a ? num(a.active_wallets_24h) : "…"} />
        <Stat label="Max supply" value={stats.data ? num(stats.data.maxSupply) : "…"} />
        <Stat label="Circulating" value={stats.data ? num(stats.data.circulating) : "…"} />
        <Stat label="Treasury" value={stats.data ? num(stats.data.treasury) : "…"} />
        <Stat label="Last integrity check" value={last ? <span className={last.ok ? "text-buy" : "text-sell"}>{last.ok ? "Valid" : "FAILED"} · {new Date(last.checked_at).toLocaleString()}</span> : "Never run"} />
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------- Price */
export function PricePanel() {
  const prices = useQuery({
    queryKey: ["price_versions"],
    queryFn: async () => (await listPriceVersionsFn({ data: { limit: 50 } })) as unknown as PriceRow[],
  });
  const current = prices.data?.[0];
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState("");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const cents = price === "" ? current?.price_cents ?? null : parseScaled(price, 2);
  const bps = fee === "" ? current?.fee_bps ?? null : parseScaled(fee, 2);
  // Percentage change in integer basis points of the price (no floats stored or sent).
  const moveBp = current && cents !== null ? Math.round(((cents - current.price_cents) * 10000) / current.price_cents) : 0;
  const needsConfirm = Math.abs(moveBp) > CHANGE_CONFIRM_PCT * 100;
  const problem =
    cents === null || cents < 1 ? "Price must be at least $0.01, with at most 2 decimals."
    : cents > 100_000_000 ? "Price is above the $1,000,000.00 limit."
    : bps === null || bps > 1000 ? "Fee must be between 0% and 10%, with at most 2 decimals."
    : reason.trim().length < 3 ? "Give a reason (at least 3 characters) for the audit log."
    : current && cents === current.price_cents && bps === current.fee_bps ? "Nothing changed."
    : needsConfirm && typed !== "CONFIRM" ? `This moves the price by ${(moveBp / 100).toFixed(1)}%. Type CONFIRM to proceed.`
    : null;
  const call = useAdminCall(
    () => rpc("set_price", { p_price_cents: cents!, p_fee_bps: bps!, p_reason: reason.trim() }),
    ["price_versions", "config", "stats", "admin_stats"],
    "New price published. Existing ledger records keep the price they were made at.",
    () => { setPrice(""); setFee(""); setReason(""); setTyped(""); },
  );
  return (
    <>
      <Card title="Set price and fee" hint="Each change creates a new immutable price version. It never rewrites earlier transactions, and open quotes are rejected with PRICE_CHANGED.">
        <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); if (!problem) call.go(); }}>
          <label className="grid gap-1 text-sm font-medium">Price (USD per OMI)
            <input className={input} inputMode="decimal" placeholder={current ? (current.price_cents / 100).toFixed(2) : ""} value={price} onChange={(e) => setPrice(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-medium">Fee (%)
            <input className={input} inputMode="decimal" placeholder={current ? (current.fee_bps / 100).toFixed(2) : ""} value={fee} onChange={(e) => setFee(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-medium">Reason
            <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          {current && cents !== null && bps !== null && (cents !== current.price_cents || bps !== current.fee_bps) && (
            <div className="rounded-xl bg-muted p-4 text-sm sm:col-span-3" aria-live="polite">
              <div className="font-semibold">Before → after</div>
              <div>Price: {usd(current.price_cents)} → <b>{usd(cents)}</b> ({moveBp >= 0 ? "+" : ""}{(moveBp / 100).toFixed(1)}%)</div>
              <div>Fee: {pct(current.fee_bps)} → <b>{pct(bps)}</b></div>
            </div>
          )}
          {needsConfirm && (
            <label className="grid gap-1 text-sm font-medium sm:col-span-3">Large change: type CONFIRM
              <input className={input} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>
          )}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
            <button type="submit" disabled={!!problem || call.pending} className={btn}>{call.pending ? "Publishing…" : "Publish new price"}</button>
            {problem && (price || fee || reason) && <span className="text-sm text-muted-foreground">{problem}</span>}
            {call.msg && <Status {...call.msg} />}
          </div>
        </form>
      </Card>
      <Card title="Price history">
        <PriceChart rows={prices.data ?? []} />
        <div className="mt-4 overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left"><tr><th className="px-4 py-3">#</th><th className="px-4 py-3">Price</th><th className="px-4 py-3">Fee</th><th className="px-4 py-3">From</th><th className="px-4 py-3">Reason</th></tr></thead>
            <tbody>{(prices.data ?? []).map((p) => (
              <tr key={p.id} className="border-t"><td className="px-4 py-3">{p.id}</td><td className="px-4 py-3">{usd(p.price_cents)}</td><td className="px-4 py-3">{pct(p.fee_bps)}</td><td className="px-4 py-3">{new Date(p.effective_from).toLocaleString()}</td><td className="px-4 py-3">{p.reason}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------------ Supply */
export function SupplyPanel() {
  const stats = useQuery(statsQuery);
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<"issue" | "burn">("issue");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const n = /^[1-9]\d{0,9}$/.test(amount.replace(/,/g, "")) ? Number(amount.replace(/,/g, "")) : null;
  const problem =
    n === null ? "Enter a whole number of OMI (1 to 1,000,000,000)."
    : n > 1_000_000_000 ? "The limit is 1,000,000,000 OMI per action."
    : mode === "burn" && stats.data && n > stats.data.treasury ? "You can only burn coins the treasury holds."
    : reason.trim().length < 3 ? "Give a reason (at least 3 characters)."
    : typed !== "CONFIRM" ? "Type CONFIRM to proceed."
    : null;
  const call = useAdminCall(
    () => rpc("adjust_supply", { p_delta: mode === "issue" ? n! : -n!, p_reason: reason.trim() }),
    ["stats", "config", "admin_stats", "audit_log"],
    mode === "issue" ? "Supply issued to the treasury." : "Coins burned from the treasury.",
    () => { setAmount(""); setReason(""); setTyped(""); },
  );
  return (
    <Card title="Supply and treasury" hint="Issuing adds coins to the treasury and to max supply. Burning removes treasury coins. Circulating supply never changes. Both are audit-logged.">
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Max supply" value={stats.data ? num(stats.data.maxSupply) : "…"} />
        <Stat label="Circulating" value={stats.data ? num(stats.data.circulating) : "…"} />
        <Stat label="Treasury" value={stats.data ? num(stats.data.treasury) : "…"} />
      </div>
      <form className="grid gap-4 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); if (!problem) call.go(); }}>
        <label className="grid gap-1 text-sm font-medium">Action
          <select className={input} value={mode} onChange={(e) => setMode(e.target.value as "issue" | "burn")}><option value="issue">Issue</option><option value="burn">Burn</option></select></label>
        <label className="grid gap-1 text-sm font-medium">Amount (OMI)
          <input className={input} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium sm:col-span-2">Reason
          <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">Type CONFIRM
          <input className={input} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
          <button type="submit" disabled={!!problem || call.pending} className={mode === "burn" ? dangerBtn : btn}>{call.pending ? "Working…" : mode === "issue" ? "Issue supply" : "Burn supply"}</button>
          {problem && (amount || reason || typed) && <span className="text-sm text-muted-foreground">{problem}</span>}
          {call.msg && <Status {...call.msg} />}
        </div>
      </form>
    </Card>
  );
}

/* ----------------------------------------------------------------- Trading */
export function TradingPanel() {
  const cfg = useQuery(configQuery);
  const [reason, setReason] = useState("");
  const open = cfg.data?.trading_enabled ?? true;
  const bad = reason.trim().length < 3;
  const call = useAdminCall(
    () => rpc("set_trading", { p_enabled: !open, p_reason: reason.trim() }),
    ["config", "admin_stats", "audit_log"],
    open ? "Trading paused. A banner is now shown on every page." : "Trading resumed.",
    () => setReason(""),
  );
  return (
    <Card title="Trading controls" hint="Pausing blocks every buy and sell immediately and shows a public banner with your reason.">
      <p className="mb-4 text-lg">Trading is currently <b className={open ? "text-buy" : "text-sell"}>{open ? "open" : "paused"}</b>.</p>
      <form className="grid max-w-xl gap-4" onSubmit={(e) => { e.preventDefault(); if (!bad) call.go(); }}>
        <label className="grid gap-1 text-sm font-medium">Reason (shown publicly while paused)
          <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={bad || call.pending} className={open ? dangerBtn : btn}>{open ? "Pause trading" : "Resume trading"}</button>
          {call.msg && <Status {...call.msg} />}
        </div>
      </form>
    </Card>
  );
}

/* ----------------------------------------------------------------- Wallets */
interface AdminWallet { address: string; email: string | null; coins: number; cash_cents: number; created_at: string; frozen: boolean; frozen_reason: string | null }

export function WalletsPanel() {
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const list = useQuery({
    queryKey: ["admin_wallets", search],
    queryFn: async () => ((await rpc("admin_wallets", { p_search: search, p_limit: 50 })) ?? []) as unknown as AdminWallet[],
  });
  const call = useAdminCall(
    (address: string, frozen: boolean) => rpc("set_wallet_frozen", { p_address: address, p_frozen: frozen, p_reason: reason.trim() }),
    ["admin_wallets", "admin_stats", "audit_log"],
    "Wallet updated.",
  );
  const bad = reason.trim().length < 3;
  return (
    <Card title="Wallets and users" hint="Balances change only through trades, so there is no balance editor. Freezing stops a wallet from trading. Enter a reason first.">
      <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">Search by email or address
          <input className={input} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">Reason for freeze / unfreeze
          <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      </div>
      {call.msg && <div className="mb-3"><Status {...call.msg} /></div>}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left"><tr><th className="px-4 py-3">Email</th><th className="px-4 py-3">Address</th><th className="px-4 py-3">Coins</th><th className="px-4 py-3">Cash</th><th className="px-4 py-3">Status</th><th className="px-4 py-3"><span className="sr-only">Action</span></th></tr></thead>
          <tbody>
            {(list.data ?? []).map((w) => (
              <tr key={w.address} className="border-t">
                <td className="px-4 py-3">{w.email ?? "—"}</td>
                <td className="px-4 py-3 font-mono text-xs" title={w.address}>{short(w.address, 12, 6)}</td>
                <td className="px-4 py-3"><CoinAmount value={w.coins} /></td>
                <td className="px-4 py-3">{usd(w.cash_cents)}</td>
                <td className="px-4 py-3">{w.frozen ? <span className="text-sell" title={w.frozen_reason ?? ""}>Frozen</span> : "Active"}</td>
                <td className="px-4 py-3 text-right">
                  <button type="button" disabled={bad || call.pending} onClick={() => call.go(w.address, !w.frozen)} className="rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-50">{w.frozen ? "Unfreeze" : "Freeze"}</button>
                </td>
              </tr>
            ))}
            {list.data?.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">No wallets match.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- Audit log */
interface AuditRow { id: number; actor: string | null; action: string; before: unknown; after: { reason?: string } | null; created_at: string }

export function AuditPanel() {
  const [filter, setFilter] = useState("");
  const rows = useQuery({
    queryKey: ["audit_log"],
    queryFn: async () => (await listAuditFn({ data: { limit: 200 } })) as unknown as AuditRow[],
    refetchInterval: 5000,
  });
  const actions = [...new Set((rows.data ?? []).map((r) => r.action))].sort();
  const shown = (rows.data ?? []).filter((r) => !filter || r.action === filter);
  return (
    <Card title="Audit log" hint="Every admin action, read-only and append-only. The database blocks edits and deletes.">
      <label className="mb-4 grid max-w-xs gap-1 text-sm font-medium">Filter by action
        <select className={input} value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All actions</option>{actions.map((a) => <option key={a}>{a}</option>)}</select></label>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left"><tr><th className="px-4 py-3">Time</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">Reason</th><th className="px-4 py-3">Before → after</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="whitespace-nowrap px-4 py-3">{new Date(r.created_at).toLocaleString()}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.action}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.actor ? short(r.actor, 8, 4) : "system"}</td>
                <td className="px-4 py-3">{r.after?.reason ?? (r.action === "price.set" ? (r.after as { reason?: string } | null)?.reason ?? "" : "")}</td>
                <td className="px-4 py-3"><code className="break-all text-xs">{JSON.stringify(r.before)} → {JSON.stringify(r.after)}</code></td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No entries yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- Exchange rates */
export function RatesPanel() {
  const rates = useQuery({
    queryKey: ["fx_rates"],
    queryFn: async () => (await listFxRatesFn({ data: { limit: 100 } })) as FxRateRow[],
  });
  const currencies = useQuery(currenciesQuery);
  const editable = (currencies.data ?? []).filter((c) => c.code !== "USD");
  const [code, setCode] = useState("");
  const sel = editable.find((c) => c.code === code) ?? editable[0];
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const decimals = sel ? decimalsOf(sel.code) : 2;
  const units = value === "" ? null : parseScaled(value, decimals);
  // Percentage change in integer basis points of the rate (no floats stored or sent).
  const moveBp = sel && units !== null ? Math.round(((units - sel.units_per_usd) * 10000) / sel.units_per_usd) : 0;
  const needsConfirm = Math.abs(moveBp) > CHANGE_CONFIRM_PCT * 100;
  const problem =
    !sel ? "Loading currencies…"
    : units === null || units < 1 ? `Enter how much ${sel.code} one US dollar buys, with at most ${decimals} decimals.`
    : units > 100_000_000 ? "That rate is above the limit."
    : units === sel.units_per_usd ? "Nothing changed."
    : reason.trim().length < 3 ? "Give a reason (at least 3 characters) for the audit log."
    : needsConfirm && typed !== "CONFIRM" ? `This moves the ${sel.code} rate by ${(moveBp / 100).toFixed(1)}%. Type CONFIRM to proceed.`
    : null;
  const call = useAdminCall(
    () => rpc("set_fx_rate", { p_currency: sel!.code, p_units_per_usd: units!, p_reason: reason.trim() }),
    ["fx_rates", "currencies", "admin_stats", "audit_log"],
    "New rate published. Open quotes at the old rate must be confirmed again.",
    () => { setValue(""); setReason(""); setTyped(""); },
  );
  return (
    <>
      <Card title="Set an exchange rate" hint="A rate is how much of a currency one US dollar buys. Each change is a new, permanent rate version and never rewrites earlier transactions. Open quotes at the old rate are rejected with PRICE_CHANGED. The US dollar is fixed.">
        <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); if (!problem) call.go(); }}>
          <label className="grid gap-1 text-sm font-medium">Currency
            <select className={input} value={sel?.code ?? ""} onChange={(e) => { setCode(e.target.value); setValue(""); setTyped(""); }}>
              {editable.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
            </select></label>
          <label className="grid gap-1 text-sm font-medium">{sel ? `${sel.code} per 1 USD` : "Rate"}
            <input className={input} inputMode="decimal" placeholder={sel ? decimal(sel.units_per_usd, decimals) : ""} value={value} onChange={(e) => setValue(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-medium">Reason
            <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          {sel && units !== null && units >= 1 && units !== sel.units_per_usd && (
            <div className="rounded-xl bg-muted p-4 text-sm sm:col-span-3" aria-live="polite">
              <div className="font-semibold">Before → after</div>
              <div>1 USD = {money(sel.units_per_usd, sel.code)} → <b>{money(units, sel.code)}</b> ({moveBp >= 0 ? "+" : ""}{(moveBp / 100).toFixed(1)}%)</div>
            </div>
          )}
          {needsConfirm && (
            <label className="grid gap-1 text-sm font-medium sm:col-span-3">Large change: type CONFIRM
              <input className={input} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>
          )}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
            <button type="submit" disabled={!!problem || call.pending} className={btn}>{call.pending ? "Publishing…" : "Publish new rate"}</button>
            {problem && (value || reason) && <span className="text-sm text-muted-foreground">{problem}</span>}
            {call.msg && <Status {...call.msg} />}
          </div>
        </form>
      </Card>
      <Card title="Rate history">
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left"><tr><th className="px-4 py-3">#</th><th className="px-4 py-3">Currency</th><th className="px-4 py-3">1 USD =</th><th className="px-4 py-3">From</th><th className="px-4 py-3">Reason</th></tr></thead>
            <tbody>{(rates.data ?? []).map((r) => (
              <tr key={r.id} className="border-t"><td className="px-4 py-3">{r.id}</td><td className="px-4 py-3">{r.currency}</td><td className="px-4 py-3">{money(r.units_per_usd, r.currency)}</td><td className="px-4 py-3">{new Date(r.effective_from).toLocaleString()}</td><td className="px-4 py-3">{r.reason}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
    </>
  );
}


/* ---------------------------------------------------------------- Integrity */
export function IntegrityPanel() {
  const history = useQuery(integrityQuery);
  const call = useAdminCall(() => rpc("record_integrity_check", { p_source: "manual" }), ["integrity_checks", "audit_log"], "Check recorded.");
  return (
    <Card title="Ledger integrity" hint="Recomputes every hash from the first record and stores the result and head hash. The history is public.">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => call.go()} disabled={call.pending} className={btn}>{call.pending ? "Verifying…" : "Run full verification"}</button>
        {call.msg && <Status {...call.msg} />}
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left"><tr><th className="px-4 py-3">Time</th><th className="px-4 py-3">Result</th><th className="px-4 py-3">Records</th><th className="px-4 py-3">Head</th><th className="px-4 py-3">Source</th></tr></thead>
          <tbody>
            {(history.data ?? []).map((c) => (
              <tr key={c.id} className="border-t">
                <td className="px-4 py-3">{new Date(c.checked_at).toLocaleString()}</td>
                <td className={`px-4 py-3 font-semibold ${c.ok ? "text-buy" : "text-sell"}`}>{c.ok ? "Valid" : `Failed at #${c.bad_index ?? "?"}`}</td>
                <td className="px-4 py-3">{num(c.checked)}</td>
                <td className="px-4 py-3 font-mono text-xs">{c.head_txid ? short(c.head_txid) : "—"}</td>
                <td className="px-4 py-3">{c.source}</td>
              </tr>
            ))}
            {history.data?.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">No checks recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
