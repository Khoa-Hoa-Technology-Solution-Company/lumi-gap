import { describe, expect, it } from "vitest";
import type { AcademicIdentityLink, VerificationStatus } from "@trend/shared-types";
import { identityFixture } from "../../../../../../tests/fixtures/academic-profile";
import { localizedAcademicTitle, resolveAcademicIdentity, resolveOrcidIdentity, resolveResearchAvailability, reviewAvailabilityIsOpen } from "../utils/academic-identity-presentation";

it("localizes standard titles without treating custom position names as UI labels", () => {
  expect(localizedAcademicTitle("Giảng viên", key => key)).toBe("Lecturer");
  expect(localizedAcademicTitle("Lecturer", key => key === "Lecturer" ? "Giảng viên" : key)).toBe("Giảng viên");
  expect(localizedAcademicTitle("Principal Investigator", () => "unexpected translation")).toBe("Principal Investigator");
});

describe("academic identity presentation uses scoped canonical verification", () => {
  it.each(["STUDENT", "LECTURER", "RESEARCHER"] as const)("does not verify an ordinary %s role or account email", role => {
    const profile = identityFixture("unverified");
    profile.academicRole = role;
    profile.verificationStatuses!.email = "VERIFIED";
    expect(resolveAcademicIdentity(profile).scopes).toEqual([]);
  });

  it.each(["STUDENT", "LECTURER", "RESEARCHER"] as const)("gives %s a precise institutional-email scope without granting academic verification", role => {
    const profile = identityFixture("unverified");
    profile.academicRole = role;
    profile.institutionalEmailVerification = { institutionId: "fpt", institutionName: "FPT University" };
    const identity = resolveAcademicIdentity(profile);
    expect(identity.scopes).toEqual([{ kind: "email", value: "FPT University" }]);
    expect(identity.positionVerified).toBe(false);
    expect(identity.affiliationVerified).toBe(false);
    expect(identity.fptAffiliationVerified).toBe(false);
  });

  it("does not transfer verified email provenance when the declared institution changes", () => {
    const profile = identityFixture("unverified");
    profile.institutionalEmailVerification = { institutionId: "fpt", institutionName: "FPT University" };
    profile.affiliation.institutionName = "Another university";
    expect(resolveAcademicIdentity(profile).scopes).toEqual([{ kind: "email", value: "FPT University" }]);
  });

  it.each(["PENDING", "REJECTED", "EXPIRED", "INVALIDATED", "NOT_SUBMITTED", "NEEDS_MORE_INFORMATION", "UNVERIFIED"] as VerificationStatus[])("never promotes affiliation status %s", status => {
    const profile = identityFixture();
    profile.affiliation.affiliationVerificationStatus = status;
    expect(resolveAcademicIdentity(profile).scopes).toEqual([]);
  });

  it.each([true, false])("uses current verified affiliation equally for host=%s without certifying enrollment", hostInstitution => {
    const profile = identityFixture();
    profile.affiliation.hostInstitution = hostInstitution;
    profile.academicRoleVerificationStatus = "SELF_DECLARED";
    const resolved = resolveAcademicIdentity(profile);
    expect(resolved.scopes).toEqual([{ kind: "affiliation", value: "FPT University" }]);
    expect(resolved.fptAffiliationVerified).toBe(hostInstitution);
    expect(resolved.positionVerified).toBe(false);
  });

  it.each([false, undefined])("does not promote a past or unspecified-current affiliation: %s", isCurrent => {
    const profile = identityFixture();
    profile.affiliation.isCurrent = isCurrent;
    expect(resolveAcademicIdentity(profile).scopes).toEqual([]);
  });

  it.each([undefined, "", "   "])("does not create a nameless institutional claim: %s", institutionName => {
    const profile = identityFixture(); profile.affiliation.institutionName = institutionName;
    expect(resolveAcademicIdentity(profile).scopes).toEqual([]);
  });

  it("does not derive affiliation from the institution name or a manually entered school", () => {
    const profile = identityFixture("unverified");
    profile.affiliation.institutionName = "FPT University";
    expect(resolveAcademicIdentity(profile).fptAffiliationVerified).toBe(false);
  });

  it("requires both lecturer-role and position verification, independently of affiliation", () => {
    const profile = identityFixture("lecturer");
    expect(resolveAcademicIdentity(profile).scopes.map(scope => scope.kind)).toEqual(["affiliation", "position"]);
    profile.academicRoleVerificationStatus = "SELF_DECLARED";
    expect(resolveAcademicIdentity(profile).positionVerified).toBe(false);
    profile.academicRoleVerificationStatus = "VERIFIED";
    profile.verificationStatuses!.position = "EXPIRED";
    expect(resolveAcademicIdentity(profile).positionVerified).toBe(false);
  });

  it("identifies demo profiles and never confuses ORCID with position authority", () => {
    expect(resolveAcademicIdentity(identityFixture("demo")).demo).toBe(true);
    const researcher = resolveAcademicIdentity(identityFixture("researcher-orcid"));
    expect(researcher.orcid?.authenticated).toBe(true);
    expect(researcher.scopes).toEqual([]);
    expect(researcher.positionVerified).toBe(false);
  });
});

describe("ORCID display state and privacy", () => {
  const link = (): AcademicIdentityLink => identityFixture("researcher-orcid").academicIdentityLinks[0]!;
  it.each(["PRIVATE", "REGISTERED_USERS"] as const)("omits %s links from an anonymous view", visibility => {
    expect(resolveOrcidIdentity({ ...link(), visibility })).toBeNull();
    expect(resolveOrcidIdentity({ ...link(), visibility }, { owner: true })).not.toBeNull();
  });
  it("allows registered visibility only to signed-in audiences", () => {
    expect(resolveOrcidIdentity({ ...link(), visibility: "REGISTERED_USERS" }, { authenticated: true })).not.toBeNull();
    expect(resolveOrcidIdentity({ ...link(), visibility: "PRIVATE" }, { authenticated: true })).toBeNull();
  });
  it("does not resurrect a disconnected, invalid or stale provider connection", () => {
    for (const status of ["LINKED", "SELF_DECLARED", "INVALID"] as const) expect(resolveOrcidIdentity({ ...link(), status })).toBeNull();
    expect(resolveOrcidIdentity({ ...link(), verificationStatus: "UNVERIFIED" })).toBeNull();
  });
  it("uses live OAuth state for the matrix even when the legacy verification field disagrees", () => {
    const profile = identityFixture("researcher-orcid");
    expect(profile.verificationStatuses?.orcid).toBe("NOT_SUBMITTED");
    expect(resolveAcademicIdentity(profile).orcidStatus).toBe("ORCID_AUTHENTICATED");
    profile.academicIdentityLinks = [];
    profile.verificationStatuses!.orcid = "VERIFIED";
    expect(resolveAcademicIdentity(profile).orcidStatus).toBe("NOT_SUBMITTED");
  });
  it("distinguishes a manual claim from a sandbox connection and respects public privacy", () => {
    expect(resolveAcademicIdentity(identityFixture("researcher-orcid-manual")).orcidStatus).toBe("SELF_DECLARED");
    const profile = identityFixture("researcher-orcid");
    profile.academicIdentityLinks[0]!.profileUrl = "https://sandbox.orcid.org/0000-0002-1825-0097";
    expect(resolveAcademicIdentity(profile, { owner: true }).orcidStatus).toBe("ORCID_SANDBOX");
    expect(resolveAcademicIdentity(profile).orcidStatus).toBe("NOT_SUBMITTED");
    profile.academicIdentityLinks[0]!.profileUrl = "https://orcid.org/0000-0002-1825-0097";
    profile.academicIdentityLinks[0]!.visibility = "PRIVATE";
    expect(resolveAcademicIdentity(profile).orcidStatus).toBe("NOT_SUBMITTED");
    expect(resolveAcademicIdentity(profile, { owner: true }).orcidStatus).toBe("ORCID_AUTHENTICATED");
  });
  it("keeps manually entered identifiers explicitly unauthenticated", () => {
    expect(resolveOrcidIdentity({ ...link(), connectionMethod: "MANUAL", status: "SELF_DECLARED", verificationStatus: "UNVERIFIED" })?.authenticated).toBe(false);
  });
  it.each(["https://evil.example/0000-0002-1825-0097", "https://orcid.org@evil.example/0000-0002-1825-0097", "javascript:alert(1)", "https://orcid.org/0000-0002-1825-0097?token=private"])("rejects unsafe ORCID target %s", profileUrl => {
    expect(resolveOrcidIdentity({ ...link(), profileUrl })).toBeNull();
  });
  it("rejects invalid checksums, conflicting record IDs and public sandbox claims", () => {
    expect(resolveOrcidIdentity({ ...link(), identifier: "0000-0002-1825-0098", profileUrl: undefined })).toBeNull();
    expect(resolveOrcidIdentity({ ...link(), profileUrl: "https://orcid.org/0000-0001-5109-3700" })).toBeNull();
    expect(resolveOrcidIdentity({ ...link(), profileUrl: "https://sandbox.orcid.org/0000-0002-1825-0097" })).toBeNull();
  });
  it("honors the overall ORCID field privacy and owner's view", () => {
    const profile = identityFixture("researcher-orcid"); profile.privacy.orcid = "PRIVATE";
    expect(resolveAcademicIdentity(profile).orcid).toBeNull();
    expect(resolveAcademicIdentity(profile, { owner: true }).orcid).not.toBeNull();
  });
});

describe("availability is a preference, separate from verification", () => {
  it("honors a declared temporary review pause without changing the saved preference", () => {
    const preference = { enabled: true, temporarilyUnavailableUntil: "2027-01-01" };
    expect(reviewAvailabilityIsOpen(preference, Date.parse("2026-11-28"))).toBe(false);
    expect(reviewAvailabilityIsOpen(preference, Date.parse("2027-02-01"))).toBe(true);
    expect(preference.enabled).toBe(true);
  });
  it.each(["STUDENT", "RESEARCHER"])("prioritizes collaboration for %s", role => {
    expect(resolveResearchAvailability(role, { collaboration: true, mentoring: true, review: true })).toEqual(["collaboration", "mentoring", "review"]);
  });
  it("prioritizes mentoring and review for lecturers and supports all closed", () => {
    expect(resolveResearchAvailability("LECTURER", { collaboration: true, mentoring: true, review: true })).toEqual(["mentoring", "review", "collaboration"]);
    expect(resolveResearchAvailability("LECTURER", { collaboration: false, mentoring: false, review: false })).toEqual([]);
  });
});
