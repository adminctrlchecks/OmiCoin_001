import { z } from "zod";

export const emailSchema = z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address.").max(255);
export const passwordSchema = z.string().min(8, "Use at least 8 characters.").max(72, "Use at most 72 characters.");
export const signInSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password.") });
export const signUpSchema = z.object({ email: emailSchema, password: passwordSchema });
export const newPasswordSchema = z.object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "The passwords do not match.", path: ["confirm"] });
export const displayNameSchema = z.string().trim().min(1, "Enter a display name.").max(40, "Use at most 40 characters.");

export function firstError(r: { success: boolean; error?: z.ZodError }): string | null {
  return r.success ? null : (r.error?.issues[0]?.message ?? "Check your input.");
}

// Turns auth errors into plain, friendly sentences.
export function friendlyAuthError(e: { message?: string | undefined; status?: number | undefined; code?: string | undefined } | null | undefined): string {
  const m = (e?.message ?? "").toLowerCase();
  if (e?.status === 429 || m.includes("rate limit") || m.includes("too many")) return "Too many attempts. Please wait a minute and try again.";
  if (m.includes("invalid login credentials")) return "That email and password don't match. Try again or reset your password.";
  if (m.includes("email not confirmed")) return "Please confirm your email first. Check your inbox for the link.";
  if (m.includes("already registered") || m.includes("already exists")) return "An account with this email already exists. Sign in instead.";
  if (m.includes("pwned") || m.includes("weak") || m.includes("known to be")) return "This password has appeared in a data leak. Please choose a different one.";
  if (m.includes("same") && m.includes("password")) return "Choose a password different from your current one.";
  if (m.includes("session") || m.includes("jwt") || m.includes("expired")) return "Your session expired. Please sign in again.";
  if (m.includes("fetch") || m.includes("network")) return "Can't reach the server. Check your connection and try again.";
  return "Something went wrong. Please try again.";
}

// Set just before a deliberate sign-out so the root listener does not show "session expired".
let manual = false;
export const markManualSignOut = () => { manual = true; };
export const consumeManualSignOut = () => { const m = manual; manual = false; return m; };
