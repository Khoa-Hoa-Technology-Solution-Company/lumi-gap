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
import { notificationText } from "../notifications/notification-messages.js";
import { publishMemberRevoked } from "../workspaces/manuscript-events.js";
import { terminateMentorRelationshipTx } from "./mentor-offboarding.js";
import { getProjectPurgeHoldStatus } from "./project-purge.js";
import { lockProjectAccounts } from "./project-transaction.js";
import { researchOutputService } from "./research-output.service.js";
import { researchPublicationOutcomeService } from "./research-publication-outcome.service.js";
import { workspaceId, workspacePeople } from "./workspace-access.js";

const COMPLETION_OUTCOMES = [
  "COMPLETED_PUBLISHED",
  "COMPLETED_UNDER_REVIEW",
  "COMPLETED_UNPUBLISHED",
  "COMPLETED_INTERNAL_OUTPUT",
  "PAUSED",
  "ENDED_INCOMPLETE",
] as const satisfies readonly ResearchCompletionOutcome[];

export const completeProjectSchema = z
  .object({
    outcome: z.enum(COMPLETION_OUTCOMES),
    summary: z.string().trim().min(5).max(4000),
    archiveImmediately: z.boolean().optional().default(false),
  })
  .strict();

export const reopenProjectSchema = z
  .object({
    reason: z.string().trim().min(5).max(2000),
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
    systemRole?: string,
  ): Promise<ResearchCompletionReadiness> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    if (systemRole !== "ADMIN") {
      const [member, period, mentor] = await Promise.all([
        db.projectMember.findUnique({
          where: { projectId_userId: { projectId: projectRow.id, userId: actorRow.id } },
        }),
        db.projectMembershipPeriod.findFirst({
          where: { projectId: projectRow.id, userId: actorRow.id },
          select: { id: true },
        }),
        db.mentorRelationship.findFirst({
          where: { projectId: projectRow.id, mentorUserId: actorRow.id },
          select: { id: true },
        }),
      ]);
      if (projectRow.ownerId !== actorRow.id && !member && !period && !mentor) {
        throw AppError.notFound("Project not found");
      }
    }

    const [
      outputs,
      attempts,
      manuscriptCount,
      finalizedSnapshotCount,
      verifiedAttributionCount,
      contributionCount,
      pendingContributionCount,
      mentorships,
      openIntegrityCaseCount,
      purgeHold,
      completionEvents,
    ] = await Promise.all([
      researchOutputService.list(projectRow.id, actorRow.id, {}, systemRole),
      researchPublicationOutcomeService.listAttempts(projectRow.id, actorRow.id, systemRole),
      db.draftWorkspace.count({ where: { projectId: projectRow.id, writingMode: "LATEX", deletedAt: null } }),
      db.manuscriptSnapshot.count({ where: { projectId: projectRow.id } }),
      db.manuscriptAttributionCheck.count({ where: { projectId: projectRow.id, status: "VERIFIED" } }),
      db.projectContributionProposal.count({ where: { projectId: projectRow.id } }),
      db.projectContributionProposal.count({
        where: { projectId: projectRow.id, status: { in: ["PENDING", "NEEDS_CHANGES", "DISPUTED"] } },
      }),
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
        take: 10,
      }),
    ]);

    const activeMentorshipCount = mentorships.filter(m => m.status === "ACTIVE").length;
    const completedMentorshipCount = mentorships.filter(m => m.status !== "ACTIVE").length;
    const publishedCount = attempts.filter(a => a.status === "PUBLISHED").length;

    const latestCompletionEv = completionEvents.find(e => e.eventType === "RESEARCH_COMPLETION_RECORDED");
    const latestReopenEv = completionEvents.find(
      e =>
        e.eventType === "RESEARCH_PROJECT_REOPENED" &&
        (!latestCompletionEv || e.createdAt.getTime() >= latestCompletionEv.createdAt.getTime()),
    );

    let latestCompletionRecord: ResearchCompletionRecordView | null = null;
    if (latestCompletionEv) {
      const meta = (latestCompletionEv.metadata ?? {}) as Record<string, unknown>;
      const people = await workspacePeople(
        db,
        [latestCompletionEv.actorId, latestReopenEv?.actorId].filter((id): id is string => Boolean(id)),
      );
      const recorder = latestCompletionEv.actorId ? people.get(latestCompletionEv.actorId) : undefined;
      const reopener = latestReopenEv?.actorId ? people.get(latestReopenEv.actorId) : undefined;
      latestCompletionRecord = {
        id: String(meta.recordId ?? latestCompletionEv.id),
        projectId: projectRow.id,
        outcome: (meta.outcome as ResearchCompletionOutcome) ?? "COMPLETED_UNPUBLISHED",
        summary: String(meta.summary ?? latestCompletionEv.reason ?? ""),
        recordedBy: { id: latestCompletionEv.actorId ?? "", name: recorder?.name ?? "Owner" },
        recordedAt: latestCompletionEv.createdAt.toISOString(),
        projectStatusAfter: String(meta.projectStatusAfter ?? projectRow.status),
        outputCount: Number(meta.outputCount ?? outputs.length),
        finalizedSnapshotCount: Number(meta.finalizedSnapshotCount ?? finalizedSnapshotCount),
        openIntegrityCaseCountAtRecord: Number(meta.openIntegrityCaseCountAtRecord ?? 0),
        pendingContributionCountAtRecord: Number(meta.pendingContributionCountAtRecord ?? 0),
        publicationStatusSummary: String(meta.publicationStatusSummary ?? "Not published"),
        reopenedAt: latestReopenEv?.createdAt.toISOString() ?? null,
        reopenedBy: reopener ? { id: reopener.id, name: reopener.name } : null,
        reopenReason: latestReopenEv?.reason ?? null,
      };
    }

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
      activeMentorshipCount,
      completedMentorshipCount,
      publicationAttemptCount: attempts.length,
      publishedCount,
      openIntegrityCaseCount,
      purgeHoldBlocked: purgeHold.blocked,
      latestCompletionRecord,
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
    const nextStatus = input.archiveImmediately
      ? "ARCHIVED"
      : input.outcome === "PAUSED"
        ? "ON_HOLD"
        : "COMPLETED";
    const recordId = randomUUID();
    const now = new Date();
    const pubSummary =
      readiness.publishedCount > 0
        ? `${readiness.publishedCount} published`
        : readiness.publicationAttemptCount > 0
          ? `${readiness.publicationAttemptCount} submission attempt(s) in progress`
          : "Not published";

    await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      await tx.project.update({
        where: { id: projectRow.id },
        data: {
          status: nextStatus,
          ...(nextStatus === "ARCHIVED" ? { archivedAt: now, mentorshipDiscovery: "CLOSED" } : {}),
          version: { increment: 1 },
        },
      });

      await tx.projectActivity.create({
        data: {
          projectId: projectRow.id,
          actorId: actorRow.id,
          type: "PROJECT_COMPLETED",
          metadata: {
            recordId,
            outcome: input.outcome,
            projectStatusAfter: nextStatus,
          },
        },
      });

      // Immutable Research Completion Record — NEVER closes open integrity cases or deletes pending contributions!
      await researchLedgerService.record({
        tx,
        projectId: projectRow.id,
        actorId: actorRow.id,
        eventType: "RESEARCH_COMPLETION_RECORDED",
        resourceKind: "PROJECT",
        resourceId: projectRow.id,
        reason: input.summary,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: {
          recordId,
          outcome: input.outcome,
          summary: input.summary,
          projectStatusAfter: nextStatus,
          outputCount: readiness.outputCount,
          finalizedSnapshotCount: readiness.finalizedSnapshotCount,
          openIntegrityCaseCountAtRecord: readiness.openIntegrityCaseCount,
          pendingContributionCountAtRecord: readiness.pendingContributionCount,
          publicationStatusSummary: pubSummary,
        },
      });

      const members = await tx.projectMember.findMany({
        where: { projectId: projectRow.id, status: "ACTIVE" },
        select: { userId: true },
      });
      for (const m of members) {
        if (m.userId === actorRow.id) continue;
        await notificationService.create(
          {
            userId: m.userId,
            type: "PROJECT_COMPLETED",
            ...notificationText("projects.research_closed", { project: projectRow.title, status: nextStatus, outcome: input.outcome }),
            targetKind: "project",
            targetId: projectRow.id,
            eventKey: `PROJ_COMPLETED:${recordId}:${m.userId}`,
            emailStatus: "SKIPPED",
          },
          tx,
        );
      }
    });

    return {
      id: recordId,
      projectId: projectRow.id,
      outcome: input.outcome,
      summary: input.summary,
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
    if (!["COMPLETED", "ARCHIVED", "ON_HOLD"].includes(projectRow.status)) {
      throw AppError.conflict("Only completed, paused, or archived projects can be reopened.");
    }

    const now = new Date();
    await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      await tx.project.update({
        where: { id: projectRow.id },
        data: { status: "ACTIVE", archivedAt: null, version: { increment: 1 } },
      });
      await tx.projectActivity.create({
        data: {
          projectId: projectRow.id,
          actorId: actorRow.id,
          type: "PROJECT_REOPENED",
          metadata: { previousStatus: projectRow.status, reason: input.reason },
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
        reason: input.reason,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: { previousStatus: projectRow.status },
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
      const rel = await tx.mentorRelationship.findFirst({
        where: { id: relationshipId, projectId: projectRow.id },
      });
      if (!rel) throw AppError.notFound("Mentorship relationship not found");
      if (rel.status !== "ACTIVE") {
        throw AppError.conflict("This mentorship relationship is already closed.");
      }

      const isOwner = projectRow.ownerId === actorRow.id;
      const isMentor = rel.mentorUserId === actorRow.id;
      if (!isOwner && !isMentor) {
        throw AppError.forbidden("Only the project owner or assigned mentor can close out mentorship.");
      }

      const [feedbackCount, agreementCount, access] = await Promise.all([
        tx.mentorFeedback.count({ where: { projectId: projectRow.id, authorId: rel.mentorUserId } }),
        tx.mentorAgreement.count({ where: { projectId: projectRow.id } }),
        tx.mentorAccess.findFirst({ where: { projectId: projectRow.id, mentorUserId: rel.mentorUserId } }),
      ]);

      const reasonPrefix =
        input.completionKind === "COMPLETED"
          ? "Mentorship scope completed"
          : "Mentorship ended early";
      const fullReason = input.finalNote ? `${reasonPrefix}: ${input.finalNote}` : reasonPrefix;

      await lockProjectAccounts(tx, [actorRow.id, rel.mentorUserId, projectRow.ownerId], projectRow.id);
      const liveProject = await tx.project.findUniqueOrThrow({ where: { id: projectRow.id } });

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
