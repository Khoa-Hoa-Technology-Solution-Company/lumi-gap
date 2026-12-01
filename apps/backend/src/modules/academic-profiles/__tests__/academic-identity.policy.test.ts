import { describe, expect, it } from "vitest";
import { canRequestLecturerVerification, googleIdentityMayRecogniseInstitution } from "../academic-identity.policy.js";

describe("Google hosted-domain rule for automatic institution recognition", () => {
  const base = { email: "student@fpt.edu.vn", emailVerified: true };
  it("recognises a Workspace account whose hd matches the email domain", () => {
    expect(googleIdentityMayRecogniseInstitution({ ...base, hostedDomain: "fpt.edu.vn" })).toBe(true);
    expect(googleIdentityMayRecogniseInstitution({ email: " Student@FPT.edu.vn ", emailVerified: true, hostedDomain: "FPT.EDU.VN" })).toBe(true);
  });
  it("rejects an hd that does not match the email domain", () => {
    expect(googleIdentityMayRecogniseInstitution({ ...base, hostedDomain: "evil.example" })).toBe(false);
    expect(googleIdentityMayRecogniseInstitution({ ...base, hostedDomain: "edu.vn" })).toBe(false);
  });
  it("requires direct mailbox verification for third-party Google accounts without hd", () => {
    expect(googleIdentityMayRecogniseInstitution(base)).toBe(false);
  });
  it("treats an empty or malformed hd as a mismatch", () => {
    expect(googleIdentityMayRecogniseInstitution({ ...base, hostedDomain: "" })).toBe(false);
    expect(googleIdentityMayRecogniseInstitution({ ...base, hostedDomain: "not a domain" })).toBe(false);
  });
  it("accepts verified Gmail independently of institutional affiliation", () => {
    expect(googleIdentityMayRecogniseInstitution({ email: "student@gmail.com", emailVerified: true })).toBe(true);
    expect(googleIdentityMayRecogniseInstitution({ email: "student@gmail.com", emailVerified: true, hostedDomain: "university.edu" })).toBe(false);
  });
  it("never recognises unverified emails", () => {
    expect(googleIdentityMayRecogniseInstitution({ ...base, emailVerified: false, hostedDomain: "fpt.edu.vn" })).toBe(false);
    expect(googleIdentityMayRecogniseInstitution({ ...base, emailVerified: false })).toBe(false);
  });
  it("rejects malformed or non-public domains", () => {
    expect(googleIdentityMayRecogniseInstitution({ email: "a@localhost", emailVerified: true, hostedDomain: "localhost" })).toBe(false);
    expect(googleIdentityMayRecogniseInstitution({ email: "no-at-sign", emailVerified: true, hostedDomain: "fpt.edu.vn" })).toBe(false);
  });
});

describe("manual verification is limited to Lecturer privileges", () => {
  it.each([["STUDENT", false], ["RESEARCHER", false], [null, false], [undefined, false], ["LECTURER", true]] as const)("role %s → %s", (role, allowed) => {
    expect(canRequestLecturerVerification(role)).toBe(allowed);
  });
});
