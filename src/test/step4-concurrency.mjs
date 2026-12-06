// Step 4 acceptance against the LOCAL Docker database: 50+ truly concurrent trades from several
// temporary confirmed accounts, plus idempotency, stale-price and failure checks.
// Trades go through the same transaction contract the web server uses (SET LOCAL ROLE authenticated +
// the verified user id), over a pool of real connections as the low-privilege omicoin_app login.
//
// Run:  node src/test/step4-concurrency.mjs
// Needs: docker compose -f docker/docker-compose.yml up -d, DATABASE_URL in .env, Node 20+.
//
// Safety: it appends real rows to the ledger, so it ALWAYS finishes with a guarded tail-only cleanup
// in one transaction. The cleanup aborts (and removes nothing) unless
//   1. every row after the original head belongs to this run's temporary accounts and wallets, and
//   2. the original rows hash (md5 of their text) to exactly what was recorded before the run.
// After cleanup it re-checks that the original rows, treasury and chain are byte-for-byte unchanged.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import postgres from "postgres";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const env = Object.fromEntries(
  readFileSync(fileURLToPath(new URL("../../.env", import.meta.url)), "utf8")
    .split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]),
);
if (!env.DATABASE_URL) throw new Error("Missing DATABASE_URL in .env");
const pool = postgres(env.DATABASE_URL, { max: 25, onnotice: () => {}, types: { bigint: { to: 20, from: [20], parse: Number, serialize: String } } });

const USERS = 6, WAVE_A = 50, UUID = /^[0-9a-f-]{36}$/;
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`); };

function psql(sql) {
  return execFileSync("docker", ["exec", "-i", "omicoin-pg", "psql", "-U", "postgres", "-d", "omicoin", "-At", "-v", "ON_ERROR_STOP=1", "-q"], { input: sql, encoding: "utf8" }).trim();
}
const q1 = (sql) => psql(sql).split("\n").pop();

// Same contract as src/server/db.server.ts asRole(): one transaction, signed-in role, verified user id.
async function rpc(fn, args, user) {
  const names = Object.keys(args);
  const call = `public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`;
  try {
    const json = await pool.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx.unsafe("SET LOCAL statement_timeout = '8s'");
      await tx.unsafe("SET LOCAL lock_timeout = '8s'");
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: user.id, role: "authenticated" })}, true)`;
      return (await tx.unsafe(`select ${call} as r`, names.map((n) => args[n])))[0].r;
    });
    return { status: 200, json };
  } catch (e) { return { status: 400, json: { message: e.message } }; }
}
const trade = (u, type, amount, pv, key = randomUUID()) => rpc("execute_trade", { p_type: type, p_amount: amount, p_price_version_id: pv, p_idempotency_key: key }, u);

// ---- snapshot of everything the test must leave untouched ----
const snap = (() => {
  const head = Number(q1("select max(idx) from public.ledger"));
  return {
    head,
    count: Number(q1("select count(*) from public.ledger")),
    hash: q1(`select md5(string_agg(t::text, '|' order by idx)) from public.ledger t where idx <= ${head}`),
    treasury: BigInt(q1("select coins from public.treasury where id = 1")),
    prices: Number(q1("select count(*) from public.price_versions")),
    audit: Number(q1("select count(*) from public.audit_log")),
    tradingOn: q1("select trading_enabled from public.coin_config where id = 1") === "t",
  };
})();
console.log(`Snapshot: head idx ${snap.head}, ${snap.count} rows, treasury ${snap.treasury}`);
if (!snap.tradingOn) throw new Error("Trading is paused. Resume it before running this test.");

const users = [];
let cleanedUp = false;

async function cleanup() {
  if (cleanedUp) return; cleanedUp = true;
  const ids = users.map((u) => u.id).filter((i) => UUID.test(i));
  if (ids.length === 0) return;
  const list = ids.map((i) => `'${i}'`).join(",");
  console.log("\nCleanup: guarded tail-only removal ...");
  psql(`
BEGIN;
SELECT pg_advisory_xact_lock(778899);
DO $$
DECLARE temp_users uuid[] := ARRAY[${list}]::uuid[]; temp_wallets text[]; net bigint; stray bigint; h text; deleted bigint;
BEGIN
  SELECT array_agg(address) INTO temp_wallets FROM public.wallets WHERE user_id = ANY(temp_users);
  -- Guard 1: nothing after the original head may belong to anyone else.
  SELECT count(*) INTO stray FROM public.ledger
    WHERE idx > ${snap.head} AND NOT (created_by = ANY(temp_users) AND wallet = ANY(COALESCE(temp_wallets, ARRAY[]::text[])) AND type IN ('BUY','SELL'));
  IF stray > 0 THEN RAISE EXCEPTION 'ABORT: % row(s) after the original head are not from this test', stray; END IF;
  -- Guard 2: original rows are exactly as recorded.
  SELECT md5(string_agg(t::text, '|' ORDER BY idx)) INTO h FROM public.ledger t WHERE idx <= ${snap.head};
  IF h IS DISTINCT FROM '${snap.hash}' THEN RAISE EXCEPTION 'ABORT: original ledger rows changed during the test'; END IF;
  SELECT COALESCE(sum(CASE type WHEN 'BUY' THEN amount ELSE -amount END), 0), count(*) INTO net, deleted FROM public.ledger WHERE idx > ${snap.head};
  ALTER TABLE public.ledger DISABLE TRIGGER ledger_append_only;
  DELETE FROM public.ledger WHERE idx > ${snap.head};
  ALTER TABLE public.ledger ENABLE TRIGGER ledger_append_only;
  UPDATE public.treasury SET coins = coins + net WHERE id = 1;
  IF (SELECT coins FROM public.treasury WHERE id = 1) <> ${snap.treasury} THEN RAISE EXCEPTION 'ABORT: treasury does not return to its original value'; END IF;
  DELETE FROM public.trade_requests WHERE user_id = ANY(temp_users);
  DELETE FROM public.trade_rate WHERE user_id = ANY(temp_users);
  DELETE FROM public.wallets WHERE user_id = ANY(temp_users);
  SELECT md5(string_agg(t::text, '|' ORDER BY idx)) INTO h FROM public.ledger t;
  IF h IS DISTINCT FROM '${snap.hash}' OR (SELECT count(*) FROM public.ledger) <> ${snap.count} THEN RAISE EXCEPTION 'ABORT: ledger differs from the snapshot after cleanup'; END IF;
  RAISE NOTICE 'removed % test rows', deleted;
END $$;
COMMIT;`);
  psql(`delete from auth.users where id in (${list})`);
  const after = {
    count: Number(q1("select count(*) from public.ledger")),
    hash: q1("select md5(string_agg(t::text, '|' order by idx)) from public.ledger t"),
    treasury: BigInt(q1("select coins from public.treasury where id = 1")),
    prices: Number(q1("select count(*) from public.price_versions")),
    leftover: Number(q1(`select count(*) from auth.users where id in (${list})`)) + Number(q1(`select count(*) from public.wallets where user_id in (${list})`)),
    chain: q1("select (verify_ledger())::jsonb->>'ok'"),
  };
  check("cleanup: ledger rows byte-for-byte identical to the snapshot", after.hash === snap.hash && after.count === snap.count);
  check("cleanup: treasury back to its original value", after.treasury === snap.treasury);
  check("cleanup: price history untouched", after.prices === snap.prices);
  check("cleanup: temporary accounts and wallets removed", after.leftover === 0);
  check("cleanup: chain still verifies", after.chain === "true");
}

try {
  // ---- temporary confirmed accounts, each with its own wallet ----
  const stamp = Date.now();
  for (let i = 0; i < USERS; i++) {
    const id = randomUUID(); users.push({ id });
    psql(`insert into auth.users (id, email, encrypted_password, email_confirmed_at) values ('${id}', 'conc-${stamp}-${i}@omicoin.test', 'not-a-login', now())`);
    const w = await rpc("create_wallet", {}, users[i]);
    if (w.status >= 300) throw new Error(`create_wallet failed: ${JSON.stringify(w.json)}`);
  }
  check(`created ${USERS} temporary confirmed accounts with wallets`, users.length === USERS);

  const pv = Number(q1("select id from public.price_versions order by effective_from desc, id desc limit 1"));
  const startCount = Number(q1("select count(*) from public.ledger"));

  // ---- Wave A: 50 simultaneous BUY 1 ----
  const t0 = Date.now();
  const waveA = await Promise.all(Array.from({ length: WAVE_A }, (_, i) => trade(users[i % USERS], "BUY", 1, pv)));
  const okA = waveA.filter((r) => r.json?.ok === true);
  check(`wave A: ${WAVE_A} concurrent buys all succeeded`, okA.length === WAVE_A, `(${Date.now() - t0} ms, ${waveA.length - okA.length} failed)`);
  const idxA = okA.map((r) => r.json.tx.idx).sort((a, b) => a - b);
  check("wave A: indexes are contiguous with no gap or duplicate", idxA.every((v, i) => v === snap.head + 1 + i));
  check("wave A: every transaction ID is unique", new Set(okA.map((r) => r.json.tx.txid)).size === WAVE_A);

  // ---- Idempotency: same key sent 5 times at once ----
  const key = randomUUID();
  const before = Number(q1("select count(*) from public.ledger"));
  const dup = await Promise.all(Array.from({ length: 5 }, () => trade(users[0], "BUY", 1, pv, key)));
  const ids = new Set(dup.filter((r) => r.json?.ok).map((r) => r.json.tx.txid));
  check("idempotency: 5 simultaneous retries create exactly one record", Number(q1("select count(*) from public.ledger")) === before + 1 && ids.size === 1);
  check("idempotency: the other 4 are flagged as replays", dup.filter((r) => r.json?.replayed === true).length === 4);

  // ---- Stale price writes nothing ----
  const c1 = Number(q1("select count(*) from public.ledger"));
  const stale = await trade(users[1], "BUY", 1, pv + 999999);
  check("stale price: PRICE_CHANGED with a fresh quote", stale.json?.code === "PRICE_CHANGED" && stale.json?.quote?.ok === true);
  check("stale price: nothing was written", Number(q1("select count(*) from public.ledger")) === c1);

  // ---- Failures write nothing ----
  const fails = await Promise.all([
    trade(users[2], "SELL", 1_000_000, pv), trade(users[2], "BUY", 0, pv), trade(users[2], "BUY", 2_000_000, pv),
  ]);
  check("failures: INSUFFICIENT_COINS / INVALID_AMOUNT codes returned", fails[0].json?.code === "INSUFFICIENT_COINS" && fails[1].json?.code === "INVALID_AMOUNT" && fails[2].json?.code === "INVALID_AMOUNT");
  check("failures: nothing was written", Number(q1("select count(*) from public.ledger")) === c1);

  // ---- Wave B: 48 simultaneous mixed buys and sells ----
  const waveB = await Promise.all(Array.from({ length: 48 }, (_, i) => trade(users[i % USERS], i % 2 ? "SELL" : "BUY", 1, pv)));
  const okB = waveB.filter((r) => r.json?.ok === true);
  check("wave B: 48 concurrent mixed buys and sells all succeeded", okB.length === 48, `(${48 - okB.length} failed)`);

  // ---- Whole-chain checks over everything this run wrote ----
  const rows = JSON.parse(q1(`select coalesce(jsonb_agg(to_jsonb(t) order by idx), '[]'::jsonb) from (select * from public.ledger where idx >= ${snap.head} order by idx) t`));
  const hex = (s) => createHash("sha256").update(s, "utf8").digest("hex");
  let chainOk = true;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i], p = rows[i - 1];
    const pre = JSON.stringify([r.idx, r.type, r.wallet, r.amount, r.price_cents, r.fee_cents, r.total_cents, r.coins_after, r.cash_after_cents, r.timestamp, r.prev_hash]);
    if (r.idx !== p.idx + 1 || r.prev_hash !== p.txid.slice(2) || `0x${hex(pre)}` !== r.txid) { chainOk = false; break; }
  }
  const expectedRows = WAVE_A + 1 + okB.length;
  check("chain: independent recompute of every new record and link passes", chainOk && rows.length - 1 === expectedRows, `(${rows.length - 1} new rows)`);
  check("chain: server-side verify_ledger passes", q1("select (verify_ledger())::jsonb->>'ok'") === "true");
  check("chain: no records beyond the expected count", Number(q1("select count(*) from public.ledger")) === startCount + expectedRows);

  // ---- Conservation: coins and cash add up exactly ----
  const list = users.map((u) => `'${u.id}'`).join(",");
  const [coins, cash] = q1(`select coalesce(sum(coins),0) || '|' || coalesce(sum(cash_cents),0) from public.wallets where user_id in (${list})`).split("|").map(BigInt);
  const net = BigInt(q1(`select coalesce(sum(case type when 'BUY' then amount else -amount end),0) from public.ledger where idx > ${snap.head}`));
  const cashFlow = BigInt(q1(`select coalesce(sum(case type when 'BUY' then -total_cents else total_cents end),0) from public.ledger where idx > ${snap.head}`));
  const treasuryNow = BigInt(q1("select coins from public.treasury where id = 1"));
  const start = BigInt(env.STARTING_CASH ?? q1("select starting_cash_cents from public.coin_config where id = 1"));
  check("conservation: wallet coins equal net coins bought", coins === net);
  check("conservation: treasury fell by exactly the same amount", snap.treasury - treasuryNow === net);
  check("conservation: wallet cash equals starting cash plus every cash flow", cash === start * BigInt(USERS) + cashFlow);
} catch (e) {
  check("test run completed without an unexpected error", false, String(e.message ?? e));
} finally {
  try { await cleanup(); } catch (e) { check("cleanup completed", false, String(e.message ?? e)); console.error("\nCleanup did NOT complete. Nothing was removed. Inspect before re-running.\n"); }
}

await pool.end();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed${failed ? `, ${failed} FAILED` : ""}.`);
process.exit(failed ? 1 : 0);
