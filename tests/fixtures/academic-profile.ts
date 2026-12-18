import type { AcademicProfile } from "../../packages/shared-types/src/academic-profile.js";

export function identityFixture(kind = "student"): AcademicProfile {
  const lecturer = kind.includes("lecturer") || kind === "demo";
  const researcher = kind.includes("researcher") || kind.includes("orcid");
  const verified = !kind.includes("unverified") && !kind.includes("pending");
  const role = lecturer ? "LECTURER" : researcher ? "RESEARCHER" : "STUDENT";
  return {
    id: "ui-profile-fixture", userId: "ui-user-fixture", publicHandle: "ui-researcher",
    displayName: kind === "long" ? "Nguyễn Alexandra Catherine Đình Thanh de la Universidad Internacional" : lecturer ? "TS. Phạm Bảo Ngọc" : researcher ? "Alexandra Nguyễn" : "Nguyễn Đình Thanh",
    ...(kind === "demo" ? { displayName: "TS. Phạm Bảo Ngọc (Demo)", publicHandle: "demo.ui-researcher" } : {}),
    points: 0, academicRole: role, academicType: lecturer ? "lecturer" : researcher ? "researcher" : "student",
    academicRoleVerificationStatus: lecturer && verified ? "VERIFIED" : "SELF_DECLARED",
    primaryPosition: role, positionCategory: lecturer ? "LECTURER" : researcher ? "RESEARCH_STAFF" : "STUDENT", positionSource: "PREDEFINED",
    profileVisibility: "PUBLIC", discoverability: { allowCollaborationRequests: true, showInResearcherSearch: true },
    affiliation: { institutionName: kind === "long" ? "International University for Collaborative Scientific Research and Advanced Engineering" : researcher ? "University of Melbourne" : "FPT University",
      hostInstitution: !researcher, isCurrent: true, isPrimary: true, affiliationVerificationStatus: researcher ? "NOT_SUBMITTED" : verified ? "VERIFIED" : "PENDING",
      programName: lecturer || researcher ? undefined : "Software Engineering" },
    affiliationHistory: [], researchInterests: ["Software Engineering", "Artificial Intelligence"], expertiseAreas: [], skills: [], researchKeywords: [],
    academicIdentityLinks: kind.includes("orcid") ? [{ id: "ui-orcid", provider: "ORCID", identifier: "0000-0002-1825-0097", profileUrl: "https://orcid.org/0000-0002-1825-0097",
      connectionMethod: kind.includes("manual") ? "MANUAL" : "OAUTH", status: kind.includes("manual") ? "SELF_DECLARED" : "CONNECTED", verificationStatus: kind.includes("manual") ? "UNVERIFIED" : "PROVIDER_CONNECTED", visibility: "PUBLIC", createdAt: "2026-01-01", updatedAt: "2026-01-01" }] : [],
    externalIdentities: [], featuredWorks: [],
    supportAvailability: { enabled: lecturer && verified, types: ["RESEARCH_METHODOLOGY"], preferredTopics: ["Software Engineering"] },
    reviewAvailability: { enabled: lecturer && verified, types: [], preferredTopics: [] },
    verificationStatuses: { identity: "NOT_SUBMITTED", email: "VERIFIED", affiliation: researcher ? "NOT_SUBMITTED" : verified ? "VERIFIED" : "PENDING", position: lecturer && verified ? "VERIFIED" : "NOT_SUBMITTED", orcid: "NOT_SUBMITTED" },
    verificationStatus: "SELF_DECLARED", verification: { status: "SELF_DECLARED" }, verificationEvidence: [], verificationRequests: [], profileHistory: [],
    privacy: { orcid: "PUBLIC", expertise: "PUBLIC", researchInterests: "PUBLIC" }, createdAt: "2026-01-01", updatedAt: "2026-01-01",
  } as AcademicProfile;
}
