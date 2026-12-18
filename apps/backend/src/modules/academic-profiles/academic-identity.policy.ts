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
 * Google is authoritative for Gmail, or a Workspace mailbox with a consistent hosted domain.
 * An email_verified claim on a third-party Google Account alone is insufficient.
 */
export function googleMailboxAuthority(identity: { email: string; emailVerified: boolean; hostedDomain?: string }): "GOOGLE_GMAIL" | "GOOGLE_WORKSPACE" | null {
  if (!identity.emailVerified) return null;
  const domain = normalizedInstitutionHost(normalizeEmail(identity.email).split("@")[1] ?? "");
  if (!domain) return null;
  if (identity.hostedDomain !== undefined && normalizedInstitutionHost(identity.hostedDomain) !== domain) return null;
  if (domain === "gmail.com" || domain === "googlemail.com") return "GOOGLE_GMAIL";
  return identity.hostedDomain !== undefined ? "GOOGLE_WORKSPACE" : null;
}
export function googleIdentityMayRecogniseInstitution(identity: { email: string; emailVerified: boolean; hostedDomain?: string }): boolean {
  return googleMailboxAuthority(identity) !== null;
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
