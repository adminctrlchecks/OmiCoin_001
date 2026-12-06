import { describe, it, expect } from "vitest";
import { rowsToCsv } from "@/lib/csv";
import type { LedgerRow } from "@/lib/omi";

const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  idx: 7, txid: "0xabc", type: "BUY", wallet: "OMIx", amount: 100, price_cents: 100, fee_cents: 50, total_cents: 10050,
  coins_after: 100, cash_after_cents: 989950, timestamp: "2026-01-01T00:00:00.000Z", prev_hash: "00", ...over,
});

describe("rowsToCsv", () => {
  it("writes a header and one line per row, in integer units", () => {
    const lines = rowsToCsv([row()]).trim().split("\r\n");
    expect(lines[0]).toBe("idx,txid,type,amount,price_cents,fee_cents,total_cents,coins_after,cash_after_cents,timestamp");
    expect(lines[1]).toBe("7,0xabc,BUY,100,100,50,10050,100,989950,2026-01-01T00:00:00.000Z");
  });
  it("neutralises formula injection and quotes commas", () => {
    expect(rowsToCsv([row({ txid: "=HYPERLINK(1)" })])).toContain("'=HYPERLINK(1)");
    expect(rowsToCsv([row({ type: 'a,"b' })])).toContain('"a,""b"');
  });
});
