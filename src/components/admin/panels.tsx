import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminRpcFn, listAuditFn, listFxRatesFn, listPriceVersionsFn, type AdminFn, type CurrencyRow, type FxRateRow } from "@/server/data-fns";
import { configQuery, currenciesQuery, integrityQuery, statsQuery } from "@/lib/omi-queries";
import { PriceChart } from "@/components/site/PriceChart";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CoinAmount } from "@/components/site/CoinAmount";
import { currencyOrder, decimal, decimalsOf, formatMoney, money, num, parseScaled, pct, short, shortId, usd } from "@/lib/omi";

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

/* ------------------------------------------------------------------- Users */
interface AdminUserRow {
  user_id: string; email: string; display_name: string | null; is_admin: boolean; created_at: string;
  email_confirmed: boolean; last_sign_in_at: string | null; address: string | null; coins: number | null; frozen: boolean | null;
}
interface AdminUserDetail {
  user_id: string; email: string; is_admin: boolean; is_self: boolean; display_name: string | null; created_at: string;
  email_confirmed_at: string | null; last_sign_in_at: string | null; active_sessions: number; last_seen_at: string | null;
  wallet: null | {
    address: string; coins: number; frozen: boolean; frozen_reason: string | null; created_at: string;
    balances: Record<string, number>; transactions: number;
    recent: { idx: number; txid: string; type: string; amount: number; currency: string; total_cents: number; timestamp: string }[];
  };
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "Never");
const roleBadge = (admin: boolean) => admin
  ? <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">Admin</span>
  : <span className="text-muted-foreground">User</span>;

function Field({ k, v }: { k: string; v: ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-words font-medium">{v}</dd></div>;
}

export function UsersPanel() {
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["admin_users", search],
    queryFn: async () => ((await rpc("admin_users", { p_search: search, p_limit: 100 })) ?? []) as unknown as AdminUserRow[],
  });
  return (
    <Card title="Users" hint="Everyone who has signed up. Open a user to see their details, change their role or freeze their wallet. Every change needs a reason and is written to the audit log.">
      <label className="mb-4 grid max-w-md gap-1 text-sm font-medium">Search by email, name or wallet address
        <input className={input} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted text-left"><tr>
            <th className="px-4 py-3">Email</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3">Email confirmed</th>
            <th className="px-4 py-3">Last sign-in</th><th className="px-4 py-3">OMI</th><th className="px-4 py-3">Wallet</th><th className="px-4 py-3"><span className="sr-only">Action</span></th>
          </tr></thead>
          <tbody>
            {(list.data ?? []).map((u) => (
              <tr key={u.user_id} className="border-t">
                <td className="px-4 py-3">{u.email}{u.display_name && <div className="text-xs text-muted-foreground">{u.display_name}</div>}</td>
                <td className="px-4 py-3">{roleBadge(u.is_admin)}</td>
                <td className="whitespace-nowrap px-4 py-3">{new Date(u.created_at).toLocaleDateString()}</td>
                <td className="px-4 py-3">{u.email_confirmed ? "Yes" : <span className="text-sell">No</span>}</td>
                <td className="whitespace-nowrap px-4 py-3">{when(u.last_sign_in_at)}</td>
                <td className="px-4 py-3">{u.coins === null ? "—" : <CoinAmount value={u.coins} />}</td>
                <td className="px-4 py-3">{!u.address ? <span className="text-muted-foreground">No wallet</span> : u.frozen ? <span className="text-sell">Frozen</span> : "Active"}</td>
                <td className="px-4 py-3 text-right"><button type="button" onClick={() => setOpenId(u.user_id)} className="rounded-full border px-3 py-1 text-xs font-semibold hover:bg-muted">View</button></td>
              </tr>
            ))}
            {list.data?.length === 0 && <tr><td colSpan={8} className="px-4 py-6 text-center text-muted-foreground">No users match.</td></tr>}
            {list.isError && <tr><td colSpan={8} className="px-4 py-6 text-center text-sell">{(list.error as Error).message}</td></tr>}
          </tbody>
        </table>
      </div>
      <UserDialog userId={openId} onClose={() => setOpenId(null)} />
    </Card>
  );
}

function UserDialog({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const detail = useQuery({
    queryKey: ["admin_user", userId],
    queryFn: async () => (await rpc("admin_user_detail", { p_user_id: userId! })) as unknown as AdminUserDetail,
    enabled: !!userId,
  });
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const role = useAdminCall(
    (make: boolean) => rpc("set_user_admin", { p_user_id: userId!, p_make_admin: make, p_reason: reason.trim() }),
    ["admin_users", "admin_user", "audit_log"],
    "Role updated. It applies from the user's next action.",
    () => { setReason(""); setTyped(""); },
  );
  const freeze = useAdminCall(
    (address: string, frozen: boolean) => rpc("set_wallet_frozen", { p_address: address, p_frozen: frozen, p_reason: reason.trim() }),
    ["admin_users", "admin_user", "admin_stats", "audit_log"],
    "Wallet updated.",
    () => setReason(""),
  );
  // Each user opens with a clean form.
  useEffect(() => { setReason(""); setTyped(""); role.clear(); freeze.clear(); }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = detail.data;
  const reasonOk = reason.trim().length >= 3;
  const canGrant = !!d && !d.is_admin && !d.is_self && !!d.email_confirmed_at && reasonOk && typed.trim().toLowerCase() === d.email;
  const canRemove = !!d && d.is_admin && !d.is_self && reasonOk;
  return (
    <Dialog open={!!userId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-all">{d?.email ?? "User details"}</DialogTitle>
          <DialogDescription>{d ? `${d.is_admin ? "Admin" : "User"}${d.is_self ? " · this is you" : ""}` : detail.isError ? "Could not load this user." : "Loading…"}</DialogDescription>
        </DialogHeader>
        {d && (
          <div className="space-y-6 text-sm">
            <section>
              <h3 className="mb-2 font-semibold">Account</h3>
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <Field k="Display name" v={d.display_name ?? "—"} />
                <Field k="Role" v={roleBadge(d.is_admin)} />
                <Field k="Joined" v={when(d.created_at)} />
                <Field k="Email confirmed" v={d.email_confirmed_at ? when(d.email_confirmed_at) : <span className="text-sell">Not yet</span>} />
                <Field k="Last sign-in" v={when(d.last_sign_in_at)} />
                <Field k="Last active" v={when(d.last_seen_at)} />
                <Field k="Signed in on" v={`${num(d.active_sessions)} device${d.active_sessions === 1 ? "" : "s"}`} />
              </dl>
            </section>
            <section>
              <h3 className="mb-2 font-semibold">Wallet</h3>
              {d.wallet ? (
                <>
                  <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                    <div className="sm:col-span-2"><Field k="Address" v={<code className="break-all font-mono text-xs">{d.wallet.address}</code>} /></div>
                    <Field k="Status" v={d.wallet.frozen ? <span className="text-sell">Frozen{d.wallet.frozen_reason ? ` · ${d.wallet.frozen_reason}` : ""}</span> : "Active"} />
                    <Field k="OMI" v={<CoinAmount value={d.wallet.coins} />} />
                    <Field k="Transactions" v={num(d.wallet.transactions)} />
                    <Field k="Opened" v={when(d.wallet.created_at)} />
                  </dl>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {/* Admin results come back as jsonb, which sorts keys, so put the currencies back in display order. */}
                    {Object.entries(d.wallet.balances).sort(([a], [b]) => currencyOrder().indexOf(a) - currencyOrder().indexOf(b)).map(([code, minor]) => (
                      <div key={code} className="min-w-0 rounded-lg bg-muted p-2"><div className="text-xs text-muted-foreground">{code}</div><div className="truncate font-semibold" title={money(minor, code)}>{money(minor, code)}</div></div>
                    ))}
                  </div>
                  {d.wallet.recent.length > 0 && (
                    <div className="mt-3 overflow-x-auto rounded-lg border">
                      <table className="w-full text-xs">
                        <thead className="bg-muted text-left"><tr><th className="px-3 py-2">Transaction</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Total</th><th className="px-3 py-2">Time</th></tr></thead>
                        <tbody>{d.wallet.recent.map((t) => (
                          <tr key={t.txid} className="border-t">
                            <td className="px-3 py-2"><Link to="/tx/$txid" params={{ txid: t.txid }} className="font-mono text-primary hover:underline">{shortId(t.txid)}</Link></td>
                            <td className="px-3 py-2">{t.type}</td><td className="px-3 py-2">{num(t.amount)} OMI</td>
                            <td className="whitespace-nowrap px-3 py-2">{money(t.total_cents, t.currency)}</td><td className="whitespace-nowrap px-3 py-2">{when(t.timestamp)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : <p className="text-muted-foreground">No wallet yet. It's created the first time the user signs in with a confirmed email.</p>}
            </section>
            <section className="space-y-3 rounded-xl border p-4">
              <h3 className="font-semibold">Actions</h3>
              <label className="grid gap-1 text-sm font-medium">Reason (required, saved in the audit log)
                <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
              <div className="space-y-2">
                {d.is_self ? (
                  <p className="text-muted-foreground">You can't change your own role. Another admin must do it.</p>
                ) : d.is_admin ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" disabled={!canRemove || role.pending} onClick={() => role.go(false)} className={dangerBtn}>{role.pending ? "Saving…" : "Remove admin"}</button>
                    <span className="text-xs text-muted-foreground">They become a normal user. The last admin can't be removed.</span>
                  </div>
                ) : !d.email_confirmed_at ? (
                  <p className="text-muted-foreground">This user must confirm their email before they can become an admin.</p>
                ) : (
                  <>
                    <label className="grid gap-1 text-sm font-medium">Type <span className="font-mono">{d.email}</span> to confirm making them an admin
                      <input className={input} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>
                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" disabled={!canGrant || role.pending} onClick={() => role.go(true)} className={btn}>{role.pending ? "Saving…" : "Make admin"}</button>
                      <span className="text-xs text-muted-foreground">Admins can change prices, rates, supply, trading and roles.</span>
                    </div>
                  </>
                )}
                {role.msg && <Status {...role.msg} />}
              </div>
              {d.wallet && (
                <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                  <button type="button" disabled={!reasonOk || freeze.pending} onClick={() => freeze.go(d.wallet!.address, !d.wallet!.frozen)} className="rounded-full border px-4 py-2 text-sm font-semibold disabled:opacity-50">{d.wallet.frozen ? "Unfreeze wallet" : "Freeze wallet"}</button>
                  <span className="text-xs text-muted-foreground">A frozen wallet can't buy or sell.</span>
                  {freeze.msg && <Status {...freeze.msg} />}
                </div>
              )}
              {!reasonOk && <p className="text-xs text-muted-foreground">Enter a reason (at least 3 characters) to enable the actions.</p>}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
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
      <CurrenciesCard currencies={currencies.data ?? []} />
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
      <AddCurrencyCard existing={(currencies.data ?? []).map((x) => x.code)} />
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


function CurrenciesCard({ currencies }: { currencies: CurrencyRow[] }) {
  const [reason, setReason] = useState("");
  const toggle = useAdminCall(
    (code: string, active: boolean) => rpc("set_currency_active", { p_code: code, p_active: active, p_reason: reason.trim() }),
    ["currencies", "fx_rates", "audit_log"],
    "Currency updated.",
    () => setReason(""),
  );
  const reasonOk = reason.trim().length >= 3;
  return (
    <Card title="Currencies" hint="Switching a currency off hides it from Buy / Sell and refuses quotes and orders in it. People keep their balances in it, and past transactions don't change. The US dollar is always on.">
      <label className="mb-4 grid max-w-md gap-1 text-sm font-medium">Reason for switching on or off
        <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      {toggle.msg && <div className="mb-3"><Status {...toggle.msg} /></div>}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-muted text-left"><tr>
            <th className="px-4 py-3">Currency</th><th className="px-4 py-3">Shows as</th><th className="px-4 py-3">Decimals</th><th className="px-4 py-3">1 USD =</th>
            <th className="px-4 py-3">New wallets get</th><th className="px-4 py-3">Status</th><th className="px-4 py-3"><span className="sr-only">Action</span></th>
          </tr></thead>
          <tbody>{currencies.map((c) => (
            <tr key={c.code} className="border-t">
              <td className="px-4 py-3">{c.name} <span className="text-muted-foreground">({c.code})</span></td>
              <td className="whitespace-nowrap px-4 py-3">{formatMoney(1234 * 10 ** c.decimals + (c.decimals ? 5 * 10 ** (c.decimals - 1) : 0), c)}</td>
              <td className="px-4 py-3">{c.decimals}</td>
              <td className="whitespace-nowrap px-4 py-3">{money(c.units_per_usd, c.code)}</td>
              <td className="px-4 py-3">{c.code === "USD" ? "Starting cash" : c.grant_new_wallets ? "Starting cash's worth" : "Zero"}</td>
              <td className="px-4 py-3">{c.active ? <span className="text-buy">Active</span> : <span className="text-sell">Inactive</span>}</td>
              <td className="px-4 py-3 text-right">{c.code === "USD" ? <span className="text-xs text-muted-foreground">Always on</span> : (
                <button type="button" disabled={!reasonOk || toggle.pending} onClick={() => toggle.go(c.code, !c.active)} className="rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-50">{c.active ? "Switch off" : "Switch on"}</button>
              )}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {!reasonOk && <p className="mt-2 text-xs text-muted-foreground">Enter a reason (at least 3 characters) to switch a currency on or off.</p>}
    </Card>
  );
}

function AddCurrencyCard({ existing }: { existing: string[] }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [decimals, setDecimals] = useState(2);
  const [rate, setRate] = useState("");
  const [grant, setGrant] = useState<"yes" | "no" | "">("");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const c = code.trim().toUpperCase();
  const units = rate === "" ? null : parseScaled(rate, decimals);
  const problem =
    !/^[A-Z]{3,5}$/.test(c) ? "Enter a code of 3 to 5 letters, like GBP."
    : existing.includes(c) ? `${c} already exists.`
    : name.trim().length < 2 || name.trim().length > 40 ? "Enter a name of 2 to 40 characters."
    : prefix === "" && suffix === "" ? "Enter a symbol to show before or after the amount."
    : units === null || units < 1 ? `Enter how much ${c} one US dollar buys, with at most ${decimals} decimals.`
    : units > 100_000_000 ? "That rate is above the limit."
    : grant === "" ? "Choose what existing and new wallets get."
    : reason.trim().length < 3 ? "Give a reason (at least 3 characters) for the audit log."
    : typed.trim().toUpperCase() !== c ? `Type ${c} to confirm.`
    : null;
  const call = useAdminCall(
    () => rpc("add_currency", { p_code: c, p_name: name.trim(), p_decimals: decimals, p_prefix: prefix, p_suffix: suffix, p_units_per_usd: units!, p_grant_wallets: grant === "yes", p_reason: reason.trim() }),
    ["currencies", "fx_rates", "audit_log", "admin_users", "admin_user"],
    `${c} added as inactive. Check its rate, then switch it on in the list above.`,
    () => { setCode(""); setName(""); setPrefix(""); setSuffix(""); setDecimals(2); setRate(""); setGrant(""); setReason(""); setTyped(""); },
  );
  return (
    <Card title="Add a currency" hint="A new currency starts switched off, so you can check its rate before anyone trades in it. Its code and decimals can never be changed afterwards.">
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); if (!problem) call.go(); }}>
        <label className="grid gap-1 text-sm font-medium">Code
          <input className={input} maxLength={5} placeholder="GBP" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} /></label>
        <label className="grid gap-1 text-sm font-medium">Name
          <input className={input} maxLength={40} placeholder="British pound" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">Decimals
          <select className={input} value={decimals} onChange={(e) => { setDecimals(Number(e.target.value)); setRate(""); }}>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}{n === 2 ? " (most currencies)" : n === 8 ? " (like BTC)" : n === 0 ? " (like JPY)" : ""}</option>)}
          </select></label>
        <label className="grid gap-1 text-sm font-medium">Symbol before the amount
          <input className={input} maxLength={8} placeholder="£" value={prefix} onChange={(e) => setPrefix(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">Symbol after the amount
          <input className={input} maxLength={8} placeholder=" GBP" value={suffix} onChange={(e) => setSuffix(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">{c ? `${c} per 1 USD` : "Rate per 1 USD"}
          <input className={input} inputMode="decimal" placeholder={decimals ? `0.${"0".repeat(decimals - 1)}1` : "1"} value={rate} onChange={(e) => setRate(e.target.value)} /></label>
        <fieldset className="grid gap-2 text-sm sm:col-span-3">
          <legend className="mb-1 font-medium">Starting balance</legend>
          <label className="flex items-center gap-2"><input type="radio" name="grant" checked={grant === "yes"} onChange={() => setGrant("yes")} /> Every wallet, existing and new, gets the starting cash's worth</label>
          <label className="flex items-center gap-2"><input type="radio" name="grant" checked={grant === "no"} onChange={() => setGrant("no")} /> Wallets start at zero (balances only come from selling OMI into it)</label>
        </fieldset>
        <label className="grid gap-1 text-sm font-medium sm:col-span-2">Reason
          <input className={input} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">{c ? `Type ${c} to confirm` : "Type the code to confirm"}
          <input className={input} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>
        {(prefix || suffix) && (
          <div className="rounded-xl bg-muted p-4 text-sm sm:col-span-3" aria-live="polite">
            Amounts will show like <b>{formatMoney(1234 * 10 ** decimals + (decimals ? 5 * 10 ** (decimals - 1) : 0), { decimals, prefix, suffix })}</b>
            {units !== null && units >= 1 && <> · 1 USD = <b>{formatMoney(units, { decimals, prefix, suffix })}</b></>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
          <button type="submit" disabled={!!problem || call.pending} className={btn}>{call.pending ? "Adding…" : "Add currency"}</button>
          {problem && (code || name || rate || reason) && <span className="text-sm text-muted-foreground">{problem}</span>}
          {call.msg && <Status {...call.msg} />}
        </div>
      </form>
    </Card>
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
