import { AppError } from "../../common/exceptions/app-error.js";
import { z } from "zod";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import { normalizeEmail } from "../identity/identity-foundation.rules.js";
import { approvedInstitutionDomains, trustedInstitutionForEmail } from "../identity/institution-domain.service.js";
import { verifiedInstitutionalIdentity } from "./institutional-identity.service.js";
import { academicEmailDelivery, academicEmailOtpMatches, generateAcademicEmailOtp, hashAcademicEmailOtp } from "./academic-email.service.js";
import { recordMailboxOwnership } from "../identity/email-ownership.service.js";
import { affiliationService } from "../verification/affiliation.service.js";
import { capabilityService } from "../authorization/capability.service.js";
import { env } from "../../config/env.js";

const OTP_TTL_MINUTES = env.ACADEMIC_EMAIL_OTP_TTL_MINUTES;
const OTP_MAX_ATTEMPTS = env.ACADEMIC_EMAIL_OTP_MAX_ATTEMPTS;
const unavailableEmail = () => new AppError(409, "INSTITUTIONAL_EMAIL_UNAVAILABLE", "This email cannot be linked. Use another institutional email.");
const emailDomain = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();

function maskEmail(email: string) {
  const [local = "", domain = ""] = email.split("@");
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

async function userId(value: string) {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.unauthorized();
  const user = await getPrisma().user.findUnique({
    where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }, select: { id: true },
  });
  if (!user) throw AppError.unauthorized();
  return user.id;
}

async function currentProfile(value: string) {
  const id = await userId(value);
  const profile = await getPrisma().academicProfile.findUnique({ where: { userId: id } });
  if (!profile?.institutionalEmail) throw AppError.badRequest("Add and save an institutional email first");
  return { id, profile, email: normalizeEmail(profile.institutionalEmail) };
}

export const institutionalEmailVerificationService = {
  async status(value: string) {
    const id = await userId(value);
    const db = getPrisma();
    const [profile, affiliation, user] = await Promise.all([
      db.academicProfile.findUnique({ where: { userId: id } }),
      db.affiliation.findFirst({ where: { userId: id, isPrimary: true, isCurrent: true } }),
      db.user.findUniqueOrThrow({ where: { id } }),
    ]);
    const savedEmail = profile?.institutionalEmail ? normalizeEmail(profile.institutionalEmail) : undefined;
    const trusted = savedEmail ? await trustedInstitutionForEmail(savedEmail) : await trustedInstitutionForEmail(user.email);
    const proof = trusted ? await verifiedInstitutionalIdentity(id, trusted.institution.id, db, savedEmail) : null;
    const identity = proof && (!savedEmail || proof.email === savedEmail) ? proof : null;
    const linkedEmail = identity ? await db.userEmail.findUnique({ where: { normalizedEmail: identity.email } }) : null;
    const challenge = savedEmail ? await db.academicEmailVerificationChallenge.findUnique({ where: { userId_email: { userId: id, email: savedEmail } } }) : null;
    const websiteDomains = affiliation ? await approvedInstitutionDomains(affiliation.institutionId, "WEBSITE") : [];
    const emailDomains = affiliation ? await approvedInstitutionDomains(affiliation.institutionId, "EMAIL") : [];
    return {
      email: identity?.email ?? profile?.institutionalEmail ?? undefined,
      verified: Boolean(identity), verifiedAt: identity?.verifiedAt.toISOString(),
      pending: Boolean(trusted && !identity && challenge && challenge.expiresAt > new Date()),
      expiresAt: challenge && !identity ? challenge.expiresAt.toISOString() : undefined,
      resendAt: challenge ? new Date(challenge.sentAt.getTime() + env.ACADEMIC_EMAIL_RESEND_COOLDOWN_SECONDS * 1000).toISOString() : undefined,
      trustedInstitution: Boolean(trusted),
      institutionName: trusted?.institution.name ?? affiliation?.institutionName, institutionId: trusted?.institution.id ?? affiliation?.institutionId,
      selectedInstitutionId: affiliation?.institutionId,
      matchesSelectedInstitution: Boolean(identity && affiliation?.institutionId === identity.institutionId),
      canRemove: Boolean(savedEmail && (!identity || linkedEmail?.purpose === "INSTITUTIONAL" && !linkedEmail.isPrimary) && !["VERIFIED", "PENDING", "NEEDS_MORE_INFORMATION"].includes(profile?.positionStatus ?? "")),
      source: identity?.source, accountEmailVerified: Boolean(user.emailVerifiedAt),
      officialDomains: websiteDomains.map(item => item.domain),
      // Email ownership requires an exact approved domain; website subdomain policy is separate.
      approvedEmailDomains: emailDomains.map(({ domain }) => ({ domain, allowSubdomains: false })),
    };
  },

  async requestChallenge(value: string, emailInput?: string) {
    if (emailInput !== undefined && !z.string().trim().email().max(320).safeParse(emailInput).success) {
      throw new AppError(400, "INVALID_INSTITUTIONAL_EMAIL", "Enter a valid institutional email address.");
    }
    const id = await userId(value), db = getPrisma();
    const status = await this.status(value);
    if (status.verified && (!emailInput || normalizeEmail(emailInput) === status.email)) return { ...status, alreadyVerified: true };
    const profile = await db.academicProfile.findUnique({ where: { userId: id } });
    const email = normalizeEmail(emailInput ?? profile?.institutionalEmail ?? "");
    const institution = (await trustedInstitutionForEmail(email))?.institution;
    if (!institution) {
      const unavailable = status.approvedEmailDomains?.length === 0;
      throw new AppError(400, unavailable ? "INSTITUTIONAL_EMAIL_VERIFICATION_UNAVAILABLE" : "INSTITUTIONAL_EMAIL_DOMAIN_UNAPPROVED",
        unavailable ? "This email domain is not supported. You can skip institutional email or contact support." : "Use an email from a supported institutional domain.");
    }
    if (!status.accountEmailVerified) throw AppError.forbidden("Verify your account email first");
    if (!profile) throw AppError.badRequest("Complete your academic profile first");
    const code = generateAcademicEmailOtp();
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);
    const codeHash = hashAcademicEmailOtp(id, email, code);
    const reused = await getPrisma().$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const live = await tx.academicProfile.findUnique({ where: { id: profile.id } });
      const account = await tx.user.findUniqueOrThrow({ where: { id } });
      const trusted = await trustedInstitutionForEmail(email, tx);
      if (!live || !account.isActive || account.accountStatus !== "ACTIVE" || !account.emailVerifiedAt || !trusted) throw AppError.conflict("Account or institution changed; refresh before requesting a code");
      const identity = await verifiedInstitutionalIdentity(id, trusted.institution.id, tx, email);
      if (identity?.email === email) {
        await tx.academicProfile.update({ where: { id: profile.id }, data: { institutionalEmail: email, institutionalEmailVerifiedAt: identity.verifiedAt } });
        return "REUSED";
      }
      const [existing, loginOwner] = await Promise.all([tx.userEmail.findUnique({ where: { normalizedEmail: email } }), tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } })]);
      const recent = await tx.academicEmailVerificationChallenge.findFirst({ where: { userId: id, sentAt: { gt: new Date(Date.now() - env.ACADEMIC_EMAIL_RESEND_COOLDOWN_SECONDS * 1000) } } });
      if (recent) throw new AppError(429, "INSTITUTIONAL_EMAIL_COOLDOWN", "Please wait before requesting another verification code.");
      await tx.academicEmailVerificationChallenge.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: new Date() } });
      await tx.academicProfile.update({ where: { id: profile.id }, data: { institutionalEmail: email, institutionalEmailVerifiedAt: null } });
      if (existing && existing.userId !== id || loginOwner && loginOwner.id !== id) {
        // Identical acknowledgement; no email, link or ownership disclosure for unrelated accounts.
        await tx.academicEmailVerificationChallenge.upsert({ where: { userId_email: { userId: id, email } },
          create: { userId: id, email, codeHash, expiresAt, consumedAt: new Date(), sentAt: new Date() },
          update: { codeHash, expiresAt, consumedAt: new Date(), sentAt: new Date() } });
        return "UNAVAILABLE";
      }
      await tx.academicEmailVerificationChallenge.upsert({
      where: { userId_email: { userId: id, email } },
      create: { userId: id, email, codeHash, attempts: 0, maxAttempts: OTP_MAX_ATTEMPTS, expiresAt, sentAt: new Date() },
      update: { codeHash, attempts: 0, maxAttempts: OTP_MAX_ATTEMPTS, expiresAt, consumedAt: null, sentAt: new Date() },
      });
      return "CREATED";
    });
    if (reused === "REUSED") return { ...await this.status(value), alreadyVerified: true };
    if (reused === "UNAVAILABLE") return { email: maskEmail(email), expiresAt: expiresAt.toISOString(), resendAt: new Date(Date.now() + env.ACADEMIC_EMAIL_RESEND_COOLDOWN_SECONDS * 1000).toISOString() };
    const accountForMail = await db.user.findUnique({ where: { id }, select: { fullName: true } });
    const locale = profile.notificationLocale === "en" ? "en" : "vi";
    try {
      await academicEmailDelivery.sendVerificationCode({
        email,
        code,
        expiresInMinutes: OTP_TTL_MINUTES,
        name: accountForMail?.fullName,
        institutionName: institution.name,
        locale,
      });
    } catch (error) {
      await getPrisma().academicEmailVerificationChallenge.updateMany({
        where: { userId: id, email, codeHash }, data: { consumedAt: new Date() },
      });
      throw error;
    }
    await auditService.log("AFFILIATION_VERIFICATION_SUBMITTED", {
      userId: value, targetTableName: "academic_profiles", targetRecordId: profile.id,
      details: { institutionId: institution.id, domain: emailDomain(email), method: "INSTITUTIONAL_EMAIL" },
    });
    return { email: maskEmail(email), expiresAt: expiresAt.toISOString(), resendAt: new Date(Date.now() + env.ACADEMIC_EMAIL_RESEND_COOLDOWN_SECONDS * 1000).toISOString() };
  },

  async verifyChallenge(value: string, code: string, emailInput?: string) {
    const prisma = getPrisma();
    const { id, profile, email } = await currentProfile(value);
    const now = new Date();
    if (emailInput && normalizeEmail(emailInput) !== email) throw AppError.badRequest("The verification code is invalid or expired");
    const codeHash = hashAcademicEmailOtp(id, email, code);
    const challenge = await prisma.academicEmailVerificationChallenge.findUnique({ where: { userId_email: { userId: id, email } } });
    if (!challenge || !academicEmailOtpMatches(challenge.codeHash, codeHash) || challenge.consumedAt
      || challenge.expiresAt <= now || challenge.attempts >= challenge.maxAttempts) {
      if (challenge && !challenge.consumedAt && challenge.expiresAt > now && challenge.attempts < challenge.maxAttempts) {
        await prisma.academicEmailVerificationChallenge.updateMany({ where: { id: challenge.id, codeHash: challenge.codeHash, consumedAt: null, attempts: { lt: challenge.maxAttempts } }, data: { attempts: { increment: 1 } } });
      }
      throw AppError.badRequest("The verification code is invalid or expired");
    }
    const institution = (await trustedInstitutionForEmail(email))?.institution;
    if (!institution) throw AppError.badRequest("This institution is no longer eligible for email verification");
    const claimedEmail = await prisma.userEmail.findUnique({ where: { normalizedEmail: email } });
    if (claimedEmail && claimedEmail.userId !== id) throw unavailableEmail();
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const consumedAt = new Date();
      const claimed = await tx.academicEmailVerificationChallenge.updateMany({
        where: { id: challenge.id, codeHash, consumedAt: null, attempts: { lt: challenge.maxAttempts }, expiresAt: { gt: consumedAt } },
        data: { consumedAt },
      });
      if (!claimed.count) throw AppError.badRequest("The verification code is invalid or expired");
      const current = await tx.academicProfile.findUnique({ where: { id: profile.id }, select: { institutionalEmail: true } });
      if (current?.institutionalEmail?.toLowerCase() !== email) throw AppError.conflict("Institutional email changed; request a new code");
      const account = await tx.user.findUniqueOrThrow({ where: { id } });
      const trusted = await trustedInstitutionForEmail(email, tx);
      const loginOwner = await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
      if (!account.isActive || account.accountStatus !== "ACTIVE" || !account.emailVerifiedAt || !trusted) throw AppError.conflict("Account or institution changed before email verification");
      if (loginOwner && loginOwner.id !== id) throw unavailableEmail();
      const verifiedEmail = await tx.userEmail.upsert({
        where: { normalizedEmail: email },
        create: { userId: id, normalizedEmail: email, purpose: "INSTITUTIONAL", verifiedAt: consumedAt },
        update: { verifiedAt: consumedAt },
      });
      if (verifiedEmail.userId !== id) {
        throw unavailableEmail();
      }
      await recordMailboxOwnership(tx, id, email, "EMAIL_OTP", consumedAt);
      await tx.academicProfile.update({ where: { id: profile.id }, data: { institutionalEmailVerifiedAt: consumedAt } });
      await tx.academicVerificationEvidence.deleteMany({
        where: { profileId: profile.id, type: { in: ["INSTITUTIONAL_EMAIL", "TRUSTED_INSTITUTION"] } },
      });
      await tx.academicVerificationEvidence.createMany({ data: [
        { profileId: profile.id, type: "INSTITUTIONAL_EMAIL", value: email, status: "VALIDATED", source: "SYSTEM", createdAt: consumedAt, validatedAt: consumedAt },
        { profileId: profile.id, type: "TRUSTED_INSTITUTION", value: institution.id, status: "VALIDATED", source: "SYSTEM", createdAt: consumedAt, validatedAt: consumedAt },
      ] });
    });
    await auditService.log("INSTITUTIONAL_EMAIL_VERIFIED", {
      userId: value, targetTableName: "user_emails", details: { purpose: "INSTITUTIONAL", institutionId: institution.id },
    });
    await affiliationService.verifyFromEmail(id, email, { preserveSelectedInstitution: true });
    await capabilityService.evaluateWithRetry(id);
    return this.status(value);
  },

  async remove(value: string) {
    const id = await userId(value), db = getPrisma();
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const profile = await tx.academicProfile.findUnique({ where: { userId: id } });
      if (!profile?.institutionalEmail) return;
      if (["VERIFIED", "PENDING", "NEEDS_MORE_INFORMATION"].includes(profile.positionStatus)) throw new AppError(409, "INSTITUTIONAL_EMAIL_IN_USE", "This email supports an active Lecturer verification. Use the existing verification correction workflow.");
      const email = normalizeEmail(profile.institutionalEmail);
      const record = await tx.userEmail.findUnique({ where: { normalizedEmail: email } });
      if (record?.userId === id && (record.isPrimary || record.purpose !== "INSTITUTIONAL")) throw new AppError(409, "ACCOUNT_EMAIL_IN_USE", "Manage this login email through account security.");
      if (record?.userId === id) await tx.userEmail.delete({ where: { id: record.id } });
      await tx.academicEmailVerificationChallenge.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: new Date() } });
      await tx.academicProfile.update({ where: { id: profile.id }, data: { institutionalEmail: null, institutionalEmailVerifiedAt: null } });
      const affiliation = await tx.affiliation.findFirst({ where: { userId: id, isPrimary: true, isCurrent: true } });
      if (affiliation?.verificationMethod === "INSTITUTIONAL_EMAIL" && !await verifiedInstitutionalIdentity(id, affiliation.institutionId, tx)) {
        await tx.affiliation.update({ where: { id: affiliation.id }, data: { verificationStatus: "NOT_SUBMITTED", verifiedAt: null } });
        await tx.academicProfile.update({ where: { id: profile.id }, data: { affiliationStatus: "NOT_SUBMITTED" } });
        await tx.verificationEvidence.updateMany({ where: { userId: id, verificationType: "AFFILIATION", sourceType: "INSTITUTIONAL_EMAIL", status: "VERIFIED" }, data: { status: "INVALIDATED", invalidatedAt: new Date() } });
      }
    });
    await auditService.log("INSTITUTIONAL_EMAIL_REMOVED", { userId: id, targetTableName: "user_emails" });
    await capabilityService.evaluateWithRetry(id);
    return this.status(value);
  },

  async invalidate(value: string) {
    const id = await userId(value);
    await getPrisma().academicEmailVerificationChallenge.updateMany({
      where: { userId: id, consumedAt: null }, data: { consumedAt: new Date() },
    });
  },
};
