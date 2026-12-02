import type { LecturerApprovalPolicyResult } from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { lecturerEvidenceUrl, trustedInstitutionForEmail } from "../identity/institution-domain.service.js";
import { verifiedInstitutionalIdentity } from "./institutional-identity.service.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import type { VerificationDecisionInput } from "./dto/academic-profile.schema.js";

/** Shared by preview and commit. Commit calls it again under applicant/Admin locks. */
export async function assessLecturerApproval(db: Prisma.TransactionClient, requestId: string, input: VerificationDecisionInput, adminId: string): Promise<LecturerApprovalPolicyResult> {
  const parsed = parseDatabaseId(adminId);
  const admin = parsed ? await db.user.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value } }) : null;
  if (!admin?.isActive || admin.accountStatus !== "ACTIVE" || admin.systemRole !== "ADMIN") throw AppError.forbidden("Administrator access required");
  adminId = admin.id;
  const parsedRequest = parseDatabaseId(requestId);
  if (parsedRequest?.kind !== "uuid") throw AppError.notFound("Lecturer request not found");
  requestId = parsedRequest.value;
  const request = await db.verificationEvidence.findUnique({ where: { id: requestId }, include: { sources: true } });
  if (!request || request.verificationType !== "POSITION") throw AppError.notFound("Lecturer request not found");
  const [user, profile, affiliation, institution] = await Promise.all([
    db.user.findUnique({ where: { id: request.userId } }),
    db.academicProfile.findUnique({ where: { userId: request.userId } }),
    db.affiliation.findFirst({ where: { userId: request.userId, isPrimary: true, isCurrent: true } }),
    request.institutionId ? db.institution.findUnique({ where: { id: request.institutionId } }) : null,
  ]);
  const meta = request.metadata as Prisma.JsonObject;
  // Existing authoritative account/institution linkage can avoid a repeated external check.
  // Free-form ORCID claims, documents and mailbox hints never qualify for this path.
  const existingLinkageEvidence = profile && request.institutionId ? await db.academicVerificationEvidence.findMany({
    where: { profileId: profile.id, value: request.institutionId, status: "VALIDATED", validatedAt: { not: null }, source: { in: ["SYSTEM", "ADMIN"] }, type: { in: ["TRUSTED_SSO_FACULTY", "INSTITUTION_EMPLOYMENT_API", "ADMIN_REVIEW"] } }, select: { id: true, type: true },
  }) : [];
  const blockers: LecturerApprovalPolicyResult["blockers"] = [];
  const pushBlocker = (code: string, sourceId?: string) => {
    if (!blockers.some(existing => existing.code === code && existing.sourceId === sourceId)) {
      blockers.push(sourceId ? { code, sourceId } : { code });
    }
  };
  const technicalChecks: LecturerApprovalPolicyResult["technicalChecks"] = [];
  function technical(code: string, passed: boolean, blockerCode = code) {
    technicalChecks.push({ code, passed });
    if (!passed) pushBlocker(blockerCode);
  }
  const nonEmailSources = request.sources.filter(s => s.slot !== 0);
  const hasAvailableEvidence = nonEmailSources.some(s => Boolean(s.reference || s.storageKey));
  const verifiedMailbox = request.institutionId && request.verificationMethod === "INSTITUTIONAL_EMAIL_AND_PROFILE"
    ? await verifiedInstitutionalIdentity(request.userId, request.institutionId, db)
    : null;
  const mailboxSource = request.sources.find(s => s.slot === 0);

  technical("PENDING_CURRENT_REVISION", request.status === "PENDING" && !request.invalidatedAt && !request.supersededAt && (input.expectedRevision === undefined || request.revision === input.expectedRevision));
  technical("DIFFERENT_REVIEWER", request.userId !== adminId);
  technical("ACTIVE_VERIFIED_ACCOUNT", Boolean(user?.isActive && user.accountStatus === "ACTIVE" && user.emailVerifiedAt));
  technical("ACTIVE_INSTITUTION", Boolean(institution?.isActive && institution.status === "ACTIVE"));
  if (request.verificationMethod === "INSTITUTIONAL_EMAIL_AND_PROFILE") {
    technical(
      "INSTITUTION_MAILBOX_VERIFIED",
      Boolean(verifiedMailbox && mailboxSource?.reference && verifiedMailbox.email === mailboxSource.reference),
      "INSTITUTION_MAILBOX_REQUIRED",
    );
  }
  technical("CLAIM_UNCHANGED", Boolean(user && profile && user.fullName === meta.claimedName && profile.academicRole === "LECTURER" && profile.positionTitle === meta.positionTitle && profile.primaryPosition === meta.primaryPosition && affiliation?.institutionId === request.institutionId && affiliation?.institutionName === meta.institutionName));
  technical("SUPPORTED_REQUEST", ["INSTITUTIONAL_EMAIL_AND_PROFILE", "MANUAL_INSTITUTIONAL_EVIDENCE"].includes(request.verificationMethod ?? ""));
  technical("EVIDENCE_AVAILABLE", hasAvailableEvidence, "SOURCE_UNAVAILABLE");

  const checks = input.evidenceChecks ?? [];
  if (new Set(checks.map(c => c.id)).size !== checks.length || checks.some(c => !request.sources.some(s => s.id === c.id))) pushBlocker("EVIDENCE_SCOPE_MISMATCH");
  for (const source of nonEmailSources) {
    const check = checks.find(c => c.id === source.id);
    if (!check || check.status === "UNCHECKED") pushBlocker("SOURCE_REVIEW_REQUIRED", source.id);
    else if (check.status === "INVALID") pushBlocker("INVALID_EVIDENCE_PRESENT", source.id);
    else if (check.status === "INCONCLUSIVE") pushBlocker("INCONCLUSIVE_EVIDENCE_PRESENT", source.id);
  }
  const checklist = input.checklist;
  if (checklist) {
    if (!checklist.institutionControlled) pushBlocker("INSTITUTION_SOURCE_UNCONFIRMED");
    if (!checklist.identityMatches || checklist.identityBound === false) pushBlocker("APPLICANT_LINK_NOT_ESTABLISHED");
    if (!checklist.institutionMatches || !checklist.currentPositionConfirmed) pushBlocker("CURRENT_LECTURER_CLAIM_UNSUPPORTED");
    if (!checklist.noConflicts) pushBlocker("MATERIAL_CONTRADICTION_UNRESOLVED");
    if (checklist.independentEvidence === false) pushBlocker("INDEPENDENT_LINKAGE_REFERENCE_REQUIRED");
  }
  const assessment = input.assessment;
  if (!assessment) pushBlocker("ASSESSMENT_REQUIRED");
  else {
    const selected = [...new Set(assessment.institutionSourceIds)];
    if (!selected.length) pushBlocker("INSTITUTION_EVIDENCE_REQUIRED");
    for (const id of selected) {
      const source = request.sources.find(s => s.id === id && s.slot !== 0);
      const check = checks.find(c => c.id === id);
      if (!source || check?.status !== "VALID") { pushBlocker("RELIABLE_INSTITUTION_SOURCE_REQUIRED", id); continue; }
      if (!source.reference && !source.storageKey) pushBlocker("SOURCE_UNAVAILABLE", id);
      if (source.reference && request.institutionId) {
        try {
          const trust = await lecturerEvidenceUrl(source.reference, request.institutionId, db);
          if (trust.urlTrustStatus === "PENDING_ADMIN_VALIDATION" && !check.institutionDomainConfirmed) pushBlocker("INSTITUTION_DOMAIN_UNCONFIRMED", id);
        } catch { pushBlocker("INSTITUTION_SOURCE_INVALID", id); }
      }
    }
    if (!assessment.applicantLinked) pushBlocker("APPLICANT_LINK_NOT_ESTABLISHED");
    if (!assessment.currentLecturerClaimSupported) pushBlocker("CURRENT_LECTURER_CLAIM_UNSUPPORTED");
    if (!assessment.noMaterialContradiction) pushBlocker("MATERIAL_CONTRADICTION_UNRESOLVED");
    if (!assessment.rationale.trim()) pushBlocker("RATIONALE_REQUIRED");
    if (assessment.applicantLink === "VERIFIED_INSTITUTIONAL_MAILBOX") {
      if (!verifiedMailbox || verifiedMailbox.email !== mailboxSource?.reference || request.verificationMethod !== "INSTITUTIONAL_EMAIL_AND_PROFILE") pushBlocker("INSTITUTION_MAILBOX_REQUIRED");
      // A mailbox is not employment proof. Selected official evidence and the claim judgment remain mandatory.
    } else if (assessment.applicantLink === "EXISTING_TRUSTED_EVIDENCE") {
      if (!existingLinkageEvidence.some(e => e.id === assessment.linkageSourceId)) pushBlocker("EXISTING_LINKAGE_EVIDENCE_REQUIRED");
    } else {
      const ref = assessment.linkageReference?.trim();
      let valid = false;
      if (ref && request.institutionId) {
        if (assessment.applicantLink === "INSTITUTION_CONTACT") {
          const contact = await trustedInstitutionForEmail(ref, db);
          valid = contact?.institution.id === request.institutionId;
        } else {
          try {
            const trust = await lecturerEvidenceUrl(ref, request.institutionId, db);
            valid = trust.urlTrustStatus === "REGISTRY_APPROVED" || request.sources.some(s => s.reference === trust.reference && checks.find(c => c.id === s.id)?.institutionDomainConfirmed);
          } catch { /* The Admin must supply a safe institution reference, never an arbitrary document count. */ }
        }
      }
      if (!valid) pushBlocker("INDEPENDENT_LINKAGE_REFERENCE_REQUIRED");
    }
  }
  return { eligible: blockers.length === 0, blockers, technicalChecks, existingLinkageEvidence };
}
