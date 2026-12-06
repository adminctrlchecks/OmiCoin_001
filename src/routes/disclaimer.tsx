import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, legalHead } from "@/components/site/LegalPage";
import { DISCLAIMER } from "@/components/site/SiteLayout";

export const Route = createFileRoute("/disclaimer")({
  head: () => legalHead("Disclaimer", "Omicoin is a demo coin, not an investment.", "/disclaimer"),
  component: () => (
    <LegalPage crumb="Legal" title="Disclaimer">
      <p className="text-lg font-semibold">{DISCLAIMER}</p>
      <h2>Not financial advice</h2>
      <p>Nothing on this site is investment, financial, tax or legal advice. Prices are set by an administrator and do not reflect a market.</p>
      <h2>Honest limits of the ledger</h2>
      <p>The ledger is tamper-evident: changing any record breaks every later hash, and anyone can check that. But it is run by one operator, not by a public network. Someone who controls the database could rewrite the whole chain and recompute every hash. Omicoin is not a public blockchain.</p>
    </LegalPage>
  ),
});
