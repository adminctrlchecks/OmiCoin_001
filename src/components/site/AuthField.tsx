import type { InputHTMLAttributes } from "react";

export function AuthField({ label, id, ...rest }: { label: string; id: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
      <input id={id} {...rest} className="mt-1.5 w-full rounded-xl border bg-background px-4 py-3 outline-hidden focus:ring-3 focus:ring-ring/30" />
    </div>
  );
}

export function FormMessage({ error, info }: { error?: string | null; info?: string | null }) {
  return (
    <div aria-live="polite">
      {error && <p className="rounded-lg bg-sell-soft px-4 py-3 text-sm font-medium text-sell">{error}</p>}
      {info && <p className="rounded-lg bg-buy-soft px-4 py-3 text-sm font-medium text-buy">{info}</p>}
    </div>
  );
}
