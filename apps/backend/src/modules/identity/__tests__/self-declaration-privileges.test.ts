import { describe, expect, it } from "vitest";
import { deriveParticipantScope, isEligibleVerifiedLecturer, policyCapabilities, type CapabilityIdentity } from "../identity-foundation.rules.js";

const base: CapabilityIdentity = { systemRole: "USER", accountActive: true, emailVerified: true, participantScope: "PENDING" };

describe("self-declaration cannot escalate privileges", () => {
  it.each(["STUDENT", "RESEARCHER"] as const)("a self-declared %s gets ordinary research features only", role => {
    expect(policyCapabilities({ ...base, academicRole: role, academicRoleVerificationStatus: "SELF_DECLARED" })).toEqual(["BASIC_RESEARCH", "CREATE_RESEARCH_PROJECT"]);
  });

  it("an unverified Lecturer uses normal research features but is not a mentor or reviewer", () => {
    const caps = policyCapabilities({ ...base, academicRole: "LECTURER", academicRoleVerificationStatus: "SELF_DECLARED", positionVerified: false });
    expect(caps).toEqual(["BASIC_RESEARCH", "CREATE_RESEARCH_PROJECT"]);
    for (const privileged of ["MENTOR_PROJECT", "REVIEW_ARTIFACT", "STRUCTURED_REVIEW", "APPROVE_ACADEMIC_CONTRIBUTION"]) expect(caps).not.toContain(privileged);
  });

  it.each(["PENDING", "REJECTED", "INVALIDATED", "NEEDS_MORE_INFORMATION"] as const)("a Lecturer whose verification is %s stays ineligible", status => {
    expect(isEligibleVerifiedLecturer({ accountActive: true, emailVerified: true, academicRole: "LECTURER", academicRoleVerificationStatus: status, positionVerified: status === "PENDING" })).toBe(false);
  });

  it("a verified institutional email never makes someone a Lecturer: role and position stay separate", () => {
    expect(isEligibleVerifiedLecturer({ accountActive: true, emailVerified: true, academicRole: "LECTURER", academicRoleVerificationStatus: "SELF_DECLARED", positionVerified: false })).toBe(false);
    expect(isEligibleVerifiedLecturer({ accountActive: true, emailVerified: true, academicRole: "STUDENT", academicRoleVerificationStatus: "VERIFIED", positionVerified: true })).toBe(false);
  });

  it("Lecturer approval grants mentor and review eligibility, and revocation (status change) removes it", () => {
    const approved = { ...base, academicRole: "LECTURER" as const, academicRoleVerificationStatus: "VERIFIED" as const, positionVerified: true };
    expect(policyCapabilities(approved)).toEqual(expect.arrayContaining(["MENTOR_PROJECT", "REVIEW_ARTIFACT", "STRUCTURED_REVIEW"]));
    const revoked = policyCapabilities({ ...approved, academicRoleVerificationStatus: "INVALIDATED", positionVerified: false });
    expect(revoked).toEqual(["BASIC_RESEARCH", "CREATE_RESEARCH_PROJECT"]);
  });

  it("a role change away from Lecturer drops eligibility even if a stale position flag remains", () => {
    expect(policyCapabilities({ ...base, academicRole: "RESEARCHER", academicRoleVerificationStatus: "VERIFIED", positionVerified: true })).toEqual(["BASIC_RESEARCH", "CREATE_RESEARCH_PROJECT"]);
  });

  it("an inactive account or unverified email receives nothing", () => {
    expect(policyCapabilities({ ...base, accountActive: false, academicRole: "LECTURER", academicRoleVerificationStatus: "VERIFIED", positionVerified: true })).toEqual([]);
    expect(policyCapabilities({ ...base, emailVerified: false })).toEqual([]);
  });
});

describe("institution-specific benefits do not follow self-declaration", () => {
  const host = (verificationStatus: "NOT_SUBMITTED" | "PENDING" | "VERIFIED" | "REJECTED") => [{ hostInstitution: true, isCurrent: true, verificationStatus }];

  it("self-declaring the host institution does not grant INTERNAL scope", () => {
    expect(deriveParticipantScope("PERSONAL_EMAIL", host("NOT_SUBMITTED"))).toBe("PENDING");
    expect(deriveParticipantScope("PERSONAL_EMAIL", host("PENDING"))).toBe("PENDING");
    expect(deriveParticipantScope("PERSONAL_EMAIL", host("REJECTED"))).toBe("PENDING");
  });
  it("only an email-recognised (VERIFIED) current host affiliation grants INTERNAL", () => {
    expect(deriveParticipantScope("PERSONAL_EMAIL", host("VERIFIED"))).toBe("INTERNAL");
    expect(deriveParticipantScope("HOST_INSTITUTION", [{ hostInstitution: true, isCurrent: false, verificationStatus: "VERIFIED" }])).toBe("PENDING");
  });
  it("host-institution contribution approval needs INTERNAL scope plus a verified host position", () => {
    const lecturer = { ...base, academicRole: "LECTURER" as const, academicRoleVerificationStatus: "VERIFIED" as const, positionVerified: true };
    expect(policyCapabilities({ ...lecturer, participantScope: "PENDING", currentHostPositionVerified: true })).not.toContain("APPROVE_ACADEMIC_CONTRIBUTION");
    expect(policyCapabilities({ ...lecturer, participantScope: "INTERNAL", currentHostPositionVerified: false })).not.toContain("APPROVE_ACADEMIC_CONTRIBUTION");
    expect(policyCapabilities({ ...lecturer, participantScope: "INTERNAL", currentHostPositionVerified: true })).toContain("APPROVE_ACADEMIC_CONTRIBUTION");
  });
});
