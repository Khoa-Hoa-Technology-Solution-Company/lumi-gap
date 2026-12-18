import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { trustedInstitutionForEmail } from "../identity/institution-domain.service.js";
import { provenMailboxEmails } from "../identity/email-ownership.service.js";
import { normalizeEmail } from "../identity/identity-foundation.rules.js";

export async function verifiedInstitutionalIdentity(userId: string, institutionId: string, db: Prisma.TransactionClient = getPrisma(), emailInput?: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.isActive || user.accountStatus !== "ACTIVE") return null;
  const emails = await db.userEmail.findMany({ where: { userId, verifiedAt: { not: null } }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] });
  const proof = await provenMailboxEmails(userId, db);
  const accountEmail = normalizeEmail(user.email);
  // Reuse account ownership directly, even for an old account with no UserEmail mirror.
  const candidates = [
    ...(user.emailVerifiedAt ? [{ email: accountEmail, verifiedAt: user.emailVerifiedAt, emailIdentityId: emails.find(item => item.normalizedEmail === accountEmail)?.id, source: "ACCOUNT" as const }] : []),
    ...emails.filter(item => item.normalizedEmail !== accountEmail).map(item => ({ email: item.normalizedEmail, verifiedAt: item.verifiedAt!, emailIdentityId: item.id, source: "LINKED" as const })),
  ];
  for (const candidate of candidates) {
    if (emailInput && candidate.email !== normalizeEmail(emailInput)) continue;
    if (!proof.has(candidate.email)) continue;
    const trusted = await trustedInstitutionForEmail(candidate.email, db);
    if (trusted?.institution.id === institutionId) return { ...candidate, institutionId, domain: trusted.domain };
  }
  return null;
}

/**
 * The institution a user's verified email(s) prove membership of, used only to prefill the
 * institution picker. It does not infer current enrolment, employment or any academic role.
 */
export async function recognisedInstitutionForUser(userId: string, db: Prisma.TransactionClient = getPrisma()) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.isActive || user.accountStatus !== "ACTIVE") return null;
  const emails = await db.userEmail.findMany({ where: { userId, verifiedAt: { not: null } }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] });
  const candidates = [...new Set([...(user.emailVerifiedAt ? [normalizeEmail(user.email)] : []), ...emails.map(item => item.normalizedEmail)])];
  const proof = await provenMailboxEmails(userId, db);
  for (const email of candidates) {
    if (!proof.has(email)) continue;
    const trusted = await trustedInstitutionForEmail(email, db);
    if (trusted) return { id: trusted.institution.id, name: trusted.institution.name, domain: trusted.domain, hostInstitution: trusted.institution.hostInstitution };
  }
  return null;
}

/**
 * Self-correcting an institution never rewrites email provenance: the user's verified emails stay
 * untouched. When the (re)selected institution is the one a verified email proves membership of,
 * the affiliation is recognised from that email; otherwise it stays a plain self-declaration.
 * This says nothing about current enrolment or employment.
 */
export async function emailRecognisedAffiliation(userId: string, institutionId: string, db: Prisma.TransactionClient) {
  const identity = await verifiedInstitutionalIdentity(userId, institutionId, db);
  if (!identity) return null;
  return {
    domain: identity.domain,
    email: identity.email,
    affiliationPatch: {
      verificationStatus: "VERIFIED" as const,
      verificationMethod: "INSTITUTIONAL_EMAIL",
      verificationSource: "EMAIL",
      institutionDomain: identity.domain,
      verifiedAt: new Date(),
    },
  };
}
