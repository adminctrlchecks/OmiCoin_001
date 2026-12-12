import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportError } from "../lib/error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { SiteLayout } from "@/components/site/SiteLayout";
import { toast } from "sonner";
import { sessionQuery } from "@/lib/session";
import { currenciesQuery } from "@/lib/omi-queries";
import { registerCurrencies } from "@/lib/omi";
import type { CurrencyRow } from "@/server/data-fns";
import { consumeManualSignOut } from "@/lib/auth";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Omicoin (OMI) — a secure digital coin" },
      { name: "description", content: "Buy, hold and sell Omicoin (OMI) and follow every transaction on a public ledger." },
      { property: "og:title", content: "Omicoin (OMI)" },
      { property: "og:description", content: "A secure digital coin with a public ledger." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap" },
    ],
  }),
  // Display rules for every currency (symbol, decimals), so amounts in any currency, even one added later, show
  // correctly. If the list can't load, the built-in rules for the first five currencies are used.
  loader: async ({ context }) => {
    try { return { currencies: await context.queryClient.ensureQueryData(currenciesQuery) }; }
    catch { return { currencies: [] as CurrencyRow[] }; }
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

// The only place that reacts to sign-in/sign-out changes: refreshes route guards and data on identity
// changes, and says "session expired" when the server ends a session the user did not end themselves.
function AuthWatcher() {
  const qc = useQueryClient();
  const router = useRouter();
  const { data } = useQuery(sessionQuery);
  const prev = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (data === undefined) return;                 // still loading
    const id = data?.id ?? null;
    const before = prev.current;
    prev.current = id;
    if (before === undefined || before === id) return;
    if (before && !id) {
      if (!consumeManualSignOut()) {
        qc.clear();
        toast.error("Your session expired. Please sign in again.", { id: "session-expired", duration: 10000 });
      }
    } else {
      void qc.invalidateQueries();
    }
    void router.invalidate();
  }, [data, qc, router]);
  return null;
}

// Registers the currency display rules before the page renders. It starts from the root loader's data (identical on
// the server and in the browser) and follows the live list, so a currency an admin adds shows correctly at once.
function CurrencyRegistry() {
  const { currencies } = Route.useLoaderData();
  const { data } = useQuery({ ...currenciesQuery, ...(currencies.length ? { initialData: currencies } : {}) });
  registerCurrencies(data ?? currencies);
  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <CurrencyRegistry />
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <AuthWatcher />
      <SiteLayout>
        <Outlet />
      </SiteLayout>
      <Toaster />
    </QueryClientProvider>
  );
}
