import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { lecturerEvidenceUrl } from "../../identity/institution-domain.service.js";
import { assessLecturerApproval } from "../lecturer-approval.policy.js";

const adminId = randomUUID(), requestId = randomUUID(), sourceId = randomUUID();
const institutionId = randomUUID(), reference = "https://other.edu/staff/person";
const primary = { domain: "university.edu", allowSubdomains: false };
const metadata = { claimedName: "Test Applicant", institutionName: "University", positionTitle: "Lecturer", primaryPosition: "LECTURER" };
const db = {
  institution: { findUnique: async () => ({ isActive: true, status: "ACTIVE" }) },
  institutionDomain: { findMany: async ({ where }: { where?: unknown }) => where ? [primary] : [primary, { domain: "other.edu" }] },
  user: { findUnique: async () => ({ id: adminId, fullName: metadata.claimedName, systemRole: "ADMIN", isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: new Date() }) },
  academicProfile: { findUnique: async () => ({ ...metadata, academicRole: "LECTURER" }) },
  affiliation: { findFirst: async () => ({ institutionId, institutionName: metadata.institutionName }) },
  academicVerificationEvidence: { findMany: async () => [] },
  verificationEvidence: { findUnique: async () => ({
    metadata, institutionId, userId: "applicant", verificationType: "POSITION", status: "PENDING",
    verificationMethod: "MANUAL_INSTITUTIONAL_EVIDENCE",
    sources: [{ id: sourceId, slot: 1, reference, urlTrustStatus: "PENDING_ADMIN_VALIDATION" }],
  }) },
} as unknown as Prisma.TransactionClient;

it("keeps links from another school and independent sites pending even when the school has a website", async () => {
  for (const url of [reference, "https://orcid.org/person", "https://staff.university.edu/person"]) {
    await expect(lecturerEvidenceUrl(url, institutionId, db)).resolves.toEqual({ reference: url, urlTrustStatus: "PENDING_ADMIN_VALIDATION" });
  }
  await expect(lecturerEvidenceUrl("https://university.edu/staff", institutionId, db)).resolves.toMatchObject({ urlTrustStatus: "REGISTRY_APPROVED" });
  for (const url of ["https://university.edu.example.org/person", "http://other.edu", "https://127.0.0.1", "https://host.internal", "https://user@other.edu"]) {
    await expect(lecturerEvidenceUrl(url, institutionId, db)).rejects.toMatchObject({ statusCode: 400 });
  }
});

it("allows a reviewed external source without claiming domain ownership and blocks unreviewed links", async () => {
  const assess = (status: "VALID" | "UNCHECKED", linkageReference = reference) => assessLecturerApproval(db, requestId, {
    decision: "approve", evidenceChecks: [{ id: sourceId, status }],
    assessment: {
      institutionSourceIds: [sourceId], applicantLink: "TRUSTED_INSTITUTION_RECORD", linkageReference,
      applicantLinked: true, currentLecturerClaimSupported: true, noMaterialContradiction: true,
      rationale: "The reviewer confirmed the applicant's identity and current appointment.",
    },
  }, adminId);
  expect((await assess("UNCHECKED")).eligible).toBe(false);
  expect((await assess("VALID", "https://other.edu/unreviewed")).eligible).toBe(false);
  expect((await assess("VALID")).eligible).toBe(true);
});
