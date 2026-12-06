// Server-only sign-in primitives: password hashing, sessions, one-time email tokens, rate limits.
import { createHash, randomBytes } from "node:crypto";
import { getCookie, setCookie, deleteCookie, getRequestIP } from "@tanstack/react-start/server";
import { asApp, sql, type Tx } from "./db.server";
import { hashPassword, verifyPassword } from "./password";
export { hashPassword, verifyPassword };

export const SESSION_COOKIE = "omicoin_session";
const SESSION_DAYS = 30, SESSION_MAX_DAYS = 90;
const sha256 = (s: string) => createHash("sha256").update(s).digest();

export class AuthError extends Error {
  constructor(public code: "INVALID_CREDENTIALS" | "EMAIL_NOT_CONFIRMED" | "EMAIL_TAKEN" | "RATE_LIMITED" | "TOKEN_INVALID" | "UNAUTHENTICATED") { super(code); }
}

/**
 * Email confirmation is ON unless REQUIRE_EMAIL_CONFIRMATION is exactly "false". While it is off (no mail provider
 * yet), sign-up stores the account as already confirmed and signs the browser in; turn it back on when SMTP exists.
 */
export const requireEmailConfirmation = () => process.env["REQUIRE_EMAIL_CONFIRMATION"] !== "false";

// ---- passwords: see ./password.ts ---------------------------------------------------------------------
let dummy: Promise<string> | undefined;
/** Burns the same time as a real check so an unknown email can't be told apart by speed. */
export async function fakeVerify(pw: string) { dummy ??= hashPassword("not-a-real-password"); await verifyPassword(pw, await dummy); }

// ---- rate limits (persisted, per UTC window) -----------------------------------------------------------
export function clientIp(): string { return getRequestIP({ xForwardedFor: true }) ?? "unknown"; }
export const emailKey = (email: string) => createHash("sha256").update(email).digest("hex").slice(0, 32);

/** Counts one hit; throws RATE_LIMITED once a bucket passes `max` inside the window. */
export async function throttle(bucket: string, windowSeconds: number, max: number) {
  const rows = await sql()`
    insert into auth.throttle (bucket, window_start, hits)
    values (${bucket}, to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}) * ${windowSeconds}), 1)
    on conflict (bucket, window_start) do update set hits = auth.throttle.hits + 1
    returning hits`;
  if (Number(rows[0]?.["hits"]) > max) throw new AuthError("RATE_LIMITED");
  if (Math.random() < 0.02) await sql()`delete from auth.throttle where window_start < now() - interval '2 days'`;
}

// ---- sessions ------------------------------------------------------------------------------------------
export interface SessionUser { id: string; email: string; email_confirmed_at: string | null }

export async function startSession(userId: string, tx?: Tx) {
  const token = randomBytes(32).toString("base64url");
  const q = tx ?? sql();
  await q`insert into auth.sessions (user_id, token_hash, expires_at) values (${userId}, ${sha256(token)}, now() + ${SESSION_DAYS + " days"}::interval)`;
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env["NODE_ENV"] === "production", path: "/", maxAge: SESSION_DAYS * 86400,
  });
}

export async function currentUser(): Promise<SessionUser | null> {
  const token = getCookie(SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const rows = await sql()`
    select u.id, u.email, u.email_confirmed_at, s.id as sid, s.last_seen_at
    from auth.sessions s join auth.users u on u.id = s.user_id
    where s.token_hash = ${sha256(token)} and s.expires_at > now() and s.created_at > now() - ${SESSION_MAX_DAYS + " days"}::interval`;
  const r = rows[0];
  if (!r) return null;
  if (Date.now() - new Date(String(r["last_seen_at"])).getTime() > 3600_000) {
    await sql()`update auth.sessions set last_seen_at = now(), expires_at = now() + ${SESSION_DAYS + " days"}::interval where id = ${r["sid"]}`;
  }
  return { id: String(r["id"]), email: String(r["email"]), email_confirmed_at: r["email_confirmed_at"] ? String(r["email_confirmed_at"]) : null };
}

export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw new AuthError("UNAUTHENTICATED");
  return u;
}

export async function endSession() {
  const token = getCookie(SESSION_COOKIE);
  if (token && token.length <= 100) await sql()`delete from auth.sessions where token_hash = ${sha256(token)}`;
  deleteCookie(SESSION_COOKIE, { path: "/" });
}

// ---- one-time email tokens -----------------------------------------------------------------------------
export async function createToken(userId: string, kind: "confirm" | "recover", minutes: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await asApp(async (tx) => {
    await tx`delete from auth.tokens where user_id = ${userId} and kind = ${kind} and used_at is null`;   // newest link only
    await tx`insert into auth.tokens (user_id, kind, token_hash, expires_at) values (${userId}, ${kind}, ${sha256(token)}, now() + ${minutes + " minutes"}::interval)`;
  });
  return token;
}
/** Spends a token exactly once; returns the user id or null. */
export async function consumeToken(token: string, kind: "confirm" | "recover"): Promise<string | null> {
  if (!token || token.length > 100) return null;
  const rows = await sql()`update auth.tokens set used_at = now()
    where token_hash = ${sha256(token)} and kind = ${kind} and used_at is null and expires_at > now() returning user_id`;
  return rows[0] ? String(rows[0]["user_id"]) : null;
}
