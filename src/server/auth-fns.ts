// Sign-in server functions. Handlers load server-only modules lazily so none of it reaches the browser.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { emailSchema, passwordSchema } from "@/lib/auth";

const email = emailSchema.transform((e) => e.toLowerCase());
const tokenSchema = z.string().min(20).max(100);

export type PublicUser = { id: string; email: string; email_confirmed_at: string | null };

export const getCurrentUser = createServerFn({ method: "GET" }).handler(async (): Promise<PublicUser | null> => {
  const { currentUser } = await import("./auth.server");
  return currentUser();
});

export const signUpFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ email, password: passwordSchema }))
  .handler(async ({ data }): Promise<{ ok: true; user: PublicUser | null }> => {
    const a = await import("./auth.server"); const { sql } = await import("./db.server"); const { sendMail, siteUrl } = await import("./mail.server");
    await a.throttle(`signup:ip:${a.clientIp()}`, 3600, 10);
    await a.throttle(`signup:email:${a.emailKey(data.email)}`, 3600, 3);
    const hash = await a.hashPassword(data.password);
    const direct = !a.requireEmailConfirmation();
    const rows = await sql()`insert into auth.users (email, encrypted_password, email_confirmed_at)
      values (${data.email}, ${hash}, case when ${direct}::boolean then now() else null end)
      on conflict (email) do nothing returning id, email, email_confirmed_at`;
    const u = rows[0];
    if (direct) {
      // No email step: say plainly when the address is taken (this does reveal that it has an account), else sign in.
      if (!u) throw new a.AuthError("EMAIL_TAKEN");
      await a.startSession(String(u["id"]));
      return { ok: true, user: { id: String(u["id"]), email: String(u["email"]), email_confirmed_at: String(u["email_confirmed_at"]) } };
    }
    // Same answer whether or not the address already had an account, so sign-up can't be used to look up emails.
    if (u) {
      const token = await a.createToken(String(u["id"]), "confirm", 60 * 24);
      await sendMail({ to: data.email, subject: "Confirm your Omicoin email", text: "Welcome to Omicoin. Confirm your email to finish creating your account:", link: `${siteUrl()}/confirm-email?token=${token}` }).catch(() => false);
    }
    return { ok: true, user: null };
  });

export const signInFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ email, password: z.string().min(1).max(200) }))
  .handler(async ({ data }): Promise<PublicUser> => {
    const a = await import("./auth.server"); const { sql } = await import("./db.server");
    await a.throttle(`signin:ip:${a.clientIp()}`, 60, 20);
    await a.throttle(`signin:email:${a.emailKey(data.email)}`, 900, 8);
    const rows = await sql()`select id, email, encrypted_password, email_confirmed_at from auth.users where email = ${data.email}`;
    const u = rows[0];
    if (!u) { await a.fakeVerify(data.password); throw new a.AuthError("INVALID_CREDENTIALS"); }
    if (!(await a.verifyPassword(data.password, String(u["encrypted_password"])))) throw new a.AuthError("INVALID_CREDENTIALS");
    if (!u["email_confirmed_at"]) throw new a.AuthError("EMAIL_NOT_CONFIRMED");
    await sql()`update auth.users set last_sign_in_at = now() where id = ${u["id"]}`;
    await a.startSession(String(u["id"]));
    return { id: String(u["id"]), email: String(u["email"]), email_confirmed_at: String(u["email_confirmed_at"]) };
  });

export const signOutFn = createServerFn({ method: "POST" }).handler(async () => {
  const { endSession } = await import("./auth.server");
  await endSession();
  return { ok: true as const };
});

export const resendConfirmationFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ email }))
  .handler(async ({ data }) => {
    const a = await import("./auth.server"); const { sql } = await import("./db.server"); const { sendMail, siteUrl } = await import("./mail.server");
    await a.throttle(`resend:ip:${a.clientIp()}`, 3600, 10);
    await a.throttle(`resend:email:${a.emailKey(data.email)}`, 3600, 3);
    const rows = await sql()`select id from auth.users where email = ${data.email} and email_confirmed_at is null`;
    if (rows[0]) {
      const token = await a.createToken(String(rows[0]["id"]), "confirm", 60 * 24);
      await sendMail({ to: data.email, subject: "Confirm your Omicoin email", text: "Confirm your email to finish creating your account:", link: `${siteUrl()}/confirm-email?token=${token}` }).catch(() => false);
    }
    return { ok: true as const };
  });

export const requestPasswordResetFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ email }))
  .handler(async ({ data }) => {
    const a = await import("./auth.server"); const { sql } = await import("./db.server"); const { sendMail, siteUrl } = await import("./mail.server");
    await a.throttle(`reset:ip:${a.clientIp()}`, 3600, 10);
    await a.throttle(`reset:email:${a.emailKey(data.email)}`, 3600, 3);
    const rows = await sql()`select id from auth.users where email = ${data.email}`;
    if (rows[0]) {
      const token = await a.createToken(String(rows[0]["id"]), "recover", 60);
      await sendMail({ to: data.email, subject: "Reset your Omicoin password", text: "Choose a new password (this link works once and expires in one hour):", link: `${siteUrl()}/reset-password?token=${token}` }).catch(() => false);
    }
    return { ok: true as const };
  });

/** Confirms the email behind a one-time link and signs that browser in. */
export const confirmEmailFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: tokenSchema }))
  .handler(async ({ data }): Promise<PublicUser> => {
    const a = await import("./auth.server"); const { sql } = await import("./db.server");
    await a.throttle(`confirm:ip:${a.clientIp()}`, 600, 30);
    const uid = await a.consumeToken(data.token, "confirm");
    if (!uid) throw new a.AuthError("TOKEN_INVALID");
    const rows = await sql()`update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = ${uid} returning id, email, email_confirmed_at`;
    const u = rows[0]; if (!u) throw new a.AuthError("TOKEN_INVALID");
    await a.startSession(uid);
    return { id: String(u["id"]), email: String(u["email"]), email_confirmed_at: String(u["email_confirmed_at"]) };
  });

/** Sets a new password from a one-time reset link, signs out every other session, signs this browser in. */
export const resetPasswordFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ token: tokenSchema, password: passwordSchema }))
  .handler(async ({ data }): Promise<PublicUser> => {
    const a = await import("./auth.server"); const { sql } = await import("./db.server");
    await a.throttle(`resetdo:ip:${a.clientIp()}`, 600, 20);
    const uid = await a.consumeToken(data.token, "recover");
    if (!uid) throw new a.AuthError("TOKEN_INVALID");
    const hash = await a.hashPassword(data.password);
    const rows = await sql()`update auth.users set encrypted_password = ${hash}, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = ${uid} returning id, email, email_confirmed_at`;
    const u = rows[0]; if (!u) throw new a.AuthError("TOKEN_INVALID");
    await sql()`delete from auth.sessions where user_id = ${uid}`;
    await a.startSession(uid);
    return { id: String(u["id"]), email: String(u["email"]), email_confirmed_at: String(u["email_confirmed_at"]) };
  });
