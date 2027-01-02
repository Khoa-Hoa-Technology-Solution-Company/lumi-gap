import { notificationText } from "../notifications/notification-messages.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  ResearchCompletionOutcome,
  ResearchCompletionReadiness,
  ResearchCompletionRecordView,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { publishMemberRevoked } from "../workspaces/manuscript-events.js";
import { terminateMentorRelationshipTx } from "./mentor-offboarding.js";
import { getProjectPurgeHoldStatus } from "./project-purge.js";
import { assertActiveProjectAccount, authorizeProjectTransaction, lockProjectAccounts } from "./project-transaction.js";
import { researchOutputService } from "./research-output.service.js";
import { researchPublicationOutcomeService } from "./research-publication-outcome.service.js";
import { jsonSnapshot, workspaceId, workspacePeople } from "./workspace-access.js";

const COMPLETION_OUTCOMES = [
  "COMPLETED",
  "COMPLETED_PUBLISHED",
  "COMPLETED_UNDER_REVIEW",
  "COMPLETED_UNPUBLISHED",
  "COMPLETED_INTERNAL_OUTPUT",
  "PAUSED",
  "ENDED_INCOMPLETE",
] as const satisfies readonly ResearchCompletionOutcome[];

export const completeProjectSchema = z
  .object({
    outcome: z.enum(COMPLETION_OUTCOMES).optional().default("COMPLETED"),
    summary: z.string().trim().max(4000).optional().default(""),
    archiveImmediately: z.boolean().optional().default(false),
    limitations: z.string().trim().max(4000).optional(),
    expectedVersion: z.number().int().positive().optional(),
    clientKey: z.string().uuid().optional(),
  })
  .strict();

export const reopenProjectSchema = z
  .object({
    reason: z.string().trim().max(2000).optional().default(""),
  })
  .strict();

export const mentorshipCloseoutSchema = z
  .object({
    completionKind: z.enum(["COMPLETED", "ENDED_EARLY"]),
    finalNote: z.string().trim().max(3000).optional().default(""),
  })
  .strict();

export const researchCloseoutService = {
  async getCompletionReadiness(
    projectInput: string,
    actorInput: string,
    _systemRole?: string,
  ): Promise<ResearchCompletionReadiness> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || projectRow.deletedAt || !actorRow || projectRow.ownerId !== actorRow.id) throw AppError.notFound("Project not found");
    await authorizeProjectTransaction(db, projectRow.id, actorRow.id);

    const [
      outputs,
      attempts,
      manuscriptCount,
      finalizedSnapshotCount,
      verifiedAttributionCount,
      contributionCount,
      pendingContributionCount,
      incompleteTaskCount,
      mentorships,
      openIntegrityCaseCount,
      purgeHold,
      completionEvents,
    ] = await Promise.all([
      researchOutputService.list(projectRow.id, actorRow.id),
      researchPublicationOutcomeService.listAttempts(projectRow.id, actorRow.id),
      db.draftWorkspace.count({ where: { projectId: projectRow.id, writingMode: "LATEX", deletedAt: null } }),
      db.manuscriptSnapshot.count({ where: { projectId: projectRow.id } }),
      db.manuscriptAttributionCheck.count({ where: { projectId: projectRow.id, status: "VERIFIED" } }),
      db.projectContributionProposal.count({ where: { projectId: projectRow.id } }),
      db.projectContributionProposal.count({
        where: { projectId: projectRow.id, status: { in: ["PENDING", "PENDING_CONFIRMATION", "SUBMITTED", "NEEDS_CHANGES", "DISPUTED"] } },
      }),
      db.projectTask.count({ where: { projectId: projectRow.id, deletedAt: null, status: { not: "DONE" } } }),
      db.mentorRelationship.findMany({ where: { projectId: projectRow.id }, select: { status: true } }),
      db.researchIntegrityCase.count({
        where: {
          projectId: projectRow.id,
          status: { in: ["REPORTED", "CONTAINED", "UNDER_REVIEW", "ESCALATED"] },
        },
      }),
      db.$transaction(tx => getProjectPurgeHoldStatus(tx, projectRow.id)),
      db.researchEvidenceEvent.findMany({
        where: {
          projectId: projectRow.id,
          eventType: { in: ["RESEARCH_COMPLETION_RECORDED", "RESEARCH_PROJECT_REOPENED"] },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
      }),
    ]);

    const activeMentorshipCount = mentorships.filter(m => m.status === "ACTIVE").length;
    const completedMentorshipCount = mentorships.filter(m => m.status !== "ACTIVE").length;
    const publishedCount = attempts.filter(a => a.status === "PUBLISHED").length;

    const people = await workspacePeople(db, completionEvents.flatMap(event => event.actorId ? [event.actorId] : []));
    const completionHistory: ResearchCompletionRecordView[] = [];
    let reopen: typeof completionEvents[number] | undefined;
    for (const event of completionEvents) {
      if (event.eventType === "RESEARCH_PROJECT_REOPENED") {
        reopen = event;
        continue;
      }
      const meta = (event.metadata ?? {}) as Record<string, unknown>;
      const recorder = event.actorId ? people.get(event.actorId) : undefined;
      const reopener = reopen?.actorId ? people.get(reopen.actorId) : undefined;
      completionHistory.push({
        id: String(meta.recordId ?? event.id), projectId: projectRow.id,
        outcome: (meta.outcome as ResearchCompletionOutcome) ?? "COMPLETED_UNPUBLISHED",
        summary: String(meta.summary ?? event.reason ?? ""),
        limitations: typeof meta.limitations === "string" ? meta.limitations : null,
        recordedBy: { id: event.actorId ?? "", name: recorder?.name ?? "Owner" },
        recordedAt: event.createdAt.toISOString(),
        projectStatusAfter: String(meta.projectStatusAfter ?? projectRow.status),
        outputCount: Number(meta.outputCount ?? outputs.length),
        finalizedSnapshotCount: Number(meta.finalizedSnapshotCount ?? finalizedSnapshotCount),
        openIntegrityCaseCountAtRecord: Number(meta.openIntegrityCaseCountAtRecord ?? 0),
        pendingContributionCountAtRecord: Number(meta.pendingContributionCountAtRecord ?? 0),
        publicationStatusSummary: String(meta.publicationStatusSummary ?? "Not published"),
        reopenedAt: reopen?.createdAt.toISOString() ?? null,
        reopenedBy: reopener ?? null,
        reopenReason: reopen?.reason?.trim() ? reopen.reason : null,
      });
      reopen = undefined;
    }
    const latestCompletionRecord = completionHistory[0] ?? null;

    const notices: string[] = [];
    if (pendingContributionCount > 0) {
      notices.push(
        `${pendingContributionCount} pending or disputed contribution record(s) will be preserved for continued review after completion.`,
      );
    }
    if (openIntegrityCaseCount > 0) {
      notices.push(
        `${openIntegrityCaseCount} open integrity case(s) remain active and protected by evidence hold even after project completion or archive.`,
      );
    }
    if (publishedCount === 0 && attempts.length > 0) {
      notices.push("You can complete this project while publication review is still in progress and update DOI/status later.");
    }

    return {
      projectId: projectRow.id,
      projectTitle: projectRow.title,
      projectStatus: projectRow.status,
      outputCount: outputs.length,
      manuscriptCount,
      finalizedSnapshotCount,
      verifiedAttributionCount,
      contributionCount,
      pendingContributionCount,
      incompleteTaskCount,
      activeMentorshipCount,
      completedMentorshipCount,
      publicationAttemptCount: attempts.length,
      publishedCount,
      openIntegrityCaseCount,
      purgeHoldBlocked: purgeHold.blocked,
      latestCompletionRecord,
      completionHistory,
      notices,
    };
  },

  async completeProject(
    projectInput: string,
    actorInput: string,
    rawInput: z.infer<typeof completeProjectSchema>,
  ): Promise<ResearchCompletionRecordView> {
    const input = completeProjectSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true, fullName: true } }),
    ]);
    if (!projectRow || projectRow.deletedAt || !actorRow) throw AppError.notFound("Project not found");
    if (projectRow.ownerId !== actorRow.id) {
      throw AppError.forbidden("Only the project owner can record project completion.");
    }

    const readiness = await this.getCompletionReadiness(projectRow.id, actorRow.id);
    if (input.archiveImmediately || input.outcome === "PAUSED") throw AppError.conflict("Pause or archive the project separately in project management");
    const outcome: ResearchCompletionOutcome = input.outcome === "ENDED_INCOMPLETE" ? "ENDED_INCOMPLETE" : "COMPLETED";
    const nextStatus = "COMPLETED";
    const recordId = input.clientKey ?? randomUUID();
    const now = new Date();
    const pubSummary =
      readiness.publishedCount > 0
        ? `${readiness.publishedCount} published`
        : readiness.publicationAttemptCount > 0
          ? `${readiness.publicationAttemptCount} submission attempt(s) in progress`
          : "Not published";

    const retryRecord = await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      const { project, role } = await authorizeProjectTransaction(tx, projectRow.id, actorRow.id);
      if (role !== "OWNER") throw AppError.forbidden("Only the project owner can record completion");
      if (input.clientKey) {
        const prior = await tx.researchEvidenceEvent.findFirst({ where: {
          projectId: project.id, actorId: actorRow.id, eventType: "RESEARCH_COMPLETION_RECORDED",
          metadata: { path: ["recordId"], equals: recordId },
        } });
        if (prior) {
          const meta = prior.metadata as Omit<ResearchCompletionRecordView, "id" | "recordedAt" | "recordedBy" | "projectId">;
          if (meta.summary !== input.summary || meta.outcome !== outcome || meta.limitations !== (input.limitations || null)) {
            throw AppError.conflict("This completion request key was used with different data");
          }
          return { ...meta, id: recordId, projectId: project.id, recordedAt: prior.createdAt.toISOString(), recordedBy: { id: actorRow.id, name: actorRow.fullName } };
        }
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== project.version) throw AppError.conflict("Project status has changed");
      if (!["ACTIVE", "PLANNING", "ON_HOLD"].includes(project.status)) throw AppError.conflict("Reopen the project before recording another completion");
      await tx.project.update({ where: { id: project.id }, data: { status: nextStatus, mentorshipDiscovery: "CLOSED", version: { increment: 1 } } });
      await tx.mentorshipRequest.updateMany({
        where: { projectId: project.id, status: "PENDING" },
        data: { status: "CANCELED_BY_PROJECT", respondedAt: now },
      });

      await tx.projectActivity.create({
        data: {
          projectId: projectRow.id,
          actorId: actorRow.id,
          type: outcome === "ENDED_INCOMPLETE" ? "PROJECT_ENDED_EARLY" : "PROJECT_COMPLETED",
          metadata: {
            recordId,
            outcome,
            projectStatusAfter: nextStatus,
          },
        },
      });

      await tx.researchEvidenceEvent.create({ data: {
        projectId: projectRow.id, actorId: actorRow.id, eventType: "RESEARCH_COMPLETION_RECORDED",
        resourceKind: "PROJECT", resourceId: projectRow.id, visibility: "PROJECT_TEAM", retentionClass: "ATTRIBUTION_RECORD",
        createdAt: now,
        metadata: jsonSnapshot({
          recordId, outcome, summary: input.summary, limitations: input.limitations || null, projectStatusAfter: nextStatus,
          outputCount: readiness.outputCount, finalizedSnapshotCount: readiness.finalizedSnapshotCount,
          openIntegrityCaseCountAtRecord: readiness.openIntegrityCaseCount, pendingContributionCountAtRecord: readiness.pendingContributionCount,
          publicationStatusSummary: pubSummary,
        }),
      } });

      const [members, activeMentors] = await Promise.all([
        tx.projectMember.findMany({
          where: { projectId: projectRow.id, status: "ACTIVE" },
          select: { userId: true },
        }),
        tx.mentorRelationship.findMany({
          where: { projectId: projectRow.id, status: "ACTIVE" },
          select: { mentorUserId: true },
        }),
      ]);
      for (const m of members) {
        if (m.userId === actorRow.id) continue;
        await notificationService.create(
          {
            userId: m.userId,
            type: "PROJECT_COMPLETED",
            ...notificationText("projects.research_closed", { project: projectRow.title, status: nextStatus, outcome }),
            targetKind: "project",
            targetId: projectRow.id,
            eventKey: `PROJ_COMPLETED:${recordId}:${m.userId}`,
            emailStatus: "SKIPPED",
          },
          tx,
        );
      }
      const uniqueMentorIds = [...new Set(activeMentors.map(r => r.mentorUserId))];
      for (const mentorUserId of uniqueMentorIds) {
        if (mentorUserId === actorRow.id) continue;
        await notificationService.create(
          {
            userId: mentorUserId,
            type: "PROJECT_COMPLETED",
            ...notificationText("mentorship.project_closed_slot_released", { project: projectRow.title, status: nextStatus }),
            targetKind: "project",
            targetId: projectRow.id,
            eventKey: `MENTOR_PROJ_COMPLETED:${recordId}:${mentorUserId}`,
            emailStatus: "SKIPPED",
          },
          tx,
        );
      }
    });

    if (retryRecord) return retryRecord;
    return {
      id: recordId,
      projectId: projectRow.id,
      outcome,
      summary: input.summary,
      limitations: input.limitations || null,
      recordedBy: { id: actorRow.id, name: actorRow.fullName },
      recordedAt: now.toISOString(),
      projectStatusAfter: nextStatus,
      outputCount: readiness.outputCount,
      finalizedSnapshotCount: readiness.finalizedSnapshotCount,
      openIntegrityCaseCountAtRecord: readiness.openIntegrityCaseCount,
      pendingContributionCountAtRecord: readiness.pendingContributionCount,
      publicationStatusSummary: pubSummary,
    };
  },

  async reopenProject(
    projectInput: string,
    actorInput: string,
    rawInput: z.infer<typeof reopenProjectSchema>,
  ): Promise<{ projectId: string; status: "ACTIVE"; reopenedAt: string; reason: string }> {
    const input = reopenProjectSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || projectRow.deletedAt || !actorRow) throw AppError.notFound("Project not found");
    if (projectRow.ownerId !== actorRow.id) {
      throw AppError.forbidden("Only the project owner can reopen a completed or archived project.");
    }
    const now = new Date();
    await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      const { project, role } = await authorizeProjectTransaction(tx, projectRow.id, actorRow.id);
      if (role !== "OWNER") throw AppError.forbidden("Only the project owner can reopen the project");
      if (!["COMPLETED", "ON_HOLD"].includes(project.status)) {
        throw AppError.conflict("Only completed or paused projects can be reopened. Restore an archived project first.");
      }
      await tx.project.update({
        where: { id: project.id },
        data: { status: "ACTIVE", archivedAt: null, version: { increment: 1 } },
      });
      await tx.projectActivity.create({
        data: {
          projectId: projectRow.id,
          actorId: actorRow.id,
          type: "PROJECT_REOPENED",
          metadata: { previousStatus: project.status, reason: input.reason },
        },
      });
      // Preserves all prior completion records, official snapshots, and publication records!
      await researchLedgerService.record({
        tx,
        projectId: projectRow.id,
        actorId: actorRow.id,
        eventType: "RESEARCH_PROJECT_REOPENED",
        resourceKind: "PROJECT",
        resourceId: projectRow.id,
        reason: input.reason || undefined,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: { previousStatus: project.status },
      });
    });

    return {
      projectId: projectRow.id,
      status: "ACTIVE",
      reopenedAt: now.toISOString(),
      reason: input.reason,
    };
  },

  async closeoutMentorship(
    projectInput: string,
    relationshipId: string,
    actorInput: string,
    rawInput: z.infer<typeof mentorshipCloseoutSchema>,
  ): Promise<{
    relationshipId: string;
    completionKind: "COMPLETED" | "ENDED_EARLY";
    closedAt: string;
    summary: { feedbackCount: number; agreementCount: number; preservedContributionNote: string };
  }> {
    const input = mentorshipCloseoutSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true, fullName: true } }),
    ]);
    if (!projectRow || projectRow.deletedAt || !actorRow) throw AppError.notFound("Project not found");

    const now = new Date();
    const result = await db.$transaction(async tx => {
      const where = { id: relationshipId, projectId: projectRow.id };
      const candidate = await tx.mentorRelationship.findFirst({ where, select: { mentorUserId: true } });
      if (!candidate) throw AppError.notFound("Mentorship relationship not found");
      await lockProjectAccounts(tx, [actorRow.id, candidate.mentorUserId, projectRow.ownerId], projectRow.id);
      await assertActiveProjectAccount(tx, actorRow.id);
      const [rel, liveProject] = await Promise.all([
        tx.mentorRelationship.findFirst({ where }),
        tx.project.findUnique({ where: { id: projectRow.id } }),
      ]);
      if (!rel || !liveProject || liveProject.deletedAt) throw AppError.notFound("Mentorship relationship not found");
      if (rel.status !== "ACTIVE") {
        throw AppError.conflict("This mentorship relationship is already closed.");
      }

      const isOwner = liveProject.ownerId === actorRow.id;
      const isMentor = rel.mentorUserId === actorRow.id;
      if (!isOwner && !isMentor) {
        throw AppError.forbidden("Only the project owner or assigned mentor can close out mentorship.");
      }

      const access = await tx.mentorAccess.findFirst({
        where: { projectId: projectRow.id, mentorUserId: rel.mentorUserId,
          OR: [{ relationshipId: rel.id }, { relationshipId: null, requestId: rel.sourceRequestId }] },
      });
      const [feedbackCount, agreementCount] = await Promise.all([
        tx.mentorFeedback.count({ where: { projectId: projectRow.id, authorId: rel.mentorUserId,
          accessId: { in: access ? [access.id] : [] } } }),
        tx.mentorAgreement.count({ where: { projectId: projectRow.id, accessId: { in: access ? [access.id] : [] } } }),
      ]);

      const reasonPrefix =
        input.completionKind === "COMPLETED"
          ? "Mentorship scope completed"
          : "Mentorship ended early";
      const fullReason = input.finalNote ? `${reasonPrefix}: ${input.finalNote}` : reasonPrefix;

      await terminateMentorRelationshipTx({
        tx,
        project: liveProject,
        relationship: rel,
        access,
        actorId: actorRow.id,
        reason: fullReason,
      });

      await researchLedgerService.record({
        tx,
        projectId: projectRow.id,
        actorId: actorRow.id,
        eventType: "MENTORSHIP_CLOSEOUT_RECORDED",
        resourceKind: "MENTOR_RELATIONSHIP",
        resourceId: rel.id,
        reason: fullReason,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: {
          completionKind: input.completionKind,
          mentorUserId: rel.mentorUserId,
          feedbackCount,
          agreementCount,
          contributionsPreserved: true,
          autoAuthorshipGranted: false,
        },
      });

      return { mentorUserId: rel.mentorUserId, feedbackCount, agreementCount };
    });

    publishMemberRevoked({
      projectId: projectRow.id,
      userId: result.mentorUserId,
    });

    return {
      relationshipId,
      completionKind: input.completionKind,
      closedAt: now.toISOString(),
      summary: {
        feedbackCount: result.feedbackCount,
        agreementCount: result.agreementCount,
        preservedContributionNote:
          "All mentor feedback, agreements, contribution records, authorship review rights, and integrity reporting rights remain preserved.",
      },
    };
  },
};
