import { z } from "zod";

export const emailSchema = z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address.").max(255);
export const passwordSchema = z.string().min(8, "Use at least 8 characters.").max(72, "Use at most 72 characters.");
export const signInSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password.") });
export const signUpSchema = z.object({ email: emailSchema, password: passwordSchema });
// Sign-up asks for the password twice: with no email recovery yet, one typo would lock the person out for good.
export const signUpFormSchema = z.object({ email: emailSchema, password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "The two passwords do not match.", path: ["confirm"] });
export const newPasswordSchema = z.object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "The passwords do not match.", path: ["confirm"] });
export const displayNameSchema = z.string().trim().min(1, "Enter a display name.").max(40, "Use at most 40 characters.");

export function firstError(r: { success: boolean; error?: z.ZodError }): string | null {
  return r.success ? null : (r.error?.issues[0]?.message ?? "Check your input.");
}

// Turns sign-in errors (codes thrown by the server functions) into plain, friendly sentences.
export function friendlyAuthError(e: { message?: string | undefined } | null | undefined): string {
  const m = (e?.message ?? "").toLowerCase();
  if (m.includes("rate_limited")) return "Too many attempts. Please wait a few minutes and try again.";
  if (m.includes("invalid_credentials")) return "That email and password don't match. Try again or reset your password.";
  if (m.includes("email_not_confirmed")) return "Please confirm your email first. Check your inbox for the link.";
  if (m.includes("email_taken")) return "That email already has an account. Sign in instead, or reset your password.";
  if (m.includes("token_invalid")) return "This link has expired or was already used. Request a new one.";
  if (m.includes("unauthenticated")) return "Your session expired. Please sign in again.";
  if (m.includes("fetch") || m.includes("network")) return "Can't reach the server. Check your connection and try again.";
  return "Something went wrong. Please try again.";
}

// Set just before a deliberate sign-out so the root listener does not show "session expired".
let manual = false;
export const markManualSignOut = () => { manual = true; };
export const consumeManualSignOut = () => { const m = manual; manual = false; return m; };
