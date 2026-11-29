import type { Prisma } from "../../generated/prisma/client.js";
import { normalizedInstitutionHost } from "../identity/institution-domain.service.js";
import { normalizeEmail } from "../identity/identity-foundation.rules.js";

/**
 * Academic role and institution are profile information. Only privileged capabilities
 * (formal mentorship, Lecturer-only academic review) need manual Lecturer verification.
 */
export const AFFILIATION_MANUAL_APPROVAL_RETIRED_MESSAGE =
  "Institution affiliation no longer needs manual approval. Select your institution in your profile; recognized institutional emails fill it in automatically.";

/** Only a declared Lecturer can open the manual verification workflow. */
export function canRequestLecturerVerification(academicRole: string | null | undefined): boolean {
  return academicRole === "LECTURER";
}

/**
 * Google ID-token rule for automatic institution recognition (the token signature, audience,
 * issuer and nonce are already validated in google-oidc.service.ts).
 * `email_verified` proves mailbox ownership, the same proof as an email-link verification.
 * When Google also sends a Workspace `hd` claim it must equal the email domain; a mismatching or
 * malformed `hd` disables recognition. The domain must still be in the trusted registry.
 */
export function googleIdentityMayRecogniseInstitution(identity: { email: string; emailVerified: boolean; hostedDomain?: string }): boolean {
  if (!identity.emailVerified) return false;
  const domain = normalizedInstitutionHost(normalizeEmail(identity.email).split("@")[1] ?? "");
  if (!domain) return false;
  if (identity.hostedDomain === undefined) return true;
  const hosted = normalizedInstitutionHost(identity.hostedDomain);
  return hosted === domain;
}

/** Use the original Lecturer claim, including legacy position snapshots, for the review queue. */
export const lecturerVerificationRequestWhere: Prisma.VerificationEvidenceWhereInput = {
  verificationType: "POSITION",
  AND: [{ OR: [
    { metadata: { path: ["academicRole"], equals: "LECTURER" } },
    { metadata: { path: ["primaryPosition"], equals: "LECTURER" } },
    { metadata: { path: ["positionCategory"], equals: "LECTURER" } },
  ] }],
};
