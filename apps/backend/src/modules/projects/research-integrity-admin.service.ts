import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  AdminIntegrityCaseDossier,
  IntegrityAppealRecord,
  IntegrityConclusionType,
  IntegrityEvidenceHold,
  IntegrityResponseRequestRecord,
  IntegritySanctionRecord,
  ResearchIntegrityCaseView,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import { getProjectPurgeHoldStatus } from "./project-purge.js";
import { lockProjectAccounts } from "./project-transaction.js";
import { jsonSnapshot, workspaceId } from "./workspace-access.js";
import { researchIntegrityService } from "./research-integrity.service.js";

const CONCLUSION_TYPES = [
  "NO_VIOLATION",
  "REMEDIATION_REQUIRED",
  "WARNING",
  "TEMP_RESTRICTION",
  "SUSPEND_ACCOUNT",
  "DISABLE_ACCOUNT",
  "INSTITUTIONAL_REFERRAL",
] as const satisfies readonly IntegrityConclusionType[];

export const adminListIntegrityCasesQuerySchema = z.object({
  status: z.enum(["REPORTED", "CONTAINED", "UNDER_REVIEW", "ESCALATED", "RESOLVED", "CLOSED", "ALL"]).optional().default("ALL"),
  kind: z.enum(["CONTRIBUTION_DISPUTE", "ATTRIBUTION_DISPUTE", "DATA_LEAK_INCIDENT", "ALL"]).optional().default("ALL"),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const adminSetHoldSchema = z
  .object({
    active: z.boolean(),
    reason: z.string().trim().min(5).max(2000),
  })
  .strict();

export const adminRequestResponseSchema = z
  .object({
    targetUserIds: z.array(z.string().uuid()).min(1).max(20),
    note: z.string().trim().min(5).max(3000),
    deadlineAt: z.string().datetime().optional().nullable(),
  })
  .strict();

export const adminResolveWithSanctionsSchema = z
  .object({
    conclusion: z.enum(CONCLUSION_TYPES),
    resolutionSummary: z.string().trim().min(5).max(5000),
    resultingStatus: z.enum(["RESOLVED", "CLOSED"]).optional().default("RESOLVED"),
    releaseHold: z.boolean().optional().default(false),
    sanctions: z
      .array(
        z
          .object({
            userId: z.string().uuid(),
            decisionType: z.enum(CONCLUSION_TYPES),
            reason: z.string().trim().min(5).max(2000),
            expiresAt: z.string().datetime().optional().nullable(),
          })
          .strict(),
      )
      .max(20)
      .optional()
      .default([]),
  })
  .strict();

export const submitAppealSchema = z
  .object({
    reason: z.string().trim().min(10).max(5000),
    newEvidence: z.string().trim().max(5000).optional().default(""),
  })
  .strict();

export const adminDecideAppealSchema = z
  .object({
    decision: z.enum(["UPHELD", "OVERTURNED", "MODIFIED"]),
    decisionNote: z.string().trim().min(5).max(5000),
    restoreAccount: z.boolean().optional().default(false),
  })
  .strict();

function readSnapshotObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

function readSanctions(snapshot: Record<string, unknown>): IntegritySanctionRecord[] {
  return Array.isArray(snapshot.sanctions) ? (snapshot.sanctions as IntegritySanctionRecord[]) : [];
}

function readAppeals(snapshot: Record<string, unknown>): IntegrityAppealRecord[] {
  return Array.isArray(snapshot.appeals) ? (snapshot.appeals as IntegrityAppealRecord[]) : [];
}

function readResponseRequests(snapshot: Record<string, unknown>): IntegrityResponseRequestRecord[] {
  return Array.isArray(snapshot.responseRequests)
    ? (snapshot.responseRequests as IntegrityResponseRequestRecord[])
    : [];
}

function hasActiveAccountSanctionInSnapshot(snapshot: unknown, userId: string): boolean {
  const obj = readSnapshotObject(snapshot);
  const sanctions = readSanctions(obj);
  return sanctions.some(
    s =>
      s.userId === userId &&
      s.active === true &&
      (s.decisionType === "SUSPEND_ACCOUNT" || s.decisionType === "DISABLE_ACCOUNT"),
  );
}

export const researchIntegrityAdminService = {
  async listCases(
    actorInput: string,
    rawQuery: Record<string, unknown>,
  ): Promise<{
    items: ResearchIntegrityCaseView[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const query = adminListIntegrityCasesQuerySchema.parse(rawQuery);
    const db = getPrisma();
    const actor = await db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } });
    if (!actor) throw AppError.unauthorized();

    const where: Record<string, unknown> = {};
    if (query.status !== "ALL") where.status = query.status;
    if (query.kind !== "ALL") where.kind = query.kind;
    if (query.search) {
      const matchingProjects = await db.project.findMany({
        where: { title: { contains: query.search, mode: "insensitive" } },
        select: { id: true },
        take: 100,
      });
      const matchingProjectIds = matchingProjects.map(p => p.id);
      where.OR = [
        { title: { contains: query.search, mode: "insensitive" } },
        { description: { contains: query.search, mode: "insensitive" } },
        ...(matchingProjectIds.length ? [{ projectId: { in: matchingProjectIds } }] : []),
      ];
    }

    const [total, rows] = await Promise.all([
      db.researchIntegrityCase.count({ where }),
      db.researchIntegrityCase.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    const projectIds = [...new Set(rows.map(r => r.projectId))];
    const projects = projectIds.length
      ? await db.project.findMany({
          where: { id: { in: projectIds } },
          select: { id: true, title: true, ownerId: true, status: true, deletedAt: true },
        })
      : [];
    const projectMap = new Map(projects.map(p => [p.id, p]));

    const items = await db.$transaction(async tx =>
      Promise.all(
        rows.map(row => {
          const project = projectMap.get(row.projectId) ?? {
            id: row.projectId,
            title: "Project",
            ownerId: "",
            status: "ACTIVE",
            deletedAt: null,
          };
          return researchIntegrityService.hydrateCase(tx, project, row, actor.id, "ADMIN");
        }),
      ),
    );

    return { items, total, page: query.page, pageSize: query.pageSize };
  },

  async getDossier(caseId: string, actorInput: string): Promise<AdminIntegrityCaseDossier> {
    const db = getPrisma();
    const actor = await db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } });
    if (!actor) throw AppError.unauthorized();

    return db.$transaction(async tx => {
      const row = await tx.researchIntegrityCase.findUnique({
        where: { id: caseId },
      });
      if (!row) throw AppError.notFound("Integrity case not found");
      const project = await tx.project.findUniqueOrThrow({
        where: { id: row.projectId },
        select: { id: true, title: true, ownerId: true, status: true, deletedAt: true },
      });

      const [
        caseView,
        members,
        periods,
        mentorRelationships,
        workContributions,
        mentorFeedbackCount,
        mentorAgreementCount,
        attributionCheckCount,
        evidenceEventCount,
        purgeHold,
      ] = await Promise.all([
        researchIntegrityService.hydrateCase(tx, project, row, actor.id, "ADMIN"),
        tx.projectMember.findMany({ where: { projectId: row.projectId } }),
        tx.projectMembershipPeriod.findMany({ where: { projectId: row.projectId } }),
        tx.mentorRelationship.findMany({ where: { projectId: row.projectId } }),
        tx.projectContributionProposal.count({ where: { projectId: row.projectId } }),
        tx.mentorFeedback.count({ where: { projectId: row.projectId } }),
        tx.mentorAgreement.count({ where: { projectId: row.projectId } }),
        tx.manuscriptAttributionCheck.count({ where: { projectId: row.projectId } }),
        tx.researchEvidenceEvent.count({ where: { projectId: row.projectId } }),
        getProjectPurgeHoldStatus(tx, row.projectId),
      ]);

      const participantIds = new Set<string>([
        project.ownerId,
        row.reporterId,
        ...(row.respondentUserId ? [row.respondentUserId] : []),
        ...members.map(m => m.userId),
        ...periods.map(p => p.userId),
        ...mentorRelationships.map(m => m.mentorUserId),
      ]);
      const users = await tx.user.findMany({
        where: { id: { in: [...participantIds] } },
        select: { id: true, fullName: true, email: true, accountStatus: true },
      });
      const userMap = new Map(users.map(u => [u.id, u]));
      const memberMap = new Map(members.map(m => [m.userId, m]));
      const mentorMap = new Map(mentorRelationships.map(m => [m.mentorUserId, m]));

      const participants = [...participantIds].map(uid => {
        const u = userMap.get(uid);
        const mem = memberMap.get(uid);
        const mentor = mentorMap.get(uid);
        const isOwner = uid === project.ownerId;
        const projectRole = isOwner
          ? "OWNER"
          : mentor
            ? "MENTOR"
            : mem?.role ?? "FORMER_MEMBER";
        const membershipStatus = isOwner
          ? "ACTIVE"
          : mem
            ? mem.status
            : mentor
              ? mentor.status
              : "FORMER";
        return {
          userId: uid,
          name: u?.fullName ?? "User",
          email: u?.email,
          accountStatus: u?.accountStatus ?? "ACTIVE",
          projectRole,
          membershipStatus,
        };
      });

      const ownerUser = userMap.get(project.ownerId);

      return {
        caseView,
        project: {
          id: project.id,
          title: project.title,
          status: project.status,
          deletedAt: project.deletedAt?.toISOString() ?? null,
          ownerId: project.ownerId,
          ownerName: ownerUser?.fullName ?? "Owner",
        },
        participants,
        evidenceSummary: {
          workContributions,
          mentorFeedbackCount,
          mentorAgreementCount,
          attributionCheckCount,
          evidenceEventCount,
        },
        purgeHoldBlocked: purgeHold.blocked,
        purgeHoldReasons: purgeHold.reasons,
      };
    });
  },

  async setEvidenceHold(
    caseId: string,
    actorInput: string,
    rawInput: z.infer<typeof adminSetHoldSchema>,
  ): Promise<ResearchIntegrityCaseView> {
    const input = adminSetHoldSchema.parse(rawInput);
    const db = getPrisma();
    const actor = await db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } });
    if (!actor) throw AppError.unauthorized();

    return db.$transaction(async tx => {
      const row = await tx.researchIntegrityCase.findUnique({ where: { id: caseId } });
      if (!row) throw AppError.notFound("Integrity case not found");
      const project = await tx.project.findUniqueOrThrow({
        where: { id: row.projectId },
        select: { id: true, title: true, ownerId: true, status: true, deletedAt: true },
      });

      const now = new Date();
      const snapshot = readSnapshotObject(row.preservedSnapshot);
      const prevHold = (snapshot.evidenceHold as IntegrityEvidenceHold | undefined) ?? null;

      const nextHold: IntegrityEvidenceHold = input.active
        ? {
            active: true,
            placedAt: now.toISOString(),
            placedById: actor.id,
            reason: input.reason,
            releasedAt: null,
            releasedById: null,
            releaseReason: null,
          }
        : {
            active: false,
            placedAt: prevHold?.placedAt ?? now.toISOString(),
            placedById: prevHold?.placedById ?? actor.id,
            reason: prevHold?.reason ?? "Evidence preservation hold",
            releasedAt: now.toISOString(),
            releasedById: actor.id,
            releaseReason: input.reason,
          };

      snapshot.evidenceHold = nextHold;

      const updated = await tx.researchIntegrityCase.update({
        where: { id: row.id },
        data: { preservedSnapshot: jsonSnapshot(snapshot) },
      });

      await tx.researchIntegrityEvent.create({
        data: {
          caseId: row.id,
          projectId: row.projectId,
          actorId: actor.id,
          action: input.active ? "EVIDENCE_PRESERVED" : "STATUS_CHANGED",
          note: input.active
            ? `Admin placed evidence preservation hold: ${input.reason}`
            : `Admin released evidence preservation hold: ${input.reason}`,
          metadata: { subtype: input.active ? "HOLD_PLACED" : "HOLD_RELEASED" },
        },
      });

      await auditService.logRequired(tx, input.active ? "integrity.hold.placed" : "integrity.hold.released", {
        userId: actor.id,
        targetTableName: "research_integrity_cases",
        targetRecordId: row.id,
        details: { projectId: row.projectId, reason: input.reason },
      });

      return researchIntegrityService.hydrateCase(tx, project, updated, actor.id, "ADMIN");
    });
  },

  async requestResponse(
    caseId: string,
    actorInput: string,
    rawInput: z.infer<typeof adminRequestResponseSchema>,
  ): Promise<ResearchIntegrityCaseView> {
    const input = adminRequestResponseSchema.parse(rawInput);
    const db = getPrisma();
    const actor = await db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } });
    if (!actor) throw AppError.unauthorized();

    return db.$transaction(async tx => {
      const row = await tx.researchIntegrityCase.findUnique({ where: { id: caseId } });
      if (!row) throw AppError.notFound("Integrity case not found");
      const project = await tx.project.findUniqueOrThrow({
        where: { id: row.projectId },
        select: { id: true, title: true, ownerId: true, status: true, deletedAt: true },
      });

      const now = new Date();
      const snapshot = readSnapshotObject(row.preservedSnapshot);
      const requests = readResponseRequests(snapshot);
      const record: IntegrityResponseRequestRecord = {
        id: randomUUID(),
        requestedById: actor.id,
        targetUserIds: [...new Set(input.targetUserIds)],
        note: input.note,
        deadlineAt: input.deadlineAt ?? null,
        requestedAt: now.toISOString(),
      };
      snapshot.responseRequests = [...requests, record];

      const nextStatus = row.status === "REPORTED" ? "UNDER_REVIEW" : row.status;
      const updated = await tx.researchIntegrityCase.update({
        where: { id: row.id },
        data: {
          status: nextStatus,
          preservedSnapshot: jsonSnapshot(snapshot),
        },
      });

      await tx.researchIntegrityEvent.create({
        data: {
          caseId: row.id,
          projectId: row.projectId,
          actorId: actor.id,
          action: "STATUS_CHANGED",
          note: `Admin requested formal response: ${input.note}`,
          metadata: {
            subtype: "RESPONSE_REQUESTED",
            targetUserIds: record.targetUserIds,
            deadlineAt: record.deadlineAt,
          },
        },
      });

      for (const targetUserId of record.targetUserIds) {
        await notificationService.create(
          {
            userId: targetUserId,
            type: "INTEGRITY_RESPONSE_REQUESTED",
            ...notificationText("projects.integrity_response_requested", { caseTitle: row.title }),
            targetKind: "project",
            targetId: row.projectId,
            eventKey: `INTEGRITY_RESPONSE_REQ:${row.id}:${record.id}:${targetUserId}`,
            emailStatus: "SKIPPED",
          },
          tx,
        );
      }

      return researchIntegrityService.hydrateCase(tx, project, updated, actor.id, "ADMIN");
    });
  },

  async resolveWithSanctions(
    caseId: string,
    actorInput: string,
    rawInput: z.infer<typeof adminResolveWithSanctionsSchema>,
  ): Promise<ResearchIntegrityCaseView> {
    const input = adminResolveWithSanctionsSchema.parse(rawInput);
    const db = getPrisma();
    const actor = await db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } });
    if (!actor) throw AppError.unauthorized();

    return db.$transaction(async tx => {
      const row = await tx.researchIntegrityCase.findUnique({ where: { id: caseId } });
      if (!row) throw AppError.notFound("Integrity case not found");
      const project = await tx.project.findUniqueOrThrow({
        where: { id: row.projectId },
        select: { id: true, title: true, ownerId: true, status: true, deletedAt: true },
      });

      // Conflict-of-interest enforcement: involved admin cannot adjudicate
      if (row.reporterId === actor.id || row.respondentUserId === actor.id || project.ownerId === actor.id) {
        throw AppError.forbidden(
          "Conflict of interest: an administrator who is the reporter, respondent, or project owner cannot adjudicate this integrity case.",
        );
      }
      if (row.status === "RESOLVED" || row.status === "CLOSED") {
        throw AppError.conflict("This integrity case is already resolved or closed.");
      }

      // Consistency guard: conclusion must be compatible with applied sanctions
      const punitiveSanctions = new Set(["SUSPEND_ACCOUNT", "DISABLE_ACCOUNT", "TEMP_RESTRICTION", "FORMAL_WARNING"]);
      if (
        input.conclusion === "NO_VIOLATION" &&
        input.sanctions.some(s => punitiveSanctions.has(s.decisionType))
      ) {
        throw AppError.badRequest(
          "Sanction inconsistency: cannot apply punitive sanctions when the investigation conclusion is NO_VIOLATION.",
        );
      }
      const uniqueTargets = new Set(input.sanctions.map(s => s.userId));
      if (uniqueTargets.size !== input.sanctions.length) {
        throw AppError.badRequest("Each user may only receive one sanction entry per resolution decision.");
      }

      const now = new Date();
      const snapshot = readSnapshotObject(row.preservedSnapshot);
      const existingSanctions = readSanctions(snapshot);
      const appliedSanctions: IntegritySanctionRecord[] = [];

      // Per-individual sanction execution — never auto-sanction whole teams
      for (const sanction of input.sanctions) {
        if (sanction.userId === actor.id) {
          throw AppError.badRequest("An administrator cannot apply an integrity sanction to themselves.");
        }
        const target = await tx.user.findUnique({
          where: { id: sanction.userId },
          select: { id: true, fullName: true, systemRole: true, accountStatus: true, isActive: true },
        });
        if (!target) throw AppError.notFound(`Target user ${sanction.userId} not found`);

        let nextAccountStatus: string | null = null;
        if (sanction.decisionType === "SUSPEND_ACCOUNT" || sanction.decisionType === "DISABLE_ACCOUNT") {
          const targetStatus = sanction.decisionType === "SUSPEND_ACCOUNT" ? "SUSPENDED" : "DISABLED";
          if (target.systemRole === "ADMIN" && target.accountStatus === "ACTIVE") {
            const activeAdmins = await tx.user.count({
              where: { systemRole: "ADMIN", accountStatus: "ACTIVE", isActive: true },
            });
            if (activeAdmins <= 1) {
              throw AppError.badRequest("Cannot suspend or disable the last active system administrator.");
            }
          }
          await tx.user.update({
            where: { id: target.id },
            data: {
              accountStatus: targetStatus,
              isActive: false,
              accountStatusReason: `[Integrity Case ${row.id.slice(0, 8)}] ${sanction.reason}`,
              accountStatusChangedAt: now,
              accountStatusChangedById: actor.id,
            },
          });
          await tx.refreshToken.updateMany({
            where: { userId: target.id, revokedAt: null },
            data: { revokedAt: now, revocationReason: targetStatus },
          });
          nextAccountStatus = targetStatus;
        }

        const record: IntegritySanctionRecord = {
          id: randomUUID(),
          userId: target.id,
          userName: target.fullName,
          decisionType: sanction.decisionType,
          reason: sanction.reason,
          appliedAt: now.toISOString(),
          appliedById: actor.id,
          expiresAt: sanction.expiresAt ?? null,
          accountStatusBefore: target.accountStatus,
          accountStatusAfter: nextAccountStatus ?? target.accountStatus,
          active: true,
        };
        appliedSanctions.push(record);

        await auditService.logRequired(tx, "integrity.sanction.applied", {
          userId: actor.id,
          targetTableName: "users",
          targetRecordId: target.id,
          details: {
            caseId: row.id,
            projectId: row.projectId,
            decisionType: sanction.decisionType,
            reason: sanction.reason,
            accountStatusBefore: target.accountStatus,
            accountStatusAfter: record.accountStatusAfter,
          },
        });

        await notificationService.create(
          {
            userId: target.id,
            type: "INTEGRITY_SANCTION_APPLIED",
            ...notificationText("projects.integrity_sanction_recorded", { caseTitle: row.title, decision: sanction.decisionType }),
            targetKind: "academic_profile",
            targetId: target.id,
            eventKey: `INTEGRITY_SANCTION:${row.id}:${record.id}:${target.id}`,
            emailStatus: "SKIPPED",
          },
          tx,
        );
      }

      snapshot.conclusion = input.conclusion;
      snapshot.sanctions = [...existingSanctions, ...appliedSanctions];
      if (input.releaseHold && snapshot.evidenceHold && typeof snapshot.evidenceHold === "object") {
        snapshot.evidenceHold = {
          ...(snapshot.evidenceHold as Record<string, unknown>),
          active: false,
          releasedAt: now.toISOString(),
          releasedById: actor.id,
          releaseReason: `Released upon case resolution: ${input.conclusion}`,
        };
      }

      const updated = await tx.researchIntegrityCase.update({
        where: { id: row.id },
        data: {
          status: input.resultingStatus,
          resolvedAt: now,
          resolvedById: actor.id,
          resolutionSummary: input.resolutionSummary,
          preservedSnapshot: jsonSnapshot(snapshot),
        },
      });

      await tx.researchIntegrityEvent.create({
        data: {
          caseId: row.id,
          projectId: row.projectId,
          actorId: actor.id,
          action: "RESOLVED",
          note: input.resolutionSummary,
          metadata: {
            conclusion: input.conclusion,
            status: input.resultingStatus,
            sanctionCount: appliedSanctions.length,
          },
        },
      });

      await researchLedgerService.record({
        tx,
        projectId: row.projectId,
        actorId: actor.id,
        eventType: "INTEGRITY_CASE_RESOLVED",
        resourceKind: "INTEGRITY_CASE",
        resourceId: row.id,
        reason: input.resolutionSummary,
        visibility: "PROJECT_TEAM",
        retentionClass: "SECURITY_AUDIT",
        metadata: {
          caseId: row.id,
          conclusion: input.conclusion,
          status: input.resultingStatus,
          sanctionedUserIds: appliedSanctions.map(s => s.userId),
        },
      });

      // Notify reporter of resolution
      if (row.reporterId !== actor.id) {
        await notificationService.create(
          {
            userId: row.reporterId,
            type: "INTEGRITY_CASE_RESOLVED",
            ...notificationText("projects.integrity_case_resolved", { caseTitle: row.title, decision: input.conclusion }),
            targetKind: "project",
            targetId: row.projectId,
            eventKey: `INTEGRITY_RESOLVED:${row.id}:${row.reporterId}`,
            emailStatus: "SKIPPED",
          },
          tx,
        );
      }

      return researchIntegrityService.hydrateCase(tx, project, updated, actor.id, "ADMIN");
    });
  },

  async submitAppeal(
    projectInput: string,
    actorInput: string,
    caseId: string,
    rawInput: z.infer<typeof submitAppealSchema>,
    systemRole?: string,
  ): Promise<ResearchIntegrityCaseView> {
    const input = submitAppealSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true, fullName: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Case not found");

    return db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      const project = await tx.project.findUniqueOrThrow({ where: { id: projectRow.id } });
      const row = await tx.researchIntegrityCase.findFirst({
        where: { id: caseId, projectId: project.id },
      });
      if (!row) throw AppError.notFound("Case not found");

      if (!["RESOLVED", "CLOSED"].includes(row.status)) {
        throw AppError.conflict("Appeals can only be submitted after a formal resolution has been recorded.");
      }

      const snapshot = readSnapshotObject(row.preservedSnapshot);
      const sanctions = readSanctions(snapshot);
      const appeals = readAppeals(snapshot);

      const isSanctioned = sanctions.some(s => s.userId === actorRow.id);
      const isInvolved = row.reporterId === actorRow.id || row.respondentUserId === actorRow.id || isSanctioned;
      if (!isInvolved) {
        throw AppError.forbidden("Only an involved or sanctioned party may appeal this integrity decision.");
      }

      if (appeals.some(a => a.appellantId === actorRow.id && a.status === "PENDING")) {
        throw AppError.conflict("You already have a pending appeal on this case.");
      }

      const now = new Date();
      const appeal: IntegrityAppealRecord = {
        id: randomUUID(),
        appellantId: actorRow.id,
        appellantName: actorRow.fullName,
        reason: input.reason,
        newEvidence: input.newEvidence || undefined,
        submittedAt: now.toISOString(),
        status: "PENDING",
      };

      snapshot.appeals = [...appeals, appeal];
      // Re-engage evidence preservation hold while appeal is pending
      snapshot.evidenceHold = {
        active: true,
        placedAt: now.toISOString(),
        placedById: actorRow.id,
        reason: `Automatic evidence hold while appeal ${appeal.id.slice(0, 8)} is under review`,
      };

      const updated = await tx.researchIntegrityCase.update({
        where: { id: row.id },
        data: {
          status: "ESCALATED",
          escalatedAt: now,
          preservedSnapshot: jsonSnapshot(snapshot),
        },
      });

      await tx.researchIntegrityEvent.create({
        data: {
          caseId: row.id,
          projectId: project.id,
          actorId: actorRow.id,
          action: "STATUS_CHANGED",
          note: `Appeal submitted: ${input.reason}`,
          metadata: { subtype: "APPEAL_SUBMITTED", appealId: appeal.id },
        },
      });

      await researchLedgerService.record({
        tx,
        projectId: project.id,
        actorId: actorRow.id,
        eventType: "INTEGRITY_APPEAL_SUBMITTED",
        resourceKind: "INTEGRITY_CASE",
        resourceId: row.id,
        reason: input.reason,
        visibility: "PROJECT_TEAM",
        retentionClass: "SECURITY_AUDIT",
        metadata: { caseId: row.id, appealId: appeal.id },
      });

      return researchIntegrityService.hydrateCase(tx, project, updated, actorRow.id, systemRole);
    });
  },

  async decideAppeal(
    caseId: string,
    appealId: string,
    actorInput: string,
    rawInput: z.infer<typeof adminDecideAppealSchema>,
  ): Promise<ResearchIntegrityCaseView> {
    const input = adminDecideAppealSchema.parse(rawInput);
    const db = getPrisma();
    const actor = await db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } });
    if (!actor) throw AppError.unauthorized();

    return db.$transaction(async tx => {
      const row = await tx.researchIntegrityCase.findUnique({ where: { id: caseId } });
      if (!row) throw AppError.notFound("Integrity case not found");
      const project = await tx.project.findUniqueOrThrow({
        where: { id: row.projectId },
        select: { id: true, title: true, ownerId: true, status: true, deletedAt: true },
      });

      if (row.reporterId === actor.id || row.respondentUserId === actor.id || project.ownerId === actor.id) {
        throw AppError.forbidden("Conflict of interest: an involved administrator cannot adjudicate this appeal.");
      }

      // Enforce independent appeal reviewer when more than one active admin exists
      if (row.resolvedById && row.resolvedById === actor.id) {
        const activeAdmins = await tx.user.count({
          where: { systemRole: "ADMIN", accountStatus: "ACTIVE", isActive: true },
        });
        if (activeAdmins > 1) {
          throw AppError.forbidden(
            "Separation of duties: this appeal must be reviewed by an independent administrator who did not issue the original resolution.",
          );
        }
      }

      const snapshot = readSnapshotObject(row.preservedSnapshot);
      const appeals = readAppeals(snapshot);
      const appealIndex = appeals.findIndex(a => a.id === appealId);
      const targetAppeal = appealIndex >= 0 ? appeals[appealIndex] : undefined;
      if (!targetAppeal) throw AppError.notFound("Appeal not found");
      if (targetAppeal.status !== "PENDING") {
        throw AppError.conflict("This appeal has already been decided.");
      }

      const now = new Date();
      let accountRestored = false;
      const shouldOverturnSanctions = input.decision === "OVERTURNED" || input.restoreAccount;

      if (shouldOverturnSanctions) {
        const sanctions = readSanctions(snapshot);
        let modifiedAny = false;
        const updatedSanctions = sanctions.map(s => {
          if (s.userId === targetAppeal.appellantId && s.active) {
            modifiedAny = true;
            return {
              ...s,
              active: false,
              overturnedAt: now.toISOString(),
              overturnedById: actor.id,
              overturnNote: input.decisionNote,
            };
          }
          return s;
        });
        snapshot.sanctions = updatedSanctions;

        if (modifiedAny) {
          // Check other integrity cases for active account sanctions on this user (bounded query)
          const otherCases = await tx.researchIntegrityCase.findMany({
            where: {
              id: { not: row.id },
              status: { in: ["RESOLVED", "CLOSED", "UNDER_REVIEW", "ESCALATED"] },
            },
            take: 200,
            orderBy: { updatedAt: "desc" },
            select: { id: true, preservedSnapshot: true },
          });
          const hasOtherActiveSanction = otherCases.some(c =>
            hasActiveAccountSanctionInSnapshot(c.preservedSnapshot, targetAppeal.appellantId),
          );

          if (!hasOtherActiveSanction) {
            const appellantUser = await tx.user.findUnique({
              where: { id: targetAppeal.appellantId },
              select: { id: true, accountStatus: true },
            });
            if (appellantUser && appellantUser.accountStatus !== "ACTIVE") {
              await tx.user.update({
                where: { id: appellantUser.id },
                data: {
                  accountStatus: "ACTIVE",
                  isActive: true,
                  accountStatusReason: `Restored after integrity appeal ${appealId.slice(0, 8)} (${input.decision})`,
                  accountStatusChangedAt: now,
                  accountStatusChangedById: actor.id,
                },
              });
              accountRestored = true;
              await auditService.logRequired(tx, "integrity.appeal.account_restored", {
                userId: actor.id,
                targetTableName: "users",
                targetRecordId: appellantUser.id,
                details: { caseId: row.id, appealId, decision: input.decision, note: input.decisionNote },
              });
            }
          } else {
            await auditService.logRequired(tx, "integrity.appeal.restore_deferred_other_sanction", {
              userId: actor.id,
              targetTableName: "users",
              targetRecordId: targetAppeal.appellantId,
              details: { caseId: row.id, appealId, reason: "User still has another active account-level sanction on a separate integrity case" },
            });
          }
        }
      }

      const updatedAppeal: IntegrityAppealRecord = {
        ...targetAppeal,
        status: input.decision,
        decidedById: actor.id,
        decidedAt: now.toISOString(),
        decisionNote: input.decisionNote,
        accountRestored,
      };
      const nextAppeals = [...appeals];
      nextAppeals[appealIndex] = updatedAppeal;
      snapshot.appeals = nextAppeals;

      const hasOtherPendingAppeals = nextAppeals.some(a => a.status === "PENDING");
      const updated = await tx.researchIntegrityCase.update({
        where: { id: row.id },
        data: {
          status: hasOtherPendingAppeals ? "UNDER_REVIEW" : "RESOLVED",
          preservedSnapshot: jsonSnapshot(snapshot),
        },
      });

      await tx.researchIntegrityEvent.create({
        data: {
          caseId: row.id,
          projectId: row.projectId,
          actorId: actor.id,
          action: "STATUS_CHANGED",
          note: `Appeal ${input.decision.toLowerCase()}: ${input.decisionNote}`,
          metadata: {
            subtype: "APPEAL_DECIDED",
            appealId,
            decision: input.decision,
            accountRestored,
          },
        },
      });

      await auditService.logRequired(tx, "integrity.appeal.decided", {
        userId: actor.id,
        targetTableName: "research_integrity_cases",
        targetRecordId: row.id,
        details: { appealId, decision: input.decision, accountRestored, note: input.decisionNote },
      });

      await notificationService.create(
        {
          userId: targetAppeal.appellantId,
          type: "INTEGRITY_APPEAL_DECIDED",
          ...notificationText("projects.integrity_appeal_decided", { caseTitle: row.title, decision: input.decision.toLowerCase() }),
          targetKind: "project",
          targetId: row.projectId,
          eventKey: `INTEGRITY_APPEAL_DECIDED:${row.id}:${appealId}:${targetAppeal.appellantId}`,
          emailStatus: "SKIPPED",
        },
        tx,
      );

      return researchIntegrityService.hydrateCase(tx, project, updated, actor.id, "ADMIN");
    });
  },
};
