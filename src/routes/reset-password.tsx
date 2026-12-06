import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { resetPasswordFn } from "@/server/auth-fns";
import { sessionQuery } from "@/lib/session";
import { AuthField, FormMessage } from "@/components/site/AuthField";
import { firstError, friendlyAuthError, newPasswordSchema } from "@/lib/auth";

export const Route = createFileRoute("/reset-password")({
  validateSearch: (s: Record<string, unknown>): { token?: string } => (typeof s["token"] === "string" && s["token"].length <= 100 ? { token: s["token"] } : {}),
  head: () => ({ meta: [{ title: "Choose a new password — Omicoin" }, { name: "referrer", content: "no-referrer" }, { name: "description", content: "Securely reset the password for your Omicoin demo account." }, { property: "og:title", content: "Choose a new password — Omicoin" }, { property: "og:description", content: "Securely reset the password for your Omicoin demo account." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { token } = Route.useSearch();
  const ready: "ok" | "bad" = token ? "ok" : "bad";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The one-time token is only needed once: take it out of the address bar and history.
  useEffect(() => { if (token) window.history.replaceState(null, "", "/reset-password"); }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const msg = firstError(newPasswordSchema.safeParse({ password, confirm }));
    if (msg) { setError(msg); return; }
    setBusy(true); setError(null);
    try {
      const user = await resetPasswordFn({ data: { token: token ?? "", password } });
      qc.setQueryData(sessionQuery.queryKey, user);
    } catch (err) { setBusy(false); setError(friendlyAuthError(err as Error)); return; }
    setBusy(false);
    await navigate({ to: "/account", replace: true });
  }

  return (
    <section className="mx-auto max-w-md px-5 py-16">
      <h1 className="text-3xl font-extrabold">Choose a new password</h1>
      {ready === "bad" ? (
        <div className="mt-6 space-y-4">
          <FormMessage error="This reset link is invalid or has expired." />
          <Link to="/auth" className="inline-block font-semibold text-primary">Request a new link →</Link>
        </div>
      ) : (
        <form noValidate onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border bg-card p-6 shadow-soft">
          <AuthField id="pw" label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <AuthField id="pw2" label="Repeat new password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <FormMessage error={error} />
          <button type="submit" disabled={busy || ready !== "ok"} className="w-full rounded-xl bg-primary py-3.5 font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
            {busy ? "Saving…" : "Save new password"}
          </button>
        </form>
      )}
    </section>
  );
}
