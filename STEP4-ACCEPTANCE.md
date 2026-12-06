# Step 4 — acceptance report

Omicoin is a simulated demo coin. No real money is involved and it is not an investment.

## Existing engine: exact differences

Kept: confirmed-account wallet ownership; integer cents and coins; half-up fees in basis points; atomic wallet/treasury transfers; fixed supply; the shared ledger advisory lock; server timestamps; the unchanged SQL/TypeScript preimage; append-only ledger and price history.

Previously missing:
- Read-only server quotes, price-version selection and a 30-second validity timestamp. The screen calculated estimates locally.
- Two-phase execution and a PRICE_CHANGED response carrying the replacement quote. The old function silently used the latest price at execution.
- Durable per-user idempotency keys. Retrying an old order could execute again.
- Stable error codes and clear code-specific messages; the old function returned exceptions.
- A persistent application-level trade-attempt limit.
- Recovery after a committed order's response is lost, including after reloading the tab.

The retired `trade(type,amount)` function is replaced by `get_quote(type,amount)` and `execute_trade(type,amount,price_version_id,idempotency_key)`. No wallet address or secret is accepted as an execution input.

## Acceptance criteria

| Requirement | Result | Evidence |
|---|---|---|
| Read-only quote, all fields, approximately 30 seconds | PASS | Rollback test checked exact cents, version, basis points and 29.99–30.01 seconds; balances, treasury, ledger and request/counter tables unchanged. |
| Atomic account-owned execution, locked rows, fixed supply | PASS | Real signed-in orders; correct owner metadata, balance changes, supply transfer and contiguous ledger indices. Settings remain locked through commit. |
| Idempotency, unique per user | PASS | Lost HTTP response followed by reload and retry produced one record and the original txid. Ten concurrent completed retries returned the same row. The same key used by two accounts produced two independent orders. |
| Typed financial, pause, amount, price and rate errors | PASS | Rollback tests checked each required code. Oversell error was also displayed through the real trade screen without inserting a record. |
| Per-user application rate limit | PASS | Attempts 1–30 accepted for validation; attempt 31 returned RATE_LIMITED without trading. Completed retries still returned their result after the limit was reached. |
| Minimal quote/execute screen upgrade | PASS | Server quotes, validity time, replacement-price confirmation, loading states, code-specific errors and retry recovery; no Step 6 redesign. |

## Requested proofs

1. **PASS — four buys**

| Buy amount | Fee, cents | Total, cents | Coins after | Cash after, cents |
|---:|---:|---:|---:|---:|
| 100 | 50 | 10,050 | 100 | 989,950 |
| 200 | 100 | 20,100 | 300 | 969,850 |
| 500 | 250 | 50,250 | 800 | 919,600 |
| 1,000 | 500 | 100,500 | 1,800 | 819,100 |

Each buy had a distinct txid. The same values passed both the database rollback assertions and real signed-in UI flow.

2. **PASS — 50 concurrent trades:** 25 orders from each of two temporary confirmed users, with the production 30/minute limit unchanged. All 50 succeeded, with 50 distinct txids and contiguous indices **6–55**. Verification passed across all **56** records, including the original two records and the four preceding test buys. All hashes and previous-hash links were independently recomputed from the exact preimage array.

3. **PASS — retry:** one intentionally lost successful response, then a tab reload and a retry with the original key, created exactly one transaction. Ten concurrent same-key replays did not insert more rows or consume another attempt.

4. **PASS — price changed:** a rollback-only admin price change from 100 to 101 cents caused the old-version execution to return PRICE_CHANGED and a replacement quote at 101 cents. No balance, treasury, ledger or success-key changes occurred.

5. **PASS — rejected orders:** insufficient coins, cash, treasury supply, invalid amount and paused trading left all financial state unchanged. Failed attempts intentionally update only the rate counter, consistent with the approved rule.

6. **PASS — brief hash vectors:**
   - GENESIS: `0xba054f98e7165e0c3e56f1e633d797f9dedbffa20de52032adf1713455193b14`
   - BUY: `0x5908c4cc65a42482675da03decf40e7edd4aa4a80f7a29487905a170f901b9b9`

The existing fee/hash tests and new quote-contract tests passed. The 390px phone and 1068px current desktop trade layouts were separately verified after correcting an existing grid/table overflow. No browser page runtime errors occurred during the real flow.

## Cleanup proof

The rollback-only price, role, rate and order tests left no persistent test rows. The real concurrency flow added 54 transactions and 1,850 test coins; guarded cleanup removed only those temporary accounts' rows, keys and counters and returned their coins to the treasury. It would refuse cleanup if another user's trade appeared after the original ledger tail.

The original two ledger rows were restored byte-for-byte, not regenerated:
- GENESIS: `0xc47c39fef40f3c0683d121b3d0e26e2b60f4ddb9da51549f3b3c445f8a888f59`
- Existing 100-OMI BUY: `0x1eb6925c25ef694cc17b9700a8eaf640ee3c4ea1774e2550ed41d82f70e4e095`

Final verification: `{ "ok": true, "checked": 2 }`. Treasury: **99,999,900 OMI**. Existing user wallet: **100 OMI** and **989,950 cents**. No temporary test retry keys remain. The cleanup itself is retained as an audit-log entry.

## Limits and open items

- Approved custom limit: **30 new execution attempts per user per UTC calendar minute**, including rejected attempts with a valid request key. Completed-order replays and read-only quotes are excluded. Minute boundaries can allow short bursts; this is not device/IP limiting. Guest sign-in remains disabled.
- The screen enforces the quote's 30-second review lifetime. The requested four-argument execute API checks the price version, not a signed quote-expiry token; server-enforced quote expiration would require an additional quote token or identifier.
- No required Step 4 feature remains blocked. The full trade-screen redesign is intentionally deferred to Step 6.
- The ZIP is source plus migrations and tests, not an export of live Cloud data, accounts, passwords or private credentials. Cloud services must be configured separately to run this source outside its current project.