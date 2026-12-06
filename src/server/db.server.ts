// Server-only database access. The web server logs in as ONE low-privilege role (omicoin_app) that
// owns nothing and can read nothing in public. For every request it opens a transaction, switches to
// the signed-out (anon) or signed-in (authenticated) role and records the verified user id, so the
// database's own grants, row-level security and SECURITY DEFINER functions decide what is allowed.
import postgres from "postgres";

export type DbRole = "anon" | "authenticated";
export type Tx = postgres.TransactionSql;

// "2026-12-06 18:11:20.277+00" -> "2026-12-06T18:11:20.277Z"
const isoFromPg = (x: string) => new Date(x.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).toISOString();

let client: postgres.Sql | undefined;
export function sql(): postgres.Sql {
  if (!client) {
    const url = process.env["DATABASE_URL"];
    if (!url) throw new Error("DATABASE_URL is not set.");
    client = postgres(url, {
      max: 20, idle_timeout: 20, connect_timeout: 10, onnotice: () => {},
      types: {
        // Money and coins are integer cents/coins, always below 2^53, so plain numbers are exact.
        bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: unknown) => String(x) },
        timestamptz: { to: 1184, from: [1114, 1184], parse: isoFromPg, serialize: (x: unknown) => (x instanceof Date ? x : new Date(String(x))).toISOString() },
      },
    });
  }
  return client;
}

const TIMEOUT = { anon: "3s", authenticated: "8s" } as const;

/** Runs `fn` inside one transaction as `role`, with `userId` visible to auth.uid(). */
export async function asRole<T>(role: DbRole, userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (role === "authenticated" && !userId) throw new Error("UNAUTHENTICATED");
  return sql().begin(async (tx) => {
    await tx.unsafe(`SET LOCAL ROLE ${role}`);                       // role is a fixed union, never user input
    await tx.unsafe(`SET LOCAL statement_timeout = '${TIMEOUT[role]}'`);
    await tx.unsafe(`SET LOCAL lock_timeout = '8s'`);
    const claims = JSON.stringify(userId ? { sub: userId, role } : { role });
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

/** Auth-layer statements (users, sessions, tokens, throttle) run as omicoin_app itself, no role switch. */
export async function asApp<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql().begin(async (tx) => fn(tx)) as Promise<T>;
}
