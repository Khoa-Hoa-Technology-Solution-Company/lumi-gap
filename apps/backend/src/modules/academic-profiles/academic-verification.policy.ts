import type { AcademicVerificationEvidence, LecturerVerificationPolicyResult, VerificationEvidenceType } from "@trend/shared-types";
export { assessLecturerApproval } from "./lecturer-approval.policy.js";

/** Legacy evidence pre-screen, never an approval authority. Current claim/linkage review is mandatory. */
export function evaluateLecturerVerificationEvidence(input: {
  institutionalEmailVerified: boolean;
  evidence: AcademicVerificationEvidence[];
  allowedAutoVerifyMethods?: VerificationEvidenceType[];
}): LecturerVerificationPolicyResult {
  const validatedTypes = [...new Set(input.evidence.filter(item => item.status === "VALIDATED").map(item => item.type))];
  const institutionalEvidence = validatedTypes.some(type => ["INSTITUTION_PROFILE", "TRUSTED_SSO_FACULTY", "INSTITUTION_EMPLOYMENT_API", "ADMIN_REVIEW"].includes(type));
  const mailbox = input.institutionalEmailVerified && validatedTypes.includes("INSTITUTIONAL_EMAIL");
  return {
    decision: mailbox || institutionalEvidence ? "PENDING_REVIEW" : "NOT_ELIGIBLE",
    reasons: ["CURRENT_LECTURER_CLAIM_AND_APPLICANT_LINKAGE_REQUIRE_REVIEW", ...(mailbox ? ["VERIFIED_INSTITUTIONAL_EMAIL"] : ["INSTITUTIONAL_EMAIL_OPTIONAL_FOR_MANUAL_REVIEW"])],
    evidenceTypes: validatedTypes,
  };
}
