import type {
  AccountStatus,
  AdminAcademicRole,
  AdminAccountInvitationInfo,
  AdminAiOperationItem,
  AdminAiOperationsResponse,
  AdminApiProviderSettingItem,
  AdminAuditLogItem,
  AdminAuditLogsResponse,
  AdminInstitutionSettingItem,
  AdminPendingEmailChange,
  AdminPlatformSettings,
  AdminRecoveryDeliveryResponse,
  AdminRequestEmailChangeResponse,
  AdminRevokeSessionsResponse,
  AdminRevokeSingleSessionResponse,
  AdminRuntimePolicySetting,
  AdminStats,
  AdminUserAuditLogsResponse,
  AdminUserDetail,
  AdminUserItem,
  AdminUserSessionsResponse,
  AdminUserSummary,
  AdminWorkersFleetResponse,
  CreateAdminUserResponse,
  EmailVerificationDeliveryStatus,
  ListUsersResponse,
  PrimaryPosition,
  SystemRole,
} from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import { lecturerVerificationRequestWhere } from "../academic-profiles/academic-identity.policy.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { getReadiness } from "../../infrastructure/readiness.js";
import { auditService } from "../audit/audit.service.js";
import {
  ACCOUNT_INVITATION_TOKEN_TTL_HOURS,
  authMailService,
  PASSWORD_RESET_TOKEN_TTL_MINUTES,
} from "../auth/auth-mail.service.js";
import {
  EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
  EMAIL_VERIFICATION_TOKEN_TTL_MS,
  replaceActiveAdminEmailChangeToken,
  replaceActiveEmailVerificationToken,
} from "../auth/email-verification-token.service.js";
import { replaceActivePasswordResetToken } from "../auth/password-reset-token.service.js";
import { passwordService } from "../auth/password.service.js";
import { createOpaqueToken, hashOpaqueToken } from "../auth/token.service.js";
import { capabilityService } from "../authorization/capability.service.js";
import { normalizeEmail } from "../identity/identity-foundation.rules.js";
import { pipelineService } from "../pipeline/pipeline.service.js";
import { getCorpusCounts } from "../pipeline/corpus-counts.js";
import { deriveSystemHealth, redactAuditDetails, sanitizeOperationalError } from "./admin-redaction.js";
import {
  deriveUserActivationState,
  effectiveInvitationStatus,
  groupRefreshTokensIntoLogicalSessions,
} from "./admin-session.utils.js";
import { assertCanCreateUser, assertCanInviteAdmin, assertCanManageUser, legacyRole } from "./admin-user.policy.js";
import type {
  AdminRecoveryInput,
  AdminRequestEmailChangeInput,
  AdminResendInvitationInput,
  ConfirmAdminInvitationInput,
  CreateUserInput,
  InviteAdminInput,
  ListAiOperationsQueryInput,
  ListAuditLogsQueryInput,
  ListUserAuditLogsQueryInput,
  ListUserSessionsQueryInput,
  ListUsersQueryInput,
  UpdateAdminApiProviderInput,
  UpdateAdminInstitutionInput,
  UpdateRoleInput,
  UpdateUserInput,
} from "./dto/admin.schema.js";

const ACCOUNT_INVITATION_TTL_MS = ACCOUNT_INVITATION_TOKEN_TTL_HOURS * 60 * 60 * 1_000;
const PASSWORD_RESET_TTL_MS = PASSWORD_RESET_TOKEN_TTL_MINUTES * 60 * 1_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PrismaClientLike = Prisma.TransactionClient | ReturnType<typeof getPrisma>;

type AcademicProfileRowSummary = {
  userId: string;
  academicRole: string | null;
  primaryPosition: string | null;
  positionTitle: string | null;
  verificationStatus: string;
  positionStatus: string;
  affiliationStatus: string;
};

async function loadTarget(value: string, prisma: PrismaClientLike = getPrisma()) {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.notFound("User not found");
  const user = await prisma.user.findUnique({
    where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
  });
  if (!user) throw AppError.notFound("User not found");
  return user;
}

function toAcademicRole(value?: string | null): AdminAcademicRole | undefined {
  if (value === "STUDENT" || value === "LECTURER" || value === "RESEARCHER") return value;
  return undefined;
}

type InvitationRowSummary = {
  id: string;
  userId: string;
  email: string;
  intendedRole: string;
  status: string;
  deliveryStatus: string;
  reason: string | null;
  invitedById: string;
  lastSentAt: Date | null;
  lastDeliveryError: string | null;
  expiresAt: Date | null;
  consumedAt: Date | null;
  revokedAt: Date | null;
  revokeReason: string | null;
  confirmedAt: Date | null;
  confirmedById: string | null;
  createdAt: Date;
};

function normalizeSystemRoleForDisplay(value: string): SystemRole {
  return value === "ADMIN" ? "ADMIN" : "USER";
}

function mapInvitationInfo(
  row: InvitationRowSummary,
  actorMap: Map<string, { id: string; fullName: string; email: string }>,
  now = new Date(),
): AdminAccountInvitationInfo {
  return {
    id: row.id,
    email: row.email,
    intendedRole: row.intendedRole === "ADMIN" ? "ADMIN" : "USER",
    status: effectiveInvitationStatus(row, now),
    deliveryStatus: row.deliveryStatus as AdminAccountInvitationInfo["deliveryStatus"],
    reason: row.reason ?? undefined,
    invitedBy: actorMap.get(row.invitedById),
    lastSentAt: row.lastSentAt?.toISOString(),
    lastDeliveryError: row.lastDeliveryError ?? undefined,
    expiresAt: row.expiresAt?.toISOString(),
    consumedAt: row.consumedAt?.toISOString(),
    revokedAt: row.revokedAt?.toISOString(),
    revokeReason: row.revokeReason ?? undefined,
    confirmedAt: row.confirmedAt?.toISOString(),
    confirmedBy: row.confirmedById ? actorMap.get(row.confirmedById) : undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapUserItem(
  user: Awaited<ReturnType<typeof loadTarget>>,
  profile?: AcademicProfileRowSummary | null,
  latestInvitation?: InvitationRowSummary | null,
  hasPendingEmailChange = false,
  now = new Date(),
): AdminUserItem {
  const effectiveInvStatus = latestInvitation ? effectiveInvitationStatus(latestInvitation, now) : undefined;
  return {
    id: publicDatabaseId(user),
    email: user.email,
    fullName: user.fullName,
    role: normalizeSystemRoleForDisplay(user.systemRole),
    academicProfileType: user.academicProfileType as AdminUserItem["academicProfileType"] ?? undefined,
    academicRole: toAcademicRole(profile?.academicRole),
    primaryPosition: profile?.primaryPosition as PrimaryPosition | null ?? undefined,
    positionTitle: profile?.positionTitle ?? undefined,
    verificationStatus: profile?.verificationStatus ?? undefined,
    positionStatus: profile?.positionStatus ?? undefined,
    affiliationStatus: profile?.affiliationStatus ?? undefined,
    accountStatus: user.accountStatus as AccountStatus,
    isActive: user.accountStatus === "ACTIVE",
    institution: user.institution ?? undefined,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString(),
    statusReason: user.accountStatusReason ?? undefined,
    activationState: deriveUserActivationState(user, latestInvitation, now),
    invitationStatus: effectiveInvStatus,
    invitationIntendedRole: latestInvitation ? (latestInvitation.intendedRole === "ADMIN" ? "ADMIN" : "USER") : undefined,
    invitationDeliveryStatus: latestInvitation
      ? (latestInvitation.deliveryStatus as AdminUserItem["invitationDeliveryStatus"])
      : undefined,
    hasPendingEmailChange,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

async function singleUserItem(user: Awaited<ReturnType<typeof loadTarget>>): Promise<AdminUserItem> {
  const prisma = getPrisma();
  const now = new Date();
  const [profile, latestInvitation, pendingChange] = await Promise.all([
    prisma.academicProfile.findUnique({
      where: { userId: user.id },
      select: {
        userId: true,
        academicRole: true,
        primaryPosition: true,
        positionTitle: true,
        verificationStatus: true,
        positionStatus: true,
        affiliationStatus: true,
      },
    }),
    prisma.accountInvitation.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.emailVerificationToken.findFirst({
      where: {
        userId: user.id,
        purpose: "ADMIN_EMAIL_CHANGE",
        consumedAt: null,
        invalidatedAt: null,
        expiresAt: { gt: now },
      },
      select: { id: true },
    }),
  ]);
  return mapUserItem(user, profile, latestInvitation, Boolean(pendingChange), now);
}

async function verifyActorReauth(
  actor: { email: string; passwordHash: string | null },
  input: { confirmPassword?: string; confirmEmail?: string },
): Promise<void> {
  if (actor.passwordHash) {
    if (!input.confirmPassword) {
      throw new AppError(403, "REAUTH_REQUIRED", "Confirm your current administrator password to change system roles.");
    }
    const verified = await passwordService.verify(actor.passwordHash, input.confirmPassword);
    if (!verified.valid) {
      throw new AppError(403, "REAUTH_INVALID", "Administrator password confirmation is incorrect.");
    }
    return;
  }

  // Google-only administrators without a local password confirm explicitly using their account email
  // on an active, live-validated administrator session.
  if (!input.confirmEmail || normalizeEmail(input.confirmEmail) !== normalizeEmail(actor.email)) {
    throw new AppError(403, "REAUTH_REQUIRED", "Confirm your administrator email address to change system roles.");
  }
}

async function deliverAccountInvitationEmail(input: {
  invitationId: string;
  email: string;
  fullName: string;
  rawToken: string;
  intendedRole: SystemRole;
  inviterName: string;
  locale: "vi" | "en";
}): Promise<AdminAccountInvitationInfo> {
  const prisma = getPrisma();
  let deliveryStatus: "SENT" | "DISABLED" | "FAILED";
  let lastDeliveryError: string | null = null;
  const attemptedAt = new Date();
  try {
    const sent = await authMailService.sendAccountInvitation(input.email, input.fullName, input.rawToken, {
      locale: input.locale,
      ttlHours: ACCOUNT_INVITATION_TOKEN_TTL_HOURS,
      intendedRole: input.intendedRole,
      inviterName: input.inviterName,
    });
    deliveryStatus = sent ? "SENT" : "DISABLED";
  } catch (error) {
    deliveryStatus = "FAILED";
    lastDeliveryError = sanitizeOperationalError(error instanceof Error ? error.message : "Email delivery failed")
      ?? "Email delivery failed";
    logger.warn(
      { event: "admin.invitation.delivery_failed", invitationId: input.invitationId, intendedRole: input.intendedRole },
      "Account invitation email delivery failed; user and invitation remain persisted for safe resend",
    );
  }

  const updated = await prisma.accountInvitation.update({
    where: { id: input.invitationId },
    data: {
      deliveryStatus,
      lastSentAt: deliveryStatus === "SENT" ? attemptedAt : undefined,
      lastDeliveryError,
    },
  });

  const actorIds = [updated.invitedById, updated.confirmedById].filter((id): id is string => Boolean(id));
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true, email: true } })
    : [];
  const actorMap = new Map(actors.map((a) => [a.id, { id: publicDatabaseId(a), fullName: a.fullName, email: a.email }]));
  return mapInvitationInfo(updated, actorMap);
}

async function withUserManagementLock<T>(work: (tx: ReturnType<typeof getPrisma>) => Promise<T>): Promise<T> {
  return getPrisma().$transaction(async (tx) => {
    // $executeRaw, not $queryRaw: pg_advisory_xact_lock returns void, a column type Prisma cannot read back.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(73194025)`;
    return work(tx as ReturnType<typeof getPrisma>);
  });
}

async function safeSection<T>(
  section: string,
  unavailable: string[],
  work: () => Promise<T>,
): Promise<T | null> {
  try {
    return await work();
  } catch (err) {
    unavailable.push(section);
    logger.warn({ err, section }, "admin stats sub-query failed");
    return null;
  }
}

export const adminService = {
  async listUsers(query: ListUsersQueryInput): Promise<ListUsersResponse> {
    const prisma = getPrisma();
    const now = new Date();

    let restrictedUserIds: Set<string> | undefined;
    const intersectIds = (ids: string[]) => {
      const next = new Set(ids);
      if (!restrictedUserIds) {
        restrictedUserIds = next;
      } else {
        restrictedUserIds = new Set([...restrictedUserIds].filter((id) => next.has(id)));
      }
    };

    if (query.academicRole || query.verificationStatus) {
      const profileMatches = await prisma.academicProfile.findMany({
        where: {
          ...(query.academicRole ? { academicRole: query.academicRole } : {}),
          ...(query.verificationStatus ? { verificationStatus: query.verificationStatus } : {}),
        },
        select: { userId: true },
      });
      intersectIds(profileMatches.map((row) => row.userId));
    }

    if (query.invitationStatus) {
      const invRows = await prisma.accountInvitation.findMany({
        orderBy: [{ createdAt: "desc" }],
        select: {
          userId: true,
          status: true,
          deliveryStatus: true,
          expiresAt: true,
          consumedAt: true,
          revokedAt: true,
        },
      });
      const latestByUser = new Map<string, typeof invRows[number]>();
      for (const row of invRows) {
        if (!latestByUser.has(row.userId)) latestByUser.set(row.userId, row);
      }
      const matched: string[] = [];
      for (const [uid, inv] of latestByUser.entries()) {
        if (query.invitationStatus === "FAILED") {
          if (inv.deliveryStatus === "FAILED" && effectiveInvitationStatus(inv, now) === "PENDING") {
            matched.push(uid);
          }
        } else if (effectiveInvitationStatus(inv, now) === query.invitationStatus) {
          matched.push(uid);
        }
      }
      intersectIds(matched);
    }

    if (restrictedUserIds && restrictedUserIds.size === 0) {
      return {
        data: [],
        meta: { total: 0, page: query.page, pageSize: query.pageSize, totalPages: 1 },
      };
    }

    const parsedSearchId = query.search ? parseDatabaseId(query.search) : null;
    const searchClauses: Record<string, unknown>[] = query.search
      ? [
          { email: { contains: query.search, mode: "insensitive" as const } },
          { fullName: { contains: query.search, mode: "insensitive" as const } },
          { institution: { contains: query.search, mode: "insensitive" as const } },
          ...(parsedSearchId?.kind === "uuid" ? [{ id: parsedSearchId.value }] : []),
          ...(parsedSearchId?.kind === "legacyMongoId" ? [{ legacyMongoId: parsedSearchId.value }] : []),
        ]
      : [];

    const where = {
      ...(restrictedUserIds ? { id: { in: [...restrictedUserIds] } } : {}),
      ...(query.role
        ? query.role === "ADMIN"
          ? { systemRole: "ADMIN" }
          : { systemRole: { in: ["USER", "RESEARCH_USER"] } }
        : {}),
      ...(query.accountStatus ? { accountStatus: query.accountStatus } : {}),
      ...(query.emailVerified !== undefined ? { emailVerifiedAt: query.emailVerified ? { not: null } : null } : {}),
      ...(query.isActive !== undefined ? { accountStatus: query.isActive ? "ACTIVE" : { not: "ACTIVE" } } : {}),
      ...(query.institution ? { institution: { contains: query.institution, mode: "insensitive" as const } } : {}),
      ...(searchClauses.length ? { OR: searchClauses } : {}),
    };

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { [query.sortBy]: query.sortOrder },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    const userIds = users.map((u) => u.id);
    const [profiles, invitations, pendingEmailChanges] = userIds.length
      ? await Promise.all([
          prisma.academicProfile.findMany({
            where: { userId: { in: userIds } },
            select: {
              userId: true,
              academicRole: true,
              primaryPosition: true,
              positionTitle: true,
              verificationStatus: true,
              positionStatus: true,
              affiliationStatus: true,
            },
          }),
          prisma.accountInvitation.findMany({
            where: { userId: { in: userIds } },
            orderBy: { createdAt: "desc" },
          }),
          prisma.emailVerificationToken.findMany({
            where: {
              userId: { in: userIds },
              purpose: "ADMIN_EMAIL_CHANGE",
              consumedAt: null,
              invalidatedAt: null,
              expiresAt: { gt: now },
            },
            select: { userId: true },
          }),
        ])
      : [[], [], []];

    const profileMap = new Map(profiles.map((p) => [p.userId, p]));
    const latestInvitationMap = new Map<string, InvitationRowSummary>();
    for (const inv of invitations) {
      if (!latestInvitationMap.has(inv.userId)) latestInvitationMap.set(inv.userId, inv);
    }
    const pendingEmailSet = new Set(pendingEmailChanges.map((row) => row.userId));

    return {
      data: users.map((u) => mapUserItem(u, profileMap.get(u.id), latestInvitationMap.get(u.id), pendingEmailSet.has(u.id), now)),
      meta: { total, page: query.page, pageSize: query.pageSize, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  },

  async getUser(targetInput: string): Promise<AdminUserDetail> {
    const target = await loadTarget(targetInput);
    const prisma = getPrisma();
    const now = new Date();
    const [
      profile,
      capabilities,
      rawTokens,
      emails,
      latestInvitation,
      pendingEmailChangeRow,
      activity,
      statusActor,
      ownedProjects,
      memberProjects,
      activeMentorships,
      reviewAssignments,
      aiRuns,
      failedAiRuns,
    ] = await Promise.all([
      prisma.academicProfile.findUnique({
        where: { userId: target.id },
        select: {
          userId: true,
          academicRole: true,
          primaryPosition: true,
          positionTitle: true,
          affiliationDepartment: true,
          verificationStatus: true,
          publicHandle: true,
          profileVisibility: true,
          headline: true,
          biography: true,
          institutionalEmail: true,
          institutionalEmailVerifiedAt: true,
          identityStatus: true,
          emailStatus: true,
          affiliationStatus: true,
          positionStatus: true,
          orcidStatus: true,
        },
      }),
      prisma.userCapability.findMany({
        where: { userId: target.id, status: "ACTIVE" }, select: { capability: true }, orderBy: { capability: "asc" },
      }),
      prisma.refreshToken.findMany({
        where: { userId: target.id },
        select: {
          id: true,
          familyId: true,
          userAgent: true,
          ipAddress: true,
          lastUsedAt: true,
          expiresAt: true,
          revokedAt: true,
          revocationReason: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 2500,
      }),
      prisma.userEmail.findMany({
        where: { userId: target.id },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      }),
      prisma.accountInvitation.findFirst({
        where: { userId: target.id },
        orderBy: { createdAt: "desc" },
      }),
      prisma.emailVerificationToken.findFirst({
        where: {
          userId: target.id,
          purpose: "ADMIN_EMAIL_CHANGE",
          consumedAt: null,
          invalidatedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: "desc" },
        select: { email: true, deliveryState: true, createdAt: true, expiresAt: true },
      }),
      prisma.auditLog.findMany({
        where: {
          OR: [
            { targetRecordId: target.id },
            {
              userId: target.id,
              targetTableName: { in: ["users", "refresh_tokens", "user_emails", "account_invitations", "oauth_accounts"] },
            },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      target.accountStatusChangedById
        ? prisma.user.findUnique({
          where: { id: target.accountStatusChangedById },
          select: { id: true, fullName: true, email: true },
        })
        : Promise.resolve(null),
      prisma.project.count({ where: { ownerId: target.id, deletedAt: null } }),
      prisma.projectMember.count({ where: { userId: target.id, status: "ACTIVE" } }),
      prisma.mentorRelationship.count({ where: { mentorUserId: target.id, status: "ACTIVE" } }),
      prisma.reviewerAssignment.count({ where: { reviewerId: target.id } }),
      prisma.aiRun.count({ where: { ownerId: target.id } }),
      prisma.aiRun.count({ where: { ownerId: target.id, status: "failed" } }),
    ]);

    const groupedSessions = groupRefreshTokensIntoLogicalSessions(rawTokens, target.lastLoginAt, now);

    const actorIds = [
      ...new Set([
        ...activity.map((row) => row.userId).filter((id): id is string => Boolean(id)),
        ...(latestInvitation?.invitedById ? [latestInvitation.invitedById] : []),
        ...(latestInvitation?.confirmedById ? [latestInvitation.confirmedById] : []),
      ]),
    ];
    const actors = actorIds.length
      ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true, email: true } })
      : [];
    const actorMap = new Map(actors.map((actor) => [actor.id, { id: publicDatabaseId(actor), fullName: actor.fullName, email: actor.email }]));

    const pendingEmailChange: AdminPendingEmailChange | null = pendingEmailChangeRow?.email
      ? {
          pendingEmail: pendingEmailChangeRow.email,
          deliveryStatus: pendingEmailChangeRow.deliveryState as AdminPendingEmailChange["deliveryStatus"],
          requestedAt: pendingEmailChangeRow.createdAt.toISOString(),
          expiresAt: pendingEmailChangeRow.expiresAt.toISOString(),
        }
      : null;

    return {
      ...mapUserItem(target, profile, latestInvitation, Boolean(pendingEmailChange), now),
      activationState: deriveUserActivationState(target, latestInvitation, now),
      invitation: latestInvitation ? mapInvitationInfo(latestInvitation, actorMap, now) : null,
      pendingEmailChange,
      emails: emails.map((e) => ({
        email: e.normalizedEmail,
        isPrimary: e.isPrimary,
        purpose: e.purpose,
        verifiedAt: e.verifiedAt?.toISOString(),
      })),
      academicProfile: profile ? {
        academicRole: toAcademicRole(profile.academicRole),
        primaryPosition: profile.primaryPosition as PrimaryPosition | null ?? undefined,
        positionTitle: profile.positionTitle ?? undefined,
        department: profile.affiliationDepartment ?? undefined,
        verificationStatus: profile.verificationStatus,
        publicHandle: profile.publicHandle ?? undefined,
        profileVisibility: profile.profileVisibility,
        headline: profile.headline ?? undefined,
        biography: profile.biography ?? undefined,
        institutionalEmail: profile.institutionalEmail ?? undefined,
        institutionalEmailVerifiedAt: profile.institutionalEmailVerifiedAt?.toISOString(),
        identityStatus: profile.identityStatus,
        emailStatus: profile.emailStatus,
        affiliationStatus: profile.affiliationStatus,
        positionStatus: profile.positionStatus,
        orcidStatus: profile.orcidStatus,
      } : undefined,
      authenticationMethods: [
        ...(target.passwordHash ? ["PASSWORD" as const] : []),
        ...(target.googleId ? ["GOOGLE" as const] : []),
      ],
      onboardingCompletedAt: target.onboardingCompletedAt?.toISOString(),
      statusChangedAt: target.accountStatusChangedAt?.toISOString(),
      statusChangedBy: statusActor ? {
        id: publicDatabaseId(statusActor),
        fullName: statusActor.fullName,
        email: statusActor.email,
      } : undefined,
      points: target.points,
      credits: target.credits,
      penaltyPoints: target.penaltyPoints,
      capabilities: capabilities.map((row) => row.capability),
      sessionSummary: groupedSessions.summary,
      activeSessions: groupedSessions.active.slice(0, 20),
      researchActivity: {
        ownedProjects,
        memberProjects,
        activeMentorships,
        reviewAssignments,
        aiRuns,
        failedAiRuns,
      },
      recentActivity: activity.map((row) => ({
        id: publicDatabaseId(row),
        actionName: row.actionName,
        targetTableName: row.targetTableName,
        targetRecordId: row.targetRecordId,
        details: redactAuditDetails(row.details),
        createdAt: row.createdAt.toISOString(),
        user: row.userId ? actorMap.get(row.userId) ?? null : null,
      })),
    };
  },

  async listUserSessions(targetInput: string, query: ListUserSessionsQueryInput): Promise<AdminUserSessionsResponse> {
    const target = await loadTarget(targetInput);
    const prisma = getPrisma();
    const now = new Date();
    const rawTokens = await prisma.refreshToken.findMany({
      where: { userId: target.id },
      select: {
        id: true,
        familyId: true,
        userAgent: true,
        ipAddress: true,
        lastUsedAt: true,
        expiresAt: true,
        revokedAt: true,
        revocationReason: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 2500,
    });
    const grouped = groupRefreshTokensIntoLogicalSessions(rawTokens, target.lastLoginAt, now);
    const source = query.scope === "active"
      ? grouped.active
      : query.scope === "history"
        ? grouped.history
        : grouped.all;
    const total = source.length;
    const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
    const page = Math.min(query.page, totalPages);
    const start = (page - 1) * query.pageSize;

    return {
      summary: grouped.summary,
      data: source.slice(start, start + query.pageSize),
      meta: { total, page, pageSize: query.pageSize, totalPages },
    };
  },

  async listUserAuditLogs(targetInput: string, query: ListUserAuditLogsQueryInput): Promise<AdminUserAuditLogsResponse> {
    const target = await loadTarget(targetInput);
    const prisma = getPrisma();
    const where = {
      OR: [
        { targetRecordId: target.id },
        {
          userId: target.id,
          targetTableName: { in: ["users", "refresh_tokens", "user_emails", "account_invitations", "oauth_accounts"] },
        },
      ],
    };
    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    const actorIds = [...new Set(rows.map((row) => row.userId).filter((id): id is string => Boolean(id)))];
    const actors = actorIds.length
      ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true, email: true } })
      : [];
    const actorMap = new Map(actors.map((a) => [a.id, { id: publicDatabaseId(a), fullName: a.fullName, email: a.email }]));

    return {
      data: rows.map((row) => ({
        id: publicDatabaseId(row),
        actionName: row.actionName,
        targetTableName: row.targetTableName,
        targetRecordId: row.targetRecordId,
        details: redactAuditDetails(row.details),
        createdAt: row.createdAt.toISOString(),
        user: row.userId ? actorMap.get(row.userId) ?? null : null,
      })),
      meta: {
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  },

  async summary(): Promise<AdminUserSummary> {
    const prisma = getPrisma();
    const now = new Date();
    const [
      total,
      active,
      suspended,
      disabled,
      unverifiedEmail,
      pendingInvitations,
      pendingAdminConfirmations,
      roles,
      academicRoles,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { accountStatus: "ACTIVE" } }),
      prisma.user.count({ where: { accountStatus: "SUSPENDED" } }),
      prisma.user.count({ where: { accountStatus: "DISABLED" } }),
      prisma.user.count({ where: { emailVerifiedAt: null } }),
      prisma.accountInvitation.count({
        where: { status: "PENDING", revokedAt: null, consumedAt: null, expiresAt: { gt: now } },
      }),
      prisma.accountInvitation.count({
        where: { status: "AWAITING_ADMIN_CONFIRMATION", intendedRole: "ADMIN", revokedAt: null },
      }),
      prisma.user.groupBy({ by: ["systemRole"], _count: { _all: true } }),
      prisma.academicProfile.groupBy({ by: ["academicRole"], _count: { _all: true } }),
    ]);
    const byRole: Record<SystemRole, number> = { USER: 0, ADMIN: 0 };
    for (const row of roles) {
      if (row.systemRole === "ADMIN") byRole.ADMIN += row._count._all;
      else byRole.USER += row._count._all;
    }

    const byAcademicRole: AdminUserSummary["byAcademicRole"] = {
      STUDENT: 0,
      LECTURER: 0,
      RESEARCHER: 0,
      UNSPECIFIED: 0,
    };
    let profiledKnown = 0;
    for (const row of academicRoles) {
      const r = toAcademicRole(row.academicRole);
      if (r) {
        byAcademicRole[r] = row._count._all;
        profiledKnown += row._count._all;
      }
    }
    byAcademicRole.UNSPECIFIED = Math.max(0, total - profiledKnown);

    return {
      total,
      active,
      suspended,
      disabled,
      unverifiedEmail,
      pendingInvitations,
      pendingAdminConfirmations,
      byRole,
      byAcademicRole,
    };
  },

  async createUser(actorInput: string, input: CreateUserInput): Promise<CreateAdminUserResponse> {
    const email = normalizeEmail(input.email);
    const fullName = input.fullName.trim();
    const institution = input.institution?.trim() || null;
    const rawToken = input.sendInvite ? createOpaqueToken() : null;
    const now = new Date();
    const expiresAt = rawToken ? new Date(now.getTime() + ACCOUNT_INVITATION_TTL_MS) : null;

    let actorName = "";
    try {
      const { user, invitationId } = await getPrisma().$transaction(async (tx) => {
        const actor = await loadTarget(actorInput, tx);
        assertCanCreateUser(actor, input.role);
        actorName = actor.fullName;

        const [existingUser, existingEmail] = await Promise.all([
          tx.user.findUnique({ where: { email }, select: { id: true } }),
          tx.userEmail.findUnique({ where: { normalizedEmail: email }, select: { id: true } }),
        ]);
        if (existingUser || existingEmail) {
          throw AppError.conflict("Email already registered");
        }

        const created = await tx.user.create({
          data: {
            email,
            fullName,
            passwordHash: null,
            role: legacyRole("USER"),
            systemRole: "USER",
            accountStatus: "ACTIVE",
            isActive: true,
            institution,
            credits: env.INITIAL_USER_CREDITS,
            admissionBasis: "ADMIN",
          },
        });
        await tx.userEmail.create({
          data: { userId: created.id, normalizedEmail: email, isPrimary: true, purpose: "ACCOUNT" },
        });
        await tx.academicProfile.create({
          data: { userId: created.id, emailStatus: "PENDING", identityStatus: "PENDING" },
        });
        await tx.userCapability.create({
          data: { userId: created.id, capability: "BASIC_RESEARCH", status: "ACTIVE", source: "ADMIN_CREATED" },
        });

        const invitation = await tx.accountInvitation.create({
          data: {
            userId: created.id,
            email,
            intendedRole: "USER",
            status: "PENDING",
            deliveryStatus: rawToken ? (env.EMAIL_DELIVERY_MODE === "disabled" ? "DISABLED" : "NOT_SENT") : "NOT_SENT",
            tokenHash: rawToken ? hashOpaqueToken(rawToken) : null,
            invitedById: actor.id,
            expiresAt,
          },
        });

        await auditService.logRequired(tx, "admin.user.created", {
          userId: actor.id,
          targetTableName: "users",
          targetRecordId: created.id,
          details: { role: "USER", sendInvite: input.sendInvite, invitationId: invitation.id },
        });

        return { user: created, invitationId: invitation.id };
      });

      await capabilityService.evaluate(user.id).catch(() => undefined);

      let invitationInfo: AdminAccountInvitationInfo | null = null;
      if (rawToken) {
        invitationInfo = await deliverAccountInvitationEmail({
          invitationId,
          email,
          fullName,
          rawToken,
          intendedRole: "USER",
          inviterName: actorName,
          locale: input.locale,
        });
      } else {
        const row = await getPrisma().accountInvitation.findUnique({ where: { id: invitationId } });
        if (row) invitationInfo = mapInvitationInfo(row, new Map());
      }

      return {
        user: await singleUserItem(user),
        invitation: invitationInfo,
      };
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") throw AppError.conflict("Email already registered");
      throw error;
    }
  },

  async inviteAdmin(actorInput: string, input: InviteAdminInput): Promise<CreateAdminUserResponse> {
    const email = normalizeEmail(input.email);
    const fullName = input.fullName.trim();
    const institution = input.institution?.trim() || null;
    const rawToken = createOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ACCOUNT_INVITATION_TTL_MS);

    let actorName = "";
    try {
      const { user, invitationId } = await withUserManagementLock(async (tx) => {
        const actor = await loadTarget(actorInput, tx);
        assertCanInviteAdmin(actor);
        actorName = actor.fullName;

        const [existingUser, existingEmail] = await Promise.all([
          tx.user.findUnique({ where: { email }, select: { id: true } }),
          tx.userEmail.findUnique({ where: { normalizedEmail: email }, select: { id: true } }),
        ]);
        if (existingUser || existingEmail) {
          throw AppError.conflict("Email already registered. Use the existing account's Role Management workflow to grant admin privileges.");
        }

        // Security by design: invited admins start as standard USER with no active credentials
        // until they verify mailbox ownership, set their password, and an admin confirms promotion.
        const created = await tx.user.create({
          data: {
            email,
            fullName,
            passwordHash: null,
            role: legacyRole("USER"),
            systemRole: "USER",
            accountStatus: "ACTIVE",
            isActive: true,
            institution,
            credits: env.INITIAL_USER_CREDITS,
            admissionBasis: "ADMIN",
          },
        });
        await tx.userEmail.create({
          data: { userId: created.id, normalizedEmail: email, isPrimary: true, purpose: "ACCOUNT" },
        });
        await tx.academicProfile.create({
          data: { userId: created.id, emailStatus: "PENDING", identityStatus: "PENDING" },
        });
        await tx.userCapability.create({
          data: { userId: created.id, capability: "BASIC_RESEARCH", status: "ACTIVE", source: "ADMIN_CREATED" },
        });

        const invitation = await tx.accountInvitation.create({
          data: {
            userId: created.id,
            email,
            intendedRole: "ADMIN",
            status: "PENDING",
            deliveryStatus: env.EMAIL_DELIVERY_MODE === "disabled" ? "DISABLED" : "NOT_SENT",
            tokenHash: hashOpaqueToken(rawToken),
            reason: input.reason,
            invitedById: actor.id,
            expiresAt,
          },
        });

        await auditService.logRequired(tx, "ADMIN_INVITATION_CREATED", {
          userId: actor.id,
          targetTableName: "users",
          targetRecordId: created.id,
          details: { intendedRole: "ADMIN", invitationId: invitation.id, reason: input.reason },
        });

        return { user: created, invitationId: invitation.id };
      });

      const invitationInfo = await deliverAccountInvitationEmail({
        invitationId,
        email,
        fullName,
        rawToken,
        intendedRole: "ADMIN",
        inviterName: actorName,
        locale: input.locale,
      });

      return {
        user: await singleUserItem(user),
        invitation: invitationInfo,
      };
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw AppError.conflict("Email already registered. Use the existing account's Role Management workflow to grant admin privileges.");
      }
      throw error;
    }
  },

  async resendInvitation(
    actorInput: string,
    targetInput: string,
    input: AdminResendInvitationInput,
  ): Promise<AdminAccountInvitationInfo> {
    const rawToken = createOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ACCOUNT_INVITATION_TTL_MS);

    const prepared = await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "MANAGE_INVITATION");
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${target.id}::uuid FOR UPDATE`;

      const liveTarget = await tx.user.findUniqueOrThrow({ where: { id: target.id } });
      if (!liveTarget.isActive || liveTarget.accountStatus !== "ACTIVE") {
        throw AppError.badRequest("Cannot resend an activation invitation for a suspended or disabled account.");
      }
      if (liveTarget.passwordHash || liveTarget.googleId) {
        throw AppError.badRequest("This account is already activated. Use Password Recovery instead.");
      }

      const latest = await tx.accountInvitation.findFirst({
        where: { userId: liveTarget.id },
        orderBy: { createdAt: "desc" },
      });
      const intendedRole: SystemRole = latest?.intendedRole === "ADMIN" ? "ADMIN" : "USER";
      const inheritedReason = latest?.reason ?? null;

      await tx.accountInvitation.updateMany({
        where: { userId: liveTarget.id, status: "PENDING" },
        data: { status: "REVOKED", revokedAt: now, revokedById: actor.id, revokeReason: "SUPERSEDED_BY_RESEND" },
      });

      const invitation = await tx.accountInvitation.create({
        data: {
          userId: liveTarget.id,
          email: normalizeEmail(liveTarget.email),
          intendedRole,
          status: "PENDING",
          deliveryStatus: env.EMAIL_DELIVERY_MODE === "disabled" ? "DISABLED" : "NOT_SENT",
          tokenHash: hashOpaqueToken(rawToken),
          reason: inheritedReason,
          invitedById: actor.id,
          expiresAt,
        },
      });

      await auditService.logRequired(tx, "admin.invitation.resent", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: liveTarget.id,
        details: { invitationId: invitation.id, intendedRole },
      });

      return {
        invitationId: invitation.id,
        email: normalizeEmail(liveTarget.email),
        fullName: liveTarget.fullName,
        intendedRole,
        inviterName: actor.fullName,
      };
    });

    return deliverAccountInvitationEmail({
      ...prepared,
      rawToken,
      locale: input.locale,
    });
  },

  async revokeInvitation(actorInput: string, targetInput: string, reason: string): Promise<{ revoked: true }> {
    const now = new Date();
    await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "MANAGE_INVITATION");
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${target.id}::uuid FOR UPDATE`;

      const openInvitation = await tx.accountInvitation.findFirst({
        where: {
          userId: target.id,
          status: { in: ["PENDING", "AWAITING_ADMIN_CONFIRMATION"] },
          revokedAt: null,
        },
        orderBy: { createdAt: "desc" },
      });
      if (!openInvitation) {
        throw AppError.badRequest("No active invitation found for this user.");
      }

      await tx.accountInvitation.update({
        where: { id: openInvitation.id },
        data: {
          status: "REVOKED",
          revokedAt: now,
          revokedById: actor.id,
          revokeReason: reason,
        },
      });

      await auditService.logRequired(
        tx,
        openInvitation.intendedRole === "ADMIN" ? "ADMIN_INVITATION_REVOKED" : "admin.invitation.revoked",
        {
          userId: actor.id,
          targetTableName: "users",
          targetRecordId: target.id,
          details: { invitationId: openInvitation.id, intendedRole: openInvitation.intendedRole, reason },
        },
      );
    });

    return { revoked: true };
  },

  async confirmAdminInvitation(
    actorInput: string,
    targetInput: string,
    input: ConfirmAdminInvitationInput,
  ): Promise<AdminUserItem> {
    const now = new Date();
    const updated = await withUserManagementLock(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "UPDATE_ROLE");
      await verifyActorReauth(actor, input);

      const invitation = await tx.accountInvitation.findFirst({
        where: {
          userId: target.id,
          intendedRole: "ADMIN",
          status: "AWAITING_ADMIN_CONFIRMATION",
          revokedAt: null,
        },
        orderBy: { createdAt: "desc" },
      });
      if (!invitation) {
        throw AppError.badRequest("No activated administrator invitation is awaiting confirmation for this user.");
      }
      if (!target.isActive || target.accountStatus !== "ACTIVE") {
        throw AppError.badRequest("Cannot grant admin privileges to a suspended or disabled account.");
      }
      if (!target.emailVerifiedAt) {
        throw AppError.badRequest("Target user must verify their primary email before receiving admin privileges.");
      }
      if (!target.passwordHash && !target.googleId) {
        throw AppError.badRequest("Target user must configure a sign-in method before receiving admin privileges.");
      }

      const previousRole = target.systemRole;
      const user = await tx.user.update({
        where: { id: target.id },
        data: { systemRole: "ADMIN", role: legacyRole("ADMIN") },
      });
      await tx.accountInvitation.update({
        where: { id: invitation.id },
        data: {
          status: "COMPLETED",
          confirmedAt: now,
          confirmedById: actor.id,
        },
      });
      await tx.refreshToken.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now, revocationReason: "SYSTEM_ROLE_CHANGED" },
      });
      await auditService.logRequired(tx, "ADMIN_ROLE_GRANTED", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: target.id,
        details: {
          previous: previousRole,
          next: "ADMIN",
          reason: input.reason,
          invitationId: invitation.id,
          via: "ADMIN_INVITATION_CONFIRMATION",
        },
      });
      return user;
    });

    await capabilityService.evaluate(updated.id).catch(() => undefined);
    return singleUserItem(updated);
  },

  async updateUser(actorInput: string, targetInput: string, input: UpdateUserInput): Promise<AdminUserItem> {
    const updated = await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "UPDATE_PROFILE");

      const nextFullName = input.fullName !== undefined ? input.fullName.trim() : undefined;
      const nextInstitution = input.institution !== undefined ? (input.institution?.trim() || null) : undefined;
      const changedFields: string[] = [];
      const previous: Record<string, unknown> = {};
      const next: Record<string, unknown> = {};

      if (nextFullName !== undefined && nextFullName !== target.fullName) {
        changedFields.push("fullName");
        previous.fullName = target.fullName;
        next.fullName = nextFullName;
      }
      if (nextInstitution !== undefined && nextInstitution !== target.institution) {
        changedFields.push("institution");
        previous.institution = target.institution;
        next.institution = nextInstitution;
      }
      if (changedFields.length === 0) {
        return target;
      }

      const user = await tx.user.update({
        where: { id: target.id },
        data: {
          ...(nextFullName !== undefined ? { fullName: nextFullName } : {}),
          ...(nextInstitution !== undefined ? { institution: nextInstitution } : {}),
        },
      });

      await auditService.logRequired(tx, "admin.user.updated", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: target.id,
        details: { fields: changedFields, previous, next },
      });
      return user;
    });

    return singleUserItem(updated);
  },

  async requestEmailChange(
    actorInput: string,
    targetInput: string,
    input: AdminRequestEmailChangeInput,
  ): Promise<AdminRequestEmailChangeResponse> {
    const nextEmail = normalizeEmail(input.newEmail);
    const rawToken = createOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TOKEN_TTL_MS);

    const prepared = await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "REQUEST_EMAIL_CHANGE");
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${target.id}::uuid FOR UPDATE`;

      const liveTarget = await tx.user.findUniqueOrThrow({ where: { id: target.id } });
      if (!liveTarget.isActive || liveTarget.accountStatus !== "ACTIVE") {
        throw AppError.badRequest("Cannot request an email change for a suspended or disabled account.");
      }
      if (normalizeEmail(liveTarget.email) === nextEmail) {
        throw AppError.badRequest("New email address matches the current primary email.");
      }

      const [existingUser, existingEmail, pendingOther] = await Promise.all([
        tx.user.findUnique({ where: { email: nextEmail }, select: { id: true } }),
        tx.userEmail.findUnique({ where: { normalizedEmail: nextEmail }, select: { id: true, userId: true } }),
        tx.emailVerificationToken.findFirst({
          where: {
            email: nextEmail,
            purpose: "ADMIN_EMAIL_CHANGE",
            consumedAt: null,
            invalidatedAt: null,
            expiresAt: { gt: now },
            userId: { not: liveTarget.id },
          },
          select: { id: true },
        }),
      ]);
      if ((existingUser && existingUser.id !== liveTarget.id) || (existingEmail && existingEmail.userId !== liveTarget.id) || pendingOther) {
        throw AppError.conflict("Email address is already linked to another account.");
      }

      const initialDelivery = env.EMAIL_DELIVERY_MODE === "disabled" ? "DISABLED" : "PENDING";
      const tokenRow = await replaceActiveAdminEmailChangeToken(tx, {
        userId: liveTarget.id,
        email: nextEmail,
        tokenHash: hashOpaqueToken(rawToken),
        deliveryState: initialDelivery,
        issuedAt: now,
        expiresAt,
      });

      await auditService.logRequired(tx, "admin.user.email_change_requested", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: liveTarget.id,
        details: { previousEmail: liveTarget.email, pendingEmail: nextEmail, reason: input.reason },
      });

      return { tokenId: tokenRow.id, fullName: liveTarget.fullName, userId: liveTarget.id };
    });

    let delivery: EmailVerificationDeliveryStatus;
    try {
      const sent = await authMailService.sendAdminEmailChange(nextEmail, prepared.fullName, rawToken, {
        locale: input.locale,
        ttlHours: EMAIL_VERIFICATION_TOKEN_TTL_HOURS,
      });
      delivery = sent ? "SENT" : "DISABLED";
    } catch {
      delivery = "FAILED";
      logger.warn(
        { event: "admin.email_change.delivery_failed", userId: prepared.userId },
        "Admin email change verification delivery failed",
      );
    }

    await getPrisma().emailVerificationToken.update({
      where: { id: prepared.tokenId },
      data: { deliveryState: delivery },
    }).catch(() => undefined);

    return {
      pendingEmail: nextEmail,
      delivery,
      expiresAt: expiresAt.toISOString(),
    };
  },

  async sendPasswordReset(
    actorInput: string,
    targetInput: string,
    input: AdminRecoveryInput,
  ): Promise<AdminRecoveryDeliveryResponse> {
    const rawToken = createOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

    const prepared = await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "ACCOUNT_RECOVERY");
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${target.id}::uuid FOR UPDATE`;

      const liveTarget = await tx.user.findUniqueOrThrow({ where: { id: target.id } });
      if (!liveTarget.isActive || liveTarget.accountStatus !== "ACTIVE") {
        throw AppError.badRequest("Cannot send password recovery for a suspended or disabled account.");
      }
      if (!liveTarget.passwordHash && !liveTarget.googleId && !liveTarget.emailVerifiedAt) {
        throw AppError.badRequest("This account has not completed initial activation yet. Resend the account invitation instead.");
      }

      await replaceActivePasswordResetToken(tx, {
        userId: liveTarget.id,
        tokenHash: hashOpaqueToken(rawToken),
        issuedAt: now,
        expiresAt,
      });

      await auditService.logRequired(tx, "admin.user.password_reset_sent", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: liveTarget.id,
        details: { reason: input.reason },
      });

      return { email: normalizeEmail(liveTarget.email), fullName: liveTarget.fullName, userId: liveTarget.id };
    });

    let delivery: EmailVerificationDeliveryStatus;
    try {
      const sent = await authMailService.sendPasswordReset(prepared.email, prepared.fullName, rawToken, {
        locale: input.locale,
        ttlMinutes: PASSWORD_RESET_TOKEN_TTL_MINUTES,
      });
      delivery = sent ? "SENT" : "DISABLED";
    } catch {
      delivery = "FAILED";
      logger.warn(
        { event: "admin.password_reset.delivery_failed", userId: prepared.userId },
        "Admin-triggered password reset email failed",
      );
    }

    return { delivery, expiresInMinutes: PASSWORD_RESET_TOKEN_TTL_MINUTES };
  },

  async sendEmailVerification(
    actorInput: string,
    targetInput: string,
    input: AdminRecoveryInput,
  ): Promise<AdminRecoveryDeliveryResponse> {
    const rawToken = createOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TOKEN_TTL_MS);

    const prepared = await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "ACCOUNT_RECOVERY");
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${target.id}::uuid FOR UPDATE`;

      const liveTarget = await tx.user.findUniqueOrThrow({ where: { id: target.id } });
      if (!liveTarget.isActive || liveTarget.accountStatus !== "ACTIVE") {
        throw AppError.badRequest("Cannot send email verification for a suspended or disabled account.");
      }
      if (liveTarget.emailVerifiedAt) {
        throw AppError.badRequest("Primary email address is already verified.");
      }
      if (!liveTarget.passwordHash && !liveTarget.googleId) {
        throw AppError.badRequest("This account has not completed initial activation yet. Resend the account invitation instead.");
      }

      const email = normalizeEmail(liveTarget.email);
      let userEmail = await tx.userEmail.findUnique({ where: { normalizedEmail: email } });
      if (!userEmail) {
        userEmail = await tx.userEmail.create({
          data: { userId: liveTarget.id, normalizedEmail: email, isPrimary: true, purpose: "ACCOUNT" },
        });
      }
      if (userEmail.userId !== liveTarget.id) {
        throw AppError.conflict("Email is already linked to another account");
      }

      const initialDelivery = env.EMAIL_DELIVERY_MODE === "disabled" ? "DISABLED" : "PENDING";
      const tokenRow = await replaceActiveEmailVerificationToken(tx, {
        userId: liveTarget.id,
        userEmailId: userEmail.id,
        email,
        purpose: "PRIMARY_EMAIL_VERIFICATION",
        tokenHash: hashOpaqueToken(rawToken),
        deliveryState: initialDelivery,
        issuedAt: now,
        expiresAt,
      });

      await auditService.logRequired(tx, "admin.user.email_verification_sent", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: liveTarget.id,
        details: { reason: input.reason },
      });

      return { tokenId: tokenRow.id, email, fullName: liveTarget.fullName, userId: liveTarget.id };
    });

    let delivery: EmailVerificationDeliveryStatus;
    try {
      const sent = await authMailService.sendEmailVerification(prepared.email, rawToken, {
        name: prepared.fullName,
        locale: input.locale,
      });
      delivery = sent ? "SENT" : "DISABLED";
    } catch {
      delivery = "FAILED";
      logger.warn(
        { event: "admin.email_verification.delivery_failed", userId: prepared.userId },
        "Admin-triggered verification email failed",
      );
    }

    await getPrisma().emailVerificationToken.update({
      where: { id: prepared.tokenId },
      data: { deliveryState: delivery },
    }).catch(() => undefined);

    return { delivery, expiresInHours: EMAIL_VERIFICATION_TOKEN_TTL_HOURS };
  },

  async updateRole(
    actorInput: string,
    targetInput: string,
    systemRole: SystemRole,
    input: Pick<UpdateRoleInput, "reason" | "confirmPassword" | "confirmEmail">,
  ): Promise<AdminUserItem> {
    const now = new Date();
    const updated = await withUserManagementLock(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "UPDATE_ROLE");
      await verifyActorReauth(actor, input);

      const previousRole = target.systemRole;
      if (previousRole === systemRole) throw AppError.badRequest("System role is unchanged");

      if (systemRole === "ADMIN") {
        if (!target.isActive || target.accountStatus !== "ACTIVE") {
          throw AppError.badRequest("Cannot grant admin privileges to a suspended or disabled account.");
        }
        if (!target.emailVerifiedAt) {
          throw AppError.badRequest("Target user must verify their primary email before receiving admin privileges.");
        }
        if (!target.passwordHash && !target.googleId) {
          throw AppError.badRequest("Target user must activate their account before receiving admin privileges.");
        }
      }

      if (previousRole === "ADMIN" && systemRole !== "ADMIN" && target.accountStatus === "ACTIVE") {
        const activeAdmins = await tx.user.count({ where: { systemRole: "ADMIN", accountStatus: "ACTIVE", isActive: true } });
        if (activeAdmins <= 1) throw AppError.badRequest("Cannot demote the last active admin");
      }

      const user = await tx.user.update({
        where: { id: target.id },
        data: { systemRole, role: legacyRole(systemRole) },
      });

      if (systemRole === "ADMIN") {
        await tx.accountInvitation.updateMany({
          where: { userId: target.id, intendedRole: "ADMIN", status: "AWAITING_ADMIN_CONFIRMATION" },
          data: { status: "COMPLETED", confirmedAt: now, confirmedById: actor.id },
        });
      }

      await tx.refreshToken.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now, revocationReason: "SYSTEM_ROLE_CHANGED" },
      });

      await auditService.logRequired(tx, systemRole === "ADMIN" ? "ADMIN_ROLE_GRANTED" : "ADMIN_ROLE_REVOKED", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: target.id,
        details: { previous: previousRole, next: systemRole, reason: input.reason },
      });

      return user;
    });
    await capabilityService.evaluate(updated.id).catch(() => undefined);
    return singleUserItem(updated);
  },

  async updateStatus(actorInput: string, targetInput: string, accountStatus: AccountStatus, reason: string): Promise<AdminUserItem> {
    const now = new Date();
    const updated = await withUserManagementLock(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "UPDATE_STATUS");
      const previousStatus = target.accountStatus;
      if (previousStatus === accountStatus) {
        throw AppError.badRequest("Account status is unchanged");
      }
      if (target.systemRole === "ADMIN" && target.accountStatus === "ACTIVE" && accountStatus !== "ACTIVE") {
        const activeAdmins = await tx.user.count({ where: { systemRole: "ADMIN", accountStatus: "ACTIVE", isActive: true } });
        if (activeAdmins <= 1) throw AppError.badRequest("Cannot disable the last active admin");
      }
      const user = await tx.user.update({
        where: { id: target.id },
        data: {
          accountStatus,
          isActive: accountStatus === "ACTIVE",
          accountStatusReason: reason,
          accountStatusChangedAt: now,
          accountStatusChangedById: actor.id,
        },
      });
      if (accountStatus !== "ACTIVE") {
        await tx.refreshToken.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: now, revocationReason: accountStatus },
        });
      }
      const actionName = accountStatus === "ACTIVE"
        ? "admin.user.restored"
        : accountStatus === "SUSPENDED"
          ? "admin.user.suspended"
          : "admin.user.disabled";
      await auditService.logRequired(tx, actionName, {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: target.id,
        details: { previous: previousStatus, next: accountStatus, reason },
      });
      return user;
    });
    await capabilityService.evaluate(updated.id).catch(() => undefined);
    return singleUserItem(updated);
  },

  async revokeSession(
    actorInput: string,
    targetInput: string,
    sessionId: string,
    reason: string,
  ): Promise<AdminRevokeSingleSessionResponse> {
    if (!UUID_PATTERN.test(sessionId)) {
      throw AppError.badRequest("Invalid session ID");
    }
    const now = new Date();
    const revokedTokens = await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "REVOKE_SESSIONS");
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${target.id}::uuid FOR UPDATE`;

      const ownedSession = await tx.refreshToken.findFirst({
        where: { userId: target.id, familyId: sessionId },
        select: { id: true },
      });
      if (!ownedSession) {
        throw AppError.notFound("Session not found for this user");
      }

      const result = await tx.refreshToken.updateMany({
        where: { userId: target.id, familyId: sessionId, revokedAt: null },
        data: { revokedAt: now, revocationReason: "ADMIN_SESSION_REVOKED" },
      });

      await auditService.logRequired(tx, "admin.session.revoked", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: target.id,
        details: { sessionId, revokedTokens: result.count, reason },
      });

      return result.count;
    });

    return { sessionId, revokedTokens };
  },

  async revokeSessions(actorInput: string, targetInput: string, reason: string): Promise<AdminRevokeSessionsResponse> {
    const now = new Date();
    const result = await getPrisma().$transaction(async (tx) => {
      const [actor, target] = await Promise.all([loadTarget(actorInput, tx), loadTarget(targetInput, tx)]);
      assertCanManageUser(actor, target, "REVOKE_SESSIONS");
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${target.id}::uuid FOR UPDATE`;

      const activeFamilies = await tx.refreshToken.findMany({
        where: { userId: target.id, revokedAt: null, expiresAt: { gt: now } },
        distinct: ["familyId"],
        select: { familyId: true },
      });
      const updated = await tx.refreshToken.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now, revocationReason: "ADMIN_REVOKED" },
      });

      const revokedSessions = activeFamilies.length;
      const revokedTokens = updated.count;
      await auditService.logRequired(tx, "admin.sessions.revoked", {
        userId: actor.id,
        targetTableName: "users",
        targetRecordId: target.id,
        details: { revokedSessions, revokedTokens, reason },
      });

      return { revoked: revokedSessions, revokedSessions, revokedTokens };
    });

    return result;
  },

  async stats(): Promise<AdminStats> {
    const prisma = getPrisma();
    const checkedAt = new Date();
    const unavailableSections: string[] = [];

    const [
      userSummary,
      papers,
      reports,
      gaps,
      projectGroups,
      mentorshipCounts,
      pendingVerifications,
      pendingPaperRequests,
      openModerationReports,
      pendingAppeals,
      aiRunGroups,
      reportGroups,
      gapAnalysisGroups,
      validatedResearchGaps,
      communities,
      syncTotals,
      failedSyncRuns,
      latestSync,
      recentAuditRows,
      readiness,
      pipeline,
      activeAiConn,
      activeEmbConn,
    ] = await Promise.all([
      this.summary(),
      getCorpusCounts().then((counts) => counts.total),
      prisma.report.count(),
      prisma.researchGap.count(),
      safeSection("projects", unavailableSections, () =>
        prisma.project.groupBy({ by: ["status"], where: { deletedAt: null }, _count: { _all: true } }),
      ),
      safeSection("mentorships", unavailableSections, async () => {
        const [activeRelationships, pendingRequests] = await Promise.all([
          prisma.mentorRelationship.count({ where: { status: "ACTIVE" } }),
          prisma.mentorshipRequest.count({ where: { status: "PENDING" } }),
        ]);
        return { activeRelationships, pendingRequests };
      }),
      safeSection("pendingVerifications", unavailableSections, () =>
        prisma.verificationEvidence.count({ where: { ...lecturerVerificationRequestWhere, status: "PENDING" } }),
      ),
      safeSection("pendingPaperRequests", unavailableSections, () =>
        prisma.paper.count({ where: { paperStatus: "pending" } }),
      ),
      safeSection("openModerationReports", unavailableSections, () =>
        prisma.contentReport.count({ where: { status: { in: ["open", "claimed", "under_review", "escalated"] } } }),
      ),
      safeSection("pendingAppeals", unavailableSections, () =>
        prisma.moderationAppeal.count({ where: { status: "SUBMITTED" } }),
      ),
      safeSection("aiRuns", unavailableSections, () =>
        prisma.aiRun.groupBy({ by: ["status"], _count: { _all: true } }),
      ),
      safeSection("reportStatuses", unavailableSections, () =>
        prisma.report.groupBy({ by: ["status"], _count: { _all: true } }),
      ),
      safeSection("gapAnalyses", unavailableSections, () =>
        prisma.gapAnalysis.groupBy({ by: ["status"], _count: { _all: true } }),
      ),
      safeSection("validatedResearchGaps", unavailableSections, () =>
        prisma.researchGap.count({ where: { validationStatus: "VALIDATED" } }),
      ),
      safeSection("communities", unavailableSections, () =>
        prisma.community.count({ where: { status: "ACTIVE" } }),
      ),
      prisma.apiSyncRun.aggregate({
        _count: { _all: true },
        _sum: { totalFetched: true, totalInserted: true, totalUpdated: true, totalDuplicates: true },
      }),
      safeSection("failedSyncRuns", unavailableSections, () =>
        prisma.apiSyncRun.count({ where: { runStatus: "failed" } }),
      ),
      prisma.apiSyncRun.findFirst({ orderBy: { startedAt: "desc" } }),
      safeSection("recentActivity", unavailableSections, () =>
        prisma.auditLog.findMany({ take: 8, orderBy: { createdAt: "desc" } }),
      ),
      safeSection("readiness", unavailableSections, () => getReadiness()),
      safeSection("pipeline", unavailableSections, () => pipelineService.getStatus()),
      safeSection("aiConnection", unavailableSections, () =>
        prisma.platformAiConnection.findFirst({
          where: { isActive: true },
          select: { name: true, fastModel: true, deepModel: true },
        }),
      ),
      safeSection("embeddingConnection", unavailableSections, () =>
        prisma.platformEmbeddingConnection.findFirst({
          where: { isActive: true },
          select: { name: true, model: true },
        }),
      ),
    ]);

    const auditRows = recentAuditRows ?? [];
    const userIds = [...new Set(auditRows.map((r) => r.userId).filter((id): id is string => Boolean(id)))];
    const usersMap = new Map<string, { id: string; fullName: string; email: string }>();
    if (userIds.length) {
      const users = await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, fullName: true, email: true },
      });
      for (const u of users) usersMap.set(u.id, u);
    }

    const recentActivity: AdminAuditLogItem[] = auditRows.map((r) => ({
      id: publicDatabaseId(r),
      actionName: r.actionName,
      targetTableName: r.targetTableName,
      targetRecordId: r.targetRecordId,
      details: redactAuditDetails(r.details),
      createdAt: r.createdAt.toISOString(),
      user: r.userId ? usersMap.get(r.userId) ?? null : null,
    }));

    let projectsSummary: AdminStats["projects"] = null;
    if (projectGroups) {
      const counts = { total: 0, active: 0, planning: 0, onHold: 0, completed: 0, archived: 0 };
      for (const row of projectGroups) {
        counts.total += row._count._all;
        if (row.status === "ACTIVE") counts.active += row._count._all;
        else if (row.status === "PLANNING") counts.planning += row._count._all;
        else if (row.status === "ON_HOLD") counts.onHold += row._count._all;
        else if (row.status === "COMPLETED") counts.completed += row._count._all;
        else if (row.status === "ARCHIVED") counts.archived += row._count._all;
      }
      projectsSummary = counts;
    }

    let aiOperations: AdminStats["aiOperations"] = null;
    let totalAiRuns: number | null = null;
    let failedAiRunsCount: number | null = null;
    if (aiRunGroups && reportGroups && gapAnalysisGroups) {
      const sumBy = (rows: Array<{ status: string; _count: { _all: number } }>, status?: string) =>
        rows.reduce((acc, r) => acc + (!status || r.status === status ? r._count._all : 0), 0);
      totalAiRuns = sumBy(aiRunGroups);
      failedAiRunsCount = sumBy(aiRunGroups, "failed");
      aiOperations = {
        totalAiRuns,
        runningAiRuns: sumBy(aiRunGroups, "running"),
        failedAiRuns: failedAiRunsCount,
        totalReports: sumBy(reportGroups),
        readyReports: sumBy(reportGroups, "ready") + sumBy(reportGroups, "completed"),
        failedReports: sumBy(reportGroups, "failed"),
        totalGapAnalyses: sumBy(gapAnalysisGroups),
        failedGapAnalyses: sumBy(gapAnalysisGroups, "failed"),
        totalResearchGaps: gaps,
        validatedResearchGaps: validatedResearchGaps ?? 0,
      };
    }

    const systemHealth = deriveSystemHealth({
      checkedAt,
      readiness,
      pipeline,
      aiConnection: {
        activeName: activeAiConn?.name ?? null,
        fastModel: activeAiConn?.fastModel ?? null,
        deepModel: activeAiConn?.deepModel ?? null,
        envFastModel: env.GEMINI_MODEL_FAST,
        envDeepModel: env.GEMINI_MODEL_DEEP,
        hasEnvKey: Boolean(env.GEMINI_API_KEY),
      },
      embeddingConnection: {
        activeName: activeEmbConn?.name ?? null,
        model: activeEmbConn?.model ?? null,
        envModel: env.GEMINI_EMBEDDING_MODEL,
        envDimensions: env.GEMINI_EMBEDDING_DIMENSIONS,
        hasEnvKey: Boolean(env.GEMINI_API_KEY),
      },
    });

    const staleAiJobs = pipeline
      ? pipeline.stale.reportsQueuedTooLong
        + pipeline.stale.reportsGeneratingTooLong
        + pipeline.stale.gapsQueuedTooLong
        + pipeline.stale.gapsAnalyzingTooLong
      : null;

    const unhealthyWorkers = pipeline ? pipeline.workers.stale + pipeline.workers.missing : null;
    // failedAiRuns only counts persisted AI runs; queue jobs that ran out of retries were invisible here.
    const failedQueueJobs = pipeline ? pipeline.queues.reduce((sum, queue) => sum + queue.failed, 0) : null;

    return {
      generatedAt: checkedAt.toISOString(),
      unavailableSections,
      users: {
        total: userSummary.total,
        byRole: userSummary.byRole,
        byStatus: {
          ACTIVE: userSummary.active,
          SUSPENDED: userSummary.suspended,
          DISABLED: userSummary.disabled,
        },
        byAcademicRole: userSummary.byAcademicRole,
        unverifiedEmail: userSummary.unverifiedEmail,
      },
      projects: projectsSummary,
      mentorships: mentorshipCounts,
      papers,
      reports,
      gaps,
      activeProjects: projectsSummary ? projectsSummary.active : null,
      pendingVerifications,
      aiJobs: totalAiRuns,
      communities,
      attention: {
        pendingVerifications,
        pendingPaperRequests,
        openModerationReports,
        pendingAppeals,
        failedAiRuns: failedAiRunsCount,
        staleAiJobs,
        failedSyncRuns,
        unhealthyWorkers,
        failedQueueJobs,
      },
      corpus: pipeline
        ? {
          totalPapers: pipeline.corpus.totalPapers,
          activePapers: pipeline.corpus.activePapers,
          analyzablePapers: pipeline.corpus.analyzablePapers,
          embeddedPapers: pipeline.corpus.embeddedPapers,
          aiAnalyzedPapers: pipeline.corpus.aiAnalyzedPapers,
          embeddingCoveragePct: pipeline.corpus.embeddingCoveragePct,
          aiAnalysisCoveragePct: pipeline.corpus.aiAnalysisCoveragePct,
        }
        : null,
      aiOperations,
      systemHealth,
      recentActivity,
      sync: {
        totalRuns: syncTotals._count._all,
        failedRuns: failedSyncRuns ?? 0,
        totalFetched: syncTotals._sum.totalFetched ?? 0,
        totalInserted: syncTotals._sum.totalInserted ?? 0,
        totalUpdated: syncTotals._sum.totalUpdated ?? 0,
        totalDuplicates: syncTotals._sum.totalDuplicates ?? 0,
        latestRun: latestSync ? {
          id: publicDatabaseId(latestSync),
          status: latestSync.runStatus as "failed" | "running" | "succeeded" | "cancelled",
          searchText: latestSync.searchText ?? undefined,
          startedAt: latestSync.startedAt.toISOString(),
          finishedAt: latestSync.finishedAt?.toISOString(),
          totalFetched: latestSync.totalFetched,
          totalInserted: latestSync.totalInserted,
          totalUpdated: latestSync.totalUpdated,
          totalDuplicates: latestSync.totalDuplicates,
          errorMessage: sanitizeOperationalError(latestSync.errorMessage) ?? undefined,
        } : null,
      },
    };
  },

  async listAuditLogs(query: ListAuditLogsQueryInput): Promise<AdminAuditLogsResponse> {
    const prisma = getPrisma();
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize || 20));
    const skip = (page - 1) * pageSize;

    const andClauses: Record<string, unknown>[] = [];
    if (query.actionName) {
      andClauses.push({ actionName: { contains: query.actionName, mode: "insensitive" } });
    }
    if (query.targetTableName) {
      andClauses.push({ targetTableName: query.targetTableName });
    }
    if (query.actorId) {
      const parsedActor = parseDatabaseId(query.actorId);
      if (parsedActor?.kind === "uuid") {
        andClauses.push({ userId: parsedActor.value });
      } else {
        return { data: [], meta: { total: 0, page, pageSize, totalPages: 1 } };
      }
    }
    if (query.from || query.to) {
      andClauses.push({
        createdAt: {
          ...(query.from ? { gte: new Date(query.from) } : {}),
          ...(query.to ? { lte: new Date(query.to) } : {}),
        },
      });
    }
    if (query.search) {
      const matchedActors = await prisma.user.findMany({
        where: {
          OR: [
            { fullName: { contains: query.search, mode: "insensitive" } },
            { email: { contains: query.search, mode: "insensitive" } },
          ],
        },
        select: { id: true },
        take: 200,
      });
      const actorIds = matchedActors.map((u) => u.id);
      const searchOr: Record<string, unknown>[] = [
        { actionName: { contains: query.search, mode: "insensitive" } },
        { targetTableName: { contains: query.search, mode: "insensitive" } },
        { targetRecordId: { contains: query.search, mode: "insensitive" } },
      ];
      if (actorIds.length > 0) searchOr.push({ userId: { in: actorIds } });
      andClauses.push({ OR: searchOr });
    }

    const where = andClauses.length ? { AND: andClauses } : {};

    const [total, rows, tableGroups] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
      }),
      prisma.auditLog.findMany({
        distinct: ["targetTableName"],
        where: { targetTableName: { not: null } },
        select: { targetTableName: true },
        orderBy: { targetTableName: "asc" },
        take: 60,
      }),
    ]);

    const userIds = [...new Set(rows.map((r) => r.userId).filter((id): id is string => Boolean(id)))];
    const usersMap = new Map<string, { id: string; fullName: string; email: string }>();
    if (userIds.length) {
      const users = await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, fullName: true, email: true },
      });
      for (const u of users) usersMap.set(u.id, u);
    }

    const data: AdminAuditLogItem[] = rows.map((r) => ({
      id: publicDatabaseId(r),
      actionName: r.actionName,
      targetTableName: r.targetTableName,
      targetRecordId: r.targetRecordId,
      details: redactAuditDetails(r.details),
      createdAt: r.createdAt.toISOString(),
      user: r.userId ? usersMap.get(r.userId) ?? null : null,
    }));

    return {
      data,
      meta: {
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        facets: {
          targetTables: tableGroups
            .map((t) => t.targetTableName)
            .filter((name): name is string => Boolean(name)),
        },
      },
    };
  },

  async listWorkersStatus(): Promise<AdminWorkersFleetResponse> {
    const pipeline = await pipelineService.getStatus();
    return {
      generatedAt: pipeline.generatedAt,
      redis: pipeline.redis,
      summary: {
        expected: pipeline.workers.expected,
        alive: pipeline.workers.alive,
        stale: pipeline.workers.stale,
        missing: pipeline.workers.missing,
      },
      workers: pipeline.workers.heartbeats.map((hb) => ({
        workerName: hb.workerName,
        queueName: hb.queueName,
        status: hb.status,
        ageSeconds: hb.ageSeconds,
        lastSeenAt: hb.lastSeenAt,
        startedAt: hb.startedAt,
        hostname: hb.hostname ?? null,
        pid: hb.pid ?? null,
      })),
      queues: pipeline.queues,
      recentFailedJobs: pipeline.recentFailedJobs,
    };
  },

  async listAiOperations(query: ListAiOperationsQueryInput): Promise<AdminAiOperationsResponse> {
    const prisma = getPrisma();
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize || 20));
    const statusFilter = query.status?.trim() || undefined;
    const search = query.search?.trim() || undefined;

    const [aiRunGroups, reportGroups, gapAnalysisGroups, gapValidationGroups, pipeline] = await Promise.all([
      prisma.aiRun.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.report.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.gapAnalysis.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.researchGap.groupBy({ by: ["validationStatus"], _count: { _all: true } }),
      pipelineService.getStatus().catch(() => null),
    ]);

    const countOf = (rows: Array<{ status: string; _count: { _all: number } }>, value?: string) =>
      rows.reduce((acc, r) => acc + (!value || r.status === value ? r._count._all : 0), 0);

    const summary: AdminAiOperationsResponse["summary"] = {
      aiRuns: {
        total: countOf(aiRunGroups),
        queued: countOf(aiRunGroups, "queued"),
        running: countOf(aiRunGroups, "running"),
        completed: countOf(aiRunGroups, "completed"),
        failed: countOf(aiRunGroups, "failed"),
        cancelled: countOf(aiRunGroups, "cancelled"),
      },
      reports: {
        total: countOf(reportGroups),
        queued: countOf(reportGroups, "queued"),
        generating: countOf(reportGroups, "generating"),
        ready: countOf(reportGroups, "ready") + countOf(reportGroups, "completed"),
        failed: countOf(reportGroups, "failed"),
      },
      gapAnalyses: {
        total: countOf(gapAnalysisGroups),
        queued: countOf(gapAnalysisGroups, "queued"),
        analyzing: countOf(gapAnalysisGroups, "analyzing"),
        completed: countOf(gapAnalysisGroups, "completed") + countOf(gapAnalysisGroups, "ready"),
        failed: countOf(gapAnalysisGroups, "failed"),
      },
      researchGaps: {
        total: gapValidationGroups.reduce((acc, r) => acc + r._count._all, 0),
        validated: gapValidationGroups.find((r) => r.validationStatus === "VALIDATED")?._count._all ?? 0,
        candidate: gapValidationGroups.find((r) => r.validationStatus === "CANDIDATE")?._count._all ?? 0,
      },
    };

    let matchedOwnerIds: string[] | undefined;
    if (search) {
      const users = await prisma.user.findMany({
        where: {
          OR: [
            { fullName: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
          ],
        },
        select: { id: true },
        take: 150,
      });
      matchedOwnerIds = users.map((u) => u.id);
    }

    const aiRunWhere = {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(search ? {
        OR: [
          { jobType: { contains: search, mode: "insensitive" as const } },
          { errorCode: { contains: search, mode: "insensitive" as const } },
          ...(matchedOwnerIds?.length ? [{ ownerId: { in: matchedOwnerIds } }] : []),
        ],
      } : {}),
    };
    const reportWhere = {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(search ? {
        OR: [
          { modelVersion: { contains: search, mode: "insensitive" as const } },
          { artifactType: { contains: search, mode: "insensitive" as const } },
          ...(matchedOwnerIds?.length ? [{ userId: { in: matchedOwnerIds } }] : []),
        ],
      } : {}),
    };
    const gapWhere = {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(search ? {
        OR: [
          { modelVersion: { contains: search, mode: "insensitive" as const } },
          ...(matchedOwnerIds?.length ? [{ userId: { in: matchedOwnerIds } }] : []),
        ],
      } : {}),
    };

    const rawItems: Array<{
      id: string;
      kind: AdminAiOperationItem["kind"];
      operationType: string;
      status: string;
      userId: string;
      modelVersion: string | null;
      attempts: number | null;
      maxAttempts: number | null;
      durationMs: number | null;
      creditCost: number | null;
      costUsd: number | null;
      errorCode: string | null;
      errorMessage: string | null;
      createdAt: Date;
      startedAt: Date | null;
      completedAt: Date | null;
    }> = [];

    let total = 0;

    if (query.kind === "ai_run") {
      const [c, rows] = await Promise.all([
        prisma.aiRun.count({ where: aiRunWhere }),
        prisma.aiRun.findMany({
          where: aiRunWhere,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true, legacyMongoId: true, ownerId: true, jobType: true, status: true,
            attempts: true, maxAttempts: true, latencyMs: true, costUsd: true,
            errorCode: true, errorMessage: true, createdAt: true, startedAt: true, completedAt: true,
          },
        }),
      ]);
      total = c;
      for (const r of rows) {
        rawItems.push({
          id: publicDatabaseId(r),
          kind: "ai_run",
          operationType: r.jobType,
          status: r.status || "unknown",
          userId: r.ownerId,
          modelVersion: null,
          attempts: r.attempts,
          maxAttempts: r.maxAttempts,
          durationMs: r.latencyMs ?? (r.startedAt && r.completedAt ? Math.max(0, r.completedAt.getTime() - r.startedAt.getTime()) : null),
          creditCost: null,
          costUsd: r.costUsd !== null ? Number(r.costUsd) : null,
          errorCode: r.errorCode ?? null,
          errorMessage: sanitizeOperationalError(r.errorMessage),
          createdAt: r.createdAt,
          startedAt: r.startedAt,
          completedAt: r.completedAt,
        });
      }
    } else if (query.kind === "report") {
      const [c, rows] = await Promise.all([
        prisma.report.count({ where: reportWhere }),
        prisma.report.findMany({
          where: reportWhere,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true, legacyMongoId: true, userId: true, artifactType: true, status: true,
            modelVersion: true, creditCost: true, errorMessage: true, createdAt: true, completedAt: true,
          },
        }),
      ]);
      total = c;
      for (const r of rows) {
        rawItems.push({
          id: publicDatabaseId(r),
          kind: "report",
          operationType: r.artifactType || "GENERAL_REPORT",
          status: r.status || "unknown",
          userId: r.userId,
          modelVersion: r.modelVersion || null,
          attempts: null,
          maxAttempts: null,
          durationMs: r.completedAt ? Math.max(0, r.completedAt.getTime() - r.createdAt.getTime()) : null,
          creditCost: r.creditCost ?? null,
          costUsd: null,
          errorCode: null,
          errorMessage: sanitizeOperationalError(r.errorMessage),
          createdAt: r.createdAt,
          startedAt: null,
          completedAt: r.completedAt,
        });
      }
    } else if (query.kind === "gap_analysis") {
      const [c, rows] = await Promise.all([
        prisma.gapAnalysis.count({ where: gapWhere }),
        prisma.gapAnalysis.findMany({
          where: gapWhere,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true, legacyMongoId: true, userId: true, evidenceMode: true, status: true,
            modelVersion: true, creditCost: true, errorMessage: true, createdAt: true, updatedAt: true,
          },
        }),
      ]);
      total = c;
      for (const r of rows) {
        rawItems.push({
          id: publicDatabaseId(r),
          kind: "gap_analysis",
          operationType: `gap_analysis:${r.evidenceMode || "auto"}`,
          status: r.status || "unknown",
          userId: r.userId,
          modelVersion: r.modelVersion || null,
          attempts: null,
          maxAttempts: null,
          durationMs: ["completed", "ready", "failed"].includes(r.status) ? Math.max(0, r.updatedAt.getTime() - r.createdAt.getTime()) : null,
          creditCost: r.creditCost ?? null,
          costUsd: null,
          errorCode: null,
          errorMessage: sanitizeOperationalError(r.errorMessage),
          createdAt: r.createdAt,
          startedAt: null,
          completedAt: ["completed", "ready", "failed"].includes(r.status) ? r.updatedAt : null,
        });
      }
    } else {
      const fetchLimit = Math.min(200, page * pageSize);
      const [cRuns, cReps, cGaps, runs, reps, gapRows] = await Promise.all([
        prisma.aiRun.count({ where: aiRunWhere }),
        prisma.report.count({ where: reportWhere }),
        prisma.gapAnalysis.count({ where: gapWhere }),
        prisma.aiRun.findMany({
          where: aiRunWhere,
          orderBy: { createdAt: "desc" },
          take: fetchLimit,
          select: {
            id: true, legacyMongoId: true, ownerId: true, jobType: true, status: true,
            attempts: true, maxAttempts: true, latencyMs: true, costUsd: true,
            errorCode: true, errorMessage: true, createdAt: true, startedAt: true, completedAt: true,
          },
        }),
        prisma.report.findMany({
          where: reportWhere,
          orderBy: { createdAt: "desc" },
          take: fetchLimit,
          select: {
            id: true, legacyMongoId: true, userId: true, artifactType: true, status: true,
            modelVersion: true, creditCost: true, errorMessage: true, createdAt: true, completedAt: true,
          },
        }),
        prisma.gapAnalysis.findMany({
          where: gapWhere,
          orderBy: { createdAt: "desc" },
          take: fetchLimit,
          select: {
            id: true, legacyMongoId: true, userId: true, evidenceMode: true, status: true,
            modelVersion: true, creditCost: true, errorMessage: true, createdAt: true, updatedAt: true,
          },
        }),
      ]);
      total = cRuns + cReps + cGaps;
      const merged: typeof rawItems = [
        ...runs.map((r) => ({
          id: publicDatabaseId(r),
          kind: "ai_run" as const,
          operationType: r.jobType,
          status: r.status || "unknown",
          userId: r.ownerId,
          modelVersion: null,
          attempts: r.attempts,
          maxAttempts: r.maxAttempts,
          durationMs: r.latencyMs ?? (r.startedAt && r.completedAt ? Math.max(0, r.completedAt.getTime() - r.startedAt.getTime()) : null),
          creditCost: null,
          costUsd: r.costUsd !== null ? Number(r.costUsd) : null,
          errorCode: r.errorCode ?? null,
          errorMessage: sanitizeOperationalError(r.errorMessage),
          createdAt: r.createdAt,
          startedAt: r.startedAt,
          completedAt: r.completedAt,
        })),
        ...reps.map((r) => ({
          id: publicDatabaseId(r),
          kind: "report" as const,
          operationType: r.artifactType || "GENERAL_REPORT",
          status: r.status || "unknown",
          userId: r.userId,
          modelVersion: r.modelVersion || null,
          attempts: null,
          maxAttempts: null,
          durationMs: r.completedAt ? Math.max(0, r.completedAt.getTime() - r.createdAt.getTime()) : null,
          creditCost: r.creditCost ?? null,
          costUsd: null,
          errorCode: null,
          errorMessage: sanitizeOperationalError(r.errorMessage),
          createdAt: r.createdAt,
          startedAt: null,
          completedAt: r.completedAt,
        })),
        ...gapRows.map((r) => ({
          id: publicDatabaseId(r),
          kind: "gap_analysis" as const,
          operationType: `gap_analysis:${r.evidenceMode || "auto"}`,
          status: r.status || "unknown",
          userId: r.userId,
          modelVersion: r.modelVersion || null,
          attempts: null,
          maxAttempts: null,
          durationMs: ["completed", "ready", "failed"].includes(r.status) ? Math.max(0, r.updatedAt.getTime() - r.createdAt.getTime()) : null,
          creditCost: r.creditCost ?? null,
          costUsd: null,
          errorCode: null,
          errorMessage: sanitizeOperationalError(r.errorMessage),
          createdAt: r.createdAt,
          startedAt: null,
          completedAt: ["completed", "ready", "failed"].includes(r.status) ? r.updatedAt : null,
        })),
      ];
      merged.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const offset = (page - 1) * pageSize;
      rawItems.push(...merged.slice(offset, offset + pageSize));
    }

    const actorIds = [...new Set(rawItems.map((i) => i.userId))];
    const actors = actorIds.length
      ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true, email: true } })
      : [];
    const actorMap = new Map(actors.map((a) => [a.id, { id: publicDatabaseId(a), fullName: a.fullName, email: a.email }]));

    const aiQueues = (pipeline?.queues ?? []).filter((q) =>
      ["ai-jobs", "report", "gaps", "paper-analysis", "embedding"].includes(q.name),
    );

    return {
      generatedAt: new Date().toISOString(),
      summary,
      queues: aiQueues,
      items: rawItems.map((row) => ({
        id: row.id,
        kind: row.kind,
        operationType: row.operationType,
        status: row.status,
        initiator: actorMap.get(row.userId) ?? null,
        modelVersion: row.modelVersion,
        attempts: row.attempts,
        maxAttempts: row.maxAttempts,
        durationMs: row.durationMs,
        creditCost: row.creditCost,
        costUsd: row.costUsd,
        errorCode: row.errorCode,
        errorMessage: row.errorMessage,
        createdAt: row.createdAt.toISOString(),
        startedAt: row.startedAt ? row.startedAt.toISOString() : null,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      })),
      meta: {
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  },

  async getPlatformSettings(): Promise<AdminPlatformSettings> {
    const prisma = getPrisma();
    const [institutions, domains, providers] = await Promise.all([
      prisma.institution.findMany({ orderBy: [{ hostInstitution: "desc" }, { name: "asc" }] }),
      prisma.institutionDomain.findMany({ orderBy: { domain: "asc" } }),
      prisma.apiProvider.findMany({ orderBy: { providerName: "asc" } }),
    ]);

    const domainMap = new Map<string, string[]>();
    for (const d of domains) {
      const list = domainMap.get(d.institutionId) || [];
      list.push(d.domain);
      domainMap.set(d.institutionId, list);
    }

    const openAlexProvider = providers.find((p) => p.providerName.toLowerCase() === "openalex");

    const environmentPolicies: AdminRuntimePolicySetting[] = [
      {
        key: "INITIAL_USER_CREDITS",
        label: "Initial sign-up credits",
        value: env.INITIAL_USER_CREDITS,
        unit: "credits",
        source: "env",
        editable: false,
        requiresRestart: true,
        description: "Credits granted automatically when a new account is created.",
      },
      {
        key: "EMAIL_DELIVERY_MODE",
        label: "Transactional email delivery mode",
        value: env.EMAIL_DELIVERY_MODE,
        source: "env",
        editable: false,
        requiresRestart: true,
        description: "Active transport mode for verification and notification emails.",
      },
      {
        key: "STORAGE_PROVIDER",
        label: "Binary & PDF storage provider",
        value: env.STORAGE_PROVIDER,
        source: "env",
        editable: false,
        requiresRestart: true,
        description: "Configured storage backend for PDFs, avatars, and private evidence.",
      },
      {
        key: "ACADEMIC_VERIFICATION_EVIDENCE_RETENTION_DAYS",
        label: "Verification evidence retention",
        value: env.ACADEMIC_VERIFICATION_EVIDENCE_RETENTION_DAYS,
        unit: "days",
        source: "env",
        editable: false,
        requiresRestart: true,
        description: "Retention period for private academic verification evidence documents.",
      },
      {
        key: "MAX_ACTIVE_MENTORS_PER_PROJECT",
        label: "Max active mentors per project",
        value: env.MAX_ACTIVE_MENTORS_PER_PROJECT,
        source: "env",
        editable: false,
        requiresRestart: true,
        description: "Concurrency cap on active mentor relationships per research project.",
      },
      {
        key: "FORUM_AUTO_HIDE_REPORT_THRESHOLD",
        label: "Forum auto-hide report threshold",
        value: env.FORUM_AUTO_HIDE_REPORT_THRESHOLD,
        unit: "reports",
        source: "env",
        editable: false,
        requiresRestart: true,
        description: "Minimum distinct user reports required to auto-hide a forum post.",
      },
      {
        key: "AI_PROVIDER_TIMEOUT_MS",
        label: "AI provider request timeout",
        value: Math.round(env.AI_PROVIDER_TIMEOUT_MS / 1000),
        unit: "seconds",
        source: "env",
        editable: false,
        requiresRestart: true,
        description: "Maximum wait time for generative AI calls before timing out.",
      },
    ];

    return {
      generatedAt: new Date().toISOString(),
      initialCredits: env.INITIAL_USER_CREDITS,
      openAlexRateLimit: openAlexProvider?.rateLimitPerMin ?? null,
      environmentPolicies,
      institutions: institutions.map((i) => ({
        id: publicDatabaseId(i),
        name: i.name,
        slug: i.slug,
        rorId: i.rorId,
        hostInstitution: i.hostInstitution,
        domains: domainMap.get(i.id) || [],
        isActive: i.isActive,
        status: i.status,
        updatedAt: i.updatedAt.toISOString(),
      })),
      apiProviders: providers.map((p) => ({
        id: publicDatabaseId(p),
        providerName: p.providerName,
        baseUrl: p.baseUrl,
        providerKind: p.providerKind,
        providerStatus: p.providerStatus,
        rateLimitPerMin: p.rateLimitPerMin,
        updatedAt: p.updatedAt.toISOString(),
      })),
    };
  },

  async updateInstitutionSetting(
    actorInput: string,
    institutionInput: string,
    input: UpdateAdminInstitutionInput,
  ): Promise<AdminInstitutionSettingItem> {
    const actor = await loadTarget(actorInput);
    const parsed = parseDatabaseId(institutionInput);
    if (!parsed) throw AppError.notFound("Institution not found");
    const prisma = getPrisma();

    const { updated, domains } = await prisma.$transaction(async (tx) => {
      const existing = await tx.institution.findUnique({
        where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
      });
      if (!existing) throw AppError.notFound("Institution not found");
      const next = await tx.institution.update({
        where: { id: existing.id },
        data: {
          isActive: input.isActive,
          status: input.isActive ? "ACTIVE" : "INACTIVE",
        },
      });
      const doms = await tx.institutionDomain.findMany({
        where: { institutionId: existing.id },
        orderBy: { domain: "asc" },
      });
      await tx.auditLog.create({
        data: {
          actionName: "admin.institution.updated",
          userId: actor.id,
          targetTableName: "institutions",
          targetRecordId: existing.id,
          details: {
            institutionName: existing.name,
            previous: { isActive: existing.isActive, status: existing.status },
            next: { isActive: next.isActive, status: next.status },
            ...(input.reason ? { reason: input.reason } : {}),
          },
        },
      });
      return { updated: next, domains: doms };
    });

    return {
      id: publicDatabaseId(updated),
      name: updated.name,
      slug: updated.slug,
      rorId: updated.rorId,
      hostInstitution: updated.hostInstitution,
      domains: domains.map((d) => d.domain),
      isActive: updated.isActive,
      status: updated.status,
      updatedAt: updated.updatedAt.toISOString(),
    };
  },

  async updateApiProviderSetting(
    actorInput: string,
    providerInput: string,
    input: UpdateAdminApiProviderInput,
  ): Promise<AdminApiProviderSettingItem> {
    const actor = await loadTarget(actorInput);
    const parsed = parseDatabaseId(providerInput);
    if (!parsed) throw AppError.notFound("API provider not found");
    const prisma = getPrisma();

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.apiProvider.findUnique({
        where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
      });
      if (!existing) throw AppError.notFound("API provider not found");
      const next = await tx.apiProvider.update({
        where: { id: existing.id },
        data: {
          ...(input.rateLimitPerMin !== undefined ? { rateLimitPerMin: input.rateLimitPerMin } : {}),
          ...(input.providerStatus !== undefined ? { providerStatus: input.providerStatus } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          actionName: "admin.api_provider.updated",
          userId: actor.id,
          targetTableName: "api_providers",
          targetRecordId: existing.id,
          details: {
            providerName: existing.providerName,
            previous: { rateLimitPerMin: existing.rateLimitPerMin, providerStatus: existing.providerStatus },
            next: { rateLimitPerMin: next.rateLimitPerMin, providerStatus: next.providerStatus },
            ...(input.reason ? { reason: input.reason } : {}),
          },
        },
      });
      return next;
    });

    return {
      id: publicDatabaseId(updated),
      providerName: updated.providerName,
      baseUrl: updated.baseUrl,
      providerKind: updated.providerKind,
      providerStatus: updated.providerStatus,
      rateLimitPerMin: updated.rateLimitPerMin,
      updatedAt: updated.updatedAt.toISOString(),
    };
  },
};
