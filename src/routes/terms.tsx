import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, legalHead } from "@/components/site/LegalPage";
import { DISCLAIMER } from "@/components/site/SiteLayout";

export const Route = createFileRoute("/terms")({
  head: () => legalHead("Terms of use", "The terms for using the Omicoin demo.", "/terms"),
  component: () => (
    <LegalPage crumb="Legal" title="Terms of use">
      <p>{DISCLAIMER}</p>
      <h2>1. What this service is</h2>
      <p>Omicoin is a simulation. Balances, trades and the ledger exist only inside this demo. Nothing here can be exchanged for money, goods or any other asset.</p>
      <h2>2. Your account</h2>
      <ul><li>You need a confirmed email address. You get one demo wallet.</li><li>Keep your sign-in details private. You are responsible for activity on your account.</li><li>Do not try to bypass limits, probe other users&rsquo; data or disrupt the service.</li></ul>
      <h2>3. Administration</h2>
      <p>An administrator may change the price and fee (forward only, with an audit trail), pause trading, freeze a wallet, or change the supply. Earlier ledger records are never rewritten.</p>
      <h2>4. No warranty</h2>
      <p>The service is provided as is. The demo may be reset, changed or shut down at any time.</p>
      <h2>5. Changes</h2>
      <p>These terms may change. Continued use means you accept the updated terms.</p>
    </LegalPage>
  ),
});
