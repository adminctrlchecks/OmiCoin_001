import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, legalHead } from "@/components/site/LegalPage";
import { DISCLAIMER } from "@/components/site/SiteLayout";

export const Route = createFileRoute("/disclaimer")({
  head: () => legalHead("Disclaimer", "OMI is not an investment, and Omicoin wallet balances are test amounts.", "/disclaimer"),
  component: () => (
    <LegalPage crumb="Legal" title="Disclaimer">
      <p className="text-lg font-semibold">{DISCLAIMER}</p>
      <h2>Not financial advice</h2>
      <p>Nothing on this site is investment, financial, tax or legal advice. The price and fee are set by Omicoin and do not reflect an open market.</p>
      <h2>Limits of the ledger</h2>
      <p>The ledger is tamper-evident: changing any record breaks every later hash, and anyone can check that. It is operated by Omicoin, not by a public network, so whoever controls the database could rebuild the whole chain and recompute every hash. Omicoin is not a public blockchain.</p>
    </LegalPage>
  ),
});
