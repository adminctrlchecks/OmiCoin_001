import { describe, it, expect } from "vitest";
import { GENESIS_PREV, preimage, sha256Hex, verifyRows, type LedgerRow } from "@/lib/omi";

async function make(idx: number, prev: string, over: Partial<LedgerRow> = {}): Promise<LedgerRow> {
  const base: LedgerRow = {
    idx, txid: "", type: idx === 0 ? "GENESIS" : "BUY", wallet: idx === 0 ? "OMI-GENESIS" : "OMIaaaa", amount: idx === 0 ? 0 : 10,
    price_cents: 100, fee_cents: idx === 0 ? 0 : 5, total_cents: idx === 0 ? 0 : 1005, coins_after: idx === 0 ? 0 : 10 * idx,
    cash_after_cents: idx === 0 ? 0 : 1000000 - 1005 * idx, timestamp: `2026-01-01T00:00:0${idx}.000Z`, prev_hash: prev, currency: "USD", ...over,
  };
  base.txid = `0x${await sha256Hex(preimage(base))}`;
  return base;
}
async function chain(n: number) {
  const rows: LedgerRow[] = [];
  let prev = GENESIS_PREV;
  for (let i = 0; i < n; i++) { const r = await make(i, prev); rows.push(r); prev = r.txid.slice(2); }
  return rows;
}

describe("verifyRows (browser-side chain check)", () => {
  it("accepts a valid chain", async () => {
    expect(await verifyRows(await chain(5))).toEqual({ ok: true, checked: 5 });
  });
  it("accepts a slice that does not start at genesis", async () => {
    expect((await verifyRows((await chain(6)).slice(2))).ok).toBe(true);
  });
  it("pinpoints a tampered field", async () => {
    const rows = await chain(5);
    rows[3] = { ...rows[3]!, amount: 9999 };
    const r = await verifyRows(rows);
    expect(r.ok).toBe(false);
    expect(r.badIndex).toBe(3);
  });
  it("pinpoints a broken link even if the row re-hashes", async () => {
    const rows = await chain(5);
    const forged = await make(2, "f".repeat(64));
    rows[2] = forged;
    const r = await verifyRows(rows);
    expect(r).toMatchObject({ ok: false, badIndex: 2 });
  });
  it("detects a missing record", async () => {
    const rows = await chain(5);
    rows.splice(2, 1);
    expect(await verifyRows(rows)).toMatchObject({ ok: false, badIndex: 3 });
  });
});
