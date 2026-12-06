import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, legalHead } from "@/components/site/LegalPage";

export const Route = createFileRoute("/privacy")({
  head: () => legalHead("Privacy notice", "What data Omicoin keeps and why.", "/privacy"),
  component: () => (
    <LegalPage crumb="Legal" title="Privacy notice">
      <h2>What we keep</h2>
      <ul>
        <li><b>Account:</b> your email address and an optional display name.</li>
        <li><b>Wallet:</b> your wallet address, demo balances and trade history.</li>
        <li><b>Ledger:</b> every transaction is public. It shows the wallet address, not your email.</li>
        <li><b>Operations:</b> a per-minute trade counter and idempotency keys, used only to limit abuse and prevent double trades.</li>
      </ul>
      <h2>Cookies and storage</h2>
      <p>Only essential storage is used: your sign-in session and a temporary record of an unfinished order so a reload cannot place it twice. There is no advertising or analytics tracking.</p>
      <h2>Your choices</h2>
      <p>You can change your display name on the Account page. To remove your account, contact the administrator. Ledger records are append-only and remain, but they never contain your email.</p>
    </LegalPage>
  ),
});
