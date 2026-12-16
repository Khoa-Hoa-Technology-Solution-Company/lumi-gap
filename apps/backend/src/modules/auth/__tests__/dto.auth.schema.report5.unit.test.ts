import { describe, expect, it } from "vitest";
import { RegisterSchema, LoginSchema, ResetPasswordSchema } from "../dto/auth.schema.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

function sampleInput(length = 11) {
  return "Aa1" + "x".repeat(length - 3);
}

describe("Report 5 FN-001: RegisterSchema — Account registration", () => {
  // Check the name, email address and password. Reject extra fields.
  // Change only the field under test.
  it("UT-001 [N] All fields are valid.", () => {
    expect(RegisterSchema.safeParse({ email: "linh@example.org", password: sampleInput(), fullName: "Linh" })).toMatchObject({ success: true });
  });

  it("UT-002 [A] The email lacks an @ sign.", () => {
    expect(RegisterSchema.safeParse({ email: "linh.example.org", password: sampleInput(), fullName: "Linh" })).toMatchObject({ success: false });
  });

  it("UT-003 [B] Password length is 9 characters.", () => {
    expect(RegisterSchema.safeParse({ email: "linh@example.org", password: sampleInput(9), fullName: "Linh" })).toMatchObject({ success: false });
  });

  it("UT-004 [B] Password length is 10 characters.", () => {
    expect(RegisterSchema.safeParse({ email: "linh@example.org", password: sampleInput(10), fullName: "Linh" })).toMatchObject({ success: true });
  });

  it("UT-005 [B] Password length is 128 characters.", () => {
    expect(RegisterSchema.safeParse({ email: "linh@example.org", password: sampleInput(128), fullName: "Linh" })).toMatchObject({ success: true });
  });

  it("UT-006 [B] Password length is 129 characters.", () => {
    expect(RegisterSchema.safeParse({ email: "linh@example.org", password: sampleInput(129), fullName: "Linh" })).toMatchObject({ success: false });
  });

  it("UT-007 [A] The password has no digit.", () => {
    expect(RegisterSchema.safeParse({ email: "linh@example.org", password: sampleInput().replace(/\d/g, "x"), fullName: "Linh" })).toMatchObject({ success: false });
  });

  it("UT-008 [A] The request includes an admin role.", () => {
    expect(RegisterSchema.safeParse({ email: "linh@example.org", password: sampleInput(), fullName: "Linh", role: "ADMIN" })).toMatchObject({ success: false });
  });
});

describe("Report 5 FN-002: LoginSchema — Sign-in details", () => {
  // Check the format of sign-in details before account lookup.
  // Use linh@example.org with a nonempty password.
  it("UT-009 [N] Valid email and password.", () => {
    expect(LoginSchema.safeParse({ email: "linh@example.org", password: sampleInput() })).toMatchObject({ success: true });
  });

  it("UT-010 [A] The email is empty.", () => {
    expect(LoginSchema.safeParse({ email: "", password: sampleInput() })).toMatchObject({ success: false });
  });

  it("UT-011 [B] The password is empty.", () => {
    expect(LoginSchema.safeParse({ email: "linh@example.org", password: "" })).toMatchObject({ success: false });
  });

  it("UT-012 [B] The password has one character.", () => {
    expect(LoginSchema.safeParse({ email: "linh@example.org", password: "a" })).toMatchObject({ success: true });
  });
});

describe("Report 5 FN-003: ResetPasswordSchema — Password reset", () => {
  // Check the size of the reset token and apply the registration password rules.
  // Use a valid generated input unless the case changes the password rules.
  it("UT-013 [N] Valid token and new password.", () => {
    expect(ResetPasswordSchema.safeParse({ token: "x".repeat(40), newPassword: sampleInput() })).toMatchObject({ success: true });
  });

  it("UT-014 [B] Token length is 31 characters.", () => {
    expect(ResetPasswordSchema.safeParse({ token: "a".repeat(31), newPassword: sampleInput() })).toMatchObject({ success: false });
  });

  it("UT-015 [B] Token length is 32 characters.", () => {
    expect(ResetPasswordSchema.safeParse({ token: "a".repeat(32), newPassword: sampleInput() })).toMatchObject({ success: true });
  });

  it("UT-016 [B] Token length is 256 characters.", () => {
    expect(ResetPasswordSchema.safeParse({ token: "a".repeat(256), newPassword: sampleInput() })).toMatchObject({ success: true });
  });

  it("UT-017 [B] Token length is 257 characters.", () => {
    expect(ResetPasswordSchema.safeParse({ token: "a".repeat(257), newPassword: sampleInput() })).toMatchObject({ success: false });
  });

  it("UT-018 [A] New password has no uppercase letter.", () => {
    expect(ResetPasswordSchema.safeParse({ token: "x".repeat(40), newPassword: sampleInput().toLowerCase() })).toMatchObject({ success: false });
  });
});
