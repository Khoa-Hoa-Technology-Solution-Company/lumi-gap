import { publishedScreeningRounds } from "./screening-effective.js";
import { getDiscussionTiming, roundsWithBallots } from "./screening-context.js";
import { evidenceEligibility } from "./evidence-eligibility.js";
import { batchProjectManuscriptUsage } from "../workspaces/manuscript-citation-usage.js";
import { proposeUnresolvedClosure, respondUnresolvedClosure, updateConsensusEvaluation, maintainProjectConsensus, consensusPending, usesTwoReviewerConsensus } from "./screening-consensus.js";
import { invalidateDependentStages } from "./screening-reopen.js";
import { evaluatePaperFullTextStatus, screeningFullTextAvailable } from "./screening-fulltext.js";
import { screeningCaseService } from "./screening-case.service.js";
import { reconcileScreeningObligations, screeningObligationDtos } from "./screening-obligations.js";
import { acceptedScreeningPapers } from "./screening-accepted.js";
import { screeningWorkPapers } from "./screening-work-papers.js";
import { latestCase, caseReady, caseView, closeCase, ensureAssignment } from "./screening-case-context.js";
import { screeningClassification, validateResolutionEvidence, notifyScreeningParticipants } from "./screening-resolution-context.js";
import { checkProposerEligibility, assertScreeningCapacity, occupiedScreeningSlot, claimScreeningSlot, screeningQueue, expireScreeningClaims, claimGraceEndsAt, CLAIM_HOURS, CLAIM_GRACE_HOURS, MAX_ACTIVE_QUEUE_CLAIMS, MAX_CLAIM_EXTENSIONS, countActiveTimedQueueClaims, countClaimExtensions, countClaimExtensionsByRound } from "./screening-slots.js";
import { evaluateRescreenGovernance, describeRescreenRestrictions, loadPendingRescreenProposal, listPendingRescreenProposals, RESCREEN_PROPOSAL_CREATED_AUDIT, RESCREEN_PROPOSAL_APPROVED_AUDIT, RESCREEN_PROPOSAL_DECLINED_AUDIT } from "./screening-rescreen-policy.js";
import { initializePaperScreening } from "./screening-bootstrap.js";
import { notifyAssignedReviewers, notifyReviewSubmitted } from "./screening-assignments.js";
import { randomUUID } from "node:crypto";
import { screeningAgreement } from "./screening-agreement-context.js";
import type { ScreeningBoard, ScreeningMetrics, ScreeningChoice } from "@trend/shared-types";
import type { z } from "zod";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { withProjectMaintenanceLock, withWorkspace, workspaceId, jsonSnapshot, expectWorkspaceVersion, assertWorkspaceAssignee } from "./workspace-access.js";
import { researchPaper } from "./project-evidence.service.js";
import { balancedReviewers, cohenKappa, computeTeamWorkflowGuidance, independentWorkflow, automaticFullTextStage } from "./screening.calculator.js";
import { advanceScreeningStage, effectiveAssignments, projectScreeningStatus, recomputeScreening, roundView, roundSettings, screeningCommand, screeningPeople, screeningRound, screeningSettings, settingsForNewScreening, screeningReviewsVisible } from "./screening-context.js";
import { screeningConfigSchema, screeningFinalizerSchema, screeningResolveSchema, screeningClaimSchema, screeningReleaseSchema, screeningExtendSchema, screeningDiscoveryGoalUpdateSchema, screeningProposerExceptionSchema, screeningAgreementSchema } from "./dto/screening.schema.js";
import type { ScreeningWorkspaceSummary, ScreeningPhase, ScreeningState } from "@trend/shared-types";
import { adjudicationPacket, adjudicationSection, screeningAdjudicatorPool, screeningAdjudicators, screeningDiscussionReady, screeningEscalationReady, sharedAdjudicationPacket, adjudicationTeamRequirement } from "./screening-adjudication-context.js";
import { effectiveMentorAccess, publishMentorShare } from "./mentor-access.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import * as s from "./dto/screening.schema.js";
import { assessmentContext, collectPaperLinkedResearchQuestions, meaningfulLegacyScreening, projectQuestionOptions } from "./screening-review-context.js";
import { reviewedProposalPapers } from "./screening-proposal.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";

type Page = Omit<z.infer<typeof s.screeningPageSchema>, "sort" | "slots"> & { slots?: "ALL" | "UNCLAIMED" | "LAST_SLOT"; sort?: "newest" | "oldest" | "title" | "year" };

async function openRescreenRoundTx(
  c: import("./workspace-access.js").WorkspaceContext,
  row: import("../../generated/prisma/client.js").ScreeningRound,
  opts: {
    assignments: Awaited<ReturnType<typeof effectiveAssignments>>;
    live: Set<string>;
    previousSettings: ReturnType<typeof roundSettings>;
    submittedAssignments: Awaited<ReturnType<typeof effectiveAssignments>>;
    departedSubmitted: string[];
    isTerminalReopen: boolean;
    recoveryKind: "CONFLICT_MISSING_REVIEWER" | "SUBMITTED_UNDERSTAFFED" | null;
    reasonCategory: "NEW_INFORMATION" | "PREVIOUS_DECISION_ERROR" | "CRITERIA_CHANGED" | "OTHER";
    reason: string;
    targetPhase?: "TITLE_ABSTRACT" | "FULL_TEXT";
    approvedProposalId?: string;
    proposedById?: string;
    approvalNote?: string;
  }
) {
  const {
    assignments,
    live,
    previousSettings,
    submittedAssignments,
    departedSubmitted,
    isTerminalReopen,
    recoveryKind,
    reasonCategory,
    reason,
    approvedProposalId,
    proposedById,
    approvalNote,
  } = opts;
  const publishedRound = (await publishedScreeningRounds(c.tx, c.project.id, [row.paperId])).get(row.paperId) ?? row;
  const otherActive = await c.tx.screeningRound.findFirst({
    where: { projectId: c.project.id, paperId: row.paperId, active: true, id: { not: row.id } },
    select: { id: true },
  });
  if (otherActive) {
    throw AppError.conflict("Bài báo đang có một vòng đánh giá khác đang hoạt động");
  }
  const targetPhase = opts.targetPhase ?? (row.phase as "TITLE_ABSTRACT" | "FULL_TEXT");
  if (targetPhase === "FULL_TEXT" && row.phase === "TITLE_ABSTRACT") {
    throw AppError.badRequest("Không thể mở đánh giá lại giai đoạn toàn văn từ vòng tiêu đề & tóm tắt");
  }
  const currentSettings = await settingsForNewScreening(c);
  // Preserve the paper's stage workflow mode unless explicitly updated in settings; never mutate project settings silently.
  const nextSettings = {
    ...currentSettings,
    ...(previousSettings.screeningMode && !currentSettings.screeningMode ? { screeningMode: previousSettings.screeningMode } : {}),
  };
  if (recoveryKind && nextSettings.requiredReviewers > live.size) {
    throw AppError.conflict("Số thành viên đủ điều kiện hiện tại chưa đủ cho cấu hình vòng mới. Hãy xác nhận cấu hình phù hợp hoặc mời thêm thành viên trước khi mở vòng phục hồi.");
  }
  let invalidatedRoundIds: string[] = [];
  let sourceAssignments = assignments;
  if (targetPhase === "TITLE_ABSTRACT" && row.phase === "FULL_TEXT") {
    const parentAbstract = await c.tx.screeningRound.findFirst({
      where: { projectId: c.project.id, paperId: row.paperId, phase: "TITLE_ABSTRACT" },
      orderBy: { number: "desc" },
    });
    if (parentAbstract) {
      invalidatedRoundIds = await invalidateDependentStages(c, parentAbstract, reason, { allowAssignedReviewer: true });
      const abstractAssignments = await effectiveAssignments(c, parentAbstract.id);
      if (abstractAssignments.length) sourceAssignments = abstractAssignments;
    }
    if (!invalidatedRoundIds.includes(row.id)) {
      await closeCase(c, row.id, "CANCELLED_REOPENED");
      await c.tx.screeningAssignment.updateMany({ where: { projectId: c.project.id, roundId: row.id, active: true, submittedAt: null }, data: { active: false } });
      await c.tx.screeningRound.update({ where: { id: row.id }, data: { active: false } });
      await c.tx.screeningAudit.create({
        data: {
          projectId: c.project.id, roundId: row.id, actorId: c.actorId, type: "DEPENDENCY_INVALIDATED",
          details: { parentRoundId: parentAbstract?.id ?? row.id, reason, retainedHistory: true },
        },
      });
      invalidatedRoundIds.push(row.id);
    }
  } else {
    // Preserve the previous round's immutable decisions and ballots; release unfinished claims on recovery.
    if (recoveryKind) {
      await closeCase(c, row.id, "CANCELLED_REOPENED");
      await c.tx.screeningAssignment.updateMany({ where: { projectId: c.project.id, roundId: row.id, active: true, submittedAt: null }, data: { active: false, dueAt: null } });
    }
    await c.tx.screeningRound.update({ where: { id: row.id }, data: { active: false } });
  }
  const latest = await c.tx.screeningRound.aggregate({ where: { projectId: c.project.id, paperId: row.paperId }, _max: { number: true } });
  const next = await c.tx.screeningRound.create({
    data: {
      projectId: c.project.id,
      paperId: row.paperId,
      number: (latest._max.number ?? row.number) + 1,
      phase: targetPhase,
      settings: jsonSnapshot(nextSettings),
      createdById: c.actorId,
    },
  });
  const retained: string[] = [];
  const removedReviewerIds: string[] = [];
  // Recovery rounds and protocol transitions start with fresh unassigned slots so prior partial ballots never carry over.
  const protocolTransition = previousSettings.reviewMode !== nextSettings.reviewMode || previousSettings.requiredReviewers !== nextSettings.requiredReviewers;
  if (!recoveryKind && !protocolTransition) {
    for (const a of sourceAssignments.slice(0, nextSettings.requiredReviewers)) {
      if (!live.has(a.reviewerId)) {
        removedReviewerIds.push(a.reviewerId);
        continue;
      }
      const eligibility = await checkProposerEligibility(c, row.paperId, a.reviewerId, next.id);
      if (eligibility.eligible) retained.push(a.reviewerId);
      else removedReviewerIds.push(a.reviewerId);
    }
  } else {
    for (const id of departedSubmitted) removedReviewerIds.push(id);
  }
  if (retained.length) {
    await c.tx.screeningAssignment.createMany({
      data: retained.map(reviewerId => ({ projectId: c.project.id, roundId: next.id, reviewerId })),
    });
  }
  const details = {
    ...(isTerminalReopen ? { publishedRoundId: publishedRound.id } : {}),
    ...(recoveryKind ? { recoveryKind, preservedBallotCount: submittedAssignments.length } : {}),
    ...(approvedProposalId ? { approvedProposalId, proposedById, ...(approvalNote ? { approvalNote } : {}) } : {}),
    previousRoundId: row.id,
    previousRoundNumber: row.number,
    previousStatus: row.status,
    previousPhase: row.phase,
    newRoundId: next.id,
    newRoundNumber: next.number,
    targetPhase,
    reasonCategory,
    reason,
    openedById: c.actorId,
    reviewerIds: retained,
    removedReviewerIds,
    criteriaVersion: nextSettings.version,
    ...(reasonCategory === "CRITERIA_CHANGED" ? { criteriaChangedWarning: true } : {}),
    ...(invalidatedRoundIds.length ? { invalidatedRoundIds } : {}),
  };
  await c.tx.screeningAudit.create({
    data: {
      projectId: c.project.id,
      roundId: next.id,
      actorId: c.actorId,
      type: "RESCREENING_STARTED",
      details: jsonSnapshot(details),
    },
  });
  if (recoveryKind) {
    await projectScreeningStatus(c, next, "NOT_REVIEWED");
  }
  const notifyIds = retained.filter(id => id !== c.actorId);
  if (retained.length < nextSettings.requiredReviewers && c.project.ownerId !== c.actorId) {
    notifyIds.push(c.project.ownerId);
  }
  if (notifyIds.length) {
    await notifyScreeningParticipants(c, next, "ROUND_REOPENED", notificationText("screening.round_reopened"), next.version, notifyIds);
  }
  return { next, details };
}

export const screeningService = {
  async config(project: string, actor: string) {
    return withWorkspace(project, actor, {}, async c => {
      const [settings, people] = await Promise.all([screeningSettings(c), screeningPeople(c)]);
      return {
        settings,
        teamGuidance: computeTeamWorkflowGuidance(settings, people.length),
        canManage: c.role === "OWNER" && !["ARCHIVED", "COMPLETED"].includes(c.project.status),
        people,
        ...(c.role === "OWNER" ? { adjudicatorOptions: await screeningAdjudicatorPool(c) } : {}),
      };
    });
  },
  async configure(project: string, actor: string, raw: z.input<typeof s.screeningConfigSchema>) {
    const command = screeningConfigSchema.parse(raw);
    const parsed = { ...command, screeningMode: command.screeningMode ?? (command.workflowKind === "TEAM_SCREENING" ? "SINGLE_STAGE" as const : command.workflowKind === "SYSTEMATIC_REVIEW" ? "TWO_STAGE" as const : command.reviewMode === "SIMPLE" ? "SINGLE_STAGE" as const : undefined) };
    const input = { ...parsed, ...(parsed.reviewMode === "INDEPENDENT" ? { resolutionPolicy: "CONSENSUS" as const, preferredAdjudicatorId: null, authorizedAdjudicatorIds: [], adjudicationCoordinatorIds: [] } : {}), ...(parsed.screeningMode ? { stages: parsed.screeningMode === "TWO_STAGE" ? ["TITLE_ABSTRACT", "FULL_TEXT"] : [parsed.stages?.[0] ?? "TITLE_ABSTRACT"] } : {}), blindReview: parsed.reviewMode === "INDEPENDENT" ? true : parsed.blindReview };
    return screeningCommand(project, actor, "CONFIGURED", input, { owner: true }, async c => {
      const previous = await screeningSettings(c);
      if (previous.screeningMode && !input.screeningMode && previous.version > 0) throw AppError.badRequest("Chọn rõ chế độ sàng lọc cho phiên bản quy trình mới");
      if (input.reviewMode === "COLLABORATIVE" && previous.reviewMode !== "COLLABORATIVE") throw AppError.badRequest("Chọn hai reviewer độc lập hoặc cấu hình rõ ngoại lệ một reviewer");
      expectWorkspaceVersion(previous.version, input.expectedVersion);
      if (input.authorizedAdjudicatorIds.length || input.preferredAdjudicatorId || input.adjudicationCoordinatorIds.length) {
        if (input.preferredAdjudicatorId && input.authorizedAdjudicatorIds.length && !input.authorizedAdjudicatorIds.includes(input.preferredAdjudicatorId)) throw AppError.badRequest("Người chỉ định trước phải thuộc danh sách người phân xử được phép");
        const eligible = new Set((await screeningPeople(c)).map(p => p.id));
        const policies = await c.tx.mentorAccess.findMany({ where: { projectId: c.project.id, revokedAt: null, permissions: { hasEvery: ["PAPERS_VIEW", "PAPERS_COMMENT"] } } });
        for (const policy of policies) if (await effectiveMentorAccess(c.tx, policy)) eligible.add(policy.mentorUserId);
        if ([...input.authorizedAdjudicatorIds, ...input.preferredAdjudicatorId ? [input.preferredAdjudicatorId] : [], ...input.adjudicationCoordinatorIds].some(id => !eligible.has(id))) throw AppError.badRequest("Chỉ chọn thành viên hiện tại hoặc giảng viên đã nhận lời và có quyền phù hợp");
      }
      const { clientKey: _key, expectedVersion: _version, workflowKind: _kind, applyToUnsubmittedRounds, ...data } = input;
      const row = await c.tx.screeningSettings.upsert({ where: { projectId: c.project.id }, create: { projectId: c.project.id, ...data }, update: { ...data, version: { increment: 1 } } });
      // Legacy votes have no round snapshot. Never unblind them by changing future-round settings.
      await c.tx.project.update({ where: { id: c.project.id }, data: { screeningMode: "INDEPENDENT", screeningBlinded: data.reviewMode === "INDEPENDENT" ? true : data.blindReview, inclusionCriteria: data.inclusionCriteria, exclusionCriteria: data.exclusionCriteria, version: { increment: 1 } } });
      let replacedUnsubmittedCount = 0;
      let updatedCriteriaCount = 0;
      if (applyToUnsubmittedRounds && data.reviewMode !== "COLLABORATIVE") {
        const [nextSettings, livePeople] = await Promise.all([screeningSettings(c), screeningPeople(c)]);
        const activeRounds = await c.tx.screeningRound.findMany({
          where: {
            projectId: c.project.id,
            active: true,
            legacyNeedsAudit: false,
            status: { in: ["NOT_REVIEWED", "IN_REVIEW"] },
          },
          orderBy: { createdAt: "asc" },
        });
        const reviewed = await roundsWithBallots(c, activeRounds.map(round => round.id));
        for (const previous of activeRounds) {
          if (reviewed.has(previous.id)) continue;
          const prevSettings = roundSettings(previous.settings);
          const workflowMismatched =
            prevSettings.reviewMode !== nextSettings.reviewMode ||
            prevSettings.requiredReviewers !== nextSettings.requiredReviewers ||
            (prevSettings.screeningMode ?? "SINGLE_STAGE") !== (nextSettings.screeningMode ?? "SINGLE_STAGE");
          const criteriaMismatched =
            JSON.stringify(prevSettings.inclusionCriteria ?? []) !== JSON.stringify(nextSettings.inclusionCriteria ?? []) ||
            JSON.stringify(prevSettings.exclusionCriteria ?? []) !== JSON.stringify(nextSettings.exclusionCriteria ?? []) ||
            JSON.stringify(prevSettings.researchQuestions ?? []) !== JSON.stringify(nextSettings.researchQuestions ?? []);
          if (!workflowMismatched && !criteriaMismatched) continue;

          const activeUnfinished = workflowMismatched
            ? await c.tx.screeningAssignment.findMany({
                where: { projectId: c.project.id, roundId: previous.id, active: true, submittedAt: null },
                select: { active: true, submittedAt: true, dueAt: true },
              })
            : [];
          const hasOccupiedClaim = activeUnfinished.some(a => occupiedScreeningSlot(a));
          const deadlockedOldRound = prevSettings.requiredReviewers > livePeople.length;
          const canReplaceWorkflow = workflowMismatched && (!hasOccupiedClaim || deadlockedOldRound);

          if (canReplaceWorkflow) {
            if (nextSettings.requiredReviewers > livePeople.length) continue;
            const targetPhase = nextSettings.stages?.includes(previous.phase as "TITLE_ABSTRACT" | "FULL_TEXT")
              ? (previous.phase as "TITLE_ABSTRACT" | "FULL_TEXT")
              : (nextSettings.stages?.[0] ?? "TITLE_ABSTRACT");
            if (targetPhase === "FULL_TEXT" && nextSettings.screeningMode && !(await screeningFullTextAvailable(c, previous.paperId))) {
              continue;
            }
            await c.tx.screeningAssignment.updateMany({
              where: { projectId: c.project.id, roundId: previous.id, active: true, submittedAt: null },
              data: { active: false, dueAt: null },
            });
            await c.tx.screeningRound.update({
              where: { id: previous.id },
              data: { active: false, version: { increment: 1 } },
            });
            const [lastPaperRound, priorRescreening] = await Promise.all([
              c.tx.screeningRound.findFirst({
                where: { projectId: c.project.id, paperId: previous.paperId },
                orderBy: { number: "desc" },
                select: { number: true },
              }),
              c.tx.screeningAudit.findFirst({
                where: { projectId: c.project.id, roundId: previous.id, type: "RESCREENING_STARTED" },
                orderBy: { createdAt: "desc" },
                select: { details: true },
              }),
            ]);
            const created = await c.tx.screeningRound.create({
              data: {
                projectId: c.project.id,
                paperId: previous.paperId,
                phase: targetPhase,
                number: (lastPaperRound?.number ?? previous.number) + 1,
                settings: jsonSnapshot(nextSettings),
                createdById: c.actorId,
              },
            });
            await c.tx.screeningAudit.create({
              data: {
                projectId: c.project.id,
                roundId: created.id,
                actorId: c.actorId,
                type: "ROUND_REPLACED_MISCONFIGURED",
                details: jsonSnapshot({
                  previousRoundId: previous.id,
                  previousRoundNumber: previous.number,
                  previousSettings: prevSettings,
                  newSettings: nextSettings,
                  eligibleReviewerCount: livePeople.length,
                  submittedReviewsPreserved: 0,
                  triggeredBy: "CONFIGURE_SETTINGS",
                }),
              },
            });
            if (priorRescreening) {
              await c.tx.screeningAudit.create({
                data: {
                  projectId: c.project.id,
                  roundId: created.id,
                  actorId: c.actorId,
                  type: "RESCREENING_STARTED",
                  details: jsonSnapshot(priorRescreening.details ?? {}),
                },
              });
            } else {
              await projectScreeningStatus(c, created, "NOT_REVIEWED");
            }
            replacedUnsubmittedCount += 1;
          } else if (criteriaMismatched) {
            const mergedSettings = {
              ...prevSettings,
              inclusionCriteria: nextSettings.inclusionCriteria,
              exclusionCriteria: nextSettings.exclusionCriteria,
              researchQuestions: nextSettings.researchQuestions,
              version: nextSettings.version,
            };
            await c.tx.screeningRound.update({
              where: { id: previous.id },
              data: { settings: jsonSnapshot(mergedSettings), version: { increment: 1 } },
            });
            await c.tx.screeningAudit.create({
              data: {
                projectId: c.project.id,
                roundId: previous.id,
                actorId: c.actorId,
                type: "ROUND_CRITERIA_UPDATED",
                details: jsonSnapshot({
                  settingsVersion: nextSettings.version,
                  inclusionCriteriaCount: nextSettings.inclusionCriteria.length,
                  exclusionCriteriaCount: nextSettings.exclusionCriteria.length,
                  researchQuestionsCount: nextSettings.researchQuestions.length,
                }),
              },
            });
            updatedCriteriaCount += 1;
          }
        }
      }
      const currentPeople = await screeningPeople(c);
      return {
        result: {
          version: row.version,
          ...(replacedUnsubmittedCount > 0 ? { replacedUnsubmittedCount } : {}),
          ...(updatedCriteriaCount > 0 ? { updatedCriteriaCount } : {}),
        },
        details: {
          ...data,
          version: row.version,
          eligibleReviewerCount: currentPeople.length,
          syncUnsubmittedRounds: applyToUnsubmittedRounds,
          appliesTo: replacedUnsubmittedCount + updatedCriteriaCount > 0 ? "FUTURE_AND_UNSUBMITTED_ROUNDS" : "FUTURE_ROUNDS",
          replacedUnsubmittedCount,
          updatedCriteriaCount,
        },
      };
    });
  },
  async start(project: string, actor: string, input: z.infer<typeof s.screeningStartSchema>) {
    return screeningCommand(project, actor, "ROUND_STARTED", input, { owner: true }, async c => {
      const settings = await settingsForNewScreening(c), roundIds: string[] = [];
      const livePeople = await screeningPeople(c);
      if (settings.reviewMode !== "COLLABORATIVE" && settings.stages?.length && !settings.stages.includes(input.phase)) throw AppError.badRequest("Giai đoạn này không nằm trong quy trình đã chọn");
      for (const paperId of [...input.paperIds].sort()) {
        const link = await researchPaper(c, paperId);
        const previous = await c.tx.screeningRound.findFirst({ where: { projectId: c.project.id, paperId }, orderBy: { number: "desc" } });
        const prevSubmitted = previous && (await roundsWithBallots(c, [previous.id])).has(previous.id);
        const prevSettings = previous ? roundSettings(previous.settings) : null;
        const replaceableUnsubmittedMismatch = Boolean(
          previous &&
          !previous.legacyNeedsAudit &&
          previous.active &&
          ["NOT_REVIEWED", "IN_REVIEW"].includes(previous.status) &&
          !prevSubmitted &&
          prevSettings &&
          (prevSettings.reviewMode !== settings.reviewMode ||
            prevSettings.requiredReviewers !== settings.requiredReviewers ||
            (prevSettings.screeningMode ?? "SINGLE_STAGE") !== (settings.screeningMode ?? "SINGLE_STAGE") ||
            prevSettings.requiredReviewers > livePeople.length),
        );
        if (previous && !previous.legacyNeedsAudit && previous.phase === input.phase && ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED"].includes(previous.status)) throw AppError.conflict("Mở Đánh giá lại trong chi tiết bài và nêu lý do để giữ đúng lịch sử và phân công");
        if (previous && !previous.legacyNeedsAudit && !replaceableUnsubmittedMismatch && !["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(previous.status)) throw AppError.conflict("Hoàn thành vòng hiện tại trước khi mở vòng mới");
        if (replaceableUnsubmittedMismatch && settings.requiredReviewers > livePeople.length) {
          throw AppError.conflict("Hãy xác nhận cấu hình phù hợp với số thành viên đủ điều kiện hiện tại hoặc mời thêm thành viên trước khi thay thế vòng.");
        }
        if (input.phase === "FULL_TEXT" && settings.screeningMode && !await screeningFullTextAvailable(c, paperId)) throw AppError.conflict("Bổ sung nguồn toàn văn trước khi mở vòng đánh giá toàn văn");
        if (!previous?.legacyNeedsAudit && !replaceableUnsubmittedMismatch && settings.reviewMode !== "COLLABORATIVE" && input.phase === "FULL_TEXT" && settings.stages?.includes("TITLE_ABSTRACT") && !(previous?.phase === "TITLE_ABSTRACT" && previous.status === "INCLUDED") && previous?.phase !== "FULL_TEXT") throw AppError.conflict("Hoàn thành lựa chọn ở giai đoạn tiêu đề / tóm tắt trước khi đánh giá toàn văn");
        if ((previous || ["INCLUDED", "EXCLUDED"].includes(link.screeningStatus)) && !input.confirmRescreen) throw AppError.conflict("Cần xác nhận đánh giá lại; kết quả cũ vẫn được giữ trong lịch sử");
        if (!previous && meaningfulLegacyScreening({ ...link, status: link.screeningStatus })) await c.tx.screeningLegacyRecord.upsert({ where: { projectId_paperId: { projectId: c.project.id, paperId } }, create: { projectId: c.project.id, paperId, snapshot: jsonSnapshot({ provenance: "PRE_PROTOCOL_STATUS", status: link.screeningStatus, screenedById: link.screenedById, screenedAt: link.screenedAt, inclusionReason: link.inclusionReason, exclusionReason: link.exclusionReason, exclusionNote: link.exclusionNote }) }, update: {} });
        if (previous) {
          if (replaceableUnsubmittedMismatch) {
            await c.tx.screeningAssignment.updateMany({ where: { projectId: c.project.id, roundId: previous.id, active: true, submittedAt: null }, data: { active: false, dueAt: null } });
          }
          await c.tx.screeningRound.update({ where: { id: previous.id }, data: { active: false, version: { increment: 1 } } });
        }
        const row = await c.tx.screeningRound.create({ data: { projectId: c.project.id, paperId, phase: input.phase, number: (previous?.number ?? 0) + 1, settings: jsonSnapshot(!replaceableUnsubmittedMismatch && input.phase === "FULL_TEXT" && previous?.phase === "TITLE_ABSTRACT" && roundSettings(previous.settings).screeningMode ? previous.settings : settings), createdById: c.actorId } });
        if (previous && replaceableUnsubmittedMismatch) {
          await c.tx.screeningAudit.create({
            data: {
              projectId: c.project.id,
              roundId: row.id,
              actorId: c.actorId,
              type: "ROUND_REPLACED_MISCONFIGURED",
              details: jsonSnapshot({
                previousRoundId: previous.id,
                previousRoundNumber: previous.number,
                previousSettings: prevSettings,
                newSettings: settings,
                eligibleReviewerCount: livePeople.length,
                submittedReviewsPreserved: 0,
              }),
            },
          });
        } else if (previous && previous.phase === input.phase && input.confirmRescreen && ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED"].includes(previous.status)) {
          await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId: row.id, actorId: c.actorId, type: "RESCREENING_STARTED", details: { previousRoundId: previous.id, reason: "Chủ dự án xác nhận đánh giá lại" } } });
        }
        await projectScreeningStatus(c, row, "NOT_REVIEWED"); roundIds.push(row.id);
      }
      await c.tx.project.update({ where: { id: c.project.id }, data: { screeningMode: "INDEPENDENT", screeningBlinded: settings.reviewMode === "INDEPENDENT" ? true : settings.blindReview, version: { increment: 1 } } });
      return { result: { roundIds } };
    });
  },
  async begin(project: string, actor: string, paperId: string, input: z.infer<typeof s.screeningBeginSchema>) {
    return screeningCommand(project, actor, "ROUND_INITIALIZED", { ...input, paperId }, {}, async c => {
      await researchPaper(c, paperId);
      const row = await initializePaperScreening(c, paperId, input.confirmRescreen);
      if (!row) throw AppError.conflict("Dự án đang dùng đánh giá cộng tác; giữ quy trình đã cấu hình");
      return { roundId: row.id, result: { roundId: row.id, version: row.version } };
    });
  },
  async resumeFullText(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningActionSchema>) {
    return screeningCommand(project, actor, "FULLTEXT_READY", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      expectWorkspaceVersion(row.version, input.expectedVersion);
      if (!(await roundView(c, row)).canResumeFullText) throw AppError.forbidden("Chỉ chủ dự án hoặc người đề xuất được xác nhận nguồn toàn văn cho vòng đang chờ");
      if (!await screeningFullTextAvailable(c, row.paperId)) throw AppError.conflict("Chưa có toàn văn. Đính kèm PDF hoặc bổ sung liên kết toàn văn trước khi tiếp tục");
      await advanceScreeningStage(c, row, await effectiveAssignments(c, row.id));
      const next = await c.tx.screeningRound.findFirstOrThrow({ where: { projectId: c.project.id, paperId: row.paperId, active: true } });
      return { roundId, result: { roundId: next.id, version: next.version }, details: { previousRoundId: row.id, reason: input.reason } };
    });
  },
  async advanceConservatively(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningActionSchema>) {
    return screeningCommand(project, actor, "PROVISIONAL_FULL_TEXT", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Hai reviewer cập nhật phiếu trong phần thảo luận; không có phân xử hoặc ghi kết quả thủ công"); expectWorkspaceVersion(row.version, input.expectedVersion);
      const view = await roundView(c, row);
      if (!view.canAdvanceConservatively) throw AppError.forbidden("Cần đề xuất kết quả chung và reviewer còn lại xác nhận trước khi chuyển đọc toàn văn");
      const next = await c.tx.screeningRound.update({ where: { id: roundId }, data: { status: "NEEDS_MORE_INFO", version: { increment: 1 } } });
      await advanceScreeningStage(c, next, await effectiveAssignments(c, row.id), true);
      return { roundId, result: { roundId, version: next.version }, details: { reason: input.reason, provisional: true, unresolvedAbstractConflict: true, reviewIds: view.reviews.map(r => r.id), ruleVersion: view.settings.version } };
    });
  },
  async declineAgreement(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningAgreementDeclineSchema>) {
    return screeningCommand(project, actor, "AGREEMENT_DECLINED", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) return respondUnresolvedClosure(c, row, input, false); expectWorkspaceVersion(row.version, input.expectedVersion);
      const agreement = await screeningAgreement(c, row);
      if (!agreement?.canDecline || agreement.id !== input.proposalId) throw AppError.conflict("Đề xuất đã thay đổi hoặc bạn không có quyền phản hồi");
      const next = await c.tx.screeningRound.update({ where: { id: roundId }, data: { version: { increment: 1 } } });
      await notifyScreeningParticipants(c, row, "CONSENSUS_REJECTED", notificationText("screening.consensus_rejected"), next.version, [agreement.proposedById]);
      return { roundId, result: { roundId, version: next.version }, details: { proposalId: agreement.id, reason: input.reason } };
    });
  },
  requestAdjudication: screeningCaseService.request,
  async reassess(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningReassessSchema>) {
    input = s.screeningReassessSchema.parse(input);
    return screeningCommand(project, actor, "REVIEW_REASSESSED", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) {
        const value = await updateConsensusEvaluation(c, row, input);
        return {
          roundId, result: { roundId, version: value.next.version, expired: value.expired },
          details: { assignmentId: value.assignmentId, reviewId: value.reviewId, reviewerId: c.actorId, revision: value.revision, decision: input.decision, reason: input.reason, expired: value.expired }
        };
      }
      if (input.expectedRevision) expectWorkspaceVersion(row.version, input.expectedRevision);
      if (!row.active || ["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status)) {
        throw AppError.conflict("Vòng sàng lọc đã hoàn thành hoặc không còn hiệu lực");
      }
      if (row.legacyNeedsAudit) {
        throw AppError.conflict("Cần rà soát dữ liệu cũ");
      }
      const dispute = await latestCase(c, roundId);
      if (dispute && (dispute.active && await caseReady(c, dispute) || row.status === "NEEDS_MORE_INFO" && !dispute.active)) throw AppError.conflict("Hồ sơ đã khóa. Cần mở lại có lý do trước khi sửa phiếu");
      const assignment = await c.tx.screeningAssignment.findFirst({
        where: { roundId, projectId: c.project.id, reviewerId: c.actorId, active: true }
      });
      if (!assignment || !assignment.submittedAt) {
        throw AppError.forbidden("Bạn chưa hoàn thành đánh giá ban đầu cho bài này");
      }

      const assignments = await effectiveAssignments(c, row.id);
      const roundConf = roundSettings(row.settings);
      const isTeamScreening = roundConf.workflowKind === "TEAM_SCREENING" || roundConf.resolutionPolicy === "CONSENSUS";
      if (isTeamScreening && assignments.length >= 2 && assignments.every(a => Boolean(a.submittedAt))) {
        throw AppError.forbidden("Quy trình Đánh giá nhóm (TEAM_SCREENING) sử dụng đề xuất và xác nhận kết luận chung sau thảo luận, không chỉnh sửa phiếu cá nhân.");
      }
      if (!roundConf.screeningMode && assignments.some(a => a.id !== assignment.id && a.submittedAt)) {
        const current = await c.tx.screeningReview.findUniqueOrThrow({
          where: { assignmentId_revision: { assignmentId: assignment.id, revision: assignment.revision } },
        });
        if (input.decision === current.decision) throw AppError.conflict("Hai reviewer đã gửi phiếu. Chỉ có thể đổi sang kết luận khác với phiếu hiện tại");
      }

      const nextRevision = assignment.revision + 1;
      await c.tx.screeningAssignment.update({
        where: { id: assignment.id },
        data: { revision: nextRevision }
      });

      const fullComment = input.comment ? `${input.reason}\n\n${input.comment}` : input.reason;
      const context = await assessmentContext(c, input, row.phase as "TITLE_ABSTRACT" | "FULL_TEXT", false);

      const review = await c.tx.screeningReview.create({
        data: {
          projectId: c.project.id,
          assignmentId: assignment.id,
          revision: nextRevision,
          decision: input.decision,
          exclusionReason: input.decision === "EXCLUDE" ? (input.exclusionReason ?? "") : "",
          comment: fullComment,
          ...context
        }
      });

      const next = await recomputeScreening(c, row);

      return {
        roundId,
        result: { roundId, version: next.version },
        details: {
          assignmentId: assignment.id,
          reviewId: review.id,
          reviewerId: c.actorId,
          revision: nextRevision,
          newDecision: input.decision,
          reason: input.reason
        }
      };
    });
  },
  async assign(project: string, actor: string, input: z.infer<typeof s.screeningAssignSchema>) {
    // Discover then lock candidate accounts before the project lock, matching membership lock order.
    const candidates = input.mode === "AUTO" ? await withWorkspace(project, actor, {}, screeningPeople) : input.reviewerIds.map(id => ({ id, name: "" }));
    return screeningCommand(project, actor, "ASSIGNED", input, { owner: true, accounts: candidates.map(p => p.id) }, async c => {
      await expireScreeningClaims(c);
      // Queue assignments only fill free slots. Recheck under the project lock
      // so a concurrent claim cannot be displaced by an older queue card.
      if (input.mode === "ADD") {
        const [roundId] = input.roundIds;
        if (!roundId || input.roundIds.length !== 1 || !input.reviewerIds.length
          || new Set(input.reviewerIds).size !== input.reviewerIds.length) {
          throw AppError.badRequest("Chọn một bài báo và người đánh giá khác nhau");
        }
        const dueAt = input.dueAt ? new Date(input.dueAt) : null;
        if (dueAt && dueAt.getTime() <= Date.now()) {
          throw AppError.badRequest("Thời hạn đánh giá phải ở trong tương lai");
        }
        const [slot] = await screeningQueue(c, { includeAssignable: true, roundId });
        const round = await screeningRound(c, roundId);
        if (!slot || input.reviewerIds.length + slot.occupiedCount > roundSettings(round.settings).requiredReviewers
          || input.reviewerIds.some(id => !slot.assignableReviewerIds?.includes(id))) {
          throw AppError.conflict("Suất đánh giá hoặc danh sách thành viên đã thay đổi. Hãy kiểm tra lại hàng đợi");
        }
        const people = new Set((await screeningPeople(c)).map(p => p.id));
        await c.tx.screeningAssignment.updateMany({
          where: { projectId: c.project.id, roundId, active: true, submittedAt: null, reviewerId: { notIn: [...people] } },
          data: { active: false },
        });
        for (const reviewerId of input.reviewerIds) {
          await assertWorkspaceAssignee(c, reviewerId);
          const old = await c.tx.screeningAssignment.findUnique({ where: { roundId_reviewerId: { roundId, reviewerId } } });
          if (old?.submittedAt || old?.active) throw AppError.conflict("Thành viên đã nhận đánh giá bài này");
          if (old) await c.tx.screeningAssignment.update({ where: { id: old.id }, data: { active: true, dueAt } });
          else await c.tx.screeningAssignment.create({ data: { projectId: c.project.id, roundId, reviewerId, dueAt } });
        }
        await recomputeScreening(c, round);
        await notifyAssignedReviewers(c, round, input.reviewerIds, input.clientKey);
        return { result: { roundIds: input.roundIds }, roundAudits: [{ roundId, details: { mode: input.mode, reviewerIds: input.reviewerIds, dueAt: dueAt?.toISOString() ?? null } }] };
      }
      const livePeople = new Set((await screeningPeople(c)).map(p => p.id)), eligible = candidates.map(p => p.id).filter(id => livePeople.has(id));
      if (input.mode === "MANUAL" && eligible.length !== input.reviewerIds.length) throw AppError.badRequest("Chỉ phân công thành viên đang hoạt động");
      const activeRounds = await c.tx.screeningRound.findMany({ where: { projectId: c.project.id, active: true }, select: { id: true } });
      const assignments = await c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, roundId: { in: activeRounds.map(r => r.id) }, active: true } });
      const loads = new Map<string, { pending: number; total: number }>();
      const roundAudits: { roundId: string; details: unknown }[] = [];
      for (const a of assignments) { const load = loads.get(a.reviewerId) ?? { pending: 0, total: 0 }; load.total++; if (!a.submittedAt) load.pending++; loads.set(a.reviewerId, load); }
      for (const roundId of [...input.roundIds].sort()) {
        const round = await screeningRound(c, roundId), settings = roundSettings(round.settings);
        assertScreeningCapacity(round);
        if (independentWorkflow(settings) && round.unblindedAt) throw AppError.conflict("Vòng đã đủ phiếu; danh sách reviewer thường đã khóa, kể cả khi mở lại phiếu");
        if (!round.active || (round.unblindedAt && !["NOT_REVIEWED", "IN_REVIEW"].includes(round.status))) throw AppError.conflict("Không thay phân công sau khi vòng đã công bố phiếu");
        const existing = await effectiveAssignments(c, roundId), submitted = existing.filter(a => a.submittedAt);
        const proposer = await c.tx.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: c.project.id, paperId: round.paperId } }, select: { addedById: true } });
        const selected = input.mode === "AUTO" ? balancedReviewers(eligible, existing.map(a => a.reviewerId), settings.requiredReviewers, loads, proposer.addedById) : [...new Set([...input.reviewerIds, ...submitted.map(a => a.reviewerId)])];
        if (selected.length !== settings.requiredReviewers) throw AppError.badRequest(`Cần đúng ${settings.requiredReviewers} người đánh giá khác nhau`);
        if (independentWorkflow(settings) && (settings.workflowVersion ?? 0) >= 4 && selected.length !== settings.requiredReviewers) throw AppError.badRequest(`Quy trình yêu cầu đúng ${settings.requiredReviewers} reviewer; hãy đổi cấu hình cho vòng mới nếu cần thêm người`);
        if (settings.reviewMode === "SIMPLE" && selected.length !== 1) throw AppError.badRequest("Simple Review chỉ phân công một reviewer");
        if (submitted.some(a => !selected.includes(a.reviewerId))) throw AppError.conflict("Không được hủy phân công đã có phiếu gửi");
        const all = await c.tx.screeningAssignment.findMany({ where: { roundId, projectId: c.project.id } });
        const explicitReviewerIds = input.mode === "MANUAL"
          ? input.reviewerIds.filter(id => !submitted.some(assignment => assignment.reviewerId === id))
          : [];
        roundAudits.push({ roundId, details: { mode: input.mode, previousAssignments: all.filter(a => a.active), reviewerIds: selected, explicitReviewerIds, dueAtForUnfinished: input.dueAt, ruleVersion: settings.version } });
        for (const a of all.filter(a => a.active && !selected.includes(a.reviewerId))) await c.tx.screeningAssignment.update({ where: { id: a.id }, data: { active: false } });
        for (const reviewerId of selected) {
          const old = all.find(a => a.reviewerId === reviewerId);
          if (old?.submittedAt) continue;
          await assertWorkspaceAssignee(c, reviewerId);
          // PostgreSQL's BEFORE INSERT capacity trigger runs before ON CONFLICT.
          // Update existing rows directly so an unchanged reviewer is not counted as a third slot.
          const dueAt = input.dueAt ? new Date(input.dueAt) : null;
          if (old) await c.tx.screeningAssignment.update({ where: { id: old.id }, data: { active: true, dueAt } });
          else await c.tx.screeningAssignment.create({ data: { projectId: c.project.id, roundId, reviewerId, dueAt } });
        }
        await recomputeScreening(c, round);
        const newlyAssigned = selected.filter(id => !all.some(a => a.reviewerId === id && (a.active || a.submittedAt)));
        await notifyAssignedReviewers(c, round, newlyAssigned, input.clientKey);
      }
      return { result: { roundIds: input.roundIds }, roundAudits };
    });
  },
  async confirmConsensus(project: string, actor: string, roundId: string, raw: z.input<typeof s.screeningConsensusConfirmSchema>) {
    s.screeningConsensusConfirmSchema.parse(raw);
    return withWorkspace(project, actor, { write: true }, async c => {
      await screeningRound(c, roundId);
      throw AppError.conflict("Bước xác nhận riêng đã ngừng sử dụng. Cập nhật đánh giá của bạn trong cuộc thảo luận");
    });
  },
  async submit(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningSubmitSchema>) {
    input = s.screeningSubmitSchema.parse(input);
    return screeningCommand(project, actor, "REVIEW_SUBMITTED", { ...input, roundId }, {}, async c => {
      await expireScreeningClaims(c);
      let row = await screeningRound(c, roundId);
      assertScreeningCapacity(row);
      const settings = roundSettings(row.settings);
      if (usesTwoReviewerConsensus(row.settings) && input.decision === "UNSURE") throw AppError.badRequest("Chọn Phù hợp hoặc Không phù hợp");
      if (consensusPending(row.status)) throw AppError.conflict("Cập nhật đánh giá trong phần thảo luận; phiếu ban đầu và các phiên bản được giữ trong lịch sử");
      if (!row.active || ["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status)) throw AppError.conflict("Vòng sàng lọc đã kết thúc");
      if (!input.assignmentId && (settings.reviewMode !== "SIMPLE" || settings.requiredReviewers !== 1)) {
        throw AppError.badRequest("Cần nhận lượt đánh giá trước khi gửi phiếu độc lập");
      }
      let assignment = input.assignmentId
        ? await c.tx.screeningAssignment.findFirst({ where: { id: input.assignmentId, roundId, projectId: c.project.id, reviewerId: c.actorId, active: true } })
        : await c.tx.screeningAssignment.findFirst({ where: { roundId, projectId: c.project.id, reviewerId: c.actorId, active: true } });
      if (!assignment && !input.assignmentId) {
        // Solo SIMPLE write auto-claims a valid assignment under the existing project write lock.
        const claimed = await claimScreeningSlot(c, row);
        await c.tx.screeningAudit.create({
          data: {
            projectId: c.project.id,
            roundId,
            actorId: c.actorId,
            type: "ROUND_CLAIMED",
            details: { reviewerId: c.actorId, assignmentId: claimed.assignmentId, dueAt: claimed.dueAt, autoClaimedSolo: true },
          },
        });
        row = await screeningRound(c, roundId);
        assignment = await c.tx.screeningAssignment.findFirst({ where: { id: claimed.assignmentId, roundId, projectId: c.project.id, reviewerId: c.actorId, active: true } });
      }
      if (!assignment || !occupiedScreeningSlot(assignment)) throw AppError.forbidden("Suất đánh giá đã hết hạn hoặc bạn chưa nhận bài. Nhận lại suất hợp lệ trước khi gửi");
      const occupied = await effectiveAssignments(c, row.id);
      if (occupied.length > settings.requiredReviewers) throw AppError.conflict("Cần rà soát phân công cũ trước khi gửi phiếu");
      expectWorkspaceVersion(assignment.revision, input.expectedRevision);
      if (assignment.submittedAt) {
        if (row.unblindedAt || occupied.some(a => a.id !== assignment.id && a.submittedAt) || ["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status)) {
          throw AppError.conflict("Phiếu đã công bố hoặc vòng đã kết thúc. Mở lại phiếu để gửi phiên bản mới");
        }
        const nextRevision = assignment.revision + 1;
        await c.tx.screeningAssignment.update({ where: { id: assignment.id }, data: { revision: nextRevision } });
        assignment.revision = nextRevision;
      }
      const context = await assessmentContext(c, input, row.phase as "TITLE_ABSTRACT" | "FULL_TEXT", false);
      const review = await c.tx.screeningReview.create({ data: { projectId: c.project.id, assignmentId: assignment.id, revision: assignment.revision, decision: input.decision, exclusionReason: input.decision === "EXCLUDE" ? input.exclusionReason : "", comment: input.comment, ...context } });
      await c.tx.screeningAssignment.update({ where: { id: assignment.id }, data: { submittedAt: review.submittedAt } });
      const next = await recomputeScreening(c, row);
      if (!assignment.submittedAt) {
        await notifyReviewSubmitted(c, row, review.id, occupied.filter(a => a.submittedAt).length + 1, settings.requiredReviewers);
      }
      return { roundId, result: { roundId, version: next.version }, details: { assignmentId: assignment.id, reviewId: review.id, reviewerId: c.actorId, revision: review.revision } };
    });
  },
  async resolve(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningResolveSchema>) {
    input = screeningResolveSchema.parse(input);
    return screeningCommand(project, actor, "FINALIZED", { ...input, roundId }, { mentor: true, mentorScope: "SHARED_RESOURCES" }, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Hai reviewer cập nhật phiếu trong phần thảo luận; không có phân xử hoặc ghi kết quả thủ công");
      if (c.project.status === "COMPLETED") throw AppError.conflict("Dự án đã hoàn tất, không thể ghi kết luận mới");
      if (c.actorId !== (row.finalizerId ?? (independentWorkflow(roundSettings(row.settings)) ? null : c.project.ownerId))) throw AppError.forbidden("Chỉ người được phân công chốt mới có quyền ghi quyết định cuối");
      if (independentWorkflow(roundSettings(row.settings)) && !(await screeningAdjudicators(c, row)).some(p => p.id === c.actorId)) throw AppError.forbidden("Bạn không còn đủ điều kiện phân xử độc lập");
      const disputeCase = await latestCase(c, roundId);
      if (disputeCase) {
        const cv = await caseView(c, row, disputeCase);
        if (!cv.canResolve || input.expectedCaseVersion === undefined) throw AppError.forbidden("Chỉ người được phân công được kết luận sau khi hồ sơ đã khóa");
        expectWorkspaceVersion(disputeCase.version, input.expectedCaseVersion);
        if (input.reason.trim().length < 10) throw AppError.badRequest("Cần ghi lý do phân xử ít nhất 10 ký tự");
        const packet = disputeCase.packet as unknown as import("@trend/shared-types").ScreeningAdjudicationPacket;
        const sufficientSource = row.phase === "FULL_TEXT" ? Boolean(packet.sources?.length || packet.reviews.some(r => r.fullTextReference?.trim())) : Boolean(packet.paper.abstractText?.trim() || packet.sources?.length);
        if (input.decision === "EXCLUDED" && !sufficientSource) throw AppError.badRequest("Nguồn chưa đủ để chốt loại. Cần bổ sung tài liệu nguồn trước khi kết luận");
        const criteria = (row.settings as { exclusionCriteria?: string[] }).exclusionCriteria ?? [];
        if (input.decision === "EXCLUDED" && input.exclusionReason && !criteria.includes(input.exclusionReason)) throw AppError.badRequest("Lý do loại phải thuộc tiêu chí đã lưu của vòng");
      } else if (independentWorkflow(roundSettings(row.settings))) {
        if ((roundSettings(row.settings).workflowVersion ?? 0) >= 5) throw AppError.conflict("Cần hồ sơ đã khóa và người phân xử được phân công");
        if (!(await screeningPeople(c)).some(p => p.id === c.actorId)) await sharedAdjudicationPacket(c, row);
      }
      if ((disputeCase || independentWorkflow(roundSettings(row.settings)) || row.status === "ADJUDICATING") && !["INCLUDED", "EXCLUDED"].includes(input.decision)) throw AppError.badRequest("Phân xử chỉ có hai kết quả: Qua vòng hoặc Loại theo tiêu chí");
      expectWorkspaceVersion(row.version, input.expectedVersion);
      if (!row.active || !["AWAITING_FINALIZATION", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO", "ADJUDICATING"].includes(row.status) || !row.unblindedAt) throw AppError.conflict("Chỉ chốt sau khi hoàn thành tất cả phiếu");
      const view = await roundView(c, row);
      if (view.resolution) throw AppError.conflict("Đã ghi kết quả cần thêm thông tin. Mở lại có lý do trước khi ghi quyết định mới");
      if (view.assigned < view.settings.requiredReviewers || view.completed !== view.assigned) throw AppError.conflict("Chờ tất cả người được phân công gửi phiếu");
      if ((view.settings.workflowVersion ?? 0) < 5 && view.settings.reviewMode !== "COLLABORATIVE" && view.reviews.some(r => r.decision === "UNSURE")) throw AppError.conflict("Còn phiếu chưa đủ thông tin. Bổ sung minh chứng và mở lại phiếu trước khi chốt");
      const unanimous = view.reviews.every(r => r.decision === (input.decision === "INCLUDED" ? "INCLUDE" : "EXCLUDE"));
      if (view.settings.reviewMode !== "COLLABORATIVE" && !unanimous && view.settings.resolutionPolicy !== "ADJUDICATION") throw AppError.conflict("Quy tắc yêu cầu reviewer thống nhất quyết định. Thảo luận rồi mở lại phiếu cần cập nhật");
      if (input.decision === "NEEDS_MORE_INFO" && !independentWorkflow(view.settings)) throw AppError.badRequest("Kết quả này chỉ dành cho quy trình độc lập mới");
      validateResolutionEvidence(row, input, true);
      if (independentWorkflow(view.settings) && input.decision === "BACKGROUND") throw AppError.badRequest("Chọn kết quả của giai đoạn sàng lọc, không đổi sang tài liệu nền khi phân xử");
      const next = await c.tx.screeningRound.update({ where: { id: roundId }, data: { status: input.decision, version: { increment: 1 } } });
      const final = await c.tx.screeningFinalDecision.create({ data: { projectId: c.project.id, roundId, roundVersion: next.version, decision: input.decision, source: "MANUAL", resolutionType: disputeCase || independentWorkflow(view.settings) ? "ADJUDICATION" : null, exclusionReason: input.exclusionReason, sourceMaterial: input.sourceMaterial, reason: input.reason, resolverId: c.actorId, reviewIds: view.reviews.map(r => r.id) } });
      await closeCase(c, roundId, input.decision === "NEEDS_MORE_INFO" ? "NEEDS_MORE_INFO" : "COMPLETED", final.id);
      await projectScreeningStatus(c, row, input.decision, input.reason, c.actorId);
      const link = await c.tx.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: c.project.id, paperId: row.paperId } } });
      await notifyScreeningParticipants(c, row, "ADJUDICATION_COMPLETED", notificationText("screening.adjudication_completed"), next.version, link.addedById ? [link.addedById] : []);
      if (input.decision === "NEEDS_MORE_INFO" && link.addedById) await notifyScreeningParticipants(c, row, "INFORMATION_REQUESTED", notificationText("screening.information_requested"), next.version, [link.addedById]);
      if (input.decision === "INCLUDED" || input.retrieveFullText) await advanceScreeningStage(c, next, await effectiveAssignments(c, row.id), Boolean(input.retrieveFullText));
      return { roundId, result: { roundId, version: next.version }, details: { ...input, version: next.version, ruleVersion: view.settings.version, reviewIds: view.reviews.map(r => r.id) } };
    });
  },
  adjudication: screeningCaseService.view,
  adjudicationTasks: screeningCaseService.tasks,
  async finalizer(project: string, actor: string, roundId: string, raw: z.input<typeof s.screeningFinalizerSchema>) {
    const input = screeningFinalizerSchema.parse(raw);
    return screeningCommand(project, actor, "FINALIZER_ASSIGNED", { ...input, roundId }, { owner: true, accounts: [input.finalizerId] }, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Hai reviewer cập nhật phiếu trong phần thảo luận; không có phân xử hoặc ghi kết quả thủ công"); expectWorkspaceVersion(row.version, input.expectedVersion);
      if (!row.active || ["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status)) throw AppError.conflict("Chỉ giao người chốt khi vòng chưa có kết quả cuối");
      if ((await roundView(c, row)).resolution) throw AppError.conflict("Đã ghi kết quả cần thêm thông tin. Mở lại có lý do trước khi giao phân xử mới");
      const protocol = independentWorkflow(roundSettings(row.settings));
      if (protocol && (roundSettings(row.settings).workflowVersion ?? 0) >= 5 || await latestCase(c, roundId)) throw AppError.conflict("Dùng phân công trong hồ sơ đã khóa theo chính sách Project");
      let packet;
      let shareId: string | undefined;
      if (protocol) {
        if (roundSettings(row.settings).resolutionPolicy !== "ADJUDICATION" || !["NEEDS_RESOLUTION", "NEEDS_MORE_INFO", "ADJUDICATING"].includes(row.status)) throw AppError.conflict("Chỉ giao phân xử khi có bất đồng theo quy trình");
        if (!await screeningEscalationReady(c, row)) throw AppError.conflict("Hai reviewer cần trao đổi sau khi hoàn tất phiếu trước khi giao phân xử");
        const candidate = (await screeningAdjudicators(c, row)).find(p => p.id === input.finalizerId);
        if (!candidate) throw AppError.badRequest("Chọn người phân xử đang hoạt động, không phải reviewer của vòng");
        if (candidate.proposer && (await screeningAdjudicators(c, row)).some(p => !p.proposer)) throw AppError.badRequest("Đang có người phân xử độc lập. Ưu tiên người không đề xuất bài");
        if (candidate.proposer && !input.acknowledgeProposer) throw AppError.badRequest("Người được chọn đã đề xuất bài. Cần xác nhận và ghi lý do chọn người phân xử này");
        if (candidate.mentor) {
          if (!input.shareWithMentor) throw AppError.badRequest("Chủ dự án cần duyệt gói bài, tiêu chí và các phiếu trước khi chia sẻ cho giảng viên");
          packet = await adjudicationPacket(c, row, input.discussionIds);
          const policies = await c.tx.mentorAccess.findMany({ where: { projectId: c.project.id, mentorUserId: input.finalizerId, revokedAt: null, permissions: { hasEvery: ["PAPERS_VIEW", "PAPERS_COMMENT"] } } });
          let policy;
          for (const p of policies) if (await effectiveMentorAccess(c.tx, p)) { policy = p; break; }
          if (!policy) throw AppError.conflict("Quyền cố vấn đã thay đổi. Kiểm tra lại trước khi giao");
          const share = await publishMentorShare(c.tx, policy, c.actorId, { kind: "PAPER", resourceId: row.paperId, sectionKey: adjudicationSection(row.id), title: `Phân xử: ${packet.paper.title}`.slice(0, 240), content: JSON.stringify(packet) });
          shareId = share.id;
        }
        await c.tx.mentorResourceShare.updateMany({ where: { projectId: c.project.id, sectionKey: adjudicationSection(row.id), revokedAt: null, ...(shareId ? { id: { not: shareId } } : {}) }, data: { revokedAt: new Date() } });
      } else await assertWorkspaceAssignee(c, input.finalizerId);
      const next = await c.tx.screeningRound.update({ where: { id: roundId }, data: { finalizerId: input.finalizerId, ...(protocol ? { status: "ADJUDICATING" } : {}), version: { increment: 1 } } });
      if (protocol && input.finalizerId !== c.actorId) await notificationService.create({ userId: input.finalizerId, type: "SCREENING_ADJUDICATION_ASSIGNED", ...notificationText("screening.adjudication_assigned"), targetKind: "project", targetId: c.project.id, eventKey: `SCREENING:${row.id}:${next.version}:${input.finalizerId}`, emailPayload: { screeningRoundId: row.id }, emailStatus: "SKIPPED" }, c.tx);
      return { roundId, result: { roundId, version: next.version }, details: { ...input, shareId: shareId ?? null, previousFinalizerId: row.finalizerId, workflowVersion: roundSettings(row.settings).workflowVersion ?? 1 } };
    });
  },
  async proposeAgreement(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningAgreementSchema>) {
    input = screeningAgreementSchema.parse(input);
    return screeningCommand(project, actor, "AGREEMENT_PROPOSED", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) return proposeUnresolvedClosure(c, row, input);
      if ((roundSettings(row.settings).workflowVersion ?? 0) >= 8) throw AppError.conflict("Mỗi reviewer tự sửa phiếu hoặc mở hồ sơ phân xử, không xác nhận thay người còn lại"); expectWorkspaceVersion(row.version, input.expectedVersion);
      const view = await roundView(c, row);
      const isTeamScreening = view.settings.workflowKind === "TEAM_SCREENING" || view.settings.resolutionPolicy === "CONSENSUS";
      if (!isTeamScreening && ((view.settings.workflowVersion ?? 0) >= 5 || await latestCase(c, roundId))) throw AppError.conflict("Reviewer tự sửa phiếu của mình để ghi nhận thống nhất sau thảo luận");
      if (!view.canProposeAgreement || view.completed !== view.assigned || view.hiddenReviews) throw AppError.forbidden("Chỉ reviewer đã hoàn tất phiếu trong vòng bất đồng được đề xuất quyết định chung");
      if (!isTeamScreening && (view.settings.workflowVersion ?? 0) >= 5 && !await screeningDiscussionReady(c, row)) throw AppError.conflict("Hai reviewer cần trao đổi trước khi đề xuất quyết định chung");
      if (input.decision === "CLOSED_UNRESOLVED") throw AppError.badRequest("Đề nghị này dành cho quy trình hai reviewer");
      validateResolutionEvidence(row, input);
      if (!(await screeningPeople(c)).some(p => p.id === c.actorId)) throw AppError.forbidden("Bạn không còn là reviewer đang hoạt động");
      const live = new Set((await screeningPeople(c)).map(p => p.id));
      if (view.assignments.some(a => !live.has(a.reviewerId))) throw AppError.conflict("Reviewer không còn tham gia. Cần phân xử độc lập, không thể ghi đồng thuận thay họ");
      const proposalId = randomUUID();
      if ((view.settings.workflowVersion ?? 0) >= 5 || isTeamScreening) await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId, actorId: c.actorId, type: "AGREEMENT_CONFIRMED", details: { proposalId, authorConsent: true } } });
      const next = await c.tx.screeningRound.update({ where: { id: row.id }, data: { version: { increment: 1 } } });
      for (const reviewerId of view.assignments.map(a => a.reviewerId).filter(id => id !== c.actorId)) await notificationService.create({ userId: reviewerId, type: "SCREENING_ACTION_REQUIRED", paperId: row.paperId, ...notificationText("screening.decision_proposed"), targetKind: "project", targetId: c.project.id, eventKey: `SCREENING:${proposalId}:${reviewerId}`, emailStatus: "SKIPPED" }, c.tx);
      return { roundId, result: { id: proposalId, roundId, version: next.version }, details: { ...input, proposalId, reviewIds: view.reviews.map(r => r.id).sort(), reviewerIds: view.assignments.map(a => a.reviewerId).sort(), ruleVersion: view.settings.version } };
    });
  },
  async confirmAgreement(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningAgreementConfirmSchema>) {
    return screeningCommand(project, actor, "AGREEMENT_CONFIRMED", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) return respondUnresolvedClosure(c, row, input, true);
      if ((roundSettings(row.settings).workflowVersion ?? 0) >= 8) throw AppError.conflict("Mỗi reviewer tự sửa phiếu hoặc mở hồ sơ phân xử, không xác nhận thay người còn lại"); expectWorkspaceVersion(row.version, input.expectedVersion);
      if ((roundSettings(row.settings).workflowVersion ?? 0) >= 5 || await latestCase(c, roundId)) throw AppError.conflict("Reviewer tự sửa phiếu của mình sau thảo luận");
      const agreement = await screeningAgreement(c, row);
      if (!independentWorkflow(roundSettings(row.settings)) || !agreement?.canConfirm || agreement.id !== input.proposalId) throw AppError.conflict("Đề xuất đã thay đổi hoặc bạn không có quyền xác nhận. Hãy kiểm tra lại các phiếu");
      validateResolutionEvidence(row, agreement);
      const complete = new Set([...agreement.confirmedByIds, c.actorId]).size === agreement.requiredReviewerIds.length;
      const next = await c.tx.screeningRound.update({ where: { id: row.id }, data: { ...(complete ? { status: agreement.decision } : {}), version: { increment: 1 } } });
      if (complete) {
        await c.tx.screeningFinalDecision.create({ data: { projectId: c.project.id, roundId, roundVersion: next.version, decision: agreement.decision, source: "CONSENSUS", resolutionType: "CONSENSUS_AFTER_DISCUSSION", exclusionReason: agreement.exclusionReason, sourceMaterial: agreement.sourceMaterial, reason: agreement.reason, resolverId: null, reviewIds: agreement.reviewIds } });
        await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId, actorId: c.actorId, type: "GROUP_AGREEMENT", details: { proposalId: agreement.id, decision: agreement.decision, reason: agreement.reason, reviewIds: agreement.reviewIds, confirmedByIds: [...agreement.confirmedByIds, c.actorId], ruleVersion: roundSettings(row.settings).version } } });
        await projectScreeningStatus(c, row, agreement.decision, agreement.reason);
        await notifyScreeningParticipants(c, row, "CONSENSUS_CONFIRMED", notificationText("screening.consensus_confirmed"), next.version);
        if (agreement.decision === "INCLUDED" || agreement.retrieveFullText) await advanceScreeningStage(c, next, await effectiveAssignments(c, row.id), Boolean(agreement.retrieveFullText));
      }
      return { roundId, result: { roundId, version: next.version }, details: { proposalId: agreement.id, reviewIds: agreement.reviewIds } };
    });
  },
  async proposal(project: string, actor: string, paperId: string, input: z.infer<typeof s.screeningProposalSchema>) {
    return screeningCommand(project, actor, "PROPOSAL_REASON_UPDATED", { ...input, paperId }, {}, async c => {
      const link = await researchPaper(c, paperId);
      if (link.addedById !== c.actorId) throw AppError.forbidden("Chỉ người đề xuất được sửa lý do đề xuất của mình");
      // screeningCommand holds the same project lock as ballot submission.
      if ((await reviewedProposalPapers(c, [paperId])).has(paperId)) throw AppError.conflict("Bài đã có phiếu đánh giá. Lý do đề xuất đã khóa.");
      if (link.updatedAt.toISOString() !== input.expectedUpdatedAt) throw AppError.conflict("Thông tin bài đã thay đổi, tải lại trước khi lưu");
      const updated = await c.tx.projectPaper.update({ where: { id: link.id }, data: { proposalReason: input.reason, updatedAt: new Date(Math.max(Date.now(), link.updatedAt.getTime() + 1)) } });
      return { result: { id: link.id, updatedAt: updated.updatedAt.toISOString() }, details: { paperId, before: link.proposalReason, reason: input.reason } };
    });
  },
  async unblind(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningActionSchema>) {
    return screeningCommand(project, actor, "EARLY_UNBLIND", { ...input, roundId }, { owner: true }, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Hai reviewer cập nhật phiếu trong phần thảo luận; không có phân xử hoặc ghi kết quả thủ công");
      if ((roundSettings(row.settings).workflowVersion ?? 0) >= 8) throw AppError.conflict("Mỗi reviewer tự sửa phiếu hoặc mở hồ sơ phân xử, không xác nhận thay người còn lại"); expectWorkspaceVersion(row.version, input.expectedVersion);
      if (roundSettings(row.settings).blindReview) throw AppError.conflict("Cần hoàn thành tất cả phiếu trước khi công bố theo quy tắc đã lưu");
      if (!row.active || row.unblindedAt) throw AppError.conflict("Vòng đã công bố phiếu hoặc không còn hoạt động");
      const next = await c.tx.screeningRound.update({ where: { id: roundId }, data: { unblindedAt: new Date(), independenceCompromised: true, version: { increment: 1 } } });
      return { roundId, result: { roundId, version: next.version } };
    });
  },
  async reopen(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningReopenSchema>) {
    const assignee = await getPrisma().screeningAssignment.findUnique({ where: { id: input.assignmentId }, select: { reviewerId: true } });
    return screeningCommand(project, actor, "REVIEW_REOPENED", { ...input, roundId }, { accounts: assignee ? [assignee.reviewerId] : [] }, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Hai reviewer cập nhật phiếu trong phần thảo luận; không có phân xử hoặc ghi kết quả thủ công"); expectWorkspaceVersion(row.version, input.expectedVersion);
      assertScreeningCapacity(row);
      const assignment = await c.tx.screeningAssignment.findFirst({ where: { id: input.assignmentId, roundId, projectId: c.project.id, active: true } });
      if (!assignment?.submittedAt) throw AppError.conflict("Chỉ mở lại phiếu đã gửi trong vòng hiện tại");
      if (!row.active && c.role !== "OWNER") throw AppError.forbidden("Chỉ chủ dự án được mở lại vòng trước");
      await invalidateDependentStages(c, row, input.reason);
      const protocol = independentWorkflow(roundSettings(row.settings));
      if (["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status) && c.role !== "OWNER") throw AppError.forbidden("Kết quả đã chốt. Cần chủ dự án mở lại có lý do và lưu lịch sử");
      const dispute = await latestCase(c, roundId);
      if (dispute && (Boolean(dispute.finalDecisionId) || dispute.active && await caseReady(c, dispute)) && c.role !== "OWNER") throw AppError.forbidden("Hồ sơ đã khóa hoặc có kết luận. Cần chủ dự án mở lại có lý do và lưu lịch sử");
      if (c.role !== "OWNER" && !(protocol && assignment.reviewerId === c.actorId)) throw AppError.forbidden("Chỉ chủ dự án hoặc reviewer tự mở lại phiếu của mình");
      await closeCase(c, roundId, "CANCELLED_REOPENED");
      await assertWorkspaceAssignee(c, assignment.reviewerId);
      if (protocol) await c.tx.mentorResourceShare.updateMany({ where: { projectId: c.project.id, sectionKey: adjudicationSection(row.id), revokedAt: null }, data: { revokedAt: new Date() } });
      await c.tx.screeningAssignment.update({ where: { id: assignment.id }, data: { submittedAt: null, dueAt: null, revision: { increment: 1 } } });
      const next = await c.tx.screeningRound.update({ where: { id: roundId }, data: { active: true, status: "IN_REVIEW", ...(protocol ? { finalizerId: null } : {}), independenceCompromised: row.independenceCompromised || Boolean(row.unblindedAt), version: { increment: 1 } } });
      await projectScreeningStatus(c, row, "IN_REVIEW");
      await notifyScreeningParticipants(c, row, "REOPENED", notificationText("screening.review_reopened"), next.version, [assignment.reviewerId]);
      return { roundId, result: { roundId, version: next.version }, details: { ...input, reviewerId: assignment.reviewerId, previousRevision: assignment.revision } };
    });
  },
  async comment(project: string, actor: string, roundId: string, input: z.infer<typeof s.screeningCommentSchema>) {
    return screeningCommand(project, actor, "DISCUSSION", { ...input, roundId }, { mentor: true, mentorScope: "SHARED_RESOURCES" }, async c => {
      const row = await screeningRound(c, roundId);
      if (input.shareWithAdjudicator || !c.role) throw AppError.forbidden("Không có kênh trao đổi với người phân xử");
      const ownAssignment = await c.tx.screeningAssignment.findFirst({ where: { roundId, reviewerId: c.actorId, active: true, submittedAt: { not: null } } });
      const activeCase = await latestCase(c, roundId);
      if (["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status)) throw AppError.conflict("Vòng đã có kết quả, thảo luận chỉ được xem lại");
      if (activeCase?.active && !usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Hồ sơ đã mở. Bổ sung ý kiến riêng trong thời hạn chung");
      const assignments = await effectiveAssignments(c, row.id);
      if (!row.active || !screeningReviewsVisible(row, roundSettings(row.settings), assignments)) throw AppError.conflict("Thảo luận chỉ mở sau khi công bố đánh giá độc lập");
      if (independentWorkflow(roundSettings(row.settings)) && !ownAssignment) throw AppError.forbidden("Thảo luận riêng dành cho hai reviewer");
      if (row.status === "CONSENSUS_REQUIRED") await c.tx.screeningRound.update({ where: { id: row.id }, data: { status: "CONSENSUS_IN_PROGRESS", version: { increment: 1 } } });
      const reviews = await c.tx.screeningReview.findMany({ where: { projectId: c.project.id, OR: assignments.filter(a => a.submittedAt).map(a => ({ assignmentId: a.id, revision: a.revision })) }, select: { id: true } });
      return { roundId, result: { roundId }, details: { comment: input.comment, reviewIds: reviews.map(r => r.id).sort() } };
    });
  },
  async detail(project: string, actor: string, roundId: string) { return withWorkspace(project, actor, {}, async c => roundView(c, await screeningRound(c, roundId))); },
  async board(project: string, actor: string, query: Page): Promise<ScreeningBoard> {
    return withWorkspace(project, actor, {}, async c => {
      await maintainProjectConsensus(c);
      const rounds = await c.tx.screeningRound.findMany({ where: { projectId: c.project.id, active: true }, });
      const allLinks = await c.tx.projectPaper.findMany({ where: { projectId: c.project.id }, select: { paperId: true, screeningStatus: true, addedById: true, tags: true, notes: true } });
      const isSpecialFilter = ["ALL", "CONFLICT", "PROPOSED_BY_ME", "QUEUE"].includes(query.filter);
      const mine = !isSpecialFilter ? await c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, reviewerId: c.actorId, active: true, ...(query.filter === "COMPLETED" ? { submittedAt: { not: null } } : ["PENDING", "OVERDUE"].includes(query.filter) ? { submittedAt: null } : {}), ...(query.filter === "OVERDUE" ? { dueAt: { lt: new Date() } } : {}) }, select: { roundId: true } }) : null;
      const roundIds = mine ? new Set(mine.map(a => a.roundId)) : null;
      let paperIds: string[] | null = null;
      let queueSummary: ScreeningBoard["queueSummary"];
      const queueReviewers = new Map<string, string[]>();
      if (query.filter === "CONFLICT") {
        paperIds = rounds.filter(r => ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "ADJUDICATING"].includes(r.status)).map(r => r.paperId);
      } else if (query.filter === "PROPOSED_BY_ME") {
        paperIds = allLinks.filter(l => l.addedById === c.actorId).map(l => l.paperId);
      } else if (query.filter === "QUEUE") {
        const includeAssignable = query.includeAssignable === "1" && c.role === "OWNER";
        const queue = await screeningQueue(c, { includeAssignable });
        for (const row of queue) if (row.assignableReviewerIds) queueReviewers.set(row.roundId, row.assignableReviewerIds);
        queueSummary = {
          ...(includeAssignable ? { claimable: queue.filter(r => r.claimable).length } : {}),
          available: queue.length, unclaimed: queue.filter(r => r.occupiedCount === 0).length,
          lastSlot: queue.filter(r => r.occupiedCount === 1).length, awaitingSecondReview: queue.filter(r => r.completedCount === 1).length
        };
        paperIds = queue.filter(r => !query.slots || query.slots === "ALL" || (query.slots === "UNCLAIMED" ? r.occupiedCount === 0 : r.occupiedCount === 1)).map(r => r.paperId);
      } else if (roundIds) {
        paperIds = rounds.filter(r => roundIds.has(r.id)).map(r => r.paperId);
      }
      const candidateAssignments = await c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, active: true, roundId: { in: rounds.map(r => r.id) } }, select: { roundId: true, reviewerId: true, submittedAt: true, active: true, dueAt: true } });
      const liveReviewers = new Set((await screeningPeople(c)).map(p => p.id));
      const allAssignments = candidateAssignments.filter(a => occupiedScreeningSlot(a) && (a.submittedAt || liveReviewers.has(a.reviewerId)));
      const source = query.source ? await c.tx.paper.findUnique({ where: workspaceId(query.source), select: { id: true } }) : null;
      const linkedIds = allLinks.map(l => l.paperId);
      const relatedMatches = query.q ? await Promise.all([
        c.tx.paperAuthor.findMany({ where: { paperId: { in: linkedIds }, displayName: { contains: query.q, mode: "insensitive" } }, select: { paperId: true } }),
        c.tx.paperKeyword.findMany({ where: { paperId: { in: linkedIds }, keywordName: { contains: query.q, mode: "insensitive" } }, select: { paperId: true } }),
      ]) : [];
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query.q);
      const isMongoId = /^[0-9a-f]{24}$/i.test(query.q);
      const matches = query.q ? await c.tx.paper.findMany({ where: { id: { in: linkedIds }, OR: [...(isUuid ? [{ id: query.q }] : []), ...(isMongoId ? [{ legacyMongoId: query.q }] : []), { title: { contains: query.q, mode: "insensitive" } }, { doi: { contains: query.q, mode: "insensitive" } }, { id: { in: relatedMatches.flat().map(match => match.paperId) } }] }, select: { id: true } }) : null;
      const roundByPaper = new Map(rounds.map(r => [r.paperId, r]));
      const published = await publishedScreeningRounds(c.tx, c.project.id);
      const reviewerRounds = new Set(allAssignments.filter(a => a.reviewerId === query.reviewerId).map(a => a.roundId));
      const classified = new Map<string, string | null>();
      if (query.status && ["CONFLICT", "NEEDS_CLARIFICATION", "NEEDS_MORE_INFORMATION", "EXCLUSION_REASON_MISMATCH", "RESOLVED"].includes(query.status)) {
        for (const r of rounds) classified.set(r.paperId, ["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(r.status) && !r.legacyNeedsAudit ? "RESOLVED" : ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(r.status) ? await screeningClassification(c, r) : null);
      }
      // Shared legacy labels are evidence of a past classification, never of a completed protocol.
      const state = (l: typeof allLinks[number]) => {
        const round = roundByPaper.get(l.paperId);
        if (round) return round.status;
        if (l.screeningStatus === "BACKGROUND") return "BACKGROUND";
        return "NOT_REVIEWED";
      };
      const matchIds = matches ? new Set(matches.map(p => p.id)) : null, filteredIds = paperIds ? new Set(paperIds) : null;
      const matchesStatus = (l: typeof allLinks[number]) => {
        if (!query.status) return true;
        if (classified.size) return classified.get(l.paperId) === query.status;
        const current = ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED"].includes(query.status) ? published.get(l.paperId)?.status ?? state(l) : state(l);
        if (query.status === "UNDECIDED") return !["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(current);
        if (query.status === "NEEDS_RESOLUTION") return ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "ADJUDICATING"].includes(current);
        return current === query.status;
      };
      const filterLinkedRqs = query.questionId
        ? await collectPaperLinkedResearchQuestions(c.tx, c.project.id, linkedIds, await projectQuestionOptions(c), {
            actorId: c.actorId,
            rounds,
            published,
          })
        : null;
      const matchesQuestion = (paperId: string) => {
        if (!query.questionId) return true;
        const list = filterLinkedRqs?.get(paperId) ?? [];
        return query.questionId === "NONE" ? list.length === 0 : list.some(q => q.id === query.questionId);
      };
      const ids = allLinks.filter(l => (!filteredIds || filteredIds.has(l.paperId) || Boolean(query.source && query.filter !== "QUEUE")) && (!query.source || source?.id === l.paperId) && (!matchIds || matchIds.has(l.paperId) || l.tags.some(t => t.toLocaleLowerCase().includes(query.q.toLocaleLowerCase())) || l.notes?.toLocaleLowerCase().includes(query.q.toLocaleLowerCase())) && (!query.tag || l.tags.includes(query.tag)) && (!query.proposerId || l.addedById === query.proposerId) && matchesStatus(l) && matchesQuestion(l.paperId) && (!query.reviewerId || reviewerRounds.has(roundByPaper.get(l.paperId)?.id ?? ""))).map(l => l.paperId);
      const reviewed = new Set(allAssignments.filter(a => a.submittedAt).map(a => a.roundId));
      const publishedRounds = [...published.values()];
      const finalizedRounds = publishedRounds.filter(r => !r.legacyNeedsAudit && ["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(r.status));
      const progress = {
        total: allLinks.length,
        reviewed: reviewed.size,
        finalized: finalizedRounds.length,
        legacy: allLinks.filter(l => roundByPaper.get(l.paperId)?.legacyNeedsAudit || (!roundByPaper.has(l.paperId) && l.screeningStatus !== "UNDECIDED")).length,
      };
      const queueOrder = query.filter === "QUEUE" ? new Map((paperIds ?? []).map((id, i) => [id, i])) : null;
      if (queueOrder) ids.sort((a, b) => queueOrder.get(a)! - queueOrder.get(b)!);
      const sortPapers = !queueOrder && (query.sort === "title" || query.sort === "year") ? await c.tx.paper.findMany({ where: { id: { in: ids } }, orderBy: query.sort === "title" ? [{ title: "asc" }, { id: "asc" }] : [{ publicationYear: "desc" }, { id: "asc" }], select: { id: true } }) : null;
      const sortedPage = queueOrder ? ids.slice((query.page - 1) * query.pageSize, query.page * query.pageSize) : sortPapers?.slice((query.page - 1) * query.pageSize, query.page * query.pageSize).map(p => p.id);
      const where = { projectId: c.project.id, paperId: { in: ids } };
      const [links, total, people, settings] = await Promise.all([c.tx.projectPaper.findMany({ where: sortedPage ? { projectId: c.project.id, paperId: { in: sortedPage } } : where, orderBy: [{ createdAt: query.sort === "oldest" ? "asc" : "desc" }, { id: "desc" }], ...(sortedPage ? {} : { skip: (query.page - 1) * query.pageSize, take: query.pageSize }) }), c.tx.projectPaper.count({ where }), screeningPeople(c), screeningSettings(c)]);
      const [papers, legacy, authors, files, keywords] = await Promise.all([
        c.tx.paper.findMany({ where: { id: { in: links.map(l => l.paperId) } }, select: { id: true, title: true, abstractText: true, doi: true, publicationYear: true, journalName: true, paperKind: true, paperLink: true, openAccessUrl: true, pdfPath: true, paperStatus: true, citationCount: true, openAccessStatus: true } }),
        c.tx.screeningLegacyRecord.findMany({ where: { projectId: c.project.id, paperId: { in: links.map(l => l.paperId) } }, select: { paperId: true, snapshot: true } }),
        c.tx.paperAuthor.findMany({ where: { paperId: { in: links.map(l => l.paperId) } }, orderBy: { position: "asc" }, select: { paperId: true, displayName: true } }),
        c.tx.projectPaperFile.findMany({ where: { projectId: c.project.id, paperId: { in: links.map(l => l.paperId) } }, select: { paperId: true } }),
        c.tx.paperKeyword.findMany({ where: { paperId: { in: links.map(l => l.paperId) } }, orderBy: { position: "asc" }, select: { paperId: true, keywordName: true } }),
      ]);
      const pageRounds = await c.tx.screeningRound.findMany({ where: { projectId: c.project.id, active: true, paperId: { in: links.map(l => l.paperId) } } });
      const allMyAssignments = await c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, reviewerId: c.actorId, active: true, roundId: { in: rounds.map(r => r.id) } }, select: { submittedAt: true, dueAt: true, active: true } });
      const myAssignments = allMyAssignments.filter(a => occupiedScreeningSlot(a));
      const myProgress = { assigned: myAssignments.length, completed: myAssignments.filter(a => a.submittedAt).length, pending: myAssignments.filter(a => !a.submittedAt).length, overdue: myAssignments.filter(a => !a.submittedAt && a.dueAt && a.dueAt < new Date()).length };
      const proposerIds = new Set(allLinks.flatMap(l => l.addedById ? [l.addedById] : [])), reviewerIds = new Set(allAssignments.map(a => a.reviewerId));
      const proposers = await c.tx.user.findMany({ where: { id: { in: [...new Set([...proposerIds, ...reviewerIds])] } }, select: { id: true, fullName: true } });
      const filterPeople = proposers.map(p => ({ id: p.id, name: p.fullName || "Thành viên" }));
      const filters = { proposers: filterPeople.filter(p => proposerIds.has(p.id)), reviewers: filterPeople.filter(p => reviewerIds.has(p.id)) };
      if (sortedPage) links.sort((a, b) => sortedPage.indexOf(a.paperId) - sortedPage.indexOf(b.paperId));
      const reviewedProposals = await reviewedProposalPapers(c, links.map(l => l.paperId));
      const pagePaperIds = links.map(l => l.paperId);
      const [pageEligibility, pageEvidenceRows, manuscriptUsage, pageLinkedRqs] = await Promise.all([
        pagePaperIds.length && typeof c.tx.projectEvidenceItem?.findMany === "function" ? evidenceEligibility(c.tx, c.project.id, pagePaperIds) : Promise.resolve(new Map()),
        pagePaperIds.length && typeof c.tx.projectEvidenceItem?.findMany === "function"
          ? c.tx.projectEvidenceItem.findMany({ where: { projectId: c.project.id, paperId: { in: pagePaperIds } }, select: { id: true, paperId: true, reviewState: true, origin: true } })
          : Promise.resolve([]),
        batchProjectManuscriptUsage(
          c,
          papers.map(p => ({ id: p.id, publicationYear: p.publicationYear, authors: authors.filter(a => a.paperId === p.id).map(a => a.displayName) })),
        ),
        filterLinkedRqs
          ? Promise.resolve(filterLinkedRqs)
          : collectPaperLinkedResearchQuestions(c.tx, c.project.id, pagePaperIds, settings.questionOptions ?? [], {
              actorId: c.actorId,
              rounds: pageRounds,
              published,
            }),
      ]);
      const items = await Promise.all(links.map(async l => {
        const paper = papers.find(p => p.id === l.paperId)!, round = pageRounds.find(r => r.paperId === l.paperId);
        const roundDto = round ? await roundView(c, round) : null;
        const pEv = pageEvidenceRows.filter(e => e.paperId === l.paperId);
        const elig = pageEligibility.get(l.paperId);
        const isEligible = Boolean(elig ? elig.eligible : (roundDto ? roundDto.status === "INCLUDED" && roundDto.extractionReady !== false : l.screeningStatus === "INCLUDED"));
        const verifiedCount = isEligible ? pEv.filter(e => e.reviewState === "ACCEPTED").length : 0;
        const aiPending = pEv.some(e => e.origin === "AI_SUGGESTED" && e.reviewState === "PENDING");
        const evidenceStatus: "NOT_STARTED" | "AI_SUGGESTED" | "IN_PROGRESS" | "COMPLETED" =
          pEv.length === 0 ? "NOT_STARTED" : verifiedCount > 0 ? "COMPLETED" : aiPending ? "AI_SUGGESTED" : "IN_PROGRESS";
        const usage = manuscriptUsage.get(l.paperId);
        const citedList = usage?.citedInManuscripts ?? [];
        const projectFileCount = files.filter(f => f.paperId === l.paperId).length;
        const ftState = evaluatePaperFullTextStatus({
          pdfPath: paper.pdfPath,
          paperStatus: paper.paperStatus,
          openAccessUrl: paper.openAccessUrl,
          paperLink: paper.paperLink,
          projectFileCount,
        });
        return {
          ...(round && queueReviewers.has(round.id) ? { assignableReviewerIds: queueReviewers.get(round.id) } : {}),
          tags: l.tags, notes: l.notes, importSource: l.importSource,
          proposer: l.addedById ? { id: l.addedById, name: proposers.find(p => p.id === l.addedById)?.fullName || "Thành viên" } : null,
          proposedAt: l.createdAt.toISOString(), proposalReason: l.proposalReason, updatedAt: l.updatedAt.toISOString(),
          canEditProposal: l.addedById === c.actorId && !["ARCHIVED", "COMPLETED"].includes(c.project.status) && !reviewedProposals.has(l.paperId),
          paperId: l.paperId, title: paper.title, abstractText: paper.abstractText, doi: paper.doi, publicationYear: paper.publicationYear,
          journalName: paper.journalName, paperKind: paper.paperKind,
          authors: authors.filter(a => a.paperId === l.paperId).map(a => a.displayName),
          paperLink: paper.paperLink ?? paper.openAccessUrl,
          fullTextAvailable: ftState.fullTextAvailable,
          fullTextStatus: ftState.fullTextStatus,
          citationCount: paper.citationCount, openAccessStatus: paper.openAccessStatus,
          keywords: keywords.filter(k => k.paperId === l.paperId).map(k => k.keywordName),
          legacyStatus: l.screeningStatus,
          legacyProvenance: !round && (legacy.some(r => r.paperId === l.paperId && meaningfulLegacyScreening(r.snapshot)) || ["INCLUDED", "EXCLUDED"].includes(l.screeningStatus)),
          round: roundDto,
          evidenceSummary: {
            status: evidenceStatus,
            extractionCount: pEv.length,
            verifiedCount,
            eligible: isEligible,
          },
          linkedResearchQuestions: pageLinkedRqs.get(l.paperId) ?? [],
          manuscriptCitationCount: usage?.manuscriptCitationCount ?? 0,
          bibliographyManuscriptCount: usage?.bibliographyManuscriptCount ?? 0,
          citedInManuscripts: citedList,
        };
      }));
      const backgroundCount = allLinks.filter(l => {
        const r = published.get(l.paperId) ?? roundByPaper.get(l.paperId);
        return r ? r.status === "BACKGROUND" : l.screeningStatus === "BACKGROUND";
      }).length;
      const excludedCount = publishedRounds.filter(r => r.status === "EXCLUDED").length;
      const unresolvedCount = publishedRounds.filter(r => r.status === "CLOSED_UNRESOLVED").length;
      const discussionCount = rounds.filter(r => ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "ADJUDICATING"].includes(r.status)).length;
      const selectedCount = publishedRounds.filter(r => r.status === "INCLUDED" && !(r.phase !== "FULL_TEXT" && automaticFullTextStage(roundSettings(r.settings)))).length;
      const rescreeningCount = rounds.filter(r => {
        const pub = published.get(r.paperId);
        return Boolean(pub && pub.id !== r.id);
      }).length;
      const attentionCount = Math.max(0, allLinks.length - finalizedRounds.length);
      const librarySummary = {
        selected: selectedCount,
        attention: attentionCount,
        discussion: discussionCount,
        background: backgroundCount,
        excluded: excludedCount,
        unresolved: unresolvedCount,
        rescreening: rescreeningCount,
      };
      return { ...(queueSummary ? { queueSummary } : {}), ...(c.role === "OWNER" ? { adjudicatorOptions: await screeningAdjudicatorPool(c) } : {}), librarySummary, tags: [...new Set(allLinks.flatMap(l => l.tags))].sort(), filters, progress, items, page: query.page, pageSize: query.pageSize, total, hasNext: query.page * query.pageSize < total, people, settings, teamGuidance: computeTeamWorkflowGuidance(settings, people.length), myProgress, canManage: c.role === "OWNER" && !["ARCHIVED", "COMPLETED"].includes(c.project.status) };
    });
  },
  async history(project: string, actor: string, roundId: string, page = 1, kind: "ALL" | "DISCUSSION" | "HISTORY" = "ALL") {
    return withWorkspace(project, actor, {}, async c => {
      const round = await screeningRound(c, roundId), where = { projectId: c.project.id, ...(kind === "DISCUSSION" ? { type: "DISCUSSION" } : kind === "HISTORY" ? { type: { not: "DISCUSSION" } } : {}), OR: [{ roundId }, { type: "PROPOSAL_REASON_UPDATED", details: { path: ["paperId"], equals: round.paperId } }] };
      const [rows, total] = await Promise.all([c.tx.screeningAudit.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 20, take: 20 }), c.tx.screeningAudit.count({ where })]);
      const reviewsVisible = screeningReviewsVisible(round, roundSettings(round.settings), await effectiveAssignments(c, round.id));
      const actorIds = [...new Set(rows.map(r => r.actorId))];
      const actors = actorIds.length
        ? await c.tx.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true } })
        : [];
      const actorNames = new Map(actors.map(u => [u.id, u.fullName]));
      const actorAvatars = actors.length
        ? await resolveCanonicalAvatarMap(actors, { viewerId: c.actorId, authenticatedViewer: true, db: c.tx })
        : new Map<string, string | undefined>();
      const reviewIds = [...new Set(rows.flatMap(r => {
        const d = r.details as Record<string, unknown> | null;
        return d && typeof d.reviewId === "string" ? [d.reviewId] : [];
      }))];
      const reviewRows = reviewIds.length
        ? await c.tx.screeningReview.findMany({ where: { id: { in: reviewIds }, projectId: c.project.id } })
        : [];
      const reviewById = new Map(reviewRows.map(rv => [rv.id, rv]));
      const assignmentIds = [...new Set(reviewRows.map(rv => rv.assignmentId))];
      const assignmentRows = assignmentIds.length
        ? await c.tx.screeningAssignment.findMany({ where: { id: { in: assignmentIds }, roundId, projectId: c.project.id } })
        : [];
      const assignmentById = new Map(assignmentRows.map(a => [a.id, a]));
      const items = rows.map(r => {
        const visible = ["PROPOSAL_REASON_UPDATED", "RESCREENING_STARTED", "SCREENING_REOPENED_NEW_ATTEMPT", "DEPENDENCY_INVALIDATED", "ROUND_REPLACED_MISCONFIGURED", "SIMPLE_DECISION_RECORDED"].includes(r.type) || reviewsVisible;
        let details = visible || r.actorId === c.actorId ? r.details as Record<string, unknown> : null;
        if (details && typeof details.reviewId === "string") {
          const review = reviewById.get(details.reviewId);
          const assignment = review ? assignmentById.get(review.assignmentId) : undefined;
          if (review && assignment && (visible || assignment.reviewerId === c.actorId)) details = { ...details, review: { decision: review.decision, exclusionReason: review.exclusionReason, comment: review.comment, revision: review.revision, scope: review.scope, fullTextReference: review.fullTextReference, researchQuestions: review.researchQuestions, submittedAt: review.submittedAt.toISOString() } };
        }
        const actorAvatarUrl = actorAvatars.get(r.actorId);
        return { id: r.id, type: r.type, actorId: r.actorId, actorName: actorNames.get(r.actorId) || "Thành viên", ...(actorAvatarUrl ? { actorAvatarUrl } : {}), createdAt: r.createdAt.toISOString(), details };
      });
      return { items, page, pageSize: 20, total, hasNext: page * 20 < total };
    });
  },
  async rounds(project: string, actor: string, paperId: string, page = 1) {
    return withWorkspace(project, actor, {}, async c => {
      await maintainProjectConsensus(c);
      await researchPaper(c, paperId);
      const where = { projectId: c.project.id, paperId };
      const [rows, total, legacy] = await Promise.all([c.tx.screeningRound.findMany({ where, orderBy: { number: "desc" }, skip: (page - 1) * 10, take: 10 }), c.tx.screeningRound.count({ where }), c.tx.screeningLegacyRecord.findUnique({ where: { projectId_paperId: { projectId: c.project.id, paperId } } })]);
      return { items: await Promise.all(rows.map(r => roundView(c, r))), page, pageSize: 10, total, hasNext: page * 10 < total, legacy: meaningfulLegacyScreening(legacy?.snapshot) ? legacy!.snapshot : null };
    });
  },
  async analytics(project: string, actor: string): Promise<ScreeningMetrics> {
    return withWorkspace(project, actor, {}, async c => {
      await maintainProjectConsensus(c);
      const rounds = await c.tx.screeningRound.findMany({ where: { projectId: c.project.id, active: true } });
      const published = await publishedScreeningRounds(c.tx, c.project.id);
      const metrics: ScreeningMetrics = { reviewedPapers: 0, finalizedPapers: 0, legacyPapers: 0, totalPapers: await c.tx.projectPaper.count({ where: { projectId: c.project.id } }), evaluatedPapers: rounds.length, fullyParticipated: 0, fullyReviewed: 0, agreements: 0, disagreements: 0, pendingReviews: 0, submittedReviews: 0, assignedReviews: 0, completionRate: null, agreementRate: null, conflictRate: null, unresolved: 0, resolved: 0, excludedFromAgreement: 0, distribution: { CONSENSUS_REQUIRED: 0, CONSENSUS_IN_PROGRESS: 0, WAITING_FULLTEXT: 0, NOT_REVIEWED: 0, IN_REVIEW: 0, NEEDS_RESOLUTION: 0, NEEDS_MORE_INFO: 0, ADJUDICATING: 0, AWAITING_FINALIZATION: 0, INCLUDED: 0, EXCLUDED: 0, BACKGROUND: 0, CLOSED_UNRESOLVED: 0 }, exclusionReasons: [], workload: [], kappa: cohenKappa([]) };
      const pairs: { reviewers: string[]; decisions: ScreeningChoice[] }[] = [], workload = new Map<string, ScreeningMetrics["workload"][number]>(), reasons = new Map<string, number>(); let conflicts = 0;
      for (const row of rounds) {
        const view = await roundView(c, row, published.get(row.paperId) ?? null);
        const pub = published.get(row.paperId) ?? row;
        const effectiveStatus = pub.status as ScreeningState;
        metrics.distribution[effectiveStatus]++;
        if (view.completed || pub.id !== row.id) metrics.reviewedPapers++;
        if (view.finalDecision || (pub.id !== row.id && ["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(pub.status))) metrics.finalizedPapers++;
        metrics.assignedReviews += view.assigned; metrics.submittedReviews += view.completed;
        for (const a of view.assignments) { const load = workload.get(a.reviewerId) ?? { reviewerId: a.reviewerId, name: a.name, assigned: 0, completed: 0, overdue: 0 }; load.assigned++; if (a.completed) load.completed++; if (a.overdue) load.overdue++; workload.set(a.reviewerId, load); }
        if (["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO", "ADJUDICATING"].includes(view.status)) metrics.unresolved++;
        if (view.finalDecision?.source === "MANUAL" && new Set(view.reviews.map(r => r.decision)).size > 1) metrics.resolved++;
        // Never compute any decision-derived statistic on still-blinded/incomplete rounds.
        if (!view.unblindedAt || view.assigned < view.settings.requiredReviewers || view.completed !== view.assigned) continue;
        metrics.fullyParticipated++;
        if (view.independenceCompromised) { metrics.excludedFromAgreement++; continue; }
        if (view.settings.reviewMode === "SIMPLE" || !view.settings.blindReview) continue;
        metrics.fullyReviewed++;
        // Agreement/Kappa describe independent first ballots, not revisions made after unblinding.
        const initial = view.reviewHistory?.filter(r => r.revision === 1 && view.assignments.some(a => a.id === r.assignmentId)) ?? [];
        const decisions = initial.length === 2 ? initial.map(r => r.decision) : view.reviews.filter(r => r.revision === 1).map(r => r.decision);
        if (decisions.length !== 2) { metrics.fullyReviewed--; metrics.excludedFromAgreement++; continue; }
        const same = decisions[0] === decisions[1] && ["INCLUDE", "EXCLUDE"].includes(decisions[0]!);
        const conflict = decisions.includes("INCLUDE") && decisions.includes("EXCLUDE");
        if (same) metrics.agreements++;
        else if (conflict) metrics.disagreements++;
        if (conflict) conflicts++;
        pairs.push({ reviewers: initial.length === 2 ? initial.map(r => r.reviewerId) : view.reviews.map(r => r.reviewerId), decisions });
      }
      const started = new Set(rounds.map(r => r.paperId));
      for (const link of await c.tx.projectPaper.findMany({ where: { projectId: c.project.id }, select: { paperId: true, screeningStatus: true } })) {
        if (!started.has(link.paperId)) {
          metrics.distribution.NOT_REVIEWED++;
          if (link.screeningStatus !== "UNDECIDED") metrics.legacyPapers++;
        }
      }
      metrics.pendingReviews = metrics.assignedReviews - metrics.submittedReviews; metrics.completionRate = metrics.assignedReviews ? 100 * metrics.submittedReviews / metrics.assignedReviews : null;
      metrics.agreementRate = metrics.fullyReviewed ? 100 * metrics.agreements / metrics.fullyReviewed : null; metrics.conflictRate = metrics.fullyReviewed ? 100 * conflicts / metrics.fullyReviewed : null;
      metrics.publishedSelection = { TITLE_ABSTRACT: { included: 0, excludedByCriteria: 0, closedUnresolved: 0 }, FULL_TEXT: { included: 0, excludedByCriteria: 0, closedUnresolved: 0 } };
      metrics.rescreeningPapers = rounds.filter(r => published.get(r.paperId)?.id !== r.id).length;
      const publishedDecisions = await c.tx.screeningFinalDecision.findMany({ where: { projectId: c.project.id, roundId: { in: [...published.values()].map(r => r.id) } }, orderBy: { roundVersion: "desc" } });
      const primaryReasons = new Map<string, number>();
      const primaryReasonPapers = new Map<string, Array<{ paperId: string; phase: ScreeningPhase }>>();
      const stageReasons: Record<ScreeningPhase, Map<string, number>> = { TITLE_ABSTRACT: new Map(), FULL_TEXT: new Map() };
      let finalIncluded = 0;
      for (const r of published.values()) {
        const final = publishedDecisions.find(d => d.roundId === r.id);
        if (r.legacyNeedsAudit || !final) continue;
        const phase = r.phase as ScreeningPhase;
        const bucket = metrics.publishedSelection[phase];
        if (r.status === "INCLUDED") {
          bucket.included++;
          if (!(phase !== "FULL_TEXT" && automaticFullTextStage(roundSettings(r.settings)))) finalIncluded++;
        } else if (r.status === "CLOSED_UNRESOLVED" || final.resolutionType === "CONSENSUS_NOT_REACHED") {
          bucket.closedUnresolved++;
        } else if (r.status === "EXCLUDED") {
          bucket.excludedByCriteria++;
          const reason = (final.exclusionReason || final.reason || "Không ghi cụ thể").trim();
          primaryReasons.set(reason, (primaryReasons.get(reason) ?? 0) + 1);
          const list = primaryReasonPapers.get(reason) ?? [];
          list.push({ paperId: r.paperId, phase });
          primaryReasonPapers.set(reason, list);
          stageReasons[phase].set(reason, (stageReasons[phase].get(reason) ?? 0) + 1);
        }
      }
      reasons.clear(); for (const [reason, count] of primaryReasons) reasons.set(reason, count);
      const excludedPaperIds = [...new Set([...primaryReasonPapers.values()].flat().map(item => item.paperId))];
      const excludedPaperRows = excludedPaperIds.length
        ? await c.tx.paper.findMany({ where: { id: { in: excludedPaperIds } }, select: { id: true, title: true } })
        : [];
      const excludedTitleMap = new Map(excludedPaperRows.map(p => [p.id, p.title]));
      const totalExcluded = metrics.publishedSelection.TITLE_ABSTRACT.excludedByCriteria + metrics.publishedSelection.FULL_TEXT.excludedByCriteria;
      const totalClosedUnresolved = metrics.publishedSelection.TITLE_ABSTRACT.closedUnresolved + metrics.publishedSelection.FULL_TEXT.closedUnresolved;
      metrics.prismaSummary = {
        identified: metrics.totalPapers,
        screened: metrics.reviewedPapers,
        included: finalIncluded,
        excluded: totalExcluded,
        closedUnresolved: totalClosedUnresolved,
        pending: Math.max(0, metrics.totalPapers - finalIncluded - totalExcluded - totalClosedUnresolved),
        rescreeningInProgress: metrics.rescreeningPapers,
        excludedByStage: {
          TITLE_ABSTRACT: {
            count: metrics.publishedSelection.TITLE_ABSTRACT.excludedByCriteria,
            reasons: [...stageReasons.TITLE_ABSTRACT].map(([reason, count]) => ({ reason, count })),
          },
          FULL_TEXT: {
            count: metrics.publishedSelection.FULL_TEXT.excludedByCriteria,
            reasons: [...stageReasons.FULL_TEXT].map(([reason, count]) => ({ reason, count })),
          },
        },
      };
      metrics.workload = [...workload.values()];
      metrics.exclusionReasons = [...reasons]
        .sort((a, b) => b[1] - a[1])
        .map(([reason, count]) => ({
          reason,
          count,
          papers: (primaryReasonPapers.get(reason) ?? []).map(item => ({
            paperId: item.paperId,
            title: excludedTitleMap.get(item.paperId) || "Bài báo",
            phase: item.phase,
          })),
        }));
      metrics.kappa = cohenKappa(pairs);
      return metrics;
    });
  },

  async claim(project: string, actor: string, roundId: string, rawInput: z.infer<typeof screeningClaimSchema>) {
    const input = screeningClaimSchema.parse(rawInput);
    return screeningCommand(project, actor, "ROUND_CLAIMED", { ...input, roundId }, {}, async c => {
      const { alreadyHeld, ...result } = await claimScreeningSlot(c, await screeningRound(c, roundId));
      return { roundId, result, details: { reviewerId: c.actorId, dueAt: result.dueAt, leaseHours: 24, alreadyHeld } };
    });
  },

  async release(project: string, actor: string, roundId: string, rawInput: z.infer<typeof screeningReleaseSchema>) {
    const input = screeningReleaseSchema.parse(rawInput);
    return screeningCommand(project, actor, "ROUND_RELEASED", { ...input, roundId }, {}, async c => {
      await expireScreeningClaims(c);
      const round = await screeningRound(c, roundId);
      if (!round.active || round.unblindedAt) throw AppError.conflict("Không trả suất sau khi công bố phiếu; dùng quy trình sửa phiếu");
      const assignment = await c.tx.screeningAssignment.findUnique({
        where: { roundId_reviewerId: { roundId, reviewerId: c.actorId } }
      });
      if (!assignment || !occupiedScreeningSlot(assignment) || assignment.projectId !== c.project.id) {
        throw AppError.notFound("Bạn không giữ suất đánh giá nào cho bài này");
      }
      if (assignment.submittedAt) {
        throw AppError.conflict("Đánh giá đã được gửi hoàn tất, không thể trả lại hàng đợi");
      }
      await c.tx.screeningAssignment.update({
        where: { id: assignment.id },
        data: { active: false, dueAt: null }
      });
      const remaining = await effectiveAssignments(c, roundId);
      let activeRoundId = roundId;
      let syncedToCurrentSettings = false;
      if (remaining.length === 0) {
        if (round.status === "IN_REVIEW") {
          await c.tx.screeningRound.update({ where: { id: roundId }, data: { status: "NOT_REVIEWED", version: { increment: 1 } } });
        }
        const reviewed = await roundsWithBallots(c, [roundId]);
        if (!reviewed.has(roundId) && !round.legacyNeedsAudit) {
          const [nextSettings, livePeople] = await Promise.all([screeningSettings(c), screeningPeople(c)]);
          const prevSettings = roundSettings(round.settings);
          // An occupied slot may have deferred the change. Only apply the owner's
          // choice for this exact settings version, never an older opt-in.
          const configured = await c.tx.screeningAudit.findFirst({
            where: { projectId: c.project.id, type: "CONFIGURED", details: { path: ["version"], equals: nextSettings.version } },
            select: { details: true },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          });
          const policy = configured?.details as { syncUnsubmittedRounds?: boolean; appliesTo?: string } | undefined;
          const syncRequested = policy?.syncUnsubmittedRounds ?? (policy?.appliesTo === "FUTURE_AND_UNSUBMITTED_ROUNDS");
          const workflowMismatched =
            syncRequested && nextSettings.version > 0 &&
            nextSettings.reviewMode !== "COLLABORATIVE" &&
            prevSettings.reviewMode !== "COLLABORATIVE" &&
            (prevSettings.reviewMode !== nextSettings.reviewMode ||
              prevSettings.requiredReviewers !== nextSettings.requiredReviewers ||
              (prevSettings.screeningMode ?? "SINGLE_STAGE") !== (nextSettings.screeningMode ?? "SINGLE_STAGE"));
          const criteriaMismatched =
            syncRequested && nextSettings.version > 0 &&
            (JSON.stringify(prevSettings.inclusionCriteria ?? []) !== JSON.stringify(nextSettings.inclusionCriteria ?? []) ||
              JSON.stringify(prevSettings.exclusionCriteria ?? []) !== JSON.stringify(nextSettings.exclusionCriteria ?? []) ||
              JSON.stringify(prevSettings.researchQuestions ?? []) !== JSON.stringify(nextSettings.researchQuestions ?? []));

          if (workflowMismatched && nextSettings.requiredReviewers <= livePeople.length) {
            const targetPhase = nextSettings.stages?.includes(round.phase as "TITLE_ABSTRACT" | "FULL_TEXT")
              ? (round.phase as "TITLE_ABSTRACT" | "FULL_TEXT")
              : (nextSettings.stages?.[0] ?? "TITLE_ABSTRACT");
            const phaseAllowed =
              targetPhase !== "FULL_TEXT" ||
              !nextSettings.screeningMode ||
              (await screeningFullTextAvailable(c, round.paperId));
            if (phaseAllowed) {
              await c.tx.screeningRound.update({
                where: { id: round.id },
                data: { active: false, version: { increment: 1 } },
              });
              const [lastPaperRound, priorRescreening] = await Promise.all([
                c.tx.screeningRound.findFirst({
                  where: { projectId: c.project.id, paperId: round.paperId },
                  orderBy: { number: "desc" },
                  select: { number: true },
                }),
                c.tx.screeningAudit.findFirst({
                  where: { projectId: c.project.id, roundId: round.id, type: "RESCREENING_STARTED" },
                  orderBy: { createdAt: "desc" },
                  select: { details: true },
                }),
              ]);
              const created = await c.tx.screeningRound.create({
                data: {
                  projectId: c.project.id,
                  paperId: round.paperId,
                  phase: targetPhase,
                  number: (lastPaperRound?.number ?? round.number) + 1,
                  settings: jsonSnapshot(nextSettings),
                  createdById: c.actorId,
                },
              });
              await c.tx.screeningAudit.create({
                data: {
                  projectId: c.project.id,
                  roundId: created.id,
                  actorId: c.actorId,
                  type: "ROUND_REPLACED_MISCONFIGURED",
                  details: jsonSnapshot({
                    previousRoundId: round.id,
                    previousRoundNumber: round.number,
                    previousSettings: prevSettings,
                    newSettings: nextSettings,
                    eligibleReviewerCount: livePeople.length,
                    submittedReviewsPreserved: 0,
                    triggeredBy: "RELEASE_TO_CURRENT_SETTINGS",
                  }),
                },
              });
              if (priorRescreening) {
                await c.tx.screeningAudit.create({
                  data: {
                    projectId: c.project.id,
                    roundId: created.id,
                    actorId: c.actorId,
                    type: "RESCREENING_STARTED",
                    details: jsonSnapshot(priorRescreening.details ?? {}),
                  },
                });
              } else {
                await projectScreeningStatus(c, created, "NOT_REVIEWED");
              }
              activeRoundId = created.id;
              syncedToCurrentSettings = true;
            }
          } else if (criteriaMismatched) {
            const mergedSettings = {
              ...prevSettings,
              inclusionCriteria: nextSettings.inclusionCriteria,
              exclusionCriteria: nextSettings.exclusionCriteria,
              researchQuestions: nextSettings.researchQuestions,
              version: nextSettings.version,
            };
            await c.tx.screeningRound.update({
              where: { id: round.id },
              data: { settings: jsonSnapshot(mergedSettings), version: { increment: 1 } },
            });
            syncedToCurrentSettings = true;
          }
        }
      }
      return {
        roundId: activeRoundId,
        result: { roundId: activeRoundId, released: true, ...(syncedToCurrentSettings ? { syncedToCurrentSettings: true } : {}) },
        details: { reviewerId: c.actorId, ...(syncedToCurrentSettings ? { syncedToCurrentSettings: true, previousRoundId: roundId } : {}) }
      };
    });
  },

  async extend(project: string, actor: string, roundId: string, rawInput: z.infer<typeof screeningExtendSchema>) {
    const input = screeningExtendSchema.parse(rawInput);
    return screeningCommand(project, actor, "LEASE_EXTENDED", { ...input, roundId }, {}, async c => {
      await expireScreeningClaims(c);
      const round = await screeningRound(c, roundId);
      if (!round.active || round.unblindedAt) throw AppError.conflict("Vòng không còn giữ chỗ đánh giá");
      const assignment = await c.tx.screeningAssignment.findUnique({
        where: { roundId_reviewerId: { roundId, reviewerId: c.actorId } }
      });
      if (!assignment || !occupiedScreeningSlot(assignment) || assignment.projectId !== c.project.id) {
        throw AppError.notFound("Không tìm thấy phân công của bạn cho bài này");
      }
      if (assignment.submittedAt) {
        throw AppError.conflict("Phiếu đánh giá đã được gửi, không cần gia hạn giữ chỗ");
      }
      if (!assignment.dueAt) throw AppError.conflict("Phân công này không có thời hạn nên không cần gia hạn");
      const extensionCount = await countClaimExtensions(c, roundId, c.actorId);
      if (extensionCount >= MAX_CLAIM_EXTENSIONS) {
        throw AppError.conflict("Bạn đã dùng hết lượt gia hạn (+24 giờ) cho bài này");
      }
      const nowMs = Date.now();
      const currentDue = assignment.dueAt.getTime();
      const base = currentDue > nowMs ? currentDue : nowMs;
      const newDue = new Date(base + CLAIM_HOURS * 60 * 60 * 1000);
      const updated = await c.tx.screeningAssignment.update({
        where: { id: assignment.id },
        data: { dueAt: newDue }
      });
      return {
        roundId,
        result: {
          roundId,
          assignmentId: updated.id,
          dueAt: updated.dueAt?.toISOString() ?? null,
          extensionCount: extensionCount + 1,
          maxExtensions: MAX_CLAIM_EXTENSIONS,
        },
        details: {
          reviewerId: c.actorId,
          dueAt: updated.dueAt?.toISOString() ?? null,
          extensionCount: extensionCount + 1,
          maxExtensions: MAX_CLAIM_EXTENSIONS,
        }
      };
    });
  },

  async grantProposerException(project: string, actor: string, roundId: string, rawInput: z.infer<typeof screeningProposerExceptionSchema>) {
    const input = screeningProposerExceptionSchema.parse(rawInput);
    return screeningCommand(project, actor, "PROPOSER_EXCEPTION_GRANTED", input, { owner: true }, async c => {
      const round = await screeningRound(c, roundId);
      const link = await c.tx.projectPaper.findUniqueOrThrow({
        where: { projectId_paperId: { projectId: c.project.id, paperId: round.paperId } },
        select: { addedById: true }
      });
      if (!link.addedById) throw AppError.badRequest("Bài báo không có thông tin người đề xuất");
      const authorizer = await c.tx.user.findUnique({ where: { id: c.actorId }, select: { fullName: true } });
      const details = {
        paperId: round.paperId,
        roundId: round.id,
        proposerId: link.addedById,
        reason: input.reason.trim(),
        authorizerId: c.actorId,
        authorizerName: authorizer?.fullName || "Chủ đề tài",
        grantedAt: new Date().toISOString(),
      };
      const next = await c.tx.screeningRound.update({ where: { id: round.id }, data: { version: { increment: 1 } } });
      return { roundId, result: { roundId, version: next.version, granted: true }, details };
    });
  },

  async extendDiscussion(project: string, actor: string, roundId: string, rawInput: z.infer<typeof s.screeningDiscussionExtendSchema>) {
    const input = s.screeningDiscussionExtendSchema.parse(rawInput);
    return screeningCommand(project, actor, "DISCUSSION_EXTENDED", { ...input, roundId }, { owner: true }, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Vòng hai reviewer sử dụng thời hạn và kết quả đồng thuận đã lưu; không thay đổi bằng thao tác cũ");
      expectWorkspaceVersion(row.version, input.expectedVersion);
      if (!row.active || !["NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(row.status)) {
        throw AppError.conflict("Chỉ gia hạn thảo luận cho vòng đang có bất đồng hoặc cần làm rõ.");
      }
      const timing = await getDiscussionTiming(c, row);
      if (!timing) {
        throw AppError.conflict("Vòng chưa bắt đầu giai đoạn thảo luận.");
      }
      if (timing.extensionCount >= timing.maxExtensions) {
        throw AppError.conflict(`Đã đạt giới hạn gia hạn tối đa (${timing.maxExtensions} lần).`);
      }
      const hardDeadline = new Date(timing.hardDeadlineAt);
      const currentEffective = new Date(timing.effectiveDeadlineAt);
      const newEffectiveDeadline = new Date(Math.min(currentEffective.getTime() + input.hours * 3600 * 1000, hardDeadline.getTime()));

      const extensionDetails = {
        hours: input.hours,
        reason: input.reason,
        extendedBy: c.actorId,
        newEffectiveDeadline: newEffectiveDeadline.toISOString(),
        extensionCount: timing.extensionCount + 1,
      };
      const next = await c.tx.screeningRound.update({ where: { id: roundId }, data: { version: { increment: 1 } } });
      await notifyScreeningParticipants(c, row, "DISCUSSION_EXTENDED", notificationText("screening.discussion_extended", { hours: input.hours }), next.version);
      return { roundId, result: { roundId, version: next.version, effectiveDeadlineAt: newEffectiveDeadline.toISOString() }, details: extensionDetails };
    });
  },

  async closeUnresolved(project: string, actor: string, roundId: string, rawInput: z.infer<typeof s.screeningCloseUnresolvedSchema>) {
    const input = s.screeningCloseUnresolvedSchema.parse(rawInput);
    return screeningCommand(project, actor, "ROUND_CLOSED_UNRESOLVED", { ...input, roundId }, { owner: true }, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Vòng hai reviewer sử dụng thời hạn và kết quả đồng thuận đã lưu; không thay đổi bằng thao tác cũ");
      expectWorkspaceVersion(row.version, input.expectedVersion);
      if (!row.active || !["NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(row.status)) {
        throw AppError.conflict("Vòng đã hoàn tất hoặc đã đóng.");
      }
      const timing = await getDiscussionTiming(c, row);
      const now = new Date();
      if (!timing || now < new Date(timing.effectiveDeadlineAt)) {
        throw AppError.conflict("Thời gian thảo luận ban đầu (48 giờ) chưa kết thúc. Hãy để 2 reviewer thảo luận thêm.");
      }

      const next = await c.tx.screeningRound.update({
        where: { id: roundId },
        data: { status: "CLOSED_UNRESOLVED", version: { increment: 1 } }
      });

      const details = {
        actorType: "OWNER",
        actorId: c.actorId,
        reason: input.reason,
        note: input.note ?? "",
        closedAt: now.toISOString(),
      };

      await projectScreeningStatus(c, next, "CLOSED_UNRESOLVED", input.note || input.reason);
      await reconcileScreeningObligations(c);
      await notifyScreeningParticipants(c, row, "ROUND_CLOSED", notificationText("screening.round_closed"), next.version);
      return { roundId, result: { roundId, version: next.version, status: "CLOSED_UNRESOLVED" }, details };
    });
  },

  async adoptSoloWorkflow(project: string, actor: string, roundId: string, rawInput: z.infer<typeof s.screeningAdoptSoloSchema>) {
    const input = s.screeningAdoptSoloSchema.parse(rawInput);
    return screeningCommand(project, actor, "SOLO_WORKFLOW_ADOPTED", { ...input, roundId }, { owner: true }, async c => {
      const row = await screeningRound(c, roundId);
      expectWorkspaceVersion(row.version, input.expectedVersion);
      if (!row.active || ["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status)) {
        throw AppError.conflict("Vòng sàng lọc đã kết thúc hoặc đã được thay thế");
      }
      const livePeople = await screeningPeople(c);
      if (livePeople.length !== 1) {
        throw AppError.conflict("Chuyển sang đánh giá cá nhân chỉ áp dụng khi dự án có đúng 1 thành viên đủ điều kiện sàng lọc");
      }
      const currentRoundSettings = roundSettings(row.settings);
      const currentProjectSettings = await screeningSettings(c);
      const isSystematicProtocol =
        currentRoundSettings.workflowKind === "SYSTEMATIC_REVIEW" ||
        currentRoundSettings.screeningMode === "TWO_STAGE" ||
        currentProjectSettings.workflowKind === "SYSTEMATIC_REVIEW" ||
        currentProjectSettings.screeningMode === "TWO_STAGE";
      if (isSystematicProtocol) {
        throw AppError.conflict("Tổng quan hệ thống giữ nguyên yêu cầu 2 reviewer độc lập và không tự chuyển sang đánh giá cá nhân");
      }
      if (currentRoundSettings.requiredReviewers <= 1) {
        throw AppError.conflict("Vòng hiện tại đã dùng chế độ đánh giá cá nhân");
      }
      const submittedCount = await c.tx.screeningAssignment.count({ where: { roundId: row.id, active: true, submittedAt: { not: null } } });
      if (submittedCount > 0) {
        throw AppError.conflict("Vòng đã có phiếu gửi; không thể thay thế trực tiếp. Hãy sử dụng quy trình phục hồi vòng có lý do");
      }

      // 1. Update project screening settings to SIMPLE (1 reviewer, SINGLE_STAGE) with audit
      const existingSettingsRow = await c.tx.screeningSettings.findUnique({ where: { projectId: c.project.id } });
      const nextSettingsData = {
        reviewMode: "SIMPLE",
        screeningMode: "SINGLE_STAGE",
        blindReview: false,
        resolutionPolicy: "CONSENSUS",
        requiredReviewers: 1,
        stages: ["TITLE_ABSTRACT"],
      };
      const savedSettings = existingSettingsRow
        ? await c.tx.screeningSettings.update({
            where: { projectId: c.project.id },
            data: { ...nextSettingsData, version: { increment: 1 } },
          })
        : await c.tx.screeningSettings.create({
            data: {
              projectId: c.project.id,
              ...nextSettingsData,
              consensusWindowHours: currentProjectSettings.consensusWindowHours ?? 48,
              consensusPolicy: currentProjectSettings.consensusPolicy ?? "UNANIMOUS",
              aiAssisted: currentProjectSettings.aiAssisted ?? false,
              inclusionCriteria: currentProjectSettings.inclusionCriteria ?? [],
              exclusionCriteria: currentProjectSettings.exclusionCriteria ?? [],
              researchQuestions: currentProjectSettings.researchQuestions ?? [],
              authorizedAdjudicatorIds: [],
              adjudicationCoordinatorIds: [],
            },
          });

      const updatedSettings = await screeningSettings(c);
      await c.tx.screeningAudit.create({
        data: {
          projectId: c.project.id,
          actorId: c.actorId,
          type: "RULES_UPDATED",
          details: jsonSnapshot({
            ...updatedSettings,
            version: savedSettings.version,
            adoptedSoloWorkflow: true,
            applyToFutureRounds: input.applyToFutureRounds,
          }),
        },
      });

      // 2. Replace target unsubmitted 0/2 round (and optionally all other active unsubmitted >1-reviewer rounds) preserving history immutably
      const targetRounds = input.replaceAllUnsubmitted
        ? (
            await c.tx.screeningRound.findMany({
              where: { projectId: c.project.id, active: true, status: { in: ["NOT_REVIEWED", "IN_REVIEW"] } },
              orderBy: { createdAt: "asc" },
            })
          ).filter(r => roundSettings(r.settings).requiredReviewers > 1)
        : [row];

      let primaryNewRoundId = row.id;
      let replacedCount = 0;

      for (const candidate of targetRounds) {
        const candSubmitted = await c.tx.screeningAssignment.count({
          where: { roundId: candidate.id, active: true, submittedAt: { not: null } },
        });
        if (candSubmitted > 0) continue;
        const candPrevSettings = roundSettings(candidate.settings);
        await c.tx.screeningRound.update({ where: { id: candidate.id }, data: { active: false } });
        await c.tx.screeningAssignment.updateMany({ where: { roundId: candidate.id, active: true }, data: { active: false } });
        const last = await c.tx.screeningRound.findFirst({
          where: { projectId: c.project.id, paperId: candidate.paperId },
          orderBy: { number: "desc" },
          select: { number: true },
        });
        const replacement = await c.tx.screeningRound.create({
          data: {
            projectId: c.project.id,
            paperId: candidate.paperId,
            number: (last?.number ?? 0) + 1,
            phase: candidate.phase,
            status: "NOT_REVIEWED",
            settings: jsonSnapshot(updatedSettings),
            finalizerId: null,
            createdById: c.actorId,
          },
        });
        const priorRescreening = await c.tx.screeningAudit.findFirst({
          where: { projectId: c.project.id, roundId: candidate.id, type: "RESCREENING_STARTED" },
          orderBy: { createdAt: "desc" },
          select: { details: true },
        });
        await c.tx.screeningAudit.create({
          data: {
            projectId: c.project.id,
            roundId: replacement.id,
            actorId: c.actorId,
            type: "ROUND_REPLACED_MISCONFIGURED",
            details: jsonSnapshot({
              previousRoundId: candidate.id,
              previousRoundNumber: candidate.number,
              previousSettings: candPrevSettings,
              newSettings: updatedSettings,
              eligibleReviewerCount: 1,
              submittedReviewsPreserved: 0,
              adoptedSoloWorkflow: true,
              replaceAllUnsubmitted: input.replaceAllUnsubmitted,
            }),
          },
        });
        if (priorRescreening) {
          await c.tx.screeningAudit.create({
            data: {
              projectId: c.project.id,
              roundId: replacement.id,
              actorId: c.actorId,
              type: "RESCREENING_STARTED",
              details: jsonSnapshot(priorRescreening.details ?? {}),
            },
          });
        } else {
          await projectScreeningStatus(c, replacement, "NOT_REVIEWED");
        }
        replacedCount++;
        if (candidate.id === row.id) primaryNewRoundId = replacement.id;
      }

      await c.tx.project.update({
        where: { id: c.project.id },
        data: { screeningMode: "INDEPENDENT", screeningBlinded: false, version: { increment: 1 } },
      });
      await reconcileScreeningObligations(c);
      return {
        roundId: primaryNewRoundId,
        result: { roundId: primaryNewRoundId, settingsVersion: savedSettings.version, replacedCount },
        details: { previousRoundId: row.id, newRoundId: primaryNewRoundId, settingsVersion: savedSettings.version, replacedCount, adoptedSoloWorkflow: true },
      };
    });
  },

  async reopenUnresolved(project: string, actor: string, roundId: string, rawInput: z.infer<typeof s.screeningReopenUnresolvedSchema>) {
    const input = s.screeningReopenUnresolvedSchema.parse(rawInput);
    return screeningCommand(project, actor, "SCREENING_REOPENED_NEW_ATTEMPT", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      expectWorkspaceVersion(row.version, input.expectedVersion);
      const assignments = await effectiveAssignments(c, row.id);
      const livePeople = await screeningPeople(c);
      const live = new Set(livePeople.map(p => p.id));
      const previousSettings = roundSettings(row.settings);
      const submittedAssignments = assignments.filter(a => a.submittedAt);
      const submittedIds = new Set(submittedAssignments.map(a => a.reviewerId));
      const departedSubmitted = submittedAssignments.filter(a => !live.has(a.reviewerId)).map(a => a.reviewerId);
      const freshEligibleCount = livePeople.filter(p => !submittedIds.has(p.id)).length;
      const remainingSlots = Math.max(0, previousSettings.requiredReviewers - submittedAssignments.length);
      const isTerminalReopen = ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED", "WAITING_FULLTEXT"].includes(row.status);
      const isSubmittedUnderstaffed = !isTerminalReopen && submittedAssignments.length > 0 && submittedAssignments.length < previousSettings.requiredReviewers && freshEligibleCount < remainingSlots;
      const isConflictMissingReviewer = ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(row.status) && departedSubmitted.length > 0;
      const recoveryKind = isConflictMissingReviewer ? "CONFLICT_MISSING_REVIEWER" : isSubmittedUnderstaffed ? "SUBMITTED_UNDERSTAFFED" : null;
      if (!row.active || (!isTerminalReopen && !recoveryKind)) {
        throw AppError.conflict("Chỉ đánh giá lại kết quả đã chốt hoặc phục hồi vòng thiếu người đánh giá; vòng mới có thể đã được mở");
      }
      const isAssignedReviewer = live.has(c.actorId) && assignments.some(a => a.reviewerId === c.actorId);
      if (recoveryKind && c.role !== "OWNER") {
        throw AppError.forbidden("Chỉ chủ dự án mới có quyền mở vòng phục hồi khi thiếu người đánh giá");
      }
      if (c.role !== "OWNER" && !isAssignedReviewer) {
        throw AppError.forbidden("Chỉ reviewer được phân công hoặc chủ dự án mới có quyền mở đánh giá lại");
      }
      if (isTerminalReopen && c.role !== "OWNER") {
        const latestFinal = await c.tx.screeningFinalDecision.findFirst({
          where: { roundId: row.id },
          orderBy: { roundVersion: "desc" },
          select: { createdAt: true },
        });
        const governance = await evaluateRescreenGovernance(c, row, latestFinal?.createdAt ?? null, false, isAssignedReviewer);
        if (!governance.canDirectRescreen) {
          const reasonText = describeRescreenRestrictions(governance.restrictionReasons);
          throw AppError.forbidden(
            `Không thể tự mở đánh giá lại trực tiếp (${reasonText}). Hãy gửi đề xuất đánh giá lại để chủ dự án xem xét phê duyệt.`
          );
        }
      }
      const pendingProposal = isTerminalReopen ? await loadPendingRescreenProposal(c, row.id, row.paperId) : null;
      const opened = await openRescreenRoundTx(c, row, {
        assignments,
        live,
        previousSettings,
        submittedAssignments,
        departedSubmitted,
        isTerminalReopen,
        recoveryKind,
        reasonCategory: input.reasonCategory ?? "OTHER",
        reason: input.reason,
        targetPhase: input.targetPhase,
        ...(pendingProposal ? { approvedProposalId: pendingProposal.id, proposedById: pendingProposal.proposedById } : {}),
      });
      if (pendingProposal && c.role === "OWNER") {
        await c.tx.screeningAudit.create({
          data: {
            projectId: c.project.id,
            roundId: row.id,
            actorId: c.actorId,
            type: RESCREEN_PROPOSAL_APPROVED_AUDIT,
            details: jsonSnapshot({
              proposalId: pendingProposal.id,
              roundId: row.id,
              newRoundId: opened.next.id,
              approvedById: c.actorId,
              note: "Chủ dự án đã mở vòng đánh giá lại trực tiếp",
            }),
          },
        });
      }
      return { roundId: opened.next.id, result: { roundId: opened.next.id, id: opened.next.id, version: opened.next.version }, details: opened.details };
    });
  },

  async proposeRescreen(project: string, actor: string, roundId: string, rawInput: z.infer<typeof s.screeningRescreenProposalSchema>) {
    const input = s.screeningRescreenProposalSchema.parse(rawInput);
    return screeningCommand(project, actor, RESCREEN_PROPOSAL_CREATED_AUDIT, { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      expectWorkspaceVersion(row.version, input.expectedVersion);
      const isTerminalReopen = ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED", "WAITING_FULLTEXT"].includes(row.status);
      if (!row.active || !isTerminalReopen) {
        throw AppError.conflict("Chỉ có thể đề xuất đánh giá lại cho vòng đã chốt kết quả và đang hoạt động");
      }
      if (c.role === "OWNER") {
        throw AppError.conflict("Chủ dự án có thể mở đánh giá lại trực tiếp mà không cần gửi đề xuất");
      }
      const [assignments, livePeople] = await Promise.all([effectiveAssignments(c, row.id), screeningPeople(c)]);
      const live = new Set(livePeople.map(p => p.id));
      const isAssignedReviewer = live.has(c.actorId) && assignments.some(a => a.reviewerId === c.actorId);
      if (!isAssignedReviewer) {
        throw AppError.forbidden("Chỉ reviewer được phân công trong vòng này mới có quyền đề xuất đánh giá lại");
      }
      const targetPhase = input.targetPhase ?? (row.phase as "TITLE_ABSTRACT" | "FULL_TEXT");
      if (targetPhase === "FULL_TEXT" && row.phase === "TITLE_ABSTRACT") {
        throw AppError.badRequest("Không thể đề xuất đánh giá lại giai đoạn toàn văn từ vòng tiêu đề & tóm tắt");
      }
      const latestFinal = await c.tx.screeningFinalDecision.findFirst({
        where: { roundId: row.id },
        orderBy: { roundVersion: "desc" },
        select: { createdAt: true },
      });
      const governance = await evaluateRescreenGovernance(c, row, latestFinal?.createdAt ?? null, false, isAssignedReviewer);
      if (governance.canDirectRescreen) {
        throw AppError.conflict("Vòng này đủ điều kiện để bạn tự mở đánh giá lại trực tiếp");
      }
      const existing = await loadPendingRescreenProposal(c, row.id, row.paperId);
      if (existing) {
        throw AppError.conflict("Đã có một đề xuất đánh giá lại đang chờ chủ dự án phê duyệt cho vòng này");
      }
      const proposalId = randomUUID();
      const details = {
        proposalId,
        roundId: row.id,
        paperId: row.paperId,
        reasonCategory: input.reasonCategory ?? "OTHER",
        reason: input.reason.trim(),
        targetPhase,
        restrictionReasons: governance.restrictionReasons,
        proposedById: c.actorId,
      };
      if (c.project.ownerId !== c.actorId) {
        await notificationService.create(
          {
            userId: c.project.ownerId,
            type: "SCREENING_ACTION_REQUIRED",
            paperId: row.paperId,
            ...notificationText("screening.rescreen_proposed", { reason: input.reason.trim() }),
            targetKind: "project",
            targetId: c.project.id,
            eventKey: `SCREENING:RESCREEN_PROPOSAL:${proposalId}`,
            emailStatus: "SKIPPED",
          },
          c.tx
        );
      }
      return {
        roundId: row.id,
        result: { roundId: row.id, id: proposalId, proposalId, status: "PENDING" as const },
        details,
      };
    });
  },

  async respondRescreenProposal(
    project: string,
    actor: string,
    roundId: string,
    proposalId: string,
    rawInput: z.infer<typeof s.screeningRescreenProposalRespondSchema>
  ) {
    const input = s.screeningRescreenProposalRespondSchema.parse(rawInput);
    const auditType = input.decision === "APPROVE" ? RESCREEN_PROPOSAL_APPROVED_AUDIT : RESCREEN_PROPOSAL_DECLINED_AUDIT;
    return screeningCommand(project, actor, auditType, { ...input, roundId, proposalId }, { owner: true }, async c => {
      const row = await screeningRound(c, roundId);
      expectWorkspaceVersion(row.version, input.expectedVersion);
      const isTerminalReopen = ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED", "WAITING_FULLTEXT"].includes(row.status);
      if (!row.active || !isTerminalReopen) {
        throw AppError.conflict("Vòng đánh giá không còn ở trạng thái đã chốt để xử lý đề xuất");
      }
      const pending = await loadPendingRescreenProposal(c, row.id, row.paperId);
      if (!pending || pending.id !== proposalId) {
        throw AppError.conflict("Đề xuất đánh giá lại không tồn tại hoặc đã được xử lý");
      }

      if (input.decision === "DECLINE") {
        const note = input.note?.trim() || "";
        const details = {
          proposalId,
          roundId: row.id,
          paperId: row.paperId,
          proposedById: pending.proposedById,
          declinedById: c.actorId,
          note,
        };
        if (pending.proposedById !== c.actorId) {
          await notificationService.create(
            {
              userId: pending.proposedById,
              type: "SCREENING_ACTION_REQUIRED",
              paperId: row.paperId,
              ...(note ? notificationText("screening.rescreen_declined_with_note", { note }) : notificationText("screening.rescreen_declined")),
              targetKind: "project",
              targetId: c.project.id,
              eventKey: `SCREENING:RESCREEN_DECLINED:${proposalId}`,
              emailStatus: "SKIPPED",
            },
            c.tx
          );
        }
        return {
          roundId: row.id,
          result: { roundId: row.id, id: proposalId, proposalId, status: "DECLINED" as const },
          details,
        };
      }

      const [assignments, livePeople] = await Promise.all([effectiveAssignments(c, row.id), screeningPeople(c)]);
      const live = new Set(livePeople.map(p => p.id));
      const previousSettings = roundSettings(row.settings);
      const submittedAssignments = assignments.filter(a => a.submittedAt);
      const departedSubmitted = submittedAssignments.filter(a => !live.has(a.reviewerId)).map(a => a.reviewerId);
      const opened = await openRescreenRoundTx(c, row, {
        assignments,
        live,
        previousSettings,
        submittedAssignments,
        departedSubmitted,
        isTerminalReopen: true,
        recoveryKind: null,
        reasonCategory: pending.reasonCategory,
        reason: pending.reason,
        targetPhase: pending.targetPhase,
        approvedProposalId: proposalId,
        proposedById: pending.proposedById,
        approvalNote: input.note?.trim() || undefined,
      });

      const details = {
        proposalId,
        roundId: row.id,
        paperId: row.paperId,
        newRoundId: opened.next.id,
        newRoundNumber: opened.next.number,
        proposedById: pending.proposedById,
        approvedById: c.actorId,
        note: input.note?.trim() || "",
      };

      if (pending.proposedById !== c.actorId) {
        await notificationService.create(
          {
            userId: pending.proposedById,
            type: "SCREENING_ACTION_REQUIRED",
            paperId: row.paperId,
            ...(details.note ? notificationText("screening.rescreen_approved_with_note", { note: details.note }) : notificationText("screening.rescreen_approved")),
            targetKind: "project",
            targetId: c.project.id,
            eventKey: `SCREENING:RESCREEN_APPROVED:${proposalId}`,
            emailStatus: "SKIPPED",
          },
          c.tx
        );
      }

      return {
        roundId: row.id,
        result: {
          roundId: opened.next.id,
          id: opened.next.id,
          version: opened.next.version,
          proposalId,
          status: "APPROVED" as const,
          newRoundId: opened.next.id,
        },
        details,
      };
    });
  },

  async requestMoreInfo(project: string, actor: string, roundId: string, rawInput: z.infer<typeof s.screeningRequestMoreInfoSchema>) {
    const input = s.screeningRequestMoreInfoSchema.parse(rawInput);
    return screeningCommand(project, actor, "MORE_INFO_REQUESTED", { ...input, roundId }, {}, async c => {
      const row = await screeningRound(c, roundId);
      if (usesTwoReviewerConsensus(row.settings)) throw AppError.conflict("Vòng hai reviewer sử dụng thời hạn và kết quả đồng thuận đã lưu; không thay đổi bằng thao tác cũ");
      expectWorkspaceVersion(row.version, input.expectedVersion);
      if (!row.active || !["NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(row.status)) {
        throw AppError.conflict("Chỉ có thể yêu cầu thêm thông tin cho vòng đang có bất đồng hoặc cần làm rõ.");
      }
      const ownAssignment = await c.tx.screeningAssignment.findFirst({
        where: { roundId, reviewerId: c.actorId, active: true, submittedAt: { not: null } }
      });
      if (!ownAssignment) {
        throw AppError.forbidden("Chỉ reviewer đã gửi phiếu trong vòng mới có thể yêu cầu làm rõ thêm thông tin.");
      }
      const next = await c.tx.screeningRound.update({
        where: { id: roundId },
        data: { status: "NEEDS_MORE_INFO", version: { increment: 1 } }
      });
      const now = new Date();
      const details = {
        reason: input.reason.trim(),
        requestedBy: c.actorId,
        requestedAt: now.toISOString(),
      };
      await projectScreeningStatus(c, next, "NEEDS_MORE_INFO", input.reason);
      const otherReviewers = (await effectiveAssignments(c, row.id))
        .map(a => a.reviewerId)
        .filter(id => id !== c.actorId);
      for (const reviewerId of otherReviewers) {
        await notificationService.create({
          userId: reviewerId,
          type: "SCREENING_ACTION_REQUIRED",
          paperId: row.paperId,
          ...notificationText("screening.clarification_requested", { reason: input.reason.trim() }),
          targetKind: "project",
          targetId: c.project.id,
          eventKey: `SCREENING:MORE_INFO:${roundId}:${now.getTime()}`,
          emailStatus: "SKIPPED",
        }, c.tx);
      }
      return { roundId, result: { roundId, version: next.version, status: "NEEDS_MORE_INFO" }, details };
    });
  },

  async claimNext(project: string, actor: string, rawInput: { clientKey?: string } = {}) {
    const input = screeningClaimSchema.parse(rawInput);
    return screeningCommand(project, actor, "NEXT_ROUND_CLAIMED", input, {}, async c => {
      await expireScreeningClaims(c);
      const [chosen] = await screeningQueue(c);
      if (!chosen) return { result: { paperId: null, roundId: null, dueAt: null } };
      const { alreadyHeld, ...result } = await claimScreeningSlot(c, await screeningRound(c, chosen.roundId));
      return { roundId: chosen.roundId, result, details: { reviewerId: c.actorId, dueAt: result.dueAt, leaseHours: CLAIM_HOURS, alreadyHeld } };
    });
  },

  async workspaceSummary(project: string, actor: string): Promise<ScreeningWorkspaceSummary> {
    return withWorkspace(project, actor, {}, async c => {
      // Reconcile deadlines and task ledger inside one serialized maintenance lock
      // so concurrent GET polls never race or collide with ballot writes.
      await withProjectMaintenanceLock(c, async locked => {
        await expireScreeningClaims(locked);
        await reconcileScreeningObligations(locked);
      });
      const now = new Date();
      const liveReviewers = new Set((await screeningPeople(c)).map(p => p.id));
      const effectiveSlot = (a: { active: boolean; submittedAt: Date | null; dueAt: Date | null; reviewerId: string }) =>
        occupiedScreeningSlot(a, now) && Boolean(a.submittedAt || liveReviewers.has(a.reviewerId));

      // 1. My active claims (with countdown)
      const myActiveAssigns = await c.tx.screeningAssignment.findMany({
        where: {
          projectId: c.project.id,
          reviewerId: c.actorId,
          active: true,
          submittedAt: null,

        }
      });
      const claimRounds = await c.tx.screeningRound.findMany({
        where: {
          id: { in: myActiveAssigns.map(a => a.roundId) },
          projectId: c.project.id,
          active: true,
          status: { notIn: ["INCLUDED", "EXCLUDED", "BACKGROUND"] }
        }
      });
      const claimPapers = await c.tx.paper.findMany({
        where: { id: { in: claimRounds.map(r => r.paperId) } },
        select: { id: true, title: true, publicationYear: true, journalName: true }
      });
      const claimAuthors = await c.tx.paperAuthor.findMany({
        where: { paperId: { in: claimPapers.map(p => p.id) } },
        orderBy: { position: "asc" },
        select: { paperId: true, displayName: true }
      });

      const claimAssignments = await c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, roundId: { in: claimRounds.map(r => r.id) }, active: true } });
      const claimNames = await c.tx.user.findMany({ where: { id: { in: claimAssignments.map(a => a.reviewerId) } }, select: { id: true, fullName: true } });
      const claimExtensions = await countClaimExtensionsByRound(c, claimRounds.map(r => r.id), [c.actorId]);
      const myActiveClaims = claimRounds.filter(r => !r.legacyNeedsAudit).map(r => {
        const assign = myActiveAssigns.find(a => a.roundId === r.id)!;
        const paper = claimPapers.find(p => p.id === r.paperId);
        const authors = claimAuthors.filter(a => a.paperId === r.paperId).map(a => a.displayName);
        const dueAt = assign.dueAt;
        const graceEndsAt = claimGraceEndsAt(dueAt);
        const overdue = Boolean(dueAt && dueAt.getTime() <= now.getTime());
        const expiresInSeconds = dueAt ? Math.max(0, Math.floor((dueAt.getTime() - now.getTime()) / 1000)) : null;
        const graceRemainingSeconds = graceEndsAt ? Math.max(0, Math.floor((graceEndsAt.getTime() - now.getTime()) / 1000)) : null;
        const extensionCount = claimExtensions.get(`${r.id}:${c.actorId}`) ?? 0;
        return {
          paperId: r.paperId,
          roundId: r.id,
          assignmentId: assign.id,
          title: paper?.title || "Bài báo",
          authors,
          publicationYear: paper?.publicationYear || null,
          journalName: paper?.journalName || null,
          phase: r.phase as ScreeningPhase,
          dueAt: dueAt?.toISOString() ?? null,
          graceEndsAt: graceEndsAt?.toISOString() ?? null,
          overdue,
          expiresInSeconds,
          graceRemainingSeconds,
          canExtend: Boolean(dueAt && !r.unblindedAt && extensionCount < MAX_CLAIM_EXTENSIONS),
          canRelease: !r.unblindedAt,
          partner: (() => { const a = claimAssignments.find(a => a.roundId === r.id && a.reviewerId !== c.actorId && effectiveSlot(a)); return a ? { name: claimNames.find(p => p.id === a.reviewerId)?.fullName || "Thành viên", completed: Boolean(a.submittedAt) } : null; })(),
        };
      });

      // Sort claims so the one expiring soonest is at the very top
      myActiveClaims.sort((a, b) => {
        const aTime = a.expiresInSeconds ?? Infinity;
        const bTime = b.expiresInSeconds ?? Infinity;
        return aTime - bTime;
      });

      // 2. Pending consensus confirmations
      const mySubmittedAssigns = await c.tx.screeningAssignment.findMany({
        where: { projectId: c.project.id, reviewerId: c.actorId, active: true, submittedAt: { not: null } },
        select: { roundId: true }
      });
      const consensusRounds = await c.tx.screeningRound.findMany({
        where: {
          id: { in: mySubmittedAssigns.map(a => a.roundId) },
          projectId: c.project.id,
          active: true,
          status: { in: ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO"] }
        }
      });
      const pendingConsensus: ScreeningWorkspaceSummary["pendingConsensus"] = [];
      for (const r of consensusRounds) {
        if (!usesTwoReviewerConsensus(r.settings) && ((roundSettings(r.settings).workflowVersion ?? 0) >= 5 || await latestCase(c, r.id))) continue;
        const agreement = await screeningAgreement(c, r);
        if (agreement && agreement.canConfirm) {
          const paper = await c.tx.paper.findUnique({ where: { id: r.paperId }, select: { title: true } });
          const proposer = await c.tx.user.findUnique({ where: { id: agreement.proposedById }, select: { fullName: true } });
          pendingConsensus.push({
            paperId: r.paperId,
            roundId: r.id,
            agreementId: agreement.id,
            title: paper?.title || "Bài báo",
            decision: agreement.decision,
            reason: agreement.reason,
            proposedByName: proposer?.fullName || "Thành viên",
          });
        }
      }

      // Reconcile the common deadline under the project lock. Tasks and Papers share this projection.
      const adjudicationBlockedReason = await adjudicationTeamRequirement(c);
      const activeCases = await c.tx.screeningAdjudicationCase.findMany({ where: { projectId: c.project.id, active: true } });
      const pendingAdjudications: ScreeningWorkspaceSummary["pendingAdjudications"] = [];
      for (const initial of activeCases) {
        const r = await screeningRound(c, initial.roundId);
        const dispute = await ensureAssignment(c, r, initial);
        if (!r.active || dispute.reviewerIds.includes(c.actorId)) continue;
        try {
          const cv = await caseView(c, r, dispute);
          if (!cv.adjudicationBlockedReason && (cv.canResolve || cv.canCoordinate && (cv.status === "WAITING_ASSIGNMENT" || cv.status === "COI_REVIEW"))) {
            pendingAdjudications.push({ paperId: r.paperId, roundId: r.id, title: (dispute.packet as unknown as { paper: { title: string } }).paper.title, status: r.status as ScreeningState, caseStatus: cv.status });
          }
        } catch (error) { if (error instanceof AppError && error.statusCode === 404) continue; throw error; }
      }

      // 4. Proposals by me
      const myProposalsCount = await c.tx.projectPaper.count({
        where: { projectId: c.project.id, addedById: c.actorId }
      });
      const allMyProposals = await c.tx.projectPaper.findMany({
        where: { projectId: c.project.id, addedById: c.actorId },
        orderBy: { createdAt: "desc" },
        take: 5,
      });
      const recentPaperIds = allMyProposals.map(p => p.paperId);
      const recentPapers = await c.tx.paper.findMany({
        where: { id: { in: recentPaperIds } },
        select: { id: true, title: true, publicationYear: true, journalName: true }
      });
      const recentRounds = await c.tx.screeningRound.findMany({
        where: { projectId: c.project.id, paperId: { in: recentPaperIds }, active: true }
      });
      const recentAssignments = await c.tx.screeningAssignment.findMany({
        where: { projectId: c.project.id, roundId: { in: recentRounds.map(r => r.id) }, active: true }
      });
      const recentDecisions = await c.tx.screeningFinalDecision.findMany({
        where: { projectId: c.project.id, roundId: { in: recentRounds.map(r => r.id) } },
        orderBy: { roundVersion: "desc" }
      });

      const recentClassifications = new Map();
      for (const r of recentRounds) recentClassifications.set(r.id, await screeningClassification(c, r));
      const recentCases = await c.tx.screeningAdjudicationCase.findMany({ where: { projectId: c.project.id, roundId: { in: recentRounds.map(r => r.id) } }, orderBy: { createdAt: "desc" }, select: { roundId: true, status: true } });
      const recentProposals = allMyProposals.map(p => {
        const paper = recentPapers.find(pp => pp.id === p.paperId);
        const round = recentRounds.find(r => r.paperId === p.paperId);
        const s = round ? roundSettings(round.settings) : null;
        const assigns = round ? recentAssignments.filter(a => a.roundId === round.id) : [];
        const completed = assigns.filter(a => a.submittedAt).length;
        const held = assigns.filter(a => !a.submittedAt && effectiveSlot(a)).length;
        const required = s?.requiredReviewers || 2;
        const decision = round?.unblindedAt && ["INCLUDED", "EXCLUDED", "BACKGROUND"].includes(round.status)
          ? recentDecisions.find(d => d.roundId === round.id)?.decision || null : null;

        return {
          paperId: p.paperId,
          title: paper?.title || "Bài báo",
          publicationYear: paper?.publicationYear,
          journalName: paper?.journalName,
          proposedAt: p.createdAt.toISOString(),
          screeningStatus: p.screeningStatus,
          classification: round ? recentClassifications.get(round.id) : null,
          roundStatus: round?.status as ScreeningState | undefined,
          caseStatus: recentCases.find(item => item.roundId === round?.id)?.status,
          finalDecision: decision,
          legacyProgress: s?.reviewMode === "COLLABORATIVE" || Boolean(round?.legacyNeedsAudit) ||
            (!round && meaningfulLegacyScreening({ ...p, status: p.screeningStatus })) ||
            Boolean(decision && (s?.workflowVersion ?? 0) < 6),
          legacyNeedsAudit: round?.legacyNeedsAudit ?? false,
          reviewProgress: { completed, required, held },
        };
      });

      // 5. Eligible queue count and next paper
      const eligibleRounds = await screeningQueue(c);

      const eligibleQueueCount = eligibleRounds.length;
      const nextEligiblePaperId = eligibleRounds[0]?.paperId ?? null;

      // 6. Discovery goal
      const settings = await screeningSettings(c);
      const startOfPeriod = new Date(now);
      if (settings.discoveryGoalPeriod === "MONTH") {
        startOfPeriod.setDate(1);
        startOfPeriod.setHours(0, 0, 0, 0);
      } else {
        const day = startOfPeriod.getDay();
        const diff = startOfPeriod.getDate() - day + (day === 0 ? -6 : 1);
        startOfPeriod.setDate(diff);
        startOfPeriod.setHours(0, 0, 0, 0);
      }

      const currentPeriodCount = await c.tx.projectPaper.count({
        where: {
          projectId: c.project.id,
          addedById: c.actorId,
          createdAt: { gte: startOfPeriod }
        }
      });

      const target = settings.discoveryGoalTarget || 2;
      const discoveryGoal = {
        enabled: settings.discoveryGoalEnabled || false,
        target,
        period: settings.discoveryGoalPeriod || "WEEK",
        paused: settings.discoveryGoalPaused || false,
        currentCount: currentPeriodCount,
        remaining: Math.max(0, target - currentPeriodCount)
      };

      // 7. Capacity advice
      const totalProjectPapers = await c.tx.projectPaper.count({ where: { projectId: c.project.id } });
      let queueStatus: "EMPTY_LIBRARY" | "EMPTY_QUEUE" | "NORMAL" | "HIGH_BACKLOG" = "NORMAL";
      let message = "Tiến độ sàng lọc đang duy trì đều đặn. Tiếp tục đánh giá các bài trong hàng đợi.";
      let suggestedAction: "DISCOVER_MORE" | "REVIEW_QUEUE" | "FOCUS_RQ" | undefined = undefined;

      if (totalProjectPapers === 0) {
        queueStatus = "EMPTY_LIBRARY";
        message = "Dự án chưa có bài báo nào trong thư viện. Hãy bắt đầu bằng cách tìm kiếm và đề xuất tài liệu.";
        suggestedAction = "DISCOVER_MORE";
      } else if (eligibleQueueCount === 0) {
        queueStatus = "EMPTY_QUEUE";
        message = "Hiện không có suất phù hợp để bạn nhận. Kiểm tra Việc của tôi hoặc Thư viện: bài có thể đã được nhận đủ người hay đang chờ giải quyết bất đồng.";
        suggestedAction = "DISCOVER_MORE";
      } else if (eligibleQueueCount > 10) {
        queueStatus = "HIGH_BACKLOG";
        message = "Đang có nhiều bài chờ đánh giá trong hàng đợi. Nhóm nên tập trung hoàn thành các vòng sàng lọc hiện có trước khi đề xuất thêm.";
        suggestedAction = "REVIEW_QUEUE";
      }

      const pendingDiscussions: NonNullable<ScreeningWorkspaceSummary["pendingDiscussions"]> = [];
      const liveReviewerIds = new Set((await screeningPeople(c)).map(p => p.id));
      for (const r of consensusRounds.filter(r => !pendingConsensus.some(p => p.roundId === r.id))) {
        const view = await roundView(c, r);
        const agreement = view.agreement;
        const activeDispute = activeCases.find(row => row.roundId === r.id);
        const departedReviewer = view.assignments.some(a => !liveReviewerIds.has(a.reviewerId));
        if (view.consensus && !view.consensus.canUpdate) continue;
        if (r.legacyNeedsAudit || activeDispute?.active || view.hiddenReviews || view.resolution || r.finalizerId || agreement && agreement.decision !== "CLOSED_UNRESOLVED" && !agreement.canConfirm && !agreement.canDecline && !departedReviewer) continue;
        pendingDiscussions.push({ paperId: r.paperId, roundId: r.id, status: r.status as ScreeningState, classification: view.classification, phase: view.phase, title: (await c.tx.paper.findUnique({ where: { id: r.paperId }, select: { title: true } }))?.title || "Bài báo" });
      }
      const expired = await c.tx.screeningAssignment.findMany({ where: { projectId: c.project.id, reviewerId: c.actorId, active: false, submittedAt: null, dueAt: { lte: now } }, select: { roundId: true } });
      const expiredRounds = await c.tx.screeningRound.findMany({ where: { projectId: c.project.id, id: { in: expired.map(a => a.roundId) }, active: true }, select: { id: true, paperId: true } });
      const expiredClaims = await Promise.all(expiredRounds.map(async r => ({ paperId: r.paperId, roundId: r.id, title: (await c.tx.paper.findUnique({ where: { id: r.paperId }, select: { title: true } }))?.title || "Bài báo" })));
      const completedPersonalReviews = await c.tx.screeningAssignment.count({ where: { projectId: c.project.id, reviewerId: c.actorId, submittedAt: { not: null } } });
      // Tracked disputes and completed evaluations for the current reviewer
      const myTrackedDisputes: NonNullable<ScreeningWorkspaceSummary["myTrackedDisputes"]> = [];
      const myCompletedEvaluations: NonNullable<ScreeningWorkspaceSummary["myCompletedEvaluations"]> = [];
      const myEvaluations: NonNullable<ScreeningWorkspaceSummary["myEvaluations"]> = [];

      const myReviewAssignments = await c.tx.screeningAssignment.findMany({
        where: { projectId: c.project.id, reviewerId: c.actorId },
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        select: { id: true, roundId: true, submittedAt: true, active: true }
      });

      if (myReviewAssignments.length > 0) {
        const submittedRoundIds = Array.from(new Set(myReviewAssignments.map(a => a.roundId)));
        const submittedRounds = await c.tx.screeningRound.findMany({
          where: { id: { in: submittedRoundIds }, projectId: c.project.id },
          select: { id: true, paperId: true, phase: true, status: true, active: true, legacyNeedsAudit: true, settings: true, number: true, consensusStartedAt: true }
        });

        const submittedPaperIds = Array.from(new Set(submittedRounds.map(r => r.paperId)));
        const papers = await c.tx.paper.findMany({
          where: { id: { in: submittedPaperIds } },
          select: { id: true, title: true, publicationYear: true, journalName: true }
        });
        const paperMap = new Map(papers.map(p => [p.id, p]));

        const myReviews = await c.tx.screeningReview.findMany({
          where: { projectId: c.project.id, assignmentId: { in: myReviewAssignments.map(a => a.id) } },
          orderBy: { revision: "desc" },
          select: { assignmentId: true, decision: true, submittedAt: true }
        });
        const myReviewMap = new Map<string, (typeof myReviews)[number]>();
        for (const rev of myReviews) {
          if (!myReviewMap.has(rev.assignmentId)) myReviewMap.set(rev.assignmentId, rev);
        }

        const invalidations = await c.tx.screeningAudit.findMany({ where: { projectId: c.project.id, roundId: { in: submittedRoundIds }, type: "DEPENDENCY_INVALIDATED" }, select: { roundId: true } });
        const invalidatedRounds = new Set(invalidations.map(a => a.roundId));
        const finalDecisions = await c.tx.screeningFinalDecision.findMany({
          where: { projectId: c.project.id, roundId: { in: submittedRoundIds } },
          orderBy: { roundVersion: "desc" },
          select: { roundId: true, decision: true, resolverId: true, createdAt: true, resolutionType: true, reason: true, sourceMaterial: true }
        });
        const finalDecisionMap = new Map<string, (typeof finalDecisions)[number]>();
        for (const fd of finalDecisions) {
          if (!finalDecisionMap.has(fd.roundId)) finalDecisionMap.set(fd.roundId, fd);
        }

        const allCases = await c.tx.screeningAdjudicationCase.findMany({
          where: { projectId: c.project.id, roundId: { in: submittedRoundIds } },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            roundId: true,
            status: true,
            deadline: true,
            active: true,
            lockedAt: true,
            packetVersion: true,
          }
        });
        const activeCases = allCases.filter(ac => ac.active);
        const adjudicatedRoundIds = new Set(allCases.filter(ac => ac.status === "COMPLETED").map(ac => ac.roundId));
        const caseIds = activeCases.map(ac => ac.id);
        // Only inspect the caller's submission metadata. Never return sealed text here.
        const ownStatements = caseIds.length ? await c.tx.screeningAdjudicationStatement.findMany({
          where: { caseId: { in: caseIds }, reviewerId: c.actorId },
          select: { caseId: true, packetVersion: true },
        }) : [];
        const invitations = caseIds.length
          ? await c.tx.screeningAdjudicationInvitation.findMany({
            where: { caseId: { in: caseIds }, status: "ASSIGNED" },
            orderBy: { createdAt: "desc" },
            select: { caseId: true, userId: true, role: true, status: true }
          })
          : [];
        const adjudicatorUserIds = invitations.map(inv => inv.userId);
        const adjudicatorUsers = adjudicatorUserIds.length
          ? await c.tx.user.findMany({ where: { id: { in: adjudicatorUserIds } }, select: { id: true, fullName: true } })
          : [];
        const userNameMap = new Map(adjudicatorUsers.map(u => [u.id, u.fullName]));
        const caseAdjudicatorMap = new Map<string, string>();
        for (const inv of invitations) {
          const name = userNameMap.get(inv.userId);
          if (name && !caseAdjudicatorMap.has(inv.caseId)) {
            caseAdjudicatorMap.set(inv.caseId, name);
          }
        }
        const adjudicationCaseMap = new Map<string, { id: string; roundId: string; status: string; deadline: Date; adjudicatorName: string | null; needsMyStatement: boolean }>();
        for (const ac of activeCases) {
          if (!adjudicationCaseMap.has(ac.roundId)) {
            adjudicationCaseMap.set(ac.roundId, {
              ...ac,
              needsMyStatement: !adjudicationBlockedReason && !["ARCHIVED", "COMPLETED"].includes(c.project.status) && !ac.lockedAt && ac.deadline > now && ["COLLECTING", "COI_REVIEW"].includes(ac.status) && !ownStatements.some(s => s.caseId === ac.id && s.packetVersion === ac.packetVersion),
              adjudicatorName: caseAdjudicatorMap.get(ac.id) || null
            });
          }
        }

        const resolverIds = Array.from(new Set(finalDecisions.map(fd => fd.resolverId).filter((id): id is string => Boolean(id))));
        const resolvers = resolverIds.length
          ? await c.tx.user.findMany({ where: { id: { in: resolverIds } }, select: { id: true, fullName: true } })
          : [];
        const resolverNameMap = new Map(resolvers.map(u => [u.id, u.fullName]));

        for (const assign of myReviewAssignments) {
          const r = submittedRounds.find(round => round.id === assign.roundId);
          if (!r) continue;
          const paper = paperMap.get(r.paperId);
          const title = paper?.title || "Bài báo";
          const review = myReviewMap.get(assign.id);
          if (!review) continue;
          const myDecision = review.decision as ScreeningChoice;
          const latestFinal = finalDecisionMap.get(r.id);
          const fd = latestFinal?.decision === r.status ? latestFinal : undefined;
          const ac = consensusPending(r.status) || r.consensusStartedAt ? undefined : adjudicationCaseMap.get(r.id);
          const finalDecision = fd?.decision ?? (["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(r.status) ? r.status : null);
          const isAdjudicated = fd?.resolutionType === "ADJUDICATION" || Boolean(fd?.resolverId && adjudicatedRoundIds.has(r.id));
          const classification = r.status === "NEEDS_RESOLUTION" || consensusPending(r.status) ? await screeningClassification(c, await screeningRound(c, r.id)) : null;
          // Own ballot and team outcome are independent. Never infer a ballot from the final decision.
          if (!myEvaluations.some(item => item.roundId === r.id)) myEvaluations.push({
            invalidated: !r.active && invalidatedRounds.has(r.id), paperId: r.paperId, roundId: r.id, title,
            publicationYear: paper?.publicationYear ?? null, journalName: paper?.journalName ?? null,
            phase: r.phase as ScreeningPhase, myDecision,
            submittedAt: review.submittedAt.toISOString(),
            groupStatus: r.status === "CLOSED_UNRESOLVED" ? "CLOSED_UNRESOLVED"
              : r.status === "WAITING_FULLTEXT" ? "WAITING_FULLTEXT"
                : finalDecision === "INCLUDED" && r.phase === "TITLE_ABSTRACT" && automaticFullTextStage(roundSettings(r.settings)) ? "ADVANCE_TO_FULLTEXT"
                  : finalDecision === "INCLUDE" || finalDecision === "INCLUDED" ? "INCLUDED"
                    : finalDecision === "EXCLUDE" || finalDecision === "EXCLUDED" ? "EXCLUDED"
                      : finalDecision === "BACKGROUND" ? "BACKGROUND"
                        : ac || r.status === "ADJUDICATING" ? "ADJUDICATING"
                          : finalDecision === "NEEDS_MORE_INFO" || r.status === "NEEDS_MORE_INFO" ? "NEEDS_MORE_INFO"
                            : consensusPending(r.status) ? r.status as "CONSENSUS_REQUIRED" | "CONSENSUS_IN_PROGRESS"
                              : r.status === "NEEDS_RESOLUTION" ? classification === "NEEDS_CLARIFICATION" || classification === "NEEDS_MORE_INFORMATION" ? "NEEDS_MORE_INFO" : "CONFLICT"
                                : r.status === "AWAITING_FINALIZATION" ? "AWAITING_FINALIZATION" : "WAITING_REVIEWER",
            finalDecision, isAdjudicated,
            decidedAt: fd?.createdAt?.toISOString() ?? null,
            resolverName: fd?.resolverId ? resolverNameMap.get(fd.resolverId) ?? null : null,
            roundNumber: r.number,
            acceptedForAnalysis: r.active && r.status === "INCLUDED" && !r.legacyNeedsAudit && !(r.phase !== "FULL_TEXT" && automaticFullTextStage(roundSettings(r.settings))),
            caseStatus: ac?.status ?? null,
            groupReason: fd?.reason ?? null,
            groupSourceMaterial: fd?.sourceMaterial ?? null,
          });

          if (finalDecision && finalDecision !== "NEEDS_MORE_INFO") {
            myCompletedEvaluations.push({
              paperId: r.paperId,
              roundId: r.id,
              title,
              publicationYear: paper?.publicationYear ?? null,
              journalName: paper?.journalName ?? null,
              phase: r.phase as ScreeningPhase,
              finalDecision: fd?.decision || r.status,
              myDecision,
              decidedAt: fd?.createdAt ? fd.createdAt.toISOString() : null,
              resolverName: fd?.resolverId ? resolverNameMap.get(fd.resolverId) ?? null : null,
              isAdjudicated,
            });
          } else if (!r.consensusStartedAt && r.active && assign.active && (r.status === "ADJUDICATING" || adjudicationCaseMap.has(r.id) || ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(r.status))) {
            const ac = consensusPending(r.status) || r.consensusStartedAt ? undefined : adjudicationCaseMap.get(r.id);
            myTrackedDisputes.push({
              paperId: r.paperId,
              roundId: r.id,
              title,
              publicationYear: paper?.publicationYear ?? null,
              journalName: paper?.journalName ?? null,
              phase: r.phase as ScreeningPhase,
              status: r.status as ScreeningState,
              caseStatus: ac?.status,
              needsMyStatement: Boolean(r.active && ac?.needsMyStatement),
              myDecision,
              deadline: ac?.deadline ? ac.deadline.toISOString() : null,
              adjudicatorName: ac?.adjudicatorName ?? null,
            });
          }
        }
      }
      const informationRounds = await c.tx.screeningRound.findMany({ where: { projectId: c.project.id, active: true, status: { in: ["WAITING_FULLTEXT", "NEEDS_MORE_INFO"] } } });
      const pendingInformation: NonNullable<ScreeningWorkspaceSummary["pendingInformation"]> = [];
      for (const r of informationRounds) {
        const view = await roundView(c, r);
        if (!(r.status === "WAITING_FULLTEXT" ? view.canResumeFullText : c.role === "OWNER" && view.resolution)) continue;
        const paper = await c.tx.paper.findUniqueOrThrow({ where: { id: r.paperId }, select: { title: true } });
        pendingInformation.push({ paperId: r.paperId, roundId: r.id, title: paper.title, kind: r.status === "WAITING_FULLTEXT" ? "FULLTEXT" : "INFORMATION", reason: view.resolution?.reason ?? "Bổ sung nguồn toàn văn rồi mở vòng đánh giá độc lập tiếp theo." });
      }
      const acceptedPapers = await acceptedScreeningPapers(c);
      const [automaticTasks, automaticDoneTotal, activeTimedClaimCount, pendingRescreenProposals] = await Promise.all([
        screeningObligationDtos(c, { maxDone: 5 }),
        c.tx.screeningObligation.count({ where: { projectId: c.project.id, assigneeId: c.actorId, status: "DONE" } }),
        countActiveTimedQueueClaims(c, c.actorId, now),
        listPendingRescreenProposals(c),
      ]);
      const workPapers = await screeningWorkPapers(c, [...myActiveClaims, ...pendingConsensus, ...pendingDiscussions, ...pendingAdjudications, ...myEvaluations, ...acceptedPapers, ...pendingInformation].map(item => item.roundId));
      return {
        automaticTasks,
        automaticDoneTotal,
        readOnly: ["ARCHIVED", "COMPLETED"].includes(c.project.status),
        workPapers, pendingInformation,
        pendingDiscussions, expiredClaims, completedPersonalReviews,
        acceptedPapers,
        myTrackedDisputes, myCompletedEvaluations, myEvaluations,
        myActiveClaims,
        activeClaimLimit: MAX_ACTIVE_QUEUE_CLAIMS,
        activeTimedClaimCount,
        claimGraceHours: CLAIM_GRACE_HOURS,
        claimLimitReached: activeTimedClaimCount >= MAX_ACTIVE_QUEUE_CLAIMS,
        pendingRescreenProposals,
        pendingConsensus,
        pendingAdjudications,
        myProposalsCount,
        recentProposals,
        eligibleQueueCount,
        nextEligiblePaperId,
        discoveryGoal,
        capacityAdvice: {
          queueStatus,
          message,
          suggestedAction
        }
      };
    });
  },

  async updateDiscoveryGoal(project: string, actor: string, rawInput: z.infer<typeof screeningDiscoveryGoalUpdateSchema>) {
    const input = screeningDiscoveryGoalUpdateSchema.parse(rawInput);
    return screeningCommand(project, actor, "DISCOVERY_GOAL_UPDATED", input, { owner: true }, async c => {
      const updated = await c.tx.screeningSettings.upsert({
        where: { projectId: c.project.id },
        create: {
          projectId: c.project.id,
          discoveryGoalEnabled: input.enabled,
          discoveryGoalTarget: input.target,
          discoveryGoalPeriod: input.period,
          discoveryGoalPaused: input.paused,
        },
        update: {
          discoveryGoalEnabled: input.enabled,
          discoveryGoalTarget: input.target,
          discoveryGoalPeriod: input.period,
          discoveryGoalPaused: input.paused,
          version: { increment: 1 },
        }
      });
      return {
        result: {
          id: c.project.id,
          version: updated.version,
        },
        details: {
          id: c.project.id,
          ...input,
        },
      };
    });
  },
};
