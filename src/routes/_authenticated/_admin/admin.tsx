import { createFileRoute } from "@tanstack/react-router";
import { PageHead } from "@/components/site/SiteLayout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuditPanel, IntegrityPanel, OverviewPanel, PricePanel, RatesPanel, SupplyPanel, TradingPanel, WalletsPanel } from "@/components/admin/panels";

export const Route = createFileRoute("/_authenticated/_admin/admin")({
  head: () => ({ meta: [{ title: "Admin — Omicoin" }, { name: "description", content: "The Omicoin administrator console." }, { property: "og:title", content: "Admin — Omicoin" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: Admin,
});

const TABS = [
  ["overview", "Overview", OverviewPanel],
  ["price", "Price & fee", PricePanel],
  ["rates", "Exchange rates", RatesPanel],
  ["supply", "Supply", SupplyPanel],
  ["trading", "Trading", TradingPanel],
  ["wallets", "Wallets", WalletsPanel],
  ["audit", "Audit log", AuditPanel],
  ["integrity", "Integrity", IntegrityPanel],
] as const;

function Admin() {
  return (
    <>
      <PageHead crumb="Admin" title="Admin console">Every change here is validated on the server, needs a reason, and is written to the audit log.</PageHead>
      <section className="mx-auto max-w-6xl px-5 py-10">
        <Tabs defaultValue="overview">
          <TabsList className="mb-6 flex h-auto flex-wrap justify-start gap-1">
            {TABS.map(([v, label]) => <TabsTrigger key={v} value={v}>{label}</TabsTrigger>)}
          </TabsList>
          {TABS.map(([v, , Panel]) => <TabsContent key={v} value={v}><Panel /></TabsContent>)}
        </Tabs>
      </section>
    </>
  );
}
