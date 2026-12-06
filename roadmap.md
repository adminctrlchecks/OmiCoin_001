# Step 4 — quote then execute
- [x] Audit the existing engine and connect server quotes to the trade screen.
- [x] Verify atomic execution, price changes, retry keys and user-scoped limits. (`src/test/step4-concurrency.mjs`, 22/22 checks)
- [x] Run fee/hash vectors, 50 concurrent trades and no-write rejection tests.
- [x] Remove only test data, preserving the original ledger and price history. (guarded tail-only cleanup, byte-for-byte check)
- [x] Record results and remaining limitations. (README: Tests and Known gaps)
- [x] Confirm custom rate-limit tradeoff: 30 attempts per user per UTC minute.