import { googleMailboxEvidenceTypes, mailboxPolicyForUser, recordMailboxOwnership } from "../identity/email-ownership.service.js";
import { resolveResearchClassification, validateSupervisionTopics } from "../taxonomy/research-classification.service.js";
import { enqueueRecomputeForumTopics } from "../personalization/personalization-topics.service.js";
import crypto from "node:crypto";
import {
  classifyAcademicPosition, isAdminSystemRole, type AcademicRole, type ActivateAccountResponse, type AuthResponse, type AuthTokens,
  type EmailVerificationDeliveryStatus, type EmailVerificationState, type InspectAccountInvitationResponse, type PrimaryPosition,
  type ResendEmailVerificationResponse, type SystemRole, type UpdateUnverifiedEmailResponse,
  type User, type VerifyEmailResponse,
} from "@trend/shared-types";
import { env } from "../../config/env.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import type { User as PrismaUser } from "../../generated/prisma/client.js";
import { auditService } from "../audit/audit.service.js";
import { capabilityService } from "../authorization/capability.service.js";
import { admissionPolicyService } from "../identity/admission-policy.service.js";
import { isEligibleVerifiedLecturer, normalizeEmail } from "../identity/identity-foundation.rules.js";
import { participantScopeForUser } from "../identity/participant-scope.service.js";
import { applyDisplayNameChangeLimit } from "../academic-profiles/display-name-policy.service.js";
import { affiliationService } from "../verification/affiliation.service.js";
import { emailRecognisedAffiliation, recognisedInstitutionForUser } from "../academic-profiles/institutional-identity.service.js";
import { googleIdentityMayRecogniseInstitution, googleMailboxAuthority } from "../academic-profiles/academic-identity.policy.js";
import { resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";
import { authMailService, PASSWORD_RESET_TOKEN_TTL_MINUTES, type MailLocale } from "./auth-mail.service.js";
import {
  EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
  EMAIL_VERIFICATION_TOKEN_TTL_MS,
  invalidatePendingEmailVerificationTokens,
  replaceActiveEmailVerificationToken,
  type EmailVerificationPurpose,
} from "./email-verification-token.service.js";
import { emailVerificationRateLimitService } from "./email-verification-rate-limit.service.js";
import { replaceActivePasswordResetToken } from "./password-reset-token.service.js";
import { canProposeCommunity } from "../communities/community.rules.js";
import { passwordService } from "./password.service.js";
import { createOpaqueToken, hashOpaqueToken, tokenService } from "./token.service.js";
import type {
  ActivateAccountInput, AddEmailInput, ChangePasswordInput, LoginInput, RegisterInput, ResetPasswordInput,
  UpdateAcademicProfileInput, UpdateProfileInput, UpdateUnverifiedEmailInput,
} from "./dto/auth.schema.js";

const RESET_TOKEN_TTL_MS = PASSWORD_RESET_TOKEN_TTL_MINUTES * 60 * 1_000;

export interface SessionContext { userAgent?: string; ipAddress?: string }
export interface GoogleIdentity {
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
  hostedDomain?: string;
}

function userWhere(userId: string): { id: string } | { legacyMongoId: string } | null {
  const parsed = parseDatabaseId(userId);
  if (!parsed) return null;
  return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value };
}

async function findUser(userId: string): Promise<PrismaUser | null> {
  const where = userWhere(userId);
  return where ? getPrisma().user.findUnique({ where }) : null;
}

function durationMs(value: string): number {
  const match = /^(\d+)(s|m|h|d)$/.exec(value);
  if (!match) throw new Error("JWT_REFRESH_TTL must use s, m, h, or d units");
  const amount = Number(match[1]);
  const factor = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as "s" | "m" | "h" | "d"];
  return amount * factor;
}

function inferPrimaryPosition(title?: string, explicit?: PrimaryPosition): PrimaryPosition {
  if (explicit && explicit !== "OTHER") return explicit;
  if (!title) return explicit || "OTHER";
  const lower = title.toLowerCase().trim();
  if (
    lower.includes("student") ||
    lower.includes("undergraduate") ||
    lower.includes("master") ||
    lower.includes("phd") ||
    lower.includes("bachelor") ||
    lower.includes("học viên") ||
    lower.includes("sinh viên") ||
    lower.includes("nghiên cứu sinh")
  ) {
    return "STUDENT";
  }
  if (
    lower.includes("lecturer") ||
    lower.includes("professor") ||
    lower.includes("faculty") ||
    lower.includes("giảng viên") ||
    lower.includes("giáo viên") ||
    lower.includes("trợ giảng") ||
    lower.includes("teaching")
  ) {
    return "LECTURER";
  }
  if (
    lower.includes("research") ||
    lower.includes("postdoc") ||
    lower.includes("scientist") ||
    lower.includes("fellow") ||
    lower.includes("viện") ||
    lower.includes("nghiên cứu viên")
  ) {
    return "RESEARCH_STAFF";
  }
  return "OTHER";
}

function legacyProfileType(position: PrimaryPosition): "student" | "lecturer" | "researcher" | null {
  if (position === "STUDENT") return "student";
  if (position === "LECTURER") return "lecturer";
  if (position === "RESEARCH_STAFF") return "researcher";
  return null;
}

function academicRoleFromPosition(position: PrimaryPosition): AcademicRole {
  if (position === "STUDENT") return "STUDENT";
  if (position === "LECTURER") return "LECTURER";
  return "RESEARCHER";
}

function primaryPositionFromAcademicRole(role: AcademicRole): PrimaryPosition {
  if (role === "STUDENT") return "STUDENT";
  if (role === "LECTURER") return "LECTURER";
  return "RESEARCH_STAFF";
}

function titleFromAcademicRole(role: AcademicRole | undefined): string {
  if (role === "STUDENT") return "Student";
  if (role === "LECTURER") return "Lecturer";
  if (role === "RESEARCHER") return "Researcher";
  return "";
}

function cleanTags(value: string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return Array.from(new Set(value.map((item) => item.trim()).filter(Boolean)));
}

function policyFlag(policy: unknown, keys: string[]): boolean {
  if (!policy || typeof policy !== "object") return false;
  const record = policy as Record<string, unknown>;
  return keys.some((key) => {
    const value = record[key];
    return value === true || (value && typeof value === "object" && (value as Record<string, unknown>).enabled === true);
  });
}

async function safeAuditLog(
  action: string,
  payload: Parameters<typeof auditService.log>[1],
): Promise<void> {
  try {
    await auditService.log(action, payload);
  } catch (error) {
    logger.warn({ event: "auth.audit.write_failed", action, err: error instanceof Error ? error.message : "unknown" }, "Failed to record auth audit event");
  }
}

async function runPostActivationHooks(input: {
  userId: string;
  email: string;
  fullName: string;
  isPrimary: boolean;
  sendWelcome: boolean;
  locale?: MailLocale;
  /** False when the sign-in provider cannot vouch for the mailbox's institution (e.g. Google with an inconsistent `hd`). */
  recogniseInstitution?: boolean;
}): Promise<void> {
  try {
    if (input.recogniseInstitution !== false) await affiliationService.verifyFromEmail(input.userId, input.email, { preserveSelectedInstitution: true });
  } catch (error) {
    logger.warn({ event: "auth.post_activation.affiliation_failed", userId: input.userId, err: error instanceof Error ? error.message : "unknown" }, "Affiliation verification after email activation failed");
  }
  try {
    await capabilityService.evaluate(input.userId);
  } catch (error) {
    logger.warn({ event: "auth.post_activation.capability_failed", userId: input.userId, err: error instanceof Error ? error.message : "unknown" }, "Capability evaluation after email activation failed");
  }
  if (input.isPrimary && input.sendWelcome) {
    await sendWelcomeEmailOnce(input.userId, input.email, input.fullName, input.locale ?? "vi");
  }
}

async function sendWelcomeEmailOnce(
  userId: string,
  email: string,
  fullName: string,
  locale: MailLocale = "vi",
): Promise<boolean> {
  if (env.EMAIL_DELIVERY_MODE === "disabled") return false;
  const prisma = getPrisma();
  const now = new Date();
  const claimed = await prisma.user.updateMany({
    where: {
      id: userId,
      welcomeEmailSentAt: null,
      emailVerifiedAt: { not: null },
      isActive: true,
      accountStatus: "ACTIVE",
    },
    data: { welcomeEmailSentAt: now },
  });
  if (claimed.count !== 1) return false;

  try {
    const delivered = await authMailService.sendWelcomeEmail(email, fullName, locale);
    if (!delivered) {
      await prisma.user.updateMany({ where: { id: userId, welcomeEmailSentAt: now }, data: { welcomeEmailSentAt: null } });
      return false;
    }
    await safeAuditLog("WELCOME_EMAIL_ACCEPTED", {
      userId,
      targetTableName: "users",
      targetRecordId: userId,
    });
    return true;
  } catch (error) {
    await prisma.user.updateMany({ where: { id: userId, welcomeEmailSentAt: now }, data: { welcomeEmailSentAt: null } }).catch(() => undefined);
    logger.warn(
      { event: "auth.welcome_email.delivery_failed", userId, err: error instanceof Error ? error.message : "unknown" },
      "Welcome email delivery failed without affecting account verification",
    );
    return false;
  }
}

async function createEmailVerification(
  user: PrismaUser,
  requestedEmail?: string,
  options: { locale?: MailLocale; recordRateLimit?: boolean; forceProof?: boolean } = {},
): Promise<EmailVerificationDeliveryStatus> {
  const prisma = getPrisma();
  const email = normalizeEmail(requestedEmail ?? user.email);
  let userEmail = await prisma.userEmail.findUnique({ where: { normalizedEmail: email } });
  if (!userEmail) {
    userEmail = await prisma.userEmail.create({
      data: { userId: user.id, normalizedEmail: email, isPrimary: email === normalizeEmail(user.email), purpose: "ACCOUNT" },
    });
  }
  if (userEmail.userId !== user.id) throw AppError.conflict("Email is already linked to another account");
  if (userEmail.verifiedAt && !options.forceProof) return "SENT";

  const purpose: EmailVerificationPurpose = userEmail.isPrimary
    ? "PRIMARY_EMAIL_VERIFICATION"
    : "SECONDARY_EMAIL_VERIFICATION";
  const rawToken = createOpaqueToken();
  const now = new Date();
  const initialDeliveryState = env.EMAIL_DELIVERY_MODE === "disabled" ? "DISABLED" : "PENDING";

  const createdToken = await prisma.$transaction(async (tx) => {
    return replaceActiveEmailVerificationToken(tx, {
      userId: user.id,
      userEmailId: userEmail!.id,
      email,
      purpose,
      tokenHash: hashOpaqueToken(rawToken),
      deliveryState: initialDeliveryState,
      issuedAt: now,
      expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_TOKEN_TTL_MS),
    });
  });

  let delivery: EmailVerificationDeliveryStatus;
  try {
    const sent = await authMailService.sendEmailVerification(email, rawToken, {
      name: user.fullName,
      locale: options.locale ?? "vi",
    });
    delivery = sent ? "SENT" : "DISABLED";
  } catch {
    delivery = "FAILED";
    logger.warn(
      { event: "auth.email_verification.delivery_failed", userId: user.id, purpose },
      "Verification email delivery failed; token recorded for safe recovery",
    );
  }

  await prisma.emailVerificationToken.update({
    where: { id: createdToken.id },
    data: { deliveryState: delivery },
  }).catch(() => undefined);

  if (options.recordRateLimit) {
    await emailVerificationRateLimitService.record(email, user.id, delivery);
  }

  await safeAuditLog(
    delivery === "FAILED" ? "EMAIL_VERIFICATION_DELIVERY_FAILED" : "EMAIL_VERIFICATION_REQUESTED",
    {
      userId: user.id,
      targetTableName: "user_emails",
      targetRecordId: userEmail.id,
      details: { purpose, delivery },
    },
  );

  return delivery;
}

async function issueTokens(user: PrismaUser, context: SessionContext = {}, familyId: string = crypto.randomUUID()): Promise<AuthTokens> {
  const refreshToken = createOpaqueToken();
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + durationMs(env.JWT_REFRESH_TTL));
  await getPrisma().refreshToken.create({
    data: {
      id: sessionId,
      userId: user.id,
      familyId,
      tokenHash: hashOpaqueToken(refreshToken),
      userAgent: context.userAgent?.slice(0, 500),
      ipAddress: context.ipAddress?.slice(0, 64),
      expiresAt,
      // Issuing a session is its first use; refresh() moves this forward on each rotation.
      lastUsedAt: new Date(),
    },
  });
  const access = tokenService.signAccessToken({
    sub: publicDatabaseId(user),
    systemRole: user.systemRole as SystemRole,
    sessionId: familyId,
  });
  return { accessToken: access.token, refreshToken, accessTokenExpiresAt: access.expiresAt.toISOString() };
}

async function toUserDto(user: PrismaUser): Promise<User> {
  const [profile, capabilities, emails, participantScope] = await Promise.all([
    getPrisma().academicProfile.findUnique({ where: { userId: user.id } }),
    capabilityService.list(user.id),
    getPrisma().userEmail.findMany({ where: { userId: user.id, verifiedAt: { not: null } }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] }),
    participantScopeForUser(user.id),
  ]);
  const primaryPosition = profile?.primaryPosition as PrimaryPosition | null ?? undefined;
  const positionVerificationStatus = profile?.positionStatus as User["positionVerificationStatus"];
  const lecturerWorkspaceEligible =
    isEligibleVerifiedLecturer({
      accountActive: user.isActive && user.accountStatus === "ACTIVE",
      emailVerified: Boolean(user.emailVerifiedAt) && !(await mailboxPolicyForUser(user.id)).requiresReverification,
      academicRole: profile?.academicRole as AcademicRole | undefined,
      academicRoleVerificationStatus: profile?.roleVerificationStatus as User["academicRoleVerificationStatus"],
      positionVerified: profile?.positionStatus === "VERIFIED",
    })
    && (capabilities.includes("MENTOR_PROJECT") || capabilities.includes("STRUCTURED_REVIEW"));
  return {
    id: publicDatabaseId(user),
    email: user.email,
    fullName: user.fullName,
    role: isAdminSystemRole(user.systemRole) ? "admin" : "user",
    systemRole: user.systemRole as SystemRole,
    accountStatus: user.accountStatus as User["accountStatus"],
    academicProfileType: user.academicProfileType as User["academicProfileType"] ?? undefined,
    academicRole: profile?.academicRole as AcademicRole | null ?? undefined,
    academicRoleVerificationStatus: profile?.roleVerificationStatus as User["academicRoleVerificationStatus"],
    positionVerificationStatus,
    lecturerWorkspaceEligible,
    primaryPosition,
    participantScope,
    admissionBasis: user.admissionBasis as User["admissionBasis"],
    verifiedEmails: emails.flatMap((item) => item.verifiedAt ? [{
      email: item.normalizedEmail,
      isPrimary: item.isPrimary,
      purpose: item.purpose as "ACCOUNT" | "INSTITUTIONAL" | "CONTACT",
      verifiedAt: item.verifiedAt.toISOString(),
    }] : []),
    emailVerifiedAt: user.emailVerifiedAt?.toISOString(),
    hasApprovedInstitutionalEmail: Boolean((await recognisedInstitutionForUser(user.id))?.hostInstitution),
    requiresEmailReverification: (await mailboxPolicyForUser(user.id)).requiresReverification,
    authProviders: { password: Boolean(user.passwordHash), google: Boolean(user.googleId) },
    capabilities,
    canProposeCommunity: canProposeCommunity({ systemRole: user.systemRole, academicProfileType: user.academicProfileType ?? undefined }, profile?.roleVerificationStatus),
    onboarding: { completed: Boolean(user.onboardingCompletedAt && primaryPosition) },
    avatarUrl: resolveCanonicalAvatarUrl(user, profile, { isSelf: true }),
    institution: user.institution ?? undefined,
    researchInterests: user.researchInterests,
    isActive: user.accountStatus === "ACTIVE",
    points: user.points,
    credits: user.credits,
    penaltyPoints: user.penaltyPoints,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function maskEmailForPreview(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  if (local.length <= 2) return `${local[0] ?? "*"}*@${domain}`;
  return `${local.slice(0, 2)}${"*".repeat(Math.min(4, Math.max(2, local.length - 2)))}@${domain}`;
}

export const authService = {
  async register(input: RegisterInput, context: SessionContext = {}): Promise<AuthResponse> {
    const prisma = getPrisma();
    const email = normalizeEmail(input.email);
    if (await prisma.userEmail.findUnique({ where: { normalizedEmail: email }, select: { id: true } })
      || await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      throw AppError.conflict("Email already registered");
    }
    const admission = await admissionPolicyService.evaluateRegistration(email, input.invitationToken);
    const passwordHash = await passwordService.hash(input.password);
    let user: PrismaUser;
    try {
      user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email, passwordHash, fullName: input.fullName.trim(), role: "user",
            systemRole: "USER", accountStatus: "ACTIVE", credits: env.INITIAL_USER_CREDITS,
            admissionBasis: admission.basis, admissionSourceId: admission.sourceId,
          },
        });
        await tx.userEmail.create({ data: { userId: created.id, normalizedEmail: email, isPrimary: true, purpose: "ACCOUNT" } });
        await tx.academicProfile.create({
          data: { userId: created.id, emailStatus: "PENDING", identityStatus: "PENDING" },
        });
        await tx.userCapability.create({
          data: { userId: created.id, capability: "BASIC_RESEARCH", status: "ACTIVE", source: "SYSTEM_POLICY_V1" },
        });
        return created;
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") throw AppError.conflict("Email already registered");
      throw error;
    }
    let verificationEmailDelivery: EmailVerificationDeliveryStatus;
    try {
      verificationEmailDelivery = await createEmailVerification(user, email, {
        locale: input.locale ?? "vi",
        recordRateLimit: true,
      });
    } catch {
      // The account is already committed. Never tell the user registration failed
      // because mail is unavailable, and never mark an unsent email as verified.
      verificationEmailDelivery = "FAILED";
      logger.warn({ event: "auth.registration.verification_delivery_failed", userId: user.id }, "Account created; verification email requires retry");
    }
    await safeAuditLog("ACCOUNT_CREATED", { userId: user.id, targetTableName: "users", targetRecordId: user.id, details: { admissionBasis: admission.basis } });
    const tokens = await issueTokens(user, context);
    return { user: await toUserDto(user), tokens, verificationEmailDelivery };
  },

  async login(input: LoginInput, context: SessionContext = {}): Promise<AuthResponse> {
    const prisma = getPrisma();
    const email = normalizeEmail(input.email);
    const linkedEmail = await prisma.userEmail.findUnique({ where: { normalizedEmail: email } });
    const user = linkedEmail?.verifiedAt && (linkedEmail.isPrimary || linkedEmail.purpose === "ACCOUNT")
      ? await prisma.user.findUnique({ where: { id: linkedEmail.userId } })
      : await prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash) throw AppError.unauthorized("Invalid credentials");
    const verified = await passwordService.verify(user.passwordHash, input.password);
    if (!verified.valid) throw AppError.unauthorized("Invalid credentials");
    if (user.accountStatus !== "ACTIVE") throw AppError.forbidden("Account cannot access the platform");
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        ...(verified.needsRehash ? { passwordHash: await passwordService.hash(input.password) } : {}),
      },
    });
    return { user: await toUserDto(updated), tokens: await issueTokens(updated, context) };
  },

  async authorizeGoogleLink(userId: string, password: string): Promise<void> {
    const where = userWhere(userId), user = where ? await getPrisma().user.findUnique({ where }) : null;
    if (!user?.isActive || user.accountStatus !== "ACTIVE" || !user.passwordHash || !(await passwordService.verify(user.passwordHash, password)).valid) {
      throw new AppError(403, "GOOGLE_LINK_REAUTH_REQUIRED", "Confirm your current LumiGap password before linking Google.");
    }
  },

  /** Explicit authenticated OAuth callback. The initiating endpoint reauthenticates with a password. */
  async linkGoogleIdentity(userId: string, sessionId: string, identity: GoogleIdentity, context: SessionContext = {}): Promise<AuthResponse> {
    if (!identity.emailVerified || !sessionId) throw AppError.unauthorized("Restart authenticated Google linking");
    const where = userWhere(userId), db = getPrisma(), owner = where ? await db.user.findUnique({ where }) : null;
    if (!owner) throw AppError.unauthorized();
    try {
      await db.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`google-link:${identity.subject}`}))`;
        await tx.$queryRaw`SELECT id FROM users WHERE id=${owner.id}::uuid FOR UPDATE`;
        const live = await tx.user.findUniqueOrThrow({ where: { id: owner.id } });
        const session = await tx.refreshToken.findFirst({ where: { userId: live.id, familyId: sessionId, revokedAt: null, expiresAt: { gt: new Date() } } });
        if (!session || !live.isActive || live.accountStatus !== "ACTIVE") throw AppError.unauthorized("The authenticated linking session is no longer valid");
        const existing = await tx.oAuthAccount.findUnique({ where: { provider_providerAccountId: { provider: "GOOGLE", providerAccountId: identity.subject } } });
        const previous = await tx.oAuthAccount.findFirst({ where: { userId: live.id, provider: "GOOGLE" } });
        if (existing && existing.userId !== live.id || previous && previous.providerAccountId !== identity.subject || live.googleId && live.googleId !== identity.subject) throw new AppError(409, "GOOGLE_ACCOUNT_CONFLICT", "This Google identity is already linked.");
        if (!existing) await tx.oAuthAccount.create({ data: { userId: live.id, provider: "GOOGLE", providerAccountId: identity.subject, email: normalizeEmail(identity.email) } });
        await tx.user.update({ where: { id: live.id }, data: { googleId: identity.subject } });
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") throw new AppError(409, "GOOGLE_ACCOUNT_CONFLICT", "This Google identity is already linked.");
      throw error;
    }
    await safeAuditLog("IDENTITY_LINKED", { userId: owner.id, targetTableName: "oauth_accounts", details: { provider: "GOOGLE", explicit: true } });
    const user = await db.user.findUniqueOrThrow({ where: { id: owner.id } });
    return { user: await toUserDto(user), tokens: await issueTokens(user, context, sessionId) };
  },

  async googleLogin(identity: GoogleIdentity, context: SessionContext = {}, invitationToken?: string): Promise<AuthResponse> {
    if (!identity.emailVerified) throw new AppError(401, "GOOGLE_EMAIL_NOT_VERIFIED", "Google email is not verified");
    const prisma = getPrisma();
    const email = normalizeEmail(identity.email);
    const providerIdentity = await prisma.oAuthAccount.findUnique({
      where: { provider_providerAccountId: { provider: "GOOGLE", providerAccountId: identity.subject } },
    });
    const matchedUser: PrismaUser | null = providerIdentity
      ? await prisma.user.findUnique({ where: { id: providerIdentity.userId } })
      : await prisma.user.findUnique({ where: { googleId: identity.subject } });
    const matchedUserEmail = await prisma.userEmail.findUnique({ where: { normalizedEmail: email } });

    if (!matchedUser && (matchedUserEmail || await prisma.user.findUnique({ where: { email } }))) {
      throw new AppError(409, "GOOGLE_LINK_REQUIRED", "Sign in to your existing LumiGap account and link Google explicitly.");
    }

    if (matchedUser) {
      if (!matchedUser.isActive || matchedUser.accountStatus !== "ACTIVE") {
        throw AppError.forbidden("Account cannot access the platform");
      }
      if (!providerIdentity && matchedUser.googleId && matchedUser.googleId !== identity.subject) {
        throw AppError.conflict("This account is already linked to a different Google identity");
      }
    }

    const admission = matchedUser ? null : await admissionPolicyService.evaluateRegistration(email, invitationToken);
    const linkedIdentity = !providerIdentity;
    const mailboxAuthority = googleMailboxAuthority(identity);
    const now = new Date();
    let revokedUntrustedPreVerification = false;
    let isNewlyActivated = false;

    const user = await prisma.$transaction(async (tx) => {
      if (!matchedUser) {
        isNewlyActivated = true;
        const created = await tx.user.create({
          data: {
            email, fullName: identity.name || "Google User", avatarUrl: identity.picture,
            googleId: identity.subject, role: "user", systemRole: "USER", accountStatus: "ACTIVE",
            emailVerifiedAt: mailboxAuthority ? now : null, lastLoginAt: now, credits: env.INITIAL_USER_CREDITS,
            admissionBasis: admission!.basis, admissionSourceId: admission!.sourceId,
          },
        });
        await tx.academicProfile.create({ data: { userId: created.id, emailStatus: mailboxAuthority ? "VERIFIED" : "NOT_SUBMITTED" } });
        await tx.userCapability.create({ data: { userId: created.id, capability: "BASIC_RESEARCH", source: "SYSTEM_POLICY_V1" } });
        await tx.userEmail.create({
          data: { userId: created.id, normalizedEmail: email, isPrimary: true, purpose: "ACCOUNT", verifiedAt: mailboxAuthority ? now : null },
        });
        await tx.oAuthAccount.create({ data: { userId: created.id, provider: "GOOGLE", providerAccountId: identity.subject, email } });
        if (mailboxAuthority) await recordMailboxOwnership(tx, created.id, email, mailboxAuthority, now, identity.subject);
        return created;
      }

      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${matchedUser.id}::uuid FOR UPDATE`;
      const liveUser = await tx.user.findUnique({ where: { id: matchedUser.id } });
      if (!liveUser || !liveUser.isActive || liveUser.accountStatus !== "ACTIVE") {
        throw AppError.forbidden("Account cannot access the platform");
      }
      if (providerIdentity && providerIdentity.userId !== liveUser.id) {
        throw AppError.conflict("This Google identity is already linked to another account");
      }
      if (!providerIdentity && liveUser.googleId && liveUser.googleId !== identity.subject) {
        throw AppError.conflict("This account is already linked to a different Google identity");
      }

      const isPrimaryMatch = normalizeEmail(liveUser.email) === email;
      const existingEmail = isPrimaryMatch ? await tx.userEmail.findUnique({ where: { normalizedEmail: email } }) : null;
      if (existingEmail && existingEmail.userId !== liveUser.id) throw new AppError(409, "GOOGLE_ACCOUNT_CONFLICT", "This email belongs to another account");
      const wasUnverifiedPreHijackRisk = Boolean(mailboxAuthority) && isPrimaryMatch && !liveUser.emailVerifiedAt;

      if (wasUnverifiedPreHijackRisk) {
        // Account pre-hijacking mitigation: the legitimate mailbox owner proved email ownership
        // via Google OIDC. Clear any untrusted password set before verification, revoke all
        // pre-verification sessions, invalidate pending tokens, and drop unverified secondary emails.
        revokedUntrustedPreVerification = true;
        isNewlyActivated = true;
        await tx.refreshToken.updateMany({
          where: { userId: liveUser.id, revokedAt: null },
          data: { revokedAt: now, revocationReason: "UNTRUSTED_PRE_VERIFICATION_REVOKED" },
        });
        await invalidatePendingEmailVerificationTokens(tx, liveUser.id, now);
        await tx.passwordResetToken.updateMany({
          where: { userId: liveUser.id, consumedAt: null },
          data: { consumedAt: now },
        });
        await tx.userEmail.deleteMany({
          where: { userId: liveUser.id, isPrimary: false, verifiedAt: null },
        });
      }

      const updatedUser = await tx.user.update({
        where: { id: liveUser.id },
        data: {
          googleId: liveUser.googleId ?? identity.subject,
          avatarUrl: liveUser.avatarUrl ?? identity.picture,
          emailVerifiedAt: isPrimaryMatch && mailboxAuthority ? (liveUser.emailVerifiedAt ?? now) : liveUser.emailVerifiedAt,
          ...(wasUnverifiedPreHijackRisk ? { passwordHash: null } : {}),
          lastLoginAt: now,
        },
      });
      await tx.academicProfile.upsert({
        where: { userId: liveUser.id },
        create: { userId: liveUser.id, emailStatus: mailboxAuthority ? "VERIFIED" : "NOT_SUBMITTED" },
        update: { emailStatus: mailboxAuthority ? "VERIFIED" : "NOT_SUBMITTED" },
      });
      if (isPrimaryMatch) await tx.userEmail.upsert({
        where: { normalizedEmail: email },
        create: { userId: liveUser.id, normalizedEmail: email, isPrimary: isPrimaryMatch, purpose: "ACCOUNT", verifiedAt: mailboxAuthority ? now : null },
        update: { verifiedAt: existingEmail?.verifiedAt ?? (mailboxAuthority ? now : null) },
      });
      if (!mailboxAuthority || !isPrimaryMatch) {
        const profile = await tx.academicProfile.findUnique({ where: { userId: liveUser.id }, select: { id: true } });
        if (profile) await tx.academicVerificationEvidence.updateMany({ where: { profileId: profile.id, type: { in: googleMailboxEvidenceTypes(identity.subject) }, source: "SYSTEM", status: "VALIDATED" }, data: { status: "REJECTED" } });
      }
      if (mailboxAuthority && isPrimaryMatch) await recordMailboxOwnership(tx, liveUser.id, email, mailboxAuthority, now, identity.subject);
      if (!providerIdentity) {
        await tx.oAuthAccount.create({ data: { userId: liveUser.id, provider: "GOOGLE", providerAccountId: identity.subject, email } });
      }
      return updatedUser;
    });

    if (admission) await safeAuditLog("ACCOUNT_CREATED", { userId: user.id, targetTableName: "users", targetRecordId: user.id, details: { admissionBasis: admission.basis } });
    if (linkedIdentity) await safeAuditLog("IDENTITY_LINKED", { userId: user.id, targetTableName: "oauth_accounts", details: { provider: "GOOGLE" } });
    if (revokedUntrustedPreVerification) {
      await safeAuditLog("UNTRUSTED_PRE_VERIFICATION_REVOKED", {
        userId: user.id,
        targetTableName: "users",
        targetRecordId: user.id,
        details: { provider: "GOOGLE", reason: "PRE_HIJACK_MITIGATION" },
      });
    }
    await runPostActivationHooks({
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      isPrimary: normalizeEmail(user.email) === email,
      sendWelcome: isNewlyActivated,
      recogniseInstitution: normalizeEmail(user.email) === email && googleIdentityMayRecogniseInstitution(identity),
    });
    const verificationEmailDelivery = !user.emailVerifiedAt && isNewlyActivated ? await createEmailVerification(user, user.email) : undefined;
    return { user: await toUserDto(user), tokens: await issueTokens(user, context), ...(verificationEmailDelivery ? { verificationEmailDelivery } : {}) };
  },

  async refresh(refreshToken: string, context: SessionContext = {}): Promise<AuthTokens> {
    const prisma = getPrisma();
    const hash = hashOpaqueToken(refreshToken);
    const now = new Date();
    const current = await prisma.refreshToken.findFirst({ where: { tokenHash: hash } });
    if (!current) throw AppError.unauthorized("Invalid refresh token");
    if (current.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { familyId: current.familyId, revokedAt: null },
        data: { revokedAt: now, revocationReason: "REUSE_DETECTED" },
      });
      await auditService.log("auth.refresh.reuse_detected", {
        userId: current.userId,
        targetTableName: "refresh_tokens",
        targetRecordId: current.userId,
        details: { familyId: current.familyId, tokenId: current.id },
      });
      throw AppError.unauthorized("Invalid refresh token");
    }
    if (current.expiresAt <= now) throw AppError.unauthorized("Invalid refresh token");

    const nextRaw = createOpaqueToken();
    const nextId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + durationMs(env.JWT_REFRESH_TTL));

    // Perform user-status lock check and atomic token rotation inside one transaction.
    // On concurrent reuse detection, return a status value so the transaction commits
    // (never roll back the family revocation by throwing inside $transaction).
    const rotation = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${current.userId}::uuid FOR UPDATE`;
      const liveUser = await tx.user.findUnique({ where: { id: current.userId } });
      if (!liveUser || !liveUser.isActive || liveUser.accountStatus !== "ACTIVE") {
        return { kind: "INACTIVE" as const };
      }

      const claimed = await tx.refreshToken.updateMany({
        where: { id: current.id, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now, revocationReason: "ROTATED", rotatedToId: nextId, lastUsedAt: now },
      });
      if (claimed.count !== 1) {
        const latest = await tx.refreshToken.findUnique({
          where: { id: current.id },
          select: { revokedAt: true, revocationReason: true, expiresAt: true },
        });
        // Only treat as reuse when the token had already been rotated/revoked concurrently.
        if (latest?.revokedAt) {
          await tx.refreshToken.updateMany({
            where: { familyId: current.familyId, revokedAt: null },
            data: { revokedAt: now, revocationReason: "REUSE_DETECTED" },
          });
          return { kind: "REUSED" as const, reason: latest.revocationReason };
        }
        return { kind: "EXPIRED" as const };
      }

      await tx.refreshToken.create({
        data: {
          id: nextId,
          userId: liveUser.id,
          familyId: current.familyId,
          tokenHash: hashOpaqueToken(nextRaw),
          userAgent: (context.userAgent || current.userAgent)?.slice(0, 500),
          ipAddress: (context.ipAddress || current.ipAddress)?.slice(0, 64),
          expiresAt,
          lastUsedAt: now,
        },
      });
      return { kind: "ROTATED" as const, user: liveUser };
    });

    if (rotation.kind === "INACTIVE") {
      throw AppError.unauthorized("Account cannot access the platform");
    }
    if (rotation.kind === "REUSED") {
      await auditService.log("auth.refresh.reuse_detected", {
        userId: current.userId,
        targetTableName: "refresh_tokens",
        targetRecordId: current.userId,
        details: { familyId: current.familyId, tokenId: current.id, concurrent: true, priorReason: rotation.reason },
      });
      throw AppError.unauthorized("Invalid refresh token");
    }
    if (rotation.kind !== "ROTATED") {
      throw AppError.unauthorized("Invalid refresh token");
    }

    const access = tokenService.signAccessToken({
      sub: publicDatabaseId(rotation.user),
      systemRole: rotation.user.systemRole as SystemRole,
      sessionId: current.familyId,
    });
    return { accessToken: access.token, refreshToken: nextRaw, accessTokenExpiresAt: access.expiresAt.toISOString() };
  },

  async logout(refreshToken: string): Promise<void> {
    const row = await getPrisma().refreshToken.findFirst({ where: { tokenHash: hashOpaqueToken(refreshToken) } });
    if (!row) return;
    await getPrisma().refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date(), revocationReason: "LOGOUT" },
    });
  },

  async me(userId: string): Promise<User> {
    const user = await findUser(userId);
    if (!user || user.accountStatus !== "ACTIVE") throw AppError.unauthorized();
    return toUserDto(user);
  },

  async getEmailVerificationState(userId: string): Promise<EmailVerificationState> {
    const user = await findUser(userId);
    if (!user || !user.isActive || user.accountStatus !== "ACTIVE") throw AppError.unauthorized();
    const prisma = getPrisma();
    const normalized = normalizeEmail(user.email);
    const [latestToken, rateStatus, mailboxPolicy] = await Promise.all([
      prisma.emailVerificationToken.findFirst({
        where: { userId: user.id, purpose: "PRIMARY_EMAIL_VERIFICATION" },
        orderBy: { createdAt: "desc" },
        select: { deliveryState: true },
      }),
      emailVerificationRateLimitService.inspect(normalized, user.id),
      mailboxPolicyForUser(user.id),
    ]);

    return {
      email: user.email,
      emailVerified: Boolean(user.emailVerifiedAt) && !mailboxPolicy.requiresReverification,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString(),
      deliveryState: (latestToken?.deliveryState as EmailVerificationState["deliveryState"]) ?? "NONE",
      cooldownSecondsRemaining: rateStatus.retryAfterSeconds,
      nextResendAvailableAt: rateStatus.nextAllowedAt,
      remainingHourly: rateStatus.remainingHourly,
      remainingDaily: rateStatus.remainingDaily,
      tokenTtlHours: EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
      canCorrectEmail: !user.emailVerifiedAt && Boolean(user.passwordHash),
    };
  },

  async resendEmailVerification(
    emailInput: string,
    options: { authenticatedUserId?: string; locale?: MailLocale } = {},
  ): Promise<ResendEmailVerificationResponse> {
    const prisma = getPrisma();
    const email = normalizeEmail(emailInput);
    const [linked, authenticatedUser] = await Promise.all([
      prisma.userEmail.findUnique({ where: { normalizedEmail: email } }),
      options.authenticatedUserId ? findUser(options.authenticatedUserId) : Promise.resolve(null),
    ]);
    const user = linked ? await prisma.user.findUnique({ where: { id: linked.userId } }) : null;
    const isAuthenticatedOwner = Boolean(
      authenticatedUser && user && authenticatedUser.id === user.id && user.isActive && user.accountStatus === "ACTIVE",
    );

    const rateStatus = await emailVerificationRateLimitService.inspect(
      email,
      isAuthenticatedOwner ? user!.id : undefined,
    );

    if (!rateStatus.allowed) {
      if (user) {
        await safeAuditLog("EMAIL_VERIFICATION_RATE_LIMITED", {
          userId: user.id,
          targetTableName: "user_emails",
          targetRecordId: linked?.id,
          details: { reason: rateStatus.reason, retryAfterSeconds: rateStatus.retryAfterSeconds },
        });
      }
      if (isAuthenticatedOwner) {
        throw new AppError(
          429,
          rateStatus.reason === "COOLDOWN" ? "EMAIL_RESEND_COOLDOWN" : "EMAIL_RESEND_RATE_LIMITED",
          rateStatus.reason === "COOLDOWN"
            ? `Please wait ${rateStatus.retryAfterSeconds} seconds before requesting another verification email.`
            : "Verification email request limit reached. Please try again later.",
          {
            retryAfterSeconds: rateStatus.retryAfterSeconds,
            nextResendAvailableAt: rateStatus.nextAllowedAt,
            remainingHourly: rateStatus.remainingHourly,
            remainingDaily: rateStatus.remainingDaily,
          },
        );
      }
      // Unauthenticated requests must remain indistinguishable to prevent account enumeration.
      return { accepted: true };
    }

    const forceProof = Boolean(isAuthenticatedOwner && user && (await mailboxPolicyForUser(user.id)).requiresReverification);
    if (user && (!linked?.verifiedAt || forceProof) && user.isActive && user.accountStatus === "ACTIVE") {
      const delivery = await createEmailVerification(user, email, {
        locale: options.locale ?? "vi",
        recordRateLimit: true, forceProof,
      });
      if (isAuthenticatedOwner) {
        const updatedStatus = await emailVerificationRateLimitService.inspect(email, user.id);
        return {
          accepted: delivery !== "FAILED",
          delivery,
          retryAfterSeconds: updatedStatus.retryAfterSeconds,
          remainingHourly: updatedStatus.remainingHourly,
          remainingDaily: updatedStatus.remainingDaily,
          nextResendAvailableAt: updatedStatus.nextAllowedAt,
        };
      }
      // Never expose SMTP failures or delivery status to unauthenticated callers.
      return { accepted: true };
    }

    // Record rate-limit hit on unknown/already-verified targets to prevent abuse probing.
    await emailVerificationRateLimitService.record(email, undefined, "SENT");
    return { accepted: true };
  },

  async verifyEmail(token: string, authenticatedUserId?: string): Promise<VerifyEmailResponse> {
    const prisma = getPrisma();
    const row = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: hashOpaqueToken(token) } });
    const now = new Date();
    if (!row) {
      throw new AppError(400, "EMAIL_VERIFICATION_INVALID", "Email verification token is invalid or expired");
    }
    if (row.consumedAt) {
      throw new AppError(400, "EMAIL_VERIFICATION_USED", "This verification link has already been used");
    }
    if (row.invalidatedAt) {
      throw new AppError(400, "EMAIL_VERIFICATION_SUPERSEDED", "This verification link is no longer valid because a newer link was issued or the email changed");
    }
    if (row.expiresAt <= now) {
      throw new AppError(400, "EMAIL_VERIFICATION_EXPIRED", "This verification link has expired");
    }

    if (row.purpose === "ADMIN_EMAIL_CHANGE") {
      if (!row.email) {
        throw new AppError(400, "EMAIL_VERIFICATION_INVALID", "Email verification token is invalid or expired");
      }
      const nextEmail = normalizeEmail(row.email);
      const changeResult = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${row.userId}::uuid FOR UPDATE`;
        const user = await tx.user.findUnique({ where: { id: row.userId } });
        if (!user || !user.isActive || user.accountStatus !== "ACTIVE") {
          throw new AppError(403, "ACCOUNT_UNAVAILABLE", "Account is unavailable and cannot be verified");
        }
        const [conflictUser, conflictEmail] = await Promise.all([
          tx.user.findUnique({ where: { email: nextEmail }, select: { id: true } }),
          tx.userEmail.findUnique({ where: { normalizedEmail: nextEmail }, select: { id: true, userId: true } }),
        ]);
        if ((conflictUser && conflictUser.id !== user.id) || (conflictEmail && conflictEmail.userId !== user.id)) {
          throw AppError.conflict("Email address is already linked to another account");
        }

        const claimed = await tx.emailVerificationToken.updateMany({
          where: { id: row.id, consumedAt: null, invalidatedAt: null, expiresAt: { gt: now } },
          data: { consumedAt: now },
        });
        if (claimed.count !== 1) {
          throw new AppError(400, "EMAIL_VERIFICATION_USED", "Email verification token is invalid or expired");
        }

        const previousEmail = normalizeEmail(user.email);
        const profile = await tx.academicProfile.findUnique({
          where: { userId: user.id },
          select: { institutionalEmail: true, institutionalEmailVerifiedAt: true },
        });
        const keepOldAsInstitutional = Boolean(
          profile?.institutionalEmail
          && normalizeEmail(profile.institutionalEmail) === previousEmail
          && profile.institutionalEmailVerifiedAt,
        );

        if (previousEmail !== nextEmail) {
          const oldPrimary = await tx.userEmail.findFirst({
            where: { userId: user.id, normalizedEmail: previousEmail },
          });
          if (oldPrimary) {
            if (keepOldAsInstitutional) {
              await tx.userEmail.update({
                where: { id: oldPrimary.id },
                data: { isPrimary: false, purpose: "INSTITUTIONAL" },
              });
            } else {
              await tx.userEmail.delete({ where: { id: oldPrimary.id } });
            }
          }
          await tx.userEmail.updateMany({
            where: { userId: user.id, isPrimary: true, normalizedEmail: { not: nextEmail } },
            data: { isPrimary: false },
          });
        }

        await tx.userEmail.upsert({
          where: { normalizedEmail: nextEmail },
          create: { userId: user.id, normalizedEmail: nextEmail, isPrimary: true, purpose: "ACCOUNT", verifiedAt: now },
          update: { userId: user.id, isPrimary: true, purpose: "ACCOUNT", verifiedAt: now },
        });
        await tx.user.update({
          where: { id: user.id },
          data: { email: nextEmail, emailVerifiedAt: now },
        });
        await recordMailboxOwnership(tx, user.id, nextEmail, "EMAIL_LINK", now);
        await invalidatePendingEmailVerificationTokens(tx, user.id, now);
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, consumedAt: null },
          data: { consumedAt: now },
        });
        await tx.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: now, revocationReason: "EMAIL_CHANGED_BY_ADMIN" },
        });
        await tx.academicProfile.upsert({
          where: { userId: user.id },
          create: { userId: user.id, emailStatus: "VERIFIED", identityStatus: "VERIFIED" },
          update: { emailStatus: "VERIFIED", identityStatus: "VERIFIED" },
        });
        await auditService.logRequired(tx, "EMAIL_CHANGED_VERIFIED", {
          userId: user.id,
          targetTableName: "users",
          targetRecordId: user.id,
          details: { previousEmail, newEmail: nextEmail, preservedInstitutionalEmail: keepOldAsInstitutional },
        });

        return { userId: user.id, fullName: user.fullName, email: nextEmail };
      });

      await runPostActivationHooks({
        userId: changeResult.userId,
        email: changeResult.email,
        fullName: changeResult.fullName,
        isPrimary: true,
        sendWelcome: false,
      });

      let sessionMismatch = false;
      if (authenticatedUserId) {
        const caller = await findUser(authenticatedUserId);
        if (caller && caller.id !== changeResult.userId) {
          sessionMismatch = true;
        }
      }

      return {
        verified: true,
        purpose: "ADMIN_EMAIL_CHANGE",
        alreadyVerified: false,
        sessionMismatch,
        updatedEmail: changeResult.email,
      };
    }

    const txResult = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${row.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: row.userId } });
      if (!user || !user.isActive || user.accountStatus !== "ACTIVE") {
        throw new AppError(403, "ACCOUNT_UNAVAILABLE", "Account is unavailable and cannot be verified");
      }

      const googleBound = user.googleId || await tx.oAuthAccount.findFirst({ where: { userId: user.id, provider: "GOOGLE" }, select: { id: true } });
      if (googleBound && !user.emailVerifiedAt) {
        const authenticatedWhere = authenticatedUserId ? userWhere(authenticatedUserId) : null;
        const authenticated = authenticatedWhere ? await tx.user.findUnique({ where: authenticatedWhere, select: { id: true } }) : null;
        if (authenticated?.id !== user.id) throw new AppError(403, "EMAIL_VERIFICATION_LOGIN_REQUIRED", "Sign in to the account that requested this mailbox confirmation, or use password recovery.");
      }
      const linked = row.userEmailId ? await tx.userEmail.findUnique({ where: { id: row.userEmailId } }) : null;
      if (!linked || linked.userId !== row.userId) {
        throw new AppError(400, "EMAIL_VERIFICATION_INVALID", "Email verification token is invalid or expired");
      }
      if (row.email && normalizeEmail(row.email) !== linked.normalizedEmail) {
        throw new AppError(400, "EMAIL_VERIFICATION_SUPERSEDED", "Email address has changed since this verification link was issued");
      }
      const expectedPurpose: EmailVerificationPurpose = linked.isPrimary
        ? "PRIMARY_EMAIL_VERIFICATION"
        : "SECONDARY_EMAIL_VERIFICATION";
      if (row.purpose && row.purpose !== expectedPurpose) {
        throw new AppError(400, "EMAIL_VERIFICATION_INVALID", "Email verification token purpose mismatch");
      }

      const claimed = await tx.emailVerificationToken.updateMany({
        where: { id: row.id, consumedAt: null, invalidatedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) {
        throw new AppError(400, "EMAIL_VERIFICATION_USED", "Email verification token is invalid or expired");
      }

      await recordMailboxOwnership(tx, user.id, linked.normalizedEmail, "EMAIL_LINK", now);
      const alreadyVerified = Boolean(linked.verifiedAt);
      const wasPrimaryUnverified = linked.isPrimary && !user.emailVerifiedAt;
      if (!linked.verifiedAt) {
        await tx.userEmail.update({ where: { id: linked.id }, data: { verifiedAt: now } });
      }
      if (linked.isPrimary && !user.emailVerifiedAt) {
        await tx.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: now } });
      }
      // NOTE: `identityStatus: "VERIFIED"` here records verified account ownership (email/OAuth control)
      // for legacy schema compatibility only. It NEVER establishes real-world identity,
      // institutional affiliation, or Lecturer employment verification.
      await tx.academicProfile.upsert({
        where: { userId: row.userId },
        create: { userId: row.userId, emailStatus: linked.isPrimary ? "VERIFIED" : "NOT_SUBMITTED", identityStatus: "VERIFIED" },
        update: linked.isPrimary ? { emailStatus: "VERIFIED", identityStatus: "VERIFIED" } : { identityStatus: "VERIFIED" },
      });

      return {
        userId: user.id,
        fullName: user.fullName,
        email: linked.normalizedEmail,
        isPrimary: linked.isPrimary,
        purpose: expectedPurpose,
        alreadyVerified,
        wasPrimaryUnverified,
      };
    });

    await safeAuditLog("EMAIL_VERIFIED", {
      userId: txResult.userId,
      targetTableName: "user_emails",
      targetRecordId: row.userEmailId ?? undefined,
      details: { purpose: txResult.purpose, alreadyVerified: txResult.alreadyVerified },
    });

    await runPostActivationHooks({
      userId: txResult.userId,
      email: txResult.email,
      fullName: txResult.fullName,
      isPrimary: txResult.isPrimary,
      sendWelcome: txResult.wasPrimaryUnverified,
    });

    let sessionMismatch = false;
    if (authenticatedUserId) {
      const caller = await findUser(authenticatedUserId);
      if (caller && caller.id !== txResult.userId) {
        sessionMismatch = true;
      }
    }

    return {
      verified: true,
      purpose: txResult.purpose,
      alreadyVerified: txResult.alreadyVerified,
      sessionMismatch,
    };
  },

  async updateUnverifiedEmail(
    userId: string,
    input: UpdateUnverifiedEmailInput,
  ): Promise<UpdateUnverifiedEmailResponse> {
    const prisma = getPrisma();
    const user = await findUser(userId);
    if (!user || !user.isActive || user.accountStatus !== "ACTIVE") {
      throw AppError.unauthorized();
    }
    if (user.emailVerifiedAt) {
      throw AppError.forbidden("Verified primary email cannot be changed through registration recovery");
    }
    if (!user.passwordHash) {
      throw AppError.forbidden("Password authentication is required to update an unverified email");
    }
    const passwordCheck = await passwordService.verify(user.passwordHash, input.currentPassword);
    if (!passwordCheck.valid) {
      throw AppError.unauthorized("Current password is incorrect");
    }

    const currentEmail = normalizeEmail(user.email);
    const nextEmail = normalizeEmail(input.newEmail);

    if (nextEmail === currentEmail) {
      const delivery = await createEmailVerification(user, currentEmail, {
        locale: input.locale ?? "vi",
        recordRateLimit: true,
      });
      return {
        user: await toUserDto(user),
        verificationEmailDelivery: delivery,
        verificationState: await this.getEmailVerificationState(user.id),
      };
    }

    const [existingEmailRow, existingUserRow] = await Promise.all([
      prisma.userEmail.findUnique({ where: { normalizedEmail: nextEmail }, select: { id: true, userId: true } }),
      prisma.user.findUnique({ where: { email: nextEmail }, select: { id: true } }),
    ]);
    if (
      (existingEmailRow && existingEmailRow.userId !== user.id)
      || (existingUserRow && existingUserRow.id !== user.id)
    ) {
      throw AppError.conflict("This email address cannot be used");
    }

    const admission = await admissionPolicyService.evaluateRegistration(nextEmail);
    const now = new Date();

    let updatedUser: PrismaUser;
    try {
      updatedUser = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${user.id}::uuid FOR UPDATE`;
        const liveUser = await tx.user.findUnique({ where: { id: user.id } });
        if (!liveUser || !liveUser.isActive || liveUser.accountStatus !== "ACTIVE") {
          throw AppError.unauthorized();
        }
        if (liveUser.emailVerifiedAt) {
          throw AppError.forbidden("Verified primary email cannot be changed through registration recovery");
        }

        await invalidatePendingEmailVerificationTokens(tx, liveUser.id, now);
        const primaryEmailRow = await tx.userEmail.findFirst({
          where: { userId: liveUser.id, isPrimary: true },
        });
        if (primaryEmailRow) {
          await tx.userEmail.update({
            where: { id: primaryEmailRow.id },
            data: { normalizedEmail: nextEmail, verifiedAt: null },
          });
        } else {
          await tx.userEmail.create({
            data: { userId: liveUser.id, normalizedEmail: nextEmail, isPrimary: true, purpose: "ACCOUNT" },
          });
        }

        return tx.user.update({
          where: { id: liveUser.id },
          data: {
            email: nextEmail,
            admissionBasis: admission.basis,
            admissionSourceId: admission.sourceId,
          },
        });
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw AppError.conflict("This email address cannot be used");
      }
      throw error;
    }

    await safeAuditLog("UNVERIFIED_EMAIL_CORRECTED", {
      userId: updatedUser.id,
      targetTableName: "users",
      targetRecordId: updatedUser.id,
      details: { admissionBasis: admission.basis },
    });

    const delivery = await createEmailVerification(updatedUser, nextEmail, {
      locale: input.locale ?? "vi",
      recordRateLimit: true,
    });

    return {
      user: await toUserDto(updatedUser),
      verificationEmailDelivery: delivery,
      verificationState: await this.getEmailVerificationState(updatedUser.id),
    };
  },

  async addEmail(userId: string, input: AddEmailInput): Promise<void> {
    const user = await findUser(userId);
    if (!user) throw AppError.unauthorized();
    const email = normalizeEmail(input.email);
    const existing = await getPrisma().userEmail.findUnique({ where: { normalizedEmail: email } });
    if (existing && existing.userId !== user.id) throw AppError.conflict("Email is already linked to another account");
    if (existing?.verifiedAt) return;
    if (!existing) {
      try {
        await getPrisma().userEmail.create({ data: { userId: user.id, normalizedEmail: email, purpose: input.purpose } });
      } catch (error) {
        if ((error as { code?: string }).code === "P2002") throw AppError.conflict("Email is already linked to another account");
        throw error;
      }
    }
    await createEmailVerification(user, email);
  },

  async forgotPassword(emailInput: string, options: { locale?: MailLocale } = {}): Promise<void> {
    const prisma = getPrisma();
    const email = normalizeEmail(emailInput);
    const linked = await prisma.userEmail.findUnique({ where: { normalizedEmail: email } });
    const user = linked?.verifiedAt && (linked.isPrimary || linked.purpose === "ACCOUNT")
      ? await prisma.user.findUnique({ where: { id: linked.userId } })
      : await prisma.user.findUnique({ where: { email } });
    if (!user || user.accountStatus !== "ACTIVE") return;
    const profile = await prisma.academicProfile.findUnique({
      where: { userId: user.id },
      select: { notificationLocale: true },
    });
    const locale: MailLocale = profile?.notificationLocale === "en"
      ? "en"
      : profile?.notificationLocale === "vi"
        ? "vi"
        : (options.locale ?? "vi");
    const rawToken = createOpaqueToken();
    const issuedAt = new Date();
    await prisma.$transaction(async (tx) => {
      await replaceActivePasswordResetToken(tx, {
        userId: user.id,
        tokenHash: hashOpaqueToken(rawToken),
        issuedAt,
        expiresAt: new Date(issuedAt.getTime() + RESET_TOKEN_TTL_MS),
      });
    });
    try {
      await authMailService.sendPasswordReset(email, user.fullName, rawToken, {
        locale,
        ttlMinutes: PASSWORD_RESET_TOKEN_TTL_MINUTES,
      });
    } catch {
      // Keep the response indistinguishable for active and unknown addresses.
      // Never log the recipient, raw token, or reset URL.
      logger.error({ event: "auth.password_reset.email_delivery_failed" }, "Password reset email delivery failed");
    }
    await auditService.log("auth.password_reset.requested", { userId: user.id, targetTableName: "users", targetRecordId: user.id });
  },

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const prisma = getPrisma();
    const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashOpaqueToken(input.token) } });
    const now = new Date();
    if (!row || row.consumedAt || row.expiresAt <= now) throw AppError.badRequest("Password reset token is invalid or expired");
    const passwordHash = await passwordService.hash(input.newPassword);
    const resetResult = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${row.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: row.userId } });
      if (!user || !user.isActive || user.accountStatus !== "ACTIVE") {
        throw AppError.forbidden("Account cannot access the platform");
      }
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: row.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now },
      });
      if (claimed.count !== 1) throw AppError.badRequest("Password reset token is invalid or expired");

      const wasUnverified = !user.emailVerifiedAt;
      const googleBinding = user.googleId || await tx.oAuthAccount.findFirst({ where: { userId: user.id, provider: "GOOGLE" }, select: { id: true } });
      const reclaimUntrustedGoogle = Boolean(googleBinding) && !(await mailboxPolicyForUser(user.id, tx)).primaryTrusted;
      if (reclaimUntrustedGoogle) await tx.oAuthAccount.deleteMany({ where: { userId: user.id, provider: "GOOGLE" } });
      await recordMailboxOwnership(tx, user.id, user.email, "PASSWORD_RESET", now);
      await tx.user.update({
        where: { id: row.userId },
        data: {
          passwordHash,
          ...(reclaimUntrustedGoogle ? { googleId: null } : {}),
          ...(wasUnverified ? { emailVerifiedAt: now } : {}),
        },
      });
      await tx.refreshToken.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: now, revocationReason: "PASSWORD_RESET" } });

      if (wasUnverified) {
        // Password reset proved ownership of the primary email mailbox. Atomically mark primary
        // email verified, invalidate pending verification tokens, and drop any unverified
        // secondary emails that could have been attached before verification.
        await tx.userEmail.updateMany({
          where: { userId: row.userId, isPrimary: true, verifiedAt: null },
          data: { verifiedAt: now },
        });
        await tx.userEmail.deleteMany({
          where: { userId: row.userId, isPrimary: false, verifiedAt: null },
        });
        await invalidatePendingEmailVerificationTokens(tx, row.userId, now);
        await tx.academicProfile.upsert({
          where: { userId: row.userId },
          create: { userId: row.userId, emailStatus: "VERIFIED", identityStatus: "VERIFIED" },
          update: { emailStatus: "VERIFIED", identityStatus: "VERIFIED" },
        });
      }
      return { userId: user.id, email: normalizeEmail(user.email), fullName: user.fullName, wasUnverified };
    });

    await safeAuditLog("auth.password_reset.completed", { userId: resetResult.userId, targetTableName: "users", targetRecordId: resetResult.userId });
    if (resetResult.wasUnverified) {
      await safeAuditLog("EMAIL_VERIFIED", {
        userId: resetResult.userId,
        targetTableName: "users",
        targetRecordId: resetResult.userId,
        details: { via: "PASSWORD_RESET" },
      });
      await runPostActivationHooks({
        userId: resetResult.userId,
        email: resetResult.email,
        fullName: resetResult.fullName,
        isPrimary: true,
        sendWelcome: true,
      });
    }
  },

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<User> {
    const user = await findUser(userId);
    if (!user) throw AppError.unauthorized();
    if (input.institution !== undefined && input.institution?.trim().toLocaleLowerCase() !== user.institution?.trim().toLocaleLowerCase()) {
      if (!input.institution?.trim()) throw AppError.badRequest("Institution is required; update it in your academic profile");
      const { academicProfileService } = await import("../academic-profiles/academic-profile.service.js");
      await academicProfileService.updateMine(user.id, { affiliation: { institutionName: input.institution.trim() } });
    }
    const updated = await getPrisma().$transaction(async (tx) => {
      if (input.fullName !== undefined) await applyDisplayNameChangeLimit(tx, user.id, input.fullName);
      return tx.user.update({
        where: { id: user.id },
        data: { researchInterests: input.researchInterests },
      });
    });
    if (input.researchInterests !== undefined) void enqueueRecomputeForumTopics();
    return toUserDto(updated);
  },

  async academicOnboardingOptions(query: { q?: string; institutionId?: string } = {}, userId?: string) {
    const prisma = getPrisma();
    const viewer = userId ? await findUser(userId) : null;
    const recognizedInstitution = viewer ? await recognisedInstitutionForUser(viewer.id) ?? undefined : undefined;
    const hostInstitution = await prisma.institution.findFirst({
      where: { hostInstitution: true, status: "ACTIVE", isActive: true },
      orderBy: { name: "asc" },
    });
    const [institutions, fields, subfields, topics] = await Promise.all([
      prisma.institution.findMany({ where: { isActive: true, status: "ACTIVE", ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}) }, orderBy: [{ hostInstitution: "desc" }, { name: "asc" }], take: 30, select: { id: true, name: true, hostInstitution: true } }),
      prisma.paperTopic.groupBy({ by: ["fieldName"], where: { fieldName: { not: null } }, orderBy: { fieldName: "asc" }, take: 100 }),
      prisma.researchTopic.findMany({ where: { level: "subfield", status: "active" }, orderBy: [{ paperCount: "desc" }, { topicName: "asc" }], take: 200, select: { topicName: true } }),
      prisma.researchTopic.findMany({ where: { level: "topic", status: "active" }, orderBy: [{ paperCount: "desc" }, { topicName: "asc" }], take: 300, select: { topicName: true } }),
    ]);
    const researchAreas = [...new Set(["Computer Science", "Software Engineering", "Artificial Intelligence", "Data Science", "Information Systems", "Cybersecurity", "Education", "Business and Management", ...fields.flatMap(item => item.fieldName ? [item.fieldName] : [])])];
    const selectedInstitutionId = query.institutionId ?? recognizedInstitution?.id ?? hostInstitution?.id;
    if (!hostInstitution && !selectedInstitutionId) {
      return { institutions, researchAreas, researchSpecializations: subfields.map(item => item.topicName), researchTopics: topics.map(item => item.topicName),
        hostInstitution: undefined,
        recognizedInstitution,
        campuses: [],
        programs: [],
        verificationMethods: { feid: false, institutionalEmail: false, manualReview: false },
      };
    }
    const [campuses, programs, domains] = await Promise.all([
      prisma.campus.findMany({
        where: { institutionId: selectedInstitutionId, isActive: true },
        orderBy: [{ city: "asc" }, { name: "asc" }],
      }),
      prisma.academicProgram.findMany({
        where: { institutionId: selectedInstitutionId, isActive: true },
        orderBy: [{ name: "asc" }],
      }),
      prisma.institutionDomain.findMany({
        where: { institutionId: hostInstitution?.id ?? selectedInstitutionId, trusted: true, status: "ACTIVE" },
      }),
    ]);
    return {
      institutions, researchAreas, researchSpecializations: subfields.map(item => item.topicName), researchTopics: topics.map(item => item.topicName),
      hostInstitution: hostInstitution ? { id: hostInstitution.id, name: hostInstitution.name } : undefined,
      recognizedInstitution,
      campuses: campuses.map((campus) => ({
        id: campus.id,
        name: campus.name,
        code: campus.code,
        city: campus.city,
        country: campus.country,
      })),
      programs: programs.map((program) => ({
        id: program.id,
        name: program.name,
        code: program.code,
        campusId: program.campusId,
      })),
      verificationMethods: {
        feid: domains.some((domain) => domain.verificationMethod === "FEID")
          || policyFlag(hostInstitution?.verificationPolicy, ["feidEnabled", "allowFeidVerification", "feid"]),
        institutionalEmail: domains.some((domain) => domain.verificationMethod === "INSTITUTIONAL_EMAIL")
          || policyFlag(hostInstitution?.verificationPolicy, ["allowInstitutionalEmailVerification", "institutionalEmail"]),
        // Manual affiliation approval is retired; institutions are self-declared or recognised from email.
        manualReview: false,
      },
    };
  },

  async updateAcademicProfile(userId: string, input: UpdateAcademicProfileInput): Promise<User> {
    const prisma = getPrisma();
    const user = await findUser(userId);
    if (!user) throw AppError.unauthorized();
    if (!user.isActive || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt) throw AppError.forbidden("Verify your email before completing onboarding");
    const now = new Date();
    const researchInterests = cleanTags(input.researchInterests);
    const expertiseAreas = cleanTags(input.expertiseAreas ?? input.researchAreas);
    const researchKeywords = cleanTags(input.researchKeywords);
    if (input.mentorshipPreferences?.preferredTopicIds) await validateSupervisionTopics(input.mentorshipPreferences.preferredTopicIds);
    const researchSpecializations = cleanTags(input.researchSpecializations);
    const researchClassification = input.researchClassification ? await resolveResearchClassification(input.researchClassification) : undefined;
    const skills = cleanTags(input.skills);
    const positionTitle = (
      input.positionTitle
      || input.specifiedPosition
      || titleFromAcademicRole(input.academicRole)
      || input.primaryPosition
      || ""
    ).trim();
    const selectedAcademicRole = input.academicRole
      ?? (input.primaryPosition ? academicRoleFromPosition(input.primaryPosition) : undefined);
    const resolvedPrimaryPosition = selectedAcademicRole
      ? primaryPositionFromAcademicRole(selectedAcademicRole)
      : inferPrimaryPosition(positionTitle, input.primaryPosition);
    const academicRole = selectedAcademicRole ?? academicRoleFromPosition(resolvedPrimaryPosition);
    const positionClassification = classifyAcademicPosition(positionTitle);
    const legacyType = legacyProfileType(resolvedPrimaryPosition);
    const resolvedInstitution = input.institutionName?.trim() || user.institution || "";
    const resolvedDepartment = input.noAffiliation ? null : (input.department?.trim() || null);

    const previousProfile = await prisma.academicProfile.findUnique({ where: { userId: user.id }, select: { academicRole: true } });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      const liveUser = await tx.user.findUnique({ where: { id: user.id } });
      if (!liveUser?.isActive || liveUser.accountStatus !== "ACTIVE" || !liveUser.emailVerifiedAt) throw AppError.forbidden("An active account with verified email is required");
      let institution: { id: string; name: string; hostInstitution: boolean } | null = null;
      if (input.institutionId) {
        institution = await tx.institution.findFirst({ where: { id: input.institutionId, isActive: true, status: "ACTIVE" } });
        if (!institution) throw AppError.badRequest("Selected institution is no longer available");
      }
      if (!institution && input.institutionName?.trim()) {
        const institutionName = input.institutionName.trim();
        institution = await tx.institution.findFirst({
          where: { name: { equals: institutionName, mode: "insensitive" }, isActive: true, status: "ACTIVE" },
          orderBy: [{ hostInstitution: "desc" }, { isActive: "desc" }, { createdAt: "asc" }],
        });
        if (!institution) {
          const slug = `external-${crypto.createHash("sha256").update(institutionName.toLowerCase()).digest("hex").slice(0, 24)}`;
          const customInstitution = await tx.institution.upsert({
            where: { slug },
            create: { name: institutionName, slug, hostInstitution: false, status: "ACTIVE", verificationPolicy: {} },
            update: {},
          });
          if (!customInstitution.isActive || customInstitution.status !== "ACTIVE") throw AppError.badRequest("Selected institution is no longer available");
          institution = customInstitution;
        }
      }
      if (!institution) throw AppError.badRequest("Institution is required");

      let campusId: string | null | undefined = input.campusId === undefined ? undefined : input.campusId;
      if ((campusId || input.programId) && !institution) {
        throw AppError.badRequest("Campus and program require an institution");
      }
      if (campusId) {
        const campus = await tx.campus.findFirst({ where: { id: campusId, institutionId: institution!.id, isActive: true } });
        if (!campus) throw AppError.badRequest("Selected campus is not available for this institution");
      }
      let programId: string | null | undefined = academicRole === "STUDENT" ? input.programId : null;
      if (academicRole === "STUDENT" && !programId && input.programName) {
        const name = input.programName.trim();
        const existing = await tx.academicProgram.findFirst({ where: { institutionId: institution.id, name: { equals: name, mode: "insensitive" }, isActive: true } });
        const program = existing ?? await tx.academicProgram.upsert({ where: { institutionId_name: { institutionId: institution.id, name } }, create: { institutionId: institution.id, name }, update: {} });
        if (!program.isActive) throw AppError.badRequest("Selected program is no longer available");
        programId = program.id;
      }
      if (academicRole === "STUDENT" && !programId) throw AppError.badRequest("Program / Major is required for students");
      if (programId) {
        const program = await tx.academicProgram.findFirst({ where: { id: programId, institutionId: institution!.id, isActive: true } });
        if (!program) throw AppError.badRequest("Selected program is not available for this institution");
        if (campusId && program.campusId && program.campusId !== campusId) {
          throw AppError.badRequest("Selected program is not available for this campus");
        }
        campusId = campusId ?? program.campusId;
      }

      const currentAffiliation = await tx.affiliation.findFirst({
        where: { userId: user.id, isPrimary: true, isCurrent: true },
      });
      const keepsCurrentAffiliation = Boolean(institution && currentAffiliation?.institutionId === institution.id);
      // Institution is profile information: recognise it from a verified email, never from a form or document.
      const recognition = !keepsCurrentAffiliation || currentAffiliation?.verificationStatus !== "VERIFIED"
        ? await emailRecognisedAffiliation(user.id, institution.id, tx) : null;
      const liveProfile = await tx.academicProfile.findUnique({ where: { userId: user.id } });
      const positionChanged = liveProfile?.academicRole !== academicRole || liveProfile?.positionTitle !== positionTitle || !keepsCurrentAffiliation;
      if (positionChanged) await tx.verificationEvidence.updateMany({ where: { userId: user.id, verificationType: "POSITION", status: "PENDING" }, data: { status: "INVALIDATED", reviewedAt: now, rejectionReason: "Academic identity changed" } });
      if (!keepsCurrentAffiliation || liveProfile?.academicRole !== academicRole) await tx.verificationEvidence.updateMany({ where: { userId: user.id, verificationType: "AFFILIATION", status: { in: ["PENDING", "NEEDS_MORE_INFORMATION"] }, supersededAt: null }, data: { status: "INVALIDATED", supersededAt: now, reviewedAt: now, rejectionReason: "Academic identity changed" } });
      const nextAffiliationStatus = recognition ? "VERIFIED" : keepsCurrentAffiliation
        ? (liveProfile?.academicRole !== academicRole && currentAffiliation!.verificationStatus === "PENDING" ? "NOT_SUBMITTED" : currentAffiliation!.verificationStatus)
        : "NOT_SUBMITTED";

      await tx.user.update({
        where: { id: user.id },
        data: {
          institution: institution.name || resolvedInstitution,
          academicProfileType: legacyType,
          onboardingCompletedAt: now,
          ...(researchInterests !== undefined ? { researchInterests } : {}),
        },
      });
      const currentSupport = liveProfile?.supportAvailability && typeof liveProfile.supportAvailability === "object" && !Array.isArray(liveProfile.supportAvailability) ? liveProfile.supportAvailability : {};
      const mentorshipPreferencePatch = academicRole === "LECTURER" && input.mentorshipPreferences ? {
        supportAvailability: {
          ...currentSupport,
          enabled: input.mentorshipPreferences.interested && !positionChanged && currentSupport.enabled === true,
          requestedEnabled: input.mentorshipPreferences.interested,
          preferredTopics: input.mentorshipPreferences.preferredTopics,
          ...(input.mentorshipPreferences.preferredTopicIds ? { preferredTopicIds: input.mentorshipPreferences.preferredTopicIds } : {}),
          ...(input.mentorshipPreferences.supportTypes ? { types: input.mentorshipPreferences.supportTypes } : {}),
          updatedAt: now.toISOString(),
        },
      } : {};
      await tx.academicProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          primaryPosition: resolvedPrimaryPosition,
          academicRole,
          roleVerificationStatus: "SELF_DECLARED",
          positionTitle: positionTitle || null,
          positionCategory: positionClassification.category,
          positionSource: positionClassification.source,
          affiliationPosition: positionTitle || null,
          affiliationDepartment: resolvedDepartment,
          positionStatus: "NOT_SUBMITTED",
          affiliationStatus: nextAffiliationStatus,
          verificationStatus: "SELF_DECLARED",
          ...(expertiseAreas !== undefined ? { expertiseAreas } : {}),
          ...(skills !== undefined ? { skills } : {}),
          ...(researchSpecializations !== undefined ? { researchSpecializations } : {}),
          ...(researchClassification ? { researchClassification: researchClassification as never } : {}),
          ...(input.biography !== undefined ? { biography: input.biography } : {}),
          ...mentorshipPreferencePatch,
          ...(researchKeywords !== undefined ? { researchKeywords } : {}),
          onboardingCompletedAt: now,
        },
        update: {
          primaryPosition: resolvedPrimaryPosition,
          academicRole,
          ...(positionChanged ? { roleVerificationStatus: "SELF_DECLARED", roleVerificationMethod: null, roleVerifiedAt: null, roleVerifiedById: null } : {}),
          positionTitle: positionTitle || undefined,
          positionCategory: positionClassification.category,
          positionSource: positionClassification.source,
          affiliationPosition: positionTitle || undefined,
          affiliationDepartment: resolvedDepartment ?? undefined,
          ...(positionChanged ? { positionStatus: "NOT_SUBMITTED", verificationStatus: "SELF_DECLARED", verifiedAt: null, verifiedById: null } : {}),
          affiliationStatus: nextAffiliationStatus,
          onboardingCompletedAt: now,
          ...(expertiseAreas !== undefined ? { expertiseAreas } : {}),
          ...(skills !== undefined ? { skills } : {}),
          ...(researchSpecializations !== undefined ? { researchSpecializations } : {}),
          ...(researchClassification ? { researchClassification: researchClassification as never } : {}),
          ...(input.biography !== undefined ? { biography: input.biography } : {}),
          ...mentorshipPreferencePatch,
          ...(researchKeywords !== undefined ? { researchKeywords } : {}),
        },
      });
      if (currentAffiliation && !keepsCurrentAffiliation) {
        await tx.affiliation.update({
          where: { id: currentAffiliation.id },
          data: { isPrimary: false, isCurrent: false, endDate: now, validUntil: now },
        });
      }
      if (institution) {
        const affiliationData = {
          institutionName: institution.name,
          department: resolvedDepartment,
          academicTitle: positionTitle.slice(0, 120) || null,
          positionTitle: positionTitle || null,
          positionCategory: positionClassification.category,
          positionSource: positionClassification.source,
          positionStatus: positionChanged ? "NOT_SUBMITTED" : (currentAffiliation?.positionStatus ?? "NOT_SUBMITTED"),
          verificationStatus: nextAffiliationStatus,
          campusId,
          programId,
        };
        if (currentAffiliation && keepsCurrentAffiliation) {
          await tx.affiliation.update({
            where: { id: currentAffiliation.id },
            data: { ...affiliationData, ...(recognition?.affiliationPatch ?? {}) },
          });
        } else {
          await tx.affiliation.create({
            data: {
              userId: user.id,
              institutionId: institution.id,
              ...affiliationData,
              verificationStatus: "NOT_SUBMITTED",
              verificationSource: "SELF_DECLARED",
              ...(recognition?.affiliationPatch ?? {}),
              isPrimary: true, isCurrent: true, startDate: now, validFrom: now,
            },
          });
        }
      }
    });
    if (previousProfile?.academicRole !== academicRole) {
      await auditService.log("ACADEMIC_ROLE_CHANGED", {
        userId: user.id,
        targetTableName: "academic_profiles",
        details: { from: previousProfile?.academicRole ?? null, to: academicRole, verificationStatus: "SELF_DECLARED" },
      });
    }
    await capabilityService.evaluate(user.id);
    if (researchInterests !== undefined) void enqueueRecomputeForumTopics();
    return toUserDto((await findUser(user.id))!);
  },

  async inspectAccountInvitation(token: string): Promise<InspectAccountInvitationResponse> {
    const prisma = getPrisma();
    const now = new Date();
    const invitation = await prisma.accountInvitation.findUnique({
      where: { tokenHash: hashOpaqueToken(token) },
    });
    if (!invitation) {
      throw new AppError(400, "INVITATION_INVALID", "This activation link is invalid or no longer recognized.");
    }
    if (invitation.consumedAt || invitation.status === "COMPLETED" || invitation.status === "AWAITING_ADMIN_CONFIRMATION") {
      throw new AppError(400, "INVITATION_USED", "This invitation has already been activated.");
    }
    if (invitation.revokedAt || invitation.status === "REVOKED") {
      throw new AppError(400, "INVITATION_REVOKED", "This invitation has been revoked by an administrator.");
    }
    if (!invitation.expiresAt || invitation.expiresAt <= now) {
      throw new AppError(400, "INVITATION_EXPIRED", "This invitation link has expired. Ask an administrator to resend it.");
    }
    const user = await prisma.user.findUnique({
      where: { id: invitation.userId },
      select: { id: true, fullName: true, email: true, isActive: true, accountStatus: true },
    });
    if (!user || !user.isActive || user.accountStatus !== "ACTIVE") {
      throw new AppError(403, "ACCOUNT_UNAVAILABLE", "This account is currently unavailable.");
    }
    if (normalizeEmail(user.email) !== normalizeEmail(invitation.email)) {
      throw new AppError(400, "INVITATION_REVOKED", "This invitation is no longer valid because the account email changed.");
    }
    return {
      valid: true,
      fullName: user.fullName,
      maskedEmail: maskEmailForPreview(user.email),
      intendedRole: invitation.intendedRole === "ADMIN" ? "ADMIN" : "USER",
      expiresAt: invitation.expiresAt.toISOString(),
      status: "PENDING",
    };
  },

  async activateAccount(input: ActivateAccountInput): Promise<ActivateAccountResponse> {
    const prisma = getPrisma();
    const now = new Date();
    const hash = hashOpaqueToken(input.token);
    const existing = await prisma.accountInvitation.findUnique({ where: { tokenHash: hash } });
    if (!existing) {
      throw new AppError(400, "INVITATION_INVALID", "This activation link is invalid or no longer recognized.");
    }
    if (existing.consumedAt || existing.status === "COMPLETED" || existing.status === "AWAITING_ADMIN_CONFIRMATION") {
      throw new AppError(400, "INVITATION_USED", "This invitation has already been activated.");
    }
    if (existing.revokedAt || existing.status === "REVOKED") {
      throw new AppError(400, "INVITATION_REVOKED", "This invitation has been revoked by an administrator.");
    }
    if (!existing.expiresAt || existing.expiresAt <= now) {
      throw new AppError(400, "INVITATION_EXPIRED", "This invitation link has expired. Ask an administrator to resend it.");
    }

    const passwordHash = await passwordService.hash(input.password);
    const activated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${existing.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: existing.userId } });
      if (!user || !user.isActive || user.accountStatus !== "ACTIVE") {
        throw new AppError(403, "ACCOUNT_UNAVAILABLE", "This account is currently unavailable.");
      }
      if (normalizeEmail(user.email) !== normalizeEmail(existing.email)) {
        throw new AppError(400, "INVITATION_REVOKED", "This invitation is no longer valid because the account email changed.");
      }

      const nextStatus = existing.intendedRole === "ADMIN" ? "AWAITING_ADMIN_CONFIRMATION" : "COMPLETED";
      const claimed = await tx.accountInvitation.updateMany({
        where: {
          id: existing.id,
          status: "PENDING",
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          status: nextStatus,
          consumedAt: now,
        },
      });
      if (claimed.count !== 1) {
        throw new AppError(400, "INVITATION_USED", "This invitation has already been activated or is no longer valid.");
      }

      const email = normalizeEmail(user.email);
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          emailVerifiedAt: user.emailVerifiedAt ?? now,
        },
      });
      await tx.userEmail.upsert({
        where: { normalizedEmail: email },
        create: { userId: user.id, normalizedEmail: email, isPrimary: true, purpose: "ACCOUNT", verifiedAt: now },
        update: { userId: user.id, isPrimary: true, purpose: "ACCOUNT", verifiedAt: now },
      });
      await recordMailboxOwnership(tx, user.id, email, "EMAIL_LINK", now);
      await invalidatePendingEmailVerificationTokens(tx, user.id, now);
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, consumedAt: null },
        data: { consumedAt: now },
      });
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now, revocationReason: "ACCOUNT_ACTIVATED" },
      });
      await tx.academicProfile.upsert({
        where: { userId: user.id },
        create: { userId: user.id, emailStatus: "VERIFIED", identityStatus: "VERIFIED" },
        update: { emailStatus: "VERIFIED", identityStatus: "VERIFIED" },
      });
      await auditService.logRequired(tx, "ACCOUNT_ACTIVATED", {
        userId: user.id,
        targetTableName: "users",
        targetRecordId: user.id,
        details: {
          invitationId: existing.id,
          intendedRole: existing.intendedRole,
          awaitingAdminConfirmation: existing.intendedRole === "ADMIN",
        },
      });

      return {
        userId: user.id,
        fullName: user.fullName,
        email,
        awaitingAdminConfirmation: existing.intendedRole === "ADMIN",
      };
    });

    await runPostActivationHooks({
      userId: activated.userId,
      email: activated.email,
      fullName: activated.fullName,
      isPrimary: true,
      sendWelcome: true,
    });

    return {
      activated: true,
      email: activated.email,
      awaitingAdminConfirmation: activated.awaitingAdminConfirmation,
    };
  },

  async changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
    const user = await findUser(userId);
    if (!user) throw AppError.unauthorized();
    if (user.passwordHash) {
      if (!input.currentPassword) throw AppError.badRequest("Current password is required");
      const verified = await passwordService.verify(user.passwordHash, input.currentPassword);
      if (!verified.valid) throw AppError.badRequest("Current password is incorrect");
    }
    const now = new Date();
    await getPrisma().$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: await passwordService.hash(input.newPassword) } });
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now, revocationReason: "PASSWORD_CHANGED" } });
    });
    await auditService.log(user.passwordHash ? "auth.password.changed" : "auth.password.set", { userId: user.id, targetTableName: "users", targetRecordId: user.id });
  },
};
