import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { normalizeEmail } from "./identity-foundation.rules.js";

// Private evidence in the existing evidence ledger. Never projected as academic verification.
export const MAILBOX_EVIDENCE_PREFIX = "MAILBOX_";
export const MAILBOX_METHODS = ["EMAIL_LINK", "EMAIL_OTP", "PASSWORD_RESET", "GOOGLE_GMAIL", "GOOGLE_WORKSPACE"] as const;
export type MailboxVerificationMethod = typeof MAILBOX_METHODS[number];
const DIRECT_METHODS = MAILBOX_METHODS.filter(method => !method.startsWith("GOOGLE_"));
const GOOGLE_METHODS = ["GOOGLE_GMAIL", "GOOGLE_WORKSPACE"] as const;
export function googleMailboxEvidenceTypes(subject: string) {
  const binding = createHash("sha256").update(`GOOGLE:${subject}`).digest("hex").slice(0, 32);
  return GOOGLE_METHODS.map(method => `${MAILBOX_EVIDENCE_PREFIX}${method}:${binding}`);
}

/** The same authority boundary before SQL discovery count/order/pagination; alias u is fixed. */
export function trustedPrimaryMailboxWhere() {
  return Prisma.sql`(
    (u.google_id IS NULL AND NOT EXISTS (SELECT 1 FROM oauth_accounts oa WHERE oa.user_id=u.id AND oa.provider='GOOGLE'))
    OR EXISTS (SELECT 1 FROM academic_profiles mp JOIN academic_verification_evidence me ON me.profile_id=mp.id
      WHERE mp.user_id=u.id AND (me.type IN (${Prisma.join(DIRECT_METHODS.map(method => `${MAILBOX_EVIDENCE_PREFIX}${method}`))})
        OR me.type LIKE 'MAILBOX_GOOGLE_GMAIL:%' OR me.type LIKE 'MAILBOX_GOOGLE_WORKSPACE:%')
      AND me.source='SYSTEM' AND me.status='VALIDATED' AND me.validated_at IS NOT NULL AND LOWER(TRIM(me.value))=LOWER(TRIM(u.email)))
    OR EXISTS (SELECT 1 FROM email_verification_tokens mt WHERE mt.user_id=u.id AND LOWER(TRIM(mt.email))=LOWER(TRIM(u.email))
      AND mt.purpose IN ('PRIMARY_EMAIL_VERIFICATION','SECONDARY_EMAIL_VERIFICATION')
      AND mt.consumed_at IS NOT NULL AND mt.invalidated_at IS NULL AND mt.consumed_at<=mt.expires_at)
  )`;
}

export async function recordMailboxOwnership(db: Prisma.TransactionClient, userId: string, emailInput: string, method: MailboxVerificationMethod, at = new Date(), providerSubject?: string) {
  const email = normalizeEmail(emailInput);
  const profile = await db.academicProfile.upsert({ where: { userId }, create: { userId }, update: {} });
  if (method.startsWith("GOOGLE_") && !providerSubject) throw new Error("Google mailbox evidence requires its validated provider subject");
  const type = providerSubject && method.startsWith("GOOGLE_")
    ? googleMailboxEvidenceTypes(providerSubject).find(value => value.startsWith(`${MAILBOX_EVIDENCE_PREFIX}${method}:`))!
    : `${MAILBOX_EVIDENCE_PREFIX}${method}`;
  const existing = await db.academicVerificationEvidence.findFirst({ where: { profileId: profile.id, type, value: email, status: "VALIDATED" } });
  if (!existing) await db.academicVerificationEvidence.create({ data: { profileId: profile.id, type, value: email, status: "VALIDATED", source: "SYSTEM", createdAt: at, validatedAt: at } });
}

/** A timestamp or historical Google association alone cannot prove mailbox ownership. */
async function mailboxProofForUsers(userIds: string[], db: Prisma.TransactionClient) {
  const [profiles, links] = await Promise.all([
    db.academicProfile.findMany({ where: { userId: { in: userIds } }, select: { id: true, userId: true } }),
    db.emailVerificationToken.findMany({ where: { userId: { in: userIds }, consumedAt: { not: null }, invalidatedAt: null, purpose: { in: ["PRIMARY_EMAIL_VERIFICATION", "SECONDARY_EMAIL_VERIFICATION"] } }, select: { userId: true, email: true, consumedAt: true, expiresAt: true } }),
  ]);
  const owners = new Map(profiles.map(profile => [profile.id, profile.userId]));
  const proofs = profiles.length ? await db.academicVerificationEvidence.findMany({ where: { profileId: { in: profiles.map(profile => profile.id) }, OR: [{ type: { in: DIRECT_METHODS.map(method => `${MAILBOX_EVIDENCE_PREFIX}${method}`) } }, ...GOOGLE_METHODS.map(method => ({ type: { startsWith: `${MAILBOX_EVIDENCE_PREFIX}${method}:` } }))], source: "SYSTEM", status: "VALIDATED", validatedAt: { not: null } } }) : [];
  const result = new Map(userIds.map(id => [id, new Set<string>()]));
  for (const proof of proofs) {
    const owner = owners.get(proof.profileId);
    if (owner && proof.value) result.get(owner)?.add(normalizeEmail(proof.value));
  }
  for (const link of links) if (link.email && link.consumedAt && link.consumedAt <= link.expiresAt) result.get(link.userId)?.add(normalizeEmail(link.email));
  return result;
}

export async function provenMailboxEmails(userId: string, db: Prisma.TransactionClient = getPrisma()): Promise<Set<string>> {
  return (await mailboxProofForUsers([userId], db)).get(userId) ?? new Set();
}

/** Compatibility preserves ordinary historical account access. Known Google-only mailbox
 * claims require direct/provider-authoritative proof for invitations and academic privileges.
 * The bounded batch also keeps mentor discovery from adding one proof query per candidate.
 */
export async function mailboxPolicyForUsers(userIds: string[], db: Prisma.TransactionClient = getPrisma()) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map<string, { emails: Set<string>; primaryTrusted: boolean; requiresReverification: boolean }>();
  const [users, emails, google, proof] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, emailVerifiedAt: true, googleId: true, isActive: true, accountStatus: true } }),
    db.userEmail.findMany({ where: { userId: { in: ids }, verifiedAt: { not: null } }, select: { userId: true, normalizedEmail: true } }),
    db.oAuthAccount.findMany({ where: { userId: { in: ids }, provider: "GOOGLE" }, select: { userId: true } }),
    mailboxProofForUsers(ids, db),
  ]);
  const googleIds = new Set(google.map(account => account.userId));
  const aliases = new Map(ids.map(id => [id, new Set<string>()]));
  for (const email of emails) aliases.get(email.userId)?.add(normalizeEmail(email.normalizedEmail));
  return new Map(users.map(user => {
    const primary = normalizeEmail(user.email), candidates = aliases.get(user.id) ?? new Set<string>();
    if (user.emailVerifiedAt) candidates.add(primary);
    const needsProof = Boolean(user.googleId || googleIds.has(user.id));
    const verified = new Set([...candidates].filter(email => !needsProof || proof.get(user.id)?.has(email)));
    const active = user.isActive && user.accountStatus === "ACTIVE";
    return [user.id, { emails: active ? verified : new Set<string>(), primaryTrusted: active && Boolean(user.emailVerifiedAt) && verified.has(primary), requiresReverification: active && Boolean(user.emailVerifiedAt) && needsProof && !verified.has(primary) }];
  }));
}

export async function mailboxPolicyForUser(userId: string, db: Prisma.TransactionClient = getPrisma()) {
  return (await mailboxPolicyForUsers([userId], db)).get(userId) ?? { emails: new Set<string>(), primaryTrusted: false, requiresReverification: false };
}
