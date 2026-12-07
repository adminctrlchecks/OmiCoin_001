import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { feeFor, quote, maxAmount, preimage, sha256Hex, shortId, GENESIS_PREV } from "@/lib/omi";

describe("coin math", () => {
  it("buy of 100 OMI at $1.00 costs $100.50 with the 0.5% fee", () => {
    expect(quote("BUY", 100, 100, 50)).toEqual({ subtotal: 10000, fee: 50, total: 10050 });
  });
  it("sell of 1,000 OMI pays out subtotal minus fee", () => {
    expect(quote("SELL", 1000, 100, 50)).toEqual({ subtotal: 100000, fee: 500, total: 99500 });
  });
  it("max buy never exceeds cash including fee", () => {
    const n = maxAmount("BUY", 0, 1000000, 100, 50, 1000000);
    expect(quote("BUY", n, 100, 50).total).toBeLessThanOrEqual(1000000);
    expect(quote("BUY", n + 1, 100, 50).total).toBeGreaterThan(1000000);
  });
});

describe("transaction ID", () => {
  it("short ID is 0x plus the first 16 hex characters of the full ID", () => {
    const full = "0x16757f74e433c5d078bfba9cd80de8265deaa2a0bbfab19f2a8b4439d4898f73";
    expect(shortId(full)).toBe("0x16757f74e433c5d0");
    expect(full.startsWith(shortId(full))).toBe(true);
    expect(shortId(full)).toHaveLength(18);
  });
  it("matches the stored genesis txid produced by the database", async () => {
    const row = { idx: 0, txid: "", type: "GENESIS", wallet: "OMI-GENESIS", amount: 0, price_cents: 100, fee_cents: 0,
      total_cents: 0, coins_after: 0, cash_after_cents: 0, timestamp: "2026-12-04T17:29:02.524Z", prev_hash: GENESIS_PREV };
    const h = await sha256Hex(preimage(row));
    expect(h).toBe("2e850314ba94451b9747545a7f79c3b3b1ce57ad1c2c97be64e9cc876a653de1");
    expect(h).toBe(createHash("sha256").update(preimage(row)).digest("hex"));
  });
});

describe("fee rounding (basis points, half up)", () => {
  it("rounds exactly half a cent up", () => { expect(feeFor(100, 50)).toBe(1); }); // 0.5 cent -> 1
  it("rounds below half down", () => { expect(feeFor(99, 50)).toBe(0); });       // 0.495 cent -> 0
  it("200 OMI at $1.00 pays a $1.00 fee", () => { expect(quote("BUY", 200, 100, 50)).toEqual({ subtotal: 20000, fee: 100, total: 20100 }); });
});

describe("brief A5 test vectors", () => {
  const Z = "0".repeat(64);
  const g = { idx: 0, txid: "", type: "GENESIS", wallet: "OMI-GENESIS", amount: 0, price_cents: 100, fee_cents: 0, total_cents: 0,
    coins_after: 0, cash_after_cents: 0, timestamp: "2026-01-01T00:00:00.000Z", prev_hash: Z };
  it("genesis txid", async () => {
    expect("0x" + (await sha256Hex(preimage(g)))).toBe("0xba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14");
  });
  it("buy txid chains on genesis", async () => {
    const b = { idx: 1, txid: "", type: "BUY", wallet: "OMI" + "a".repeat(40), amount: 1000, price_cents: 100, fee_cents: 500,
      total_cents: 100500, coins_after: 1000, cash_after_cents: 899500, timestamp: "2026-01-01T00:00:01.000Z",
      prev_hash: "ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14" };
    expect("0x" + (await sha256Hex(preimage(b)))).toBe("0x5908c4cc65a42482675da03decf40e7edd4aa4a80f7a29487905a170f901b9b9");
    expect(b.fee_cents).toBe(feeFor(100000, 50));
  });
});
