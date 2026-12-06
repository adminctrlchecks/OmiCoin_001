import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { confirmEmailFn } from "@/server/auth-fns";
import { sessionQuery } from "@/lib/session";
import { friendlyAuthError } from "@/lib/auth";
import { FormMessage } from "@/components/site/AuthField";

export const Route = createFileRoute("/confirm-email")({
  validateSearch: (s: Record<string, unknown>): { token?: string } => (typeof s["token"] === "string" && s["token"].length <= 100 ? { token: s["token"] } : {}),
  head: () => ({ meta: [{ title: "Confirm your email — Omicoin" }, { name: "robots", content: "noindex" }, { name: "referrer", content: "no-referrer" }] }),
  component: ConfirmEmail,
});

// The link in the confirmation email lands here. The one-time token is spent once, then removed from the address bar.
function ConfirmEmail() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(token ? null : "This confirmation link is invalid or has expired.");

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    window.history.replaceState(null, "", "/confirm-email");
    confirmEmailFn({ data: { token } })
      .then(async (user) => { qc.setQueryData(sessionQuery.queryKey, user); await navigate({ to: "/account", replace: true }); })
      .catch((e: Error) => setError(friendlyAuthError(e)));
  }, [token, navigate, qc]);

  return (
    <section className="mx-auto max-w-md px-5 py-16">
      <h1 className="text-3xl font-extrabold">Confirming your email…</h1>
      {error ? (
        <div className="mt-6 space-y-4">
          <FormMessage error={error} />
          <Link to="/auth" className="inline-block font-semibold text-primary">Back to sign in →</Link>
        </div>
      ) : <p className="mt-4 text-muted-foreground">One moment while we confirm your address and sign you in.</p>}
    </section>
  );
}
