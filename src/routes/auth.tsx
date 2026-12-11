import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { requestPasswordResetFn, resendConfirmationFn, signInFn, signUpFn } from "@/server/auth-fns";
import { sessionQuery } from "@/lib/session";
import { useSession } from "@/hooks/use-session";
import { AuthField, FormMessage } from "@/components/site/AuthField";
import { CoinLogo } from "@/components/site/CoinLogo";
import { emailSchema, firstError, friendlyAuthError, signInSchema, signUpFormSchema } from "@/lib/auth";

type Mode = "signin" | "signup" | "forgot";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { redirect?: string } => {
    const r = s["redirect"];
    return typeof r === "string" && r.startsWith("/") && !r.startsWith("//") ? { redirect: r } : {};
  },
  head: () => ({ meta: [{ title: "Sign in — Omicoin" }, { name: "description", content: "Sign in to your Omicoin wallet or create a free account." }, { property: "og:title", content: "Sign in — Omicoin" }, { property: "og:description", content: "Sign in to your Omicoin wallet or create a free account." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user: signedIn } = useSession();
  const to = search.redirect ?? "/account";
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);

  useEffect(() => { if (signedIn) void navigate({ to, replace: true }); }, [signedIn, navigate, to]);

  const switchTo = (m: Mode) => { setMode(m); setError(null); setInfo(null); setUnconfirmed(false); setConfirm(""); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setInfo(null); setUnconfirmed(false);
    const parsed = mode === "signin" ? signInSchema.safeParse({ email, password })
      : mode === "signup" ? signUpFormSchema.safeParse({ email, password, confirm })
      : emailSchema.safeParse(email);
    const msg = firstError(parsed);
    if (msg) { setError(msg); return; }
    setBusy(true);
    try {
      if (mode === "signin") {
        try {
          const user = await signInFn({ data: { email: email.trim(), password } });
          qc.setQueryData(sessionQuery.queryKey, user);
        } catch (err) {
          const m = (err as Error).message ?? "";
          setError(friendlyAuthError(err as Error)); setUnconfirmed(m.includes("EMAIL_NOT_CONFIRMED")); return;
        }
        await navigate({ to, replace: true });
      } else if (mode === "signup") {
        const res = await signUpFn({ data: { email: email.trim(), password } });
        if (res.user) {
          // Email confirmation is switched off on this server: the account is ready and this browser is signed in.
          qc.setQueryData(sessionQuery.queryKey, res.user);
          await navigate({ to, replace: true });
          return;
        }
        setInfo("Check your inbox: we sent a link to confirm your email. Your wallet is created the first time you sign in after confirming.");
        setPassword(""); setConfirm("");
      } else {
        await requestPasswordResetFn({ data: { email: email.trim() } });
        setInfo("If an account exists for this email, a reset link is on its way.");
      }
    } catch (err) {
      setError(friendlyAuthError(err as Error));
    } finally { setBusy(false); }
  }

  async function resend() {
    setBusy(true);
    try {
      await resendConfirmationFn({ data: { email: email.trim() } });
      setError(null); setUnconfirmed(false); setInfo("If that address has an unconfirmed account, we sent a new confirmation link.");
    } catch (err) { setError(friendlyAuthError(err as Error)); }
    setBusy(false);
  }

  const title = mode === "signin" ? "Sign in" : mode === "signup" ? "Create your account" : "Reset your password";
  return (
    <section className="mx-auto flex max-w-md flex-col px-5 py-16">
      <div className="flex items-center gap-3"><CoinLogo className="size-10" /><h1 className="text-3xl font-extrabold">{title}</h1></div>
      <p className="mt-3 text-muted-foreground">
        {mode === "forgot" ? "Enter your email and we'll send you a link to choose a new password. If the email doesn't arrive, contact the Omicoin team and we'll reset it for you."
          : mode === "signup" ? "Open your Omicoin wallet in under a minute. During early access, new wallets start with a $10,000 test balance that has no cash value."
          : "Welcome back. Sign in to access your wallet and trade OMI."}
      </p>
      {mode !== "forgot" && (
        <div role="tablist" aria-label="Account" className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          {(["signin", "signup"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => switchTo(m)}
              className={`rounded-lg py-2.5 font-semibold transition ${mode === m ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground"}`}>
              {m === "signin" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      )}
      <form noValidate onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border bg-card p-6 shadow-soft">
        <AuthField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode !== "forgot" && (
          <AuthField id="password" label="Password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
        )}
        {mode === "signup" && (
          <>
            <AuthField id="confirm" label="Repeat password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            <p className="text-xs text-muted-foreground">8 to 72 characters. Keep it safe: there is no email recovery yet.</p>
          </>
        )}
        <FormMessage error={error} info={info} />
        {unconfirmed && <button type="button" onClick={resend} disabled={busy} className="text-sm font-semibold text-primary">Resend confirmation email</button>}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-primary py-3.5 font-bold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60">
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}
        </button>
        {mode === "signin" && <button type="button" onClick={() => switchTo("forgot")} className="w-full text-sm font-semibold text-primary">Forgot your password?</button>}
        {mode === "forgot" && <button type="button" onClick={() => switchTo("signin")} className="w-full text-sm font-semibold text-primary">Back to sign in</button>}
      </form>
      <Link to="/ledger" className="mt-6 text-center text-sm text-muted-foreground hover:text-foreground">Just looking? Browse the public ledger →</Link>
    </section>
  );
}
