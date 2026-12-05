import { hasIntegrityExplanation, requiresScientificIntegrity, scientificIntegrityChecks, type AcademicReviewInput } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
export function validateScientificIntegrity(input: AcademicReviewInput, guidelines: string[], origin: string | undefined, submit: boolean, partial = false, assessment?: Parameters<typeof requiresScientificIntegrity>[2]) {
  if (Object.keys(input.integrityChecks ?? {}).some(key => !scientificIntegrityChecks.some(check => check.key === key))) throw AppError.badRequest("Unknown integrity checklist item");
  if (!submit) return;
  const required = !partial && requiresScientificIntegrity(guidelines, origin, assessment);
  for (const check of scientificIntegrityChecks) {
    const response = input.integrityChecks?.[check.key];
    if (!response && !required) continue;
    if (!response || !["CHECKED", "CONCERN", "NOT_APPLICABLE", "INSUFFICIENT_EVIDENCE"].includes(response.status)) throw AppError.badRequest("Complete the academic integrity checklist", { key: check.key });
    if (response.status === "NOT_APPLICABLE" && !check.allowNotApplicable) throw AppError.badRequest("This integrity check cannot be marked N/A", { key: check.key });
    if ((response.status === "CONCERN" || response.status === "INSUFFICIENT_EVIDENCE") && !hasIntegrityExplanation(input, check.key)) throw AppError.badRequest("Describe the integrity concern or missing evidence for human review", { key: check.key });
  }
  if (input.overallAssessment === "STRONG" && Object.values(input.integrityChecks ?? {}).some(check => check.status === "CONCERN" || check.status === "INSUFFICIENT_EVIDENCE")) throw AppError.conflict("Unresolved integrity concerns or insufficient evidence prevent internal readiness approval");
}
