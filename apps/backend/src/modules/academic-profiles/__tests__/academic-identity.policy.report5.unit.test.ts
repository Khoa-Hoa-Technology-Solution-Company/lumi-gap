import { describe, expect, it } from "vitest";
import { canRequestLecturerVerification, googleMailboxAuthority } from "../academic-identity.policy.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-004: canRequestLecturerVerification — Lecturer verification", () => {
  // Allow a verification request only from a profile that declares the lecturer role.
  // Check the declared role before reviewing evidence.
  it("UT-019 [N] Lecturer", () => {
    expect(canRequestLecturerVerification("LECTURER")).toBe(true);
  });

  it("UT-020 [A] Student", () => {
    expect(canRequestLecturerVerification("STUDENT")).toBe(false);
  });

  it("UT-021 [A] Researcher", () => {
    expect(canRequestLecturerVerification("RESEARCHER")).toBe(false);
  });

  it("UT-022 [B] No role selected", () => {
    expect(canRequestLecturerVerification(null)).toBe(false);
  });
});

describe("Report 5 FN-005: googleMailboxAuthority — Institutional email", () => {
  // Recognize verified Gmail addresses and Workspace accounts with a matching domain.
  // Use a Google identity after token validation.
  it("UT-023 [N] Verified Gmail", () => {
    expect(googleMailboxAuthority({ email: "x@gmail.com", emailVerified: true })).toBe("GOOGLE_GMAIL");
  });

  it("UT-024 [N] Verified email with matching hosted domain", () => {
    expect(googleMailboxAuthority({ email: "linh@example.org", emailVerified: true, hostedDomain: "example.org" })).toBe("GOOGLE_WORKSPACE");
  });

  it("UT-025 [A] Hosted domain differs from the email domain.", () => {
    expect(googleMailboxAuthority({ email: "linh@example.org", emailVerified: true, hostedDomain: "other.org" })).toBe(null);
  });

  it("UT-026 [A] Unverified mailbox", () => {
    expect(googleMailboxAuthority({ email: "linh@example.org", emailVerified: false, hostedDomain: "example.org" })).toBe(null);
  });

  it("UT-027 [B] Third-party address without a hosted domain", () => {
    expect(googleMailboxAuthority({ email: "linh@example.org", emailVerified: true })).toBe(null);
  });
});
