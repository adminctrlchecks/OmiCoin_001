import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { CURRENCY_INFO, currencyName, currencyOrder, decimalsOf, feeFor, formatMoney, quote, maxAmount, money, preimage, registerCurrencies, sha256Hex, shortId, toUsdCents, unitPrice, GENESIS_PREV } from "@/lib/omi";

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
      total_cents: 0, coins_after: 0, cash_after_cents: 0, timestamp: "2026-12-04T17:29:02.524Z", prev_hash: GENESIS_PREV, currency: "USD" };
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
    coins_after: 0, cash_after_cents: 0, timestamp: "2026-01-01T00:00:00.000Z", prev_hash: Z, currency: "USD" };
  it("genesis txid", async () => {
    expect("0x" + (await sha256Hex(preimage(g)))).toBe("0xba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14");
  });
  it("buy txid chains on genesis", async () => {
    const b = { idx: 1, txid: "", type: "BUY", wallet: "OMI" + "a".repeat(40), amount: 1000, price_cents: 100, fee_cents: 500,
      total_cents: 100500, coins_after: 1000, cash_after_cents: 899500, timestamp: "2026-01-01T00:00:01.000Z",
      prev_hash: "ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14", currency: "USD" };
    expect("0x" + (await sha256Hex(preimage(b)))).toBe("0x5908c4cc65a42482675da03decf40e7edd4aa4a80f7a29487905a170f901b9b9");
    expect(b.fee_cents).toBe(feeFor(100000, 50));
  });
});

describe("currencies", () => {
  it("per-OMI price is (USD cents x units per USD + 50) div 100, like SQL get_quote", () => {
    expect(unitPrice(100, 100)).toBe(100);     // USD: the price itself
    expect(unitPrice(100, 8500)).toBe(8500);   // $1.00 at ₹85.00 = ₹85.00
    expect(unitPrice(100, 92)).toBe(92);       // €0.92
    expect(unitPrice(100, 1000)).toBe(1000);   // 1,000 satoshis
    expect(unitPrice(133, 92)).toBe(122);      // 122.36 -> 122
    expect(unitPrice(150, 1)).toBe(2);         // 1.5 -> 2 (half up)
  });
  it("quotes in a currency's minor units with the same fee rule", () => {
    expect(quote("BUY", 100, 100, 50, 8500)).toEqual({ subtotal: 850000, fee: 4250, total: 854250 });
    expect(quote("SELL", 300, 100, 50, 1000)).toEqual({ subtotal: 300000, fee: 1500, total: 298500 });
    expect(quote("BUY", 100, 100, 50)).toEqual(quote("BUY", 100, 100, 50, 100));
  });
  it("max buy in another currency never exceeds that balance", () => {
    const unit = unitPrice(100, 8500), cash = 85_000_000;
    const n = maxAmount("BUY", 0, cash, unit, 50, 1_000_000);
    expect(quote("BUY", n, unit, 50).total).toBeLessThanOrEqual(cash);
    expect(quote("BUY", n + 1, unit, 50).total).toBeGreaterThan(cash);
  });
  it("formats money from integer minor units", () => {
    expect(money(123450, "USD")).toBe("$1,234.50");
    expect(money(85000000, "INR")).toBe("₹850,000.00");
    expect(money(920000, "EUR")).toBe("€9,200.00");
    expect(money(1000000, "USDT")).toBe("10,000.00 USDT");
    expect(money(10000000, "BTC")).toBe("0.10000000 BTC");
    expect(money(1, "BTC")).toBe("0.00000001 BTC");
  });
  it("shows a currency added later with the display rules loaded from the database", () => {
    expect(money(123450, "GBP")).toBe("1,234.50 GBP");          // unknown yet: generic fallback
    registerCurrencies([
      ...Object.entries(CURRENCY_INFO).map(([code, c]) => ({ code, ...c })),
      { code: "GBP", name: "British pound", decimals: 2, prefix: "£", suffix: "" },
      { code: "JPY", name: "Japanese yen", decimals: 0, prefix: "¥", suffix: "" },
    ]);
    try {
      expect(money(123450, "GBP")).toBe("£1,234.50");
      expect(money(1234, "JPY")).toBe("¥1,234");
      expect([decimalsOf("JPY"), currencyName("GBP")]).toEqual([0, "British pound"]);
      expect(currencyOrder()).toEqual(["USD", "INR", "EUR", "USDT", "BTC", "GBP", "JPY"]);
      expect(money(10050, "USD")).toBe("$100.50");
    } finally {
      registerCurrencies(Object.entries(CURRENCY_INFO).map(([code, c]) => ({ code, ...c })));
    }
    expect(formatMoney(150, { decimals: 3, prefix: "", suffix: " TEST" })).toBe("0.150 TEST");
  });
  it("converts a balance to US cents at a rate, rounding down", () => {
    expect(toUsdCents(85000000, 8500)).toBe(1000000);
    expect(toUsdCents(10000000, 1000)).toBe(1000000);
    expect(toUsdCents(99, 92)).toBe(107);
  });
  it("a USD record hashes exactly as before; another currency appends its code", async () => {
    const base = { idx: 1, txid: "", type: "BUY", wallet: "OMI" + "a".repeat(40), amount: 100, price_cents: 8500, fee_cents: 4250,
      total_cents: 854250, coins_after: 100, cash_after_cents: 84145750, timestamp: "2026-01-01T00:00:01.000Z",
      prev_hash: "ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14" };
    expect(preimage({ ...base, currency: "USD" }).endsWith('"ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14"]')).toBe(true);
    const inr = preimage({ ...base, currency: "INR" });
    // Same vector as src/test/step10-currency-database.sql, so SQL ledger_preimage and this function stay identical.
    expect(inr).toBe('[1,"BUY","OMIaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",100,8500,4250,854250,100,84145750,"2026-01-01T00:00:01.000Z","ba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14","INR"]');
    expect("0x" + (await sha256Hex(inr))).toBe("0xdf98e28661b97605e234c7c0c7b62f17703149d4875bba37383ed2be09020d98");
  });
});
