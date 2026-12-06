import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { CoinLogo } from "./CoinLogo";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { configQuery } from "@/lib/omi-queries";

const NAV = [
  { to: "/", label: "Home" },
  { to: "/learn", label: "How it works" },
  { to: "/trade", label: "Buy / Sell" },
  { to: "/wallet", label: "Wallet" },
  { to: "/ledger", label: "Ledger" },
  { to: "/coin", label: "Coin" },
] as const;

export const DISCLAIMER = "Omicoin is a simulated demo coin. No real money is involved and it is not an investment.";

function Logo({ light }: { light?: boolean }) {
  return (
    <Link to="/" className={`flex items-center gap-2.5 text-lg font-extrabold tracking-tight ${light ? "text-white" : "text-foreground"}`}>
      <CoinLogo className="size-8" />Omicoin
    </Link>
  );
}

export function SiteLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { user, ready } = useSession();
  const cfg = useQuery(configQuery);
  // Shown after mount only: the live setting can differ from the server-rendered HTML.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const paused = mounted && cfg.data && !cfg.data.trading_enabled;
  return (
    <div className="flex min-h-screen flex-col font-sans">
      {paused && (
        <div role="alert" className="bg-sell px-5 py-2 text-center text-sm font-semibold text-white">
          Trading is paused{cfg.data?.paused_reason ? `: ${cfg.data.paused_reason}` : "."} Viewing the ledger still works.
        </div>
      )}
      <div className="bg-navy text-navy-foreground text-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1 px-5 py-2 text-center">
          <span>Omicoin is a demo digital coin: every transaction is recorded in a public, verifiable ledger.</span>
          <Link to="/ledger" className="font-semibold text-white underline-offset-4 hover:underline">Explore the ledger →</Link>
        </div>
      </div>
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <Logo />
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} activeOptions={{ exact: true }}
                className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[status=active]:text-primary">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {ready && (user
              ? <Link to="/account" className="rounded-lg px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted">Account</Link>
              : <Link to="/auth" className="rounded-lg px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted">Sign in</Link>)}
            <Link to="/trade" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-primary/90">Buy OMI</Link>
            <button type="button" className="rounded-lg p-2 md:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>
        {open && (
          <nav aria-label="Mobile" className="border-t px-5 py-3 md:hidden">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} onClick={() => setOpen(false)} activeOptions={{ exact: true }}
                className="block rounded-lg px-3 py-2.5 font-medium data-[status=active]:bg-accent data-[status=active]:text-accent-foreground">{n.label}</Link>
            ))}
          </nav>
        )}
      </header>
      <main className="flex-1">{children}</main>
      <footer className="bg-navy text-navy-foreground">
        <div className="mx-auto max-w-6xl px-5 py-14">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-5">
            <div><Logo light /><p className="mt-4 text-sm">A new digital coin with a transparent, tamper-evident transaction ledger.</p></div>
            <FooterCol title="Learn" links={[["/learn", "How it works"], ["/ledger", "Ledger"]]} />
            <FooterCol title="Use Omicoin" links={[["/trade", "Buy / Sell"], ["/wallet", "My wallet"]]} />
            <FooterCol title="Explorer" links={[["/ledger", "Search transactions"], ["/coin", "Coin info"], ["/developers", "Developers"]]} />
            <FooterCol title="Legal" links={[["/terms", "Terms"], ["/privacy", "Privacy"], ["/disclaimer", "Disclaimer"]]} />
          </div>
          <p className="mt-12 border-t border-white/10 pt-6 text-xs">{DISCLAIMER} © {new Date().getFullYear()} Omicoin.</p>
        </div>
      </footer>
    </div>
  );
}

function FooterCol({ title, links }: { title: string; links: [ "/learn" | "/ledger" | "/trade" | "/wallet" | "/coin" | "/developers" | "/terms" | "/privacy" | "/disclaimer", string][] }) {
  return (
    <div>
      <h4 className="mb-3 text-sm font-semibold text-white">{title}</h4>
      <ul className="space-y-2 text-sm">
        {links.map(([to, l]) => <li key={l}><Link to={to} className="hover:text-white">{l}</Link></li>)}
      </ul>
    </div>
  );
}

export function PageHead({ crumb, title, children }: { crumb: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="border-b bg-muted">
      <div className="mx-auto max-w-6xl px-5 py-12">
        <div className="text-xs font-bold uppercase tracking-[0.12em] text-primary">{crumb}</div>
        <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">{title}</h1>
        {children && <p className="mt-3 max-w-2xl text-lg text-muted-foreground">{children}</p>}
      </div>
    </div>
  );
}
