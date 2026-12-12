import { describe, it, expect } from "vitest";
import { dollars, rowsToCsv } from "@/lib/csv";
import type { LedgerRow } from "@/lib/omi";

const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  idx: 7, txid: "0xabc", type: "BUY", wallet: "OMIx", amount: 100, price_cents: 100, fee_cents: 50, total_cents: 10050,
  coins_after: 100, cash_after_cents: 989950, timestamp: "2026-01-01T00:00:00.000Z", prev_hash: "00", ...over,
});

describe("dollars", () => {
  it("formats integer cents exactly", () => {
    expect([0, 5, 50, 100, 10050, 123456, 1000000].map(dollars)).toEqual(["0.00", "0.05", "0.50", "1.00", "100.50", "1234.56", "10000.00"]);
  });
});

describe("rowsToCsv", () => {
  it("writes readable headers and one line per row, with dollar amounts", () => {
    const lines = rowsToCsv([row()]).trim().split("\r\n");
    expect(lines[0]).toBe("Transaction ID,Type,Amount (OMI),Price (USD),Fee (USD),Total (USD),OMI balance after,USD balance after,Time (UTC)");
    expect(lines[1]).toBe("0xabc,BUY,100,1.00,0.50,100.50,100,9899.50,2026-01-01T00:00:00.000Z");
  });
  it("neutralises formula injection and quotes commas", () => {
    expect(rowsToCsv([row({ txid: "=HYPERLINK(1)" })])).toContain("'=HYPERLINK(1)");
    expect(rowsToCsv([row({ type: 'a,"b' })])).toContain('"a,""b"');
  });
});
