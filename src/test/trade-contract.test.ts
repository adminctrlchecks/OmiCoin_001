import { describe, expect, it } from "vitest";
import { quote } from "@/lib/omi";
import { pendingOrderSchema, quoteIsFresh, serverQuoteSchema, tradeMessage } from "@/lib/trade-contract";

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
  it("reads the currency and rate from a quote; older quotes mean USD", () => {
    const base = { ok: true, type: "BUY", amount: 100, price_version_id: 1, price_cents: 8500, fee_bps: 50,
      subtotal_cents: 850000, fee_cents: 4250, total_cents: 854250, valid_until: "2026-12-04T18:00:30.000Z" };
    const q = serverQuoteSchema.parse({ ...base, currency: "INR", fx_rate_id: 7, units_per_usd: 8500 });
    expect([q.currency, q.fx_rate_id, q.units_per_usd]).toEqual(["INR", 7, 8500]);
    expect(serverQuoteSchema.parse(base).currency).toBe("USD");
    expect(serverQuoteSchema.safeParse({ ...base, currency: "inr" }).success).toBe(false);
  });
  it("keeps an unresolved order's currency, and treats orders saved before currencies as USD", () => {
    const order = { userId: "u", type: "BUY", amount: 5, priceVersionId: 1, idempotencyKey: "6f1c1d3e-9a2b-4c5d-8e7f-0a1b2c3d4e5f" };
    expect(pendingOrderSchema.parse(order).currency).toBe("USD");
    expect(pendingOrderSchema.parse({ ...order, currency: "BTC", fxRateId: 9 })).toMatchObject({ currency: "BTC", fxRateId: 9 });
  });
  it("names the currency in balance and availability messages", () => {
    expect(tradeMessage("INSUFFICIENT_CASH", "EUR")).toBe("Your EUR balance isn't enough for this order, including the fee.");
    expect(tradeMessage("CURRENCY_UNAVAILABLE", "BTC")).toContain("BTC");
  });
  it("rejects fractional cents in a server quote", () => {
    expect(serverQuoteSchema.safeParse({ ok: true, type: "BUY", amount: 1, price_version_id: 1,
      price_cents: 100, fee_bps: 50, subtotal_cents: 100, fee_cents: 0.5, total_cents: 100.5,
      valid_until: "2026-12-04T18:00:30.000Z" }).success).toBe(false);
  });
});