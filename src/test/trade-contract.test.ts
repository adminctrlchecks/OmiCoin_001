import { describe, expect, it } from "vitest";
import { quote } from "@/lib/omi";
import { quoteIsFresh, serverQuoteSchema } from "@/lib/trade-contract";

describe("Step 4 quotes", () => {
  it.each([[100, 50, 10050], [200, 100, 20100], [500, 250, 50250], [1000, 500, 100500]])(
    "%i OMI has exact integer fee %i and total %i cents", (amount, fee, total) => {
      expect(quote("BUY", amount, 100, 50)).toEqual({ subtotal: amount * 100, fee, total });
    },
  );
  it("expires after 30 seconds, not at 29.999 seconds", () => {
    const start = Date.parse("2026-12-04T18:00:00.000Z");
    const q = serverQuoteSchema.parse({ ok: true, type: "BUY", amount: 100, price_version_id: 1,
      price_cents: 100, fee_bps: 50, subtotal_cents: 10000, fee_cents: 50, total_cents: 10050,
      valid_until: "2026-12-04T18:00:30.000Z" });
    expect(quoteIsFresh(q, start + 29999)).toBe(true);
    expect(quoteIsFresh(q, start + 30000)).toBe(false);
  });
  it("rejects fractional cents in a server quote", () => {
    expect(serverQuoteSchema.safeParse({ ok: true, type: "BUY", amount: 1, price_version_id: 1,
      price_cents: 100, fee_bps: 50, subtotal_cents: 100, fee_cents: 0.5, total_cents: 100.5,
      valid_until: "2026-12-04T18:00:30.000Z" }).success).toBe(false);
  });
});