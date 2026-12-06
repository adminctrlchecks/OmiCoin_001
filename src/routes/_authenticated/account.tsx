import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHead } from "@/components/site/SiteLayout";
import { CopyButton } from "@/components/site/TxTable";
import { AuthField, FormMessage } from "@/components/site/AuthField";
import { displayNameSchema, firstError, markManualSignOut } from "@/lib/auth";
import { useWallet } from "@/lib/use-wallet";

export const Route = createFileRoute("/_authenticated/account")({
  validateSearch: (s: Record<string, unknown>): { denied?: boolean } => (s["denied"] === true || s["denied"] === "true" ? { denied: true } : {}),
  head: () => ({ meta: [{ title: "Account — Omicoin" }, { name: "description", content: "Manage your Omicoin display name and view your account wallet." }, { property: "og:title", content: "Account — Omicoin" }, { property: "og:description", content: "Manage your Omicoin display name and view your account wallet." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: Account,
});

function Account() {
  const { user } = Route.useRouteContext();
  const { denied } = Route.useSearch();
  const { wallet, error: walletError } = useWallet();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const profile = useQuery({
    queryKey: ["profile", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("display_name").eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const isAdmin = useQuery({
    queryKey: ["is-admin", user.id],
    queryFn: async () => (await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" })).data === true,
  });
  useEffect(() => { if (profile.data?.display_name) setName(profile.data.display_name); }, [profile.data]);

  const save = useMutation({
    mutationFn: async (v: string) => {
      const { error } = await supabase.from("profiles").update({ display_name: v }).eq("user_id", user.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Display name saved"); void qc.invalidateQueries({ queryKey: ["profile"] }); },
    onError: () => setErr("Could not save your display name. Try again."),
  });

  async function signOut() {
    markManualSignOut();
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <>
      <PageHead crumb="Account" title="Your account">Your sign-in details, display name and wallet.</PageHead>
      <section className="mx-auto grid max-w-6xl gap-6 px-5 py-12 lg:grid-cols-2">
        {denied && <div className="lg:col-span-2"><FormMessage error="That page is for admins only." /></div>}
        <div className="space-y-5 rounded-2xl border bg-card p-6 shadow-soft">
          <div><div className="text-sm text-muted-foreground">Email</div><div className="mt-1 font-semibold break-all">{user.email}</div></div>
          <form noValidate className="space-y-3" onSubmit={(e) => {
            e.preventDefault(); setErr(null);
            const r = displayNameSchema.safeParse(name);
            const m = firstError(r);
            if (m || !r.success) { setErr(m); return; }
            save.mutate(r.data);
          }}>
            <AuthField id="dn" label="Display name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <FormMessage error={err} />
            <button type="submit" disabled={save.isPending} className="rounded-xl bg-primary px-5 py-2.5 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60">{save.isPending ? "Saving…" : "Save"}</button>
          </form>
          <div className="flex flex-wrap gap-3 border-t pt-5">
            <button type="button" onClick={signOut} className="rounded-xl border px-5 py-2.5 font-semibold hover:bg-muted">Sign out</button>
            {isAdmin.data && <Link to="/admin" className="rounded-xl border px-5 py-2.5 font-semibold hover:bg-muted">Admin console</Link>}
          </div>
        </div>
        <div className="space-y-5 rounded-2xl border bg-card p-6 shadow-soft">
          <div>
            <div className="text-sm text-muted-foreground">Wallet address</div>
            {wallet ? (
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-muted p-3">
                <code className="min-w-0 break-all font-mono text-sm">{wallet.address}</code>
                <CopyButton text={wallet.address} label="Copy address" />
              </div>
            ) : walletError ? <p className="mt-2 text-sm text-sell">{walletError}</p> : <div className="mt-2 h-12 animate-pulse rounded-xl bg-muted" />}
          </div>
          <Link to="/wallet" className="inline-block font-semibold text-primary">Open wallet →</Link>
          <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">
            If your account is ever deleted, your ledger records stay in the public ledger for audit. They show only the wallet address, never your email or name.
          </p>
        </div>
      </section>
    </>
  );
}
