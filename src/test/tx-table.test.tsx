import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TxTable } from "@/components/site/TxTable";
import type { LedgerRow } from "@/lib/omi";

const row = (idx: number, type: string, amount: number, price: number, fee: number, total: number): LedgerRow => ({
  idx, txid: `0x${String(idx).repeat(64).slice(0, 64)}`, type, wallet: idx === 0 ? "OMI-GENESIS" : "OMIabcdef0123456789",
  amount, price_cents: price, fee_cents: fee, total_cents: total, coins_after: 0, cash_after_cents: 0,
  timestamp: "2026-12-07T08:46:02.522Z", prev_hash: "0".repeat(64), currency: "USD",
});

// Newest first, as the ledger returns them: a sell at $1.33, a buy at $1.00, then the genesis record.
const rows = [row(2, "SELL", 300, 133, 200, 39700), row(1, "BUY", 500, 100, 250, 50250), row(0, "GENESIS", 0, 100, 0, 0)];

async function renderTable(props: Parameters<typeof TxTable>[0]) {
  const rootRoute = createRootRoute({ component: () => <TxTable {...props} /> });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ["/"] }) });
  render(<RouterProvider router={router} />);
  return screen.findByRole("table");
}

describe("TxTable", () => {
  it("shows only per-transaction columns and hides the genesis record", async () => {
    const table = await renderTable({ rows });
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Transaction ID", "Type", "Wallet", "Amount", "Total", "Time"]);
    const body = within(table).getAllByRole("row").slice(1);
    expect(body).toHaveLength(2);
    expect(within(table).queryByText("GENESIS")).toBeNull();
    expect(body[0]).toHaveTextContent("SELL");
    expect(body[0]).toHaveTextContent("$397.00");
    expect(body[1]).toHaveTextContent("$502.50");
    // Price and fee are not listed (they stay on the transaction page).
    expect(within(table).queryByText("$1.33")).toBeNull();
    expect(within(table).queryByText("$2.50")).toBeNull();
  });

  it("shows each total in its own currency", async () => {
    const btc = { ...row(3, "BUY", 100, 1000, 500, 100500), currency: "BTC" };
    const inr = { ...row(4, "SELL", 100, 8500, 4250, 845750), currency: "INR" };
    const table = await renderTable({ rows: [inr, btc] });
    const body = within(table).getAllByRole("row").slice(1);
    expect(body[0]).toHaveTextContent("₹8,457.50");
    expect(body[1]).toHaveTextContent("0.00100500 BTC");
  });

  it("drops the wallet column on personal pages", async () => {
    const table = await renderTable({ rows, showWallet: false });
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Transaction ID", "Type", "Amount", "Total", "Time"]);
  });

  it("shows the empty message when only the genesis record exists", async () => {
    const rootRoute = createRootRoute({ component: () => <TxTable rows={[rows[2]!]} empty="No transactions yet." /> });
    const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ["/"] }) });
    render(<RouterProvider router={router} />);
    expect(await screen.findByText("No transactions yet.")).toBeInTheDocument();
  });
});
