"""Real signed-in acceptance flow; run only with two temporary confirmed accounts.

Save account one's Playwright state under /tmp/browser/step4/first-state.json,
then save a second confirmed test account to the path in SECOND_STATE.
The flow restores both sessions from those files; it never prints session tokens.
This test creates 54 trades: arrange the guarded test-only cleanup afterwards.
"""
import asyncio
import hashlib
import json
import os
import uuid
from pathlib import Path
from playwright.async_api import async_playwright, expect

BASE = "http://localhost:8080"
SHOTS = Path("/tmp/browser/step4/shots")
SHOTS.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=20000)
API = {}
AUTH_JS = """
  const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  const session = key ? JSON.parse(localStorage.getItem(key)) : null;
  if (!session?.access_token) throw new Error('Test session missing');
  const headers = {apikey: api.key, Authorization: 'Bearer '+session.access_token, 'Content-Type':'application/json'};
"""
RPC_JS = """async ([api, name, args]) => {""" + AUTH_JS + """
  const response = await fetch(api.origin+'/rest/v1/rpc/'+name, {method:'POST', headers, body:JSON.stringify(args)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'RPC failed');
  return data;
}"""
CONCURRENT_JS = """async ([api, version, keys]) => {""" + AUTH_JS + """
  return Promise.all(keys.map(async (key) => {
    const response = await fetch(api.origin+'/rest/v1/rpc/execute_trade', {method:'POST', headers, body:JSON.stringify({
      p_type:'BUY', p_amount:1, p_price_version_id:version, p_idempotency_key:key })});
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Trade failed');
    return data;
  }));
}"""

async def rpc(page, name, args):
    return await page.evaluate(RPC_JS, [API, name, args])

async def ledger_rows(page):
    return await page.evaluate("""async (api) => {""" + AUTH_JS + """
      const response = await fetch(api.origin+'/rest/v1/ledger?select=*&order=idx.asc', {headers});
      if(!response.ok) throw new Error('Ledger read failed');
      return response.json();
    }""", API)

async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        first = await browser.new_context(storage_state=os.environ.get("FIRST_STATE", "/tmp/browser/step4/first-state.json"))
        second = await browser.new_context(storage_state=os.environ.get("SECOND_STATE", "/tmp/browser/step4/second-state.json"))
        page = await first.new_page()
        page2 = await second.new_page()
        runtime_errors = []
        page.on("pageerror", lambda e: runtime_errors.append(str(e)))
        def discover_api(request):
            if "/rest/v1/" in request.url and request.headers.get("apikey"):
                API.update(origin=request.url.split("/rest/v1/")[0], key=request.headers["apikey"])
        page.on("request", discover_api)
        try:
            for p in [page, page2]:
                await p.goto(BASE + "/account")
                await expect(p.get_by_role("heading", name="Your account")).to_be_visible()
                await expect(p.locator("code").filter(has_text="OMI")).to_be_visible()
            print("PASS: two confirmed accounts opened Account with separate wallets")
            baseline = await ledger_rows(page)
            assert baseline and baseline[0]["type"] == "GENESIS", "A valid initial ledger is required"
            base_count = len(baseline)
            Path("/tmp/browser/step4/baseline-ledger.json").write_text(json.dumps(baseline))
            await page.goto(BASE + "/trade")
            await expect(page.get_by_role("button", name="Buy 100 OMI", exact=True)).to_be_enabled()

            # Commit a real order but deliberately lose its HTTP response.
            executed = []
            original_request = []
            async def lose_response(route):
                original_request.append(route.request.post_data_json)
                response = await route.fetch()
                result = await response.json()
                assert result["ok"] is True
                executed.append(result["tx"])
                await route.abort("failed")
            await page.route("**/rest/v1/rpc/execute_trade", lose_response)
            await page.get_by_role("button", name="Buy 100 OMI", exact=True).click()
            await expect(page.get_by_role("button", name="Retry order", exact=True)).to_be_enabled()
            await page.unroute("**/rest/v1/rpc/execute_trade", lose_response)
            # Reload recovers the exact pending key from this tab's storage.
            await page.reload()
            await expect(page.get_by_role("button", name="Retry order", exact=True)).to_be_enabled()
            await page.get_by_role("button", name="Retry order", exact=True).click()
            await expect(page.get_by_role("heading", name="Purchase confirmed")).to_be_visible()
            await expect(page.get_by_role("dialog").get_by_text(executed[0]["txid"], exact=True)).to_be_visible()
            await page.get_by_role("dialog").screenshot(path=str(SHOTS / "recovered-order.png"))
            assert len(await ledger_rows(page)) == len(baseline) + 1
            await page.get_by_role("button", name="Close", exact=True).click()
            print("PASS: lost response + reload + retry returned the original txid and created exactly one row")

            for amount in [200, 500, 1000]:
                await page.get_by_label("Amount", exact=True).fill(str(amount))
                await expect(page.get_by_role("button", name=f"Buy {amount:,} OMI", exact=True)).to_be_enabled()
                await page.get_by_role("button", name=f"Buy {amount:,} OMI", exact=True).click()
                await expect(page.get_by_role("heading", name="Purchase confirmed")).to_be_visible()
                await page.get_by_role("button", name="Close", exact=True).click()
            rows = (await ledger_rows(page))[base_count:]
            assert len(rows) == 4 and len({r["txid"] for r in rows}) == 4
            cash = 1000000
            coins = 0
            for row, amount, fee in zip(rows, [100, 200, 500, 1000], [50, 100, 250, 500]):
                coins += amount
                cash -= amount * 100 + fee
                assert row["amount"] == amount and row["fee_cents"] == fee
                assert row["cash_after_cents"] == cash and row["coins_after"] == coins
            await expect(page.get_by_text("$8,191.00", exact=True)).to_be_visible()
            await page.screenshot(path=str(SHOTS / "four-buys.png"))
            print("PASS: buys 100/200/500/1000; fees 50/100/250/500 cents; final 1800 OMI and $8191.00")

            replay_args = original_request[0]
            replayed = await asyncio.gather(*[rpc(page, "execute_trade", replay_args) for _ in range(10)])
            assert all(r["replayed"] and r["tx"]["txid"] == executed[0]["txid"] for r in replayed)
            assert len(await ledger_rows(page)) == base_count + 4
            print("PASS: 10 concurrent same-key retries returned the same row without new trades")

            quote = await rpc(page, "get_quote", {"p_type": "BUY", "p_amount": 1})
            version = quote["price_version_id"]
            shared_key = str(uuid.uuid4())
            keys1 = [shared_key] + [str(uuid.uuid4()) for _ in range(24)]
            keys2 = [shared_key] + [str(uuid.uuid4()) for _ in range(24)]
            groups = await asyncio.gather(
                page.evaluate(CONCURRENT_JS, [API, version, keys1]),
                page2.evaluate(CONCURRENT_JS, [API, version, keys2]),
            )
            results = groups[0] + groups[1]
            assert len(results) == 50 and all(r["ok"] for r in results), "All 50 must succeed at the production limit"
            assert len({r["tx"]["txid"] for r in results}) == 50
            assert sorted(r["tx"]["idx"] for r in results) == list(range(base_count+4, base_count+54))
            assert groups[0][0]["tx"]["wallet"] != groups[1][0]["tx"]["wallet"]
            assert not groups[0][0].get("replayed") and not groups[1][0].get("replayed")
            assert (await rpc(page, "verify_ledger", {})) == {"ok": True, "checked": base_count+54}
            print(f"PASS: 50 concurrent trades across 2 users; contiguous idx {base_count+4}–{base_count+53}; 50 unique txids; chain valid ({base_count+54} rows)")
            print("PASS: identical idempotency key used by two users creates two independent orders")

            # Verify every stored txid against the exact JS array preimage.
            all_rows = await ledger_rows(page)
            previous = "0" * 64
            for idx, row in enumerate(all_rows):
                fields = [row[k] for k in ["idx", "type", "wallet", "amount", "price_cents", "fee_cents", "total_cents", "coins_after", "cash_after_cents", "timestamp", "prev_hash"]]
                preimage = json.dumps(fields, separators=(",", ":"), ensure_ascii=False)
                assert row["idx"] == idx and row["prev_hash"] == previous
                assert "0x" + hashlib.sha256(preimage.encode()).hexdigest() == row["txid"]
                previous = row["txid"][2:]
            print(f"PASS: independently recomputed all {len(all_rows)} stored hashes and previous-hash links")

            # Oversell through the screen: typed error, no financial changes.
            await page.get_by_role("tab", name="Sell", exact=True).click()
            await page.get_by_label("Amount", exact=True).fill("1000000")
            await expect(page.get_by_role("button", name="Sell 1,000,000 OMI", exact=True)).to_be_enabled()
            await page.get_by_role("button", name="Sell 1,000,000 OMI", exact=True).click()
            await expect(page.get_by_text("You don't own enough OMI to sell that amount.", exact=True)).to_be_visible()
            assert len(await ledger_rows(page)) == base_count+54
            await page.screenshot(path=str(SHOTS / "oversell.png"))
            print("PASS: oversell typed error shown in the screen; no ledger row written")
            assert runtime_errors == [], runtime_errors

            await page.set_viewport_size({"width": 390, "height": 844})
            await page.screenshot(path=str(SHOTS / "mobile.png"))
            assert await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            print("PASS: trade screen fits a 390px-wide phone")
        except Exception:
            print("FAILED URL:", page.url)
            print(await page.locator("body").aria_snapshot())
            await page.screenshot(path=str(SHOTS / "failure.png"))
            raise
        finally:
            await browser.close()

asyncio.run(main())