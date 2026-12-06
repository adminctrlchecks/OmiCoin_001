import { describe, expect, it } from "vitest";
import { displayNameSchema, friendlyAuthError, newPasswordSchema, signUpSchema } from "@/lib/auth";

describe("sign-up and account validation", () => {
  it("rejects bad emails and short passwords", () => {
    expect(signUpSchema.safeParse({ email: "nope", password: "longenough" }).success).toBe(false);
    expect(signUpSchema.safeParse({ email: "a@b.co", password: "short" }).success).toBe(false);
    expect(signUpSchema.safeParse({ email: "a@b.co", password: "longenough" }).success).toBe(true);
  });
  it("requires matching new passwords", () => {
    expect(newPasswordSchema.safeParse({ password: "abcdefgh", confirm: "abcdefgx" }).success).toBe(false);
  });
  it("limits display names to 1-40 characters", () => {
    expect(displayNameSchema.safeParse("   ").success).toBe(false);
    expect(displayNameSchema.safeParse("x".repeat(41)).success).toBe(false);
    expect(displayNameSchema.safeParse("Ada").success).toBe(true);
  });
  it("maps rate limits to a friendly message", () => {
    expect(friendlyAuthError({ status: 429, message: "x" })).toMatch(/Too many attempts/);
  });
});
