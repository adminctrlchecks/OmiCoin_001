import { describe, it, expect } from "vitest";
import { rowsToCsv } from "@/lib/csv";
import { decimal } from "@/lib/omi";
import type { LedgerRow } from "@/lib/omi";

const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  idx: 7, txid: "0xabc", type: "BUY", wallet: "OMIx", amount: 100, price_cents: 100, fee_cents: 50, total_cents: 10050,
  coins_after: 100, cash_after_cents: 989950, timestamp: "2026-01-01T00:00:00.000Z", prev_hash: "00", currency: "USD", ...over,
});

describe("decimal", () => {
  it("formats integer minor units exactly", () => {
    expect([0, 5, 50, 100, 10050, 123456, 1000000].map((n) => decimal(n, 2))).toEqual(["0.00", "0.05", "0.50", "1.00", "100.50", "1234.56", "10000.00"]);
    expect([1, 1000, 10000000, 123456789].map((n) => decimal(n, 8))).toEqual(["0.00000001", "0.00001000", "0.10000000", "1.23456789"]);
  });
});

describe("rowsToCsv", () => {
  it("writes readable headers and one line per row, with dollar amounts", () => {
    const lines = rowsToCsv([row()]).trim().split("\r\n");
    expect(lines[0]).toBe("Transaction ID,Type,Currency,Amount (OMI),Price,Fee,Total,OMI balance after,Currency balance after,Time (UTC)");
    expect(lines[1]).toBe("0xabc,BUY,USD,100,1.00,0.50,100.50,100,9899.50,2026-01-01T00:00:00.000Z");
  });
  it("writes each record in its own currency's decimals", () => {
    const line = rowsToCsv([row({ currency: "BTC", price_cents: 1000, fee_cents: 500, total_cents: 100500, cash_after_cents: 9899500 })]).trim().split("\r\n")[1];
    expect(line).toBe("0xabc,BUY,BTC,100,0.00001000,0.00000500,0.00100500,100,0.09899500,2026-01-01T00:00:00.000Z");
  });
  it("neutralises formula injection and quotes commas", () => {
    expect(rowsToCsv([row({ txid: "=HYPERLINK(1)" })])).toContain("'=HYPERLINK(1)");
    expect(rowsToCsv([row({ type: 'a,"b' })])).toContain('"a,""b"');
  });
});
