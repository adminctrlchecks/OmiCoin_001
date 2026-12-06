import { describe, expect, it } from "vitest";
import { displayNameSchema, friendlyAuthError, newPasswordSchema, signUpFormSchema, signUpSchema } from "@/lib/auth";

describe("sign-up and account validation", () => {
  it("rejects bad emails and short passwords", () => {
    expect(signUpSchema.safeParse({ email: "nope", password: "longenough" }).success).toBe(false);
    expect(signUpSchema.safeParse({ email: "a@b.co", password: "short" }).success).toBe(false);
    expect(signUpSchema.safeParse({ email: "a@b.co", password: "longenough" }).success).toBe(true);
  });
  it("requires matching new passwords", () => {
    expect(newPasswordSchema.safeParse({ password: "abcdefgh", confirm: "abcdefgx" }).success).toBe(false);
  });
  it("sign-up form needs the password typed twice", () => {
    expect(signUpFormSchema.safeParse({ email: "a@b.co", password: "longenough", confirm: "longenougx" }).success).toBe(false);
    expect(signUpFormSchema.safeParse({ email: "a@b.co", password: "longenough", confirm: "" }).success).toBe(false);
    expect(signUpFormSchema.safeParse({ email: "a@b.co", password: "longenough", confirm: "longenough" }).success).toBe(true);
  });
  it("limits display names to 1-40 characters", () => {
    expect(displayNameSchema.safeParse("   ").success).toBe(false);
    expect(displayNameSchema.safeParse("x".repeat(41)).success).toBe(false);
    expect(displayNameSchema.safeParse("Ada").success).toBe(true);
  });
  it("maps server error codes to friendly messages", () => {
    expect(friendlyAuthError({ message: "RATE_LIMITED" })).toMatch(/Too many attempts/);
    expect(friendlyAuthError({ message: "INVALID_CREDENTIALS" })).toMatch(/don.t match/);
    expect(friendlyAuthError({ message: "EMAIL_NOT_CONFIRMED" })).toMatch(/confirm your email/);
    expect(friendlyAuthError({ message: "EMAIL_TAKEN" })).toMatch(/already has an account/);
    expect(friendlyAuthError({ message: "TOKEN_INVALID" })).toMatch(/expired or was already used/);
    expect(friendlyAuthError({ message: "something internal: db password=hunter2" })).toBe("Something went wrong. Please try again.");
  });
});
