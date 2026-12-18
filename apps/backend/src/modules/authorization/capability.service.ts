import type { UserCapability as Capability } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import { isEligibleVerifiedLecturer, policyCapabilities, type CapabilityIdentity } from "../identity/identity-foundation.rules.js";
import { participantScopeForUser } from "../identity/participant-scope.service.js";
import { mailboxPolicyForUser } from "../identity/email-ownership.service.js";
import { logger } from "../../infrastructure/logger.js";
import type { Prisma } from "../../generated/prisma/client.js";

const POLICY_SOURCE = "SYSTEM_POLICY_V1";
const ALL_CAPABILITIES: Capability[] = [
  "BASIC_RESEARCH",
  "RESEARCH_SUPPORT",
  "STRUCTURED_REVIEW",
  "GAP_VALIDATION",
  "CREATE_RESEARCH_PROJECT",
  "APPROVE_ACADEMIC_CONTRIBUTION",
  "MENTOR_PROJECT",
  "REVIEW_ARTIFACT",
  "MANAGE_SYSTEM",
];

async function userUuid(value: string): Promise<string> {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.unauthorized();
  const user = await getPrisma().user.findUnique({
    where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value },
    select: { id: true },
  });
  if (!user) throw AppError.unauthorized();
  return user.id;
}

/** A host contribution grant also requires a live verified position at an active host institution. */
async function hasCurrentVerifiedHostPosition(userId: string): Promise<boolean> {
  const prisma = getPrisma();
  const institutions = await prisma.institution.findMany({ where: { hostInstitution: true, status: "ACTIVE", isActive: true }, select: { id: true } });
  if (!institutions.length) return false;
  return Boolean(await prisma.affiliation.findFirst({
    where: { userId, isCurrent: true, verificationStatus: "VERIFIED", positionStatus: "VERIFIED", institutionId: { in: institutions.map(institution => institution.id) } },
    select: { id: true },
  }));
}

export const capabilityService = {
  async list(userId: string): Promise<Capability[]> {
    const id = await userUuid(userId);
    const now = new Date();
    const [rows, scope, user, profile, mailbox] = await Promise.all([getPrisma().userCapability.findMany({
      where: { userId: id, status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: { capability: true, source: true },
    }), participantScopeForUser(id), getPrisma().user.findUnique({ where: { id }, select: { systemRole: true, accountStatus: true, isActive: true, emailVerifiedAt: true } }),
    getPrisma().academicProfile.findUnique({ where: { userId: id }, select: { academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true } }), mailboxPolicyForUser(id)]);
    if (user?.accountStatus !== "ACTIVE" || !user.isActive || (user.systemRole !== "ADMIN" && !user.emailVerifiedAt)) return [];
    const lecturer = isEligibleVerifiedLecturer({
      accountActive: user.accountStatus === "ACTIVE" && user.isActive,
      emailVerified: Boolean(user.emailVerifiedAt) && mailbox.primaryTrusted,
      academicRole: profile?.academicRole as "STUDENT" | "RESEARCHER" | "LECTURER" | undefined,
      academicRoleVerificationStatus: profile?.roleVerificationStatus as never,
      academicRestricted: Boolean(profile?.academicRestrictionCaseId),
      positionVerified: profile?.positionStatus === "VERIFIED",
    });
    const hostApproval = lecturer && scope === "INTERNAL" && rows.some(row => row.capability === "APPROVE_ACADEMIC_CONTRIBUTION")
      ? await hasCurrentVerifiedHostPosition(id) : false;
    const core: Capability[] = user.systemRole === "ADMIN" ? ["MANAGE_SYSTEM"] : ["BASIC_RESEARCH", "CREATE_RESEARCH_PROJECT"];
    // Reconcile policy-guaranteed lecturer capabilities when live verification is valid
    // so a transient post-commit evaluation error cannot permanently desync access.
    const verifiedLecturerBaseline: Capability[] = lecturer ? ["REVIEW_ARTIFACT", "STRUCTURED_REVIEW", "MENTOR_PROJECT", "GAP_VALIDATION"] : [];
    const explicit = rows.filter(row => row.capability !== "GAP_VALIDATION" ||
      (!profile?.academicRestrictionCaseId && (lecturer || user.systemRole === "ADMIN" || row.source !== POLICY_SOURCE)));
    return [...new Set([...core, ...verifiedLecturerBaseline, ...explicit.map((row) => row.capability).filter((value): value is Capability =>
      ALL_CAPABILITIES.includes(value as Capability)
      && (!["REVIEW_ARTIFACT", "STRUCTURED_REVIEW", "MENTOR_PROJECT", "APPROVE_ACADEMIC_CONTRIBUTION"].includes(value) || lecturer)
      && (value !== "MANAGE_SYSTEM" || user.systemRole === "ADMIN")
      && (value !== "APPROVE_ACADEMIC_CONTRIBUTION" || hostApproval))])];
  },

  async assertGapValidation(tx: Prisma.TransactionClient, userId: string) {
    await tx.$queryRaw`SELECT user_id FROM academic_profiles WHERE user_id = ${userId}::uuid FOR SHARE`;
    const [user, profile, mailbox, grant] = await Promise.all([
      tx.user.findUniqueOrThrow({ where: { id: userId } }),
      tx.academicProfile.findUnique({ where: { userId } }),
      mailboxPolicyForUser(userId, tx),
      tx.userCapability.findFirst({ where: { userId, capability: "GAP_VALIDATION", status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }),
    ]);
    const active = user.isActive && user.accountStatus === "ACTIVE" && Boolean(user.emailVerifiedAt);
    const lecturer = isEligibleVerifiedLecturer({
      accountActive: active, emailVerified: mailbox.primaryTrusted,
      academicRole: profile?.academicRole as CapabilityIdentity["academicRole"],
      academicRoleVerificationStatus: profile?.roleVerificationStatus as CapabilityIdentity["academicRoleVerificationStatus"],
      academicRestricted: Boolean(profile?.academicRestrictionCaseId), positionVerified: profile?.positionStatus === "VERIFIED",
    });
    if (!active || profile?.academicRestrictionCaseId || (!lecturer && !(grant && (user.systemRole === "ADMIN" || grant.source !== POLICY_SOURCE)))) {
      throw AppError.forbidden("GAP_VALIDATION capability is no longer active");
    }
  },

  /**
   * Evaluates and persists capabilities with bounded retries so transient database contention
   * after a committed verification decision cannot silently desynchronize authorization.
   */
  async evaluateWithRetry(userId: string, maxAttempts = 3): Promise<Capability[] | null> {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.evaluate(userId);
      } catch (error) {
        logger.warn({ userId, attempt, maxAttempts, error: error instanceof Error ? error.message : String(error) }, "Capability evaluation attempt failed");
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, attempt * 150));
        }
      }
    }
    return null;
  },

  async evaluate(userId: string): Promise<Capability[]> {
    const id = await userUuid(userId);
    const prisma = getPrisma();
    const [user, profile, current, participantScope, mailbox] = await Promise.all([
      prisma.user.findUnique({ where: { id }, select: { accountStatus: true, systemRole: true, isActive: true, emailVerifiedAt: true } }),
      prisma.academicProfile.findUnique({ where: { userId: id }, select: { academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true } }),
      prisma.userCapability.findMany({ where: { userId: id } }),
      participantScopeForUser(id),
      mailboxPolicyForUser(id),
    ]);
    if (!user) throw AppError.unauthorized();
    const currentHostPosition = participantScope === "INTERNAL" ? await hasCurrentVerifiedHostPosition(id) : false;

    const desired = new Set<Capability>(policyCapabilities({
      systemRole: user.systemRole === "ADMIN" ? "ADMIN" : "USER",
      accountActive: user.accountStatus === "ACTIVE" && user.isActive,
      emailVerified: Boolean(user.emailVerifiedAt),
      academicRestricted: Boolean(profile?.academicRestrictionCaseId),
      positionVerified: profile?.positionStatus === "VERIFIED" && mailbox.primaryTrusted,
      academicRole: profile?.academicRole as "STUDENT" | "RESEARCHER" | "LECTURER" | undefined,
      academicRoleVerificationStatus: profile?.roleVerificationStatus as never,
      participantScope,
      currentHostPositionVerified: Boolean(currentHostPosition),
    }));

    const policyRows = current.filter((row) => row.source === POLICY_SOURCE);
    const grants = [...desired].filter((capability) =>
      !policyRows.some((row) => row.capability === capability && row.status === "ACTIVE"));
    const revokes = policyRows.filter((row) => row.status === "ACTIVE" && !desired.has(row.capability as Capability));

    await prisma.$transaction(async (tx) => {
      for (const capability of desired) {
        await tx.userCapability.upsert({
          where: { userId_capability: { userId: id, capability } },
          create: { userId: id, capability, status: "ACTIVE", source: POLICY_SOURCE },
          update: { status: "ACTIVE", source: POLICY_SOURCE, expiresAt: null },
        });
      }
      if (revokes.length) {
        await tx.userCapability.updateMany({
          where: { id: { in: revokes.map((row) => row.id) } },
          data: { status: "REVOKED" },
        });
      }
    });

    for (const capability of grants) {
      await auditService.log("capability.granted", {
        userId: id,
        targetTableName: "user_capabilities",
        details: { capability, source: POLICY_SOURCE },
      });
    }
    for (const row of revokes) {
      await auditService.log("capability.revoked", {
        userId: id,
        targetTableName: "user_capabilities",
        targetRecordId: row.id,
        details: { capability: row.capability, source: POLICY_SOURCE },
      });
    }
    return this.list(id);
  },
};
