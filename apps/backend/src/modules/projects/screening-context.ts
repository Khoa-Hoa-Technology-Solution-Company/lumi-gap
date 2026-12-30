import { publishedScreeningRounds } from "./screening-effective.js";
import { notificationText } from "../notifications/notification-messages.js";
import { beginConsensus, settleConsensus, consensusView, usesTwoReviewerConsensus } from "./screening-consensus.js";
import { screeningFullTextAvailable, screeningExclusionEvidence } from "./screening-fulltext.js";
import { createHash } from "node:crypto";
import { screeningEventHub } from "./screening.events.js";
import { hasMeaningfulResearchText, type ScreeningRoundView, type ScreeningReview, type ScreeningSettings as Settings } from "@trend/shared-types";
import type { ScreeningRound } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { jsonSnapshot, withWorkspace, workspaceEvent, workspaceRevision, type WorkspaceContext, type WorkspaceDb } from "./workspace-access.js";
import { invalidateSourceAssessments } from "./gap-revision.js";
import { screeningConsensus, independentWorkflow, differingExclusionReasons, automaticFullTextStage, evaluateScreeningPair, evaluateSimpleScreening, outcomeState } from "./screening.calculator.js";
import { screeningAdjudicators, screeningDiscussionReady, adjudicationTeamRequirement } from "./screening-adjudication-context.js";
import { screeningAgreement } from "./screening-agreement-context.js";
import { projectQuestionOptions } from "./screening-review-context.js";
import { latestCase, ensureAssignment, closeCase } from "./screening-case-context.js";
import { screeningClassification, notifyScreeningParticipants } from "./screening-resolution-context.js";
import { checkProposerEligibility, claimGraceEndsAt, countActiveTimedQueueClaims, countClaimExtensionsByRound, invalidScreeningMetadata, MAX_ACTIVE_QUEUE_CLAIMS, MAX_CLAIM_EXTENSIONS, occupiedScreeningSlot } from "./screening-slots.js";
import { notificationService } from "../notifications/notification.service.js";
import { evaluateRescreenGovernance, loadPendingRescreenProposal } from "./screening-rescreen-policy.js";
import { screeningPeople, effectiveAssignments } from "./screening-assignments.js";
import { reconcileScreeningObligations, screeningTaskFeedback } from "./screening-obligations.js";
import { notifyScreeningDiscussion } from "./screening-discussion-notifications.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";
export { screeningPeople, effectiveAssignments } from "./screening-assignments.js";

export const screeningHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** Old immutable snapshots keep their original policy and receive explicit compatibility defaults. */
export function roundSettings(value: unknown): Settings {
  const settings = value as Settings;
  return {
    ...settings,
    workflowKind: settings.workflowKind ?? (settings.screeningMode === "TWO_STAGE" ? "SYSTEMATIC_REVIEW" : settings.screeningMode === "SINGLE_STAGE" ? "TEAM_SCREENING" : undefined),
    reviewMode: settings.reviewMode ?? "INDEPENDENT",
    blindReview: settings.reviewMode === "INDEPENDENT" ? true : settings.blindReview ?? false,
    resolutionPolicy: settings.resolutionPolicy ?? (settings.workflowKind === "TEAM_SCREENING" ? "CONSENSUS" : "ADJUDICATION"),
    claimDurationHours: settings.claimDurationHours ?? 24,
    discussionWindowHours: settings.discussionWindowHours ?? 48,
    maxExtensionHours: settings.maxExtensionHours ?? 24,
    maxExtensions: settings.maxExtensions ?? 1,
  };
}
const SCREENING_PLACEHOLDER_RE = /^(?:nhập|thêm|mô tả ngắn|viết mô tả|ví dụ:|enter your|add your|describe your|placeholder|tbd\b|todo\b|chưa nhập)/i;
function isMeaningfulPlanText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || SCREENING_PLACEHOLDER_RE.test(trimmed)) return false;
  return hasMeaningfulResearchText(trimmed);
}

export async function screeningSettings(c: WorkspaceContext): Promise<Settings> {
  const [questionOptions, row, plan] = await Promise.all([
    projectQuestionOptions(c),
    c.tx.screeningSettings.findUnique({ where: { projectId: c.project.id } }),
    c.tx.researchPlan.findUnique({ where: { projectId: c.project.id }, select: { questions: true, objectives: true, problem: true } }),
  ]);
  const rawObjectives = Array.isArray(plan?.objectives)
    ? plan.objectives.filter(isMeaningfulPlanText).map(o => o.trim())
    : [];
  const objectives = rawObjectives.length
    ? rawObjectives
    : isMeaningfulPlanText(plan?.problem)
      ? [plan.problem.trim()]
      : [];
  if (row) return { workflowKind: row.screeningMode === "TWO_STAGE" ? "SYSTEMATIC_REVIEW" : "TEAM_SCREENING", consensusWindowHours: row.consensusWindowHours, ...(row.screeningMode ? { screeningMode: row.screeningMode as Settings["screeningMode"] } : {}), preferredAdjudicatorId: row.preferredAdjudicatorId, adjudicationCoordinatorIds: row.adjudicationCoordinatorIds, statementWindowHours: row.statementWindowHours, adjudicationReminderHours: row.adjudicationReminderHours, adjudicationReassignHours: row.adjudicationReassignHours, authorizedAdjudicatorIds: row.authorizedAdjudicatorIds, allowConservativeFullText: row.allowConservativeFullText, workflowVersion: 13, reviewMode: row.reviewMode as Settings["reviewMode"], blindReview: row.reviewMode === "INDEPENDENT" ? true : row.blindReview, resolutionPolicy: row.reviewMode === "INDEPENDENT" ? "CONSENSUS" : row.resolutionPolicy as Settings["resolutionPolicy"], version: row.version, requiredReviewers: row.requiredReviewers, consensusPolicy: row.consensusPolicy as Settings["consensusPolicy"], aiAssisted: row.aiAssisted, inclusionCriteria: row.inclusionCriteria, exclusionCriteria: row.exclusionCriteria, researchQuestions: row.researchQuestions, researchObjectives: objectives, stages: row.stages as Settings["stages"], questionOptions, discoveryGoalEnabled: row.discoveryGoalEnabled, discoveryGoalTarget: row.discoveryGoalTarget, discoveryGoalPeriod: (row.discoveryGoalPeriod as Settings["discoveryGoalPeriod"]) || "WEEK", discoveryGoalPaused: row.discoveryGoalPaused };
  const questions = Array.isArray(plan?.questions) ? plan.questions.flatMap(q => q && typeof q === "object" && !Array.isArray(q) && isMeaningfulPlanText(q.text) ? [q.text.trim()] : []) : [];
  const people = await screeningPeople(c);
  const single = people.length <= 1;
  return { workflowKind: "TEAM_SCREENING", preferredAdjudicatorId: null, adjudicationCoordinatorIds: [], statementWindowHours: 48, adjudicationReminderHours: 72, adjudicationReassignHours: 168, authorizedAdjudicatorIds: [], allowConservativeFullText: false, workflowVersion: 13, consensusWindowHours: 48, screeningMode: "SINGLE_STAGE", reviewMode: single ? "SIMPLE" : "INDEPENDENT", blindReview: !single, resolutionPolicy: "CONSENSUS", version: 0, requiredReviewers: single ? 1 : 2, consensusPolicy: "UNANIMOUS", aiAssisted: false, inclusionCriteria: c.project.inclusionCriteria, exclusionCriteria: c.project.exclusionCriteria, researchQuestions: questions, researchObjectives: objectives, stages: ["TITLE_ABSTRACT"], questionOptions, discoveryGoalEnabled: false, discoveryGoalTarget: 2, discoveryGoalPeriod: "WEEK", discoveryGoalPaused: false };
}
export async function screeningRound(c: WorkspaceContext, id: string) {
  const row = await c.tx.screeningRound.findFirst({ where: { id, projectId: c.project.id } });
  if (!row) throw AppError.notFound("Không tìm thấy vòng sàng lọc trong dự án"); return row;
}
/** Freeze the initial team-size recommendation on the first write, never on a read. */
export async function settingsForNewScreening(c: WorkspaceContext): Promise<Settings> {
  const settings = await screeningSettings(c);
  if (settings.version > 0) return settings;
  const row = await c.tx.screeningSettings.create({
    data: {
      projectId: c.project.id, consensusWindowHours: settings.consensusWindowHours, screeningMode: settings.screeningMode, preferredAdjudicatorId: settings.preferredAdjudicatorId, adjudicationCoordinatorIds: settings.adjudicationCoordinatorIds, statementWindowHours: settings.statementWindowHours, adjudicationReminderHours: settings.adjudicationReminderHours, adjudicationReassignHours: settings.adjudicationReassignHours, reviewMode: settings.reviewMode, blindReview: settings.blindReview,
      resolutionPolicy: settings.resolutionPolicy, requiredReviewers: settings.requiredReviewers,
      consensusPolicy: settings.consensusPolicy, aiAssisted: settings.aiAssisted,
      inclusionCriteria: settings.inclusionCriteria, exclusionCriteria: settings.exclusionCriteria,
      researchQuestions: settings.researchQuestions, stages: settings.stages ?? [],
      authorizedAdjudicatorIds: settings.authorizedAdjudicatorIds ?? [], allowConservativeFullText: settings.allowConservativeFullText ?? false, discoveryGoalEnabled: settings.discoveryGoalEnabled ?? false, discoveryGoalTarget: settings.discoveryGoalTarget ?? 2, discoveryGoalPeriod: settings.discoveryGoalPeriod ?? "WEEK", discoveryGoalPaused: settings.discoveryGoalPaused ?? false,
    }
  });
  await c.tx.screeningAudit.create({ data: { projectId: c.project.id, actorId: c.actorId, type: "DEFAULT_RULES_SAVED", details: jsonSnapshot({ ...settings, version: row.version }) } });
  return { ...settings, version: row.version };
}
export async function getDiscussionTiming(c: WorkspaceContext, row: ScreeningRound): Promise<import("@trend/shared-types").ScreeningDiscussionTiming | null> {
  const startedAudit = await c.tx.screeningAudit.findFirst({
    where: { projectId: c.project.id, roundId: row.id, type: "DISCUSSION_STARTED" },
    orderBy: { createdAt: "asc" },
  });
  if (!startedAudit) return null;
  const startedDetails = startedAudit.details as Record<string, unknown>;
  const discussionStartedAt = new Date((startedDetails.startedAt as string) || startedAudit.createdAt);
  const initialDeadlineAt = new Date((startedDetails.initialDeadline as string) || (discussionStartedAt.getTime() + 48 * 3600 * 1000));
  const hardDeadlineAt = new Date((startedDetails.hardDeadline as string) || (discussionStartedAt.getTime() + 72 * 3600 * 1000));

  const extensions = await c.tx.screeningAudit.findMany({
    where: { projectId: c.project.id, roundId: row.id, type: "DISCUSSION_EXTENDED" },
    orderBy: { createdAt: "asc" },
  });
  const extensionCount = extensions.length;
  let effectiveDeadlineAt = initialDeadlineAt;
  for (const ext of extensions) {
    const details = ext.details as Record<string, unknown>;
    const hours = Number(details.hours ?? details.extensionHours ?? 24);
    effectiveDeadlineAt = new Date(Math.min(effectiveDeadlineAt.getTime() + hours * 3600 * 1000, hardDeadlineAt.getTime()));
  }

  const closedAudit = await c.tx.screeningAudit.findFirst({
    where: { projectId: c.project.id, roundId: row.id, type: "ROUND_CLOSED_UNRESOLVED" },
    orderBy: { createdAt: "desc" },
  });

  const now = new Date();
  const isOverdue = !closedAudit && !["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED"].includes(row.status) && now > effectiveDeadlineAt;
  const canExtend = c.role === "OWNER" && row.active && ["NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(row.status) && extensionCount < 1;

  return {
    discussionStartedAt: discussionStartedAt.toISOString(),
    initialDeadlineAt: initialDeadlineAt.toISOString(),
    effectiveDeadlineAt: effectiveDeadlineAt.toISOString(),
    hardDeadlineAt: hardDeadlineAt.toISOString(),
    extensionCount,
    maxExtensions: 1,
    isOverdue,
    canExtend,
    closedAt: closedAudit ? closedAudit.createdAt.toISOString() : null,
  };
}

export async function getClosureDetails(c: WorkspaceContext, row: ScreeningRound): Promise<import("@trend/shared-types").ScreeningClosureDetails | null> {
  if (row.status !== "CLOSED_UNRESOLVED") return null;
  const audit = await c.tx.screeningAudit.findFirst({
    where: { projectId: c.project.id, roundId: row.id, type: "ROUND_CLOSED_UNRESOLVED" },
    orderBy: { createdAt: "desc" },
  });
  if (!audit) {
    return {
      actorType: "SYSTEM",
      closedAt: row.createdAt.toISOString(),
      reason: "NO_CONSENSUS",
    };
  }
  const details = audit.details as Record<string, unknown>;
  return {
    actorType: (details.actorType as "SYSTEM" | "OWNER" | "REVIEWERS") || "SYSTEM",
    actorId: audit.actorId,
    closedAt: audit.createdAt.toISOString(),
    reason: (details.reason as any) || "NO_CONSENSUS",
    note: details.note ? String(details.note) : undefined,
  };
}

/** Legacy deadlines also remain informational; historical closure events are preserved. */
export async function reconcileExpiredDiscussions(_c: WorkspaceContext) { }

export async function roundView(c: WorkspaceContext, row: ScreeningRound, publishedOverride?: ScreeningRound | null): Promise<ScreeningRoundView> {
  row = await settleConsensus(c, row);
  const activeCase = await latestCase(c, row.id);
  if (activeCase?.active && !usesTwoReviewerConsensus(row.settings)) { await ensureAssignment(c, row, activeCase); row = await screeningRound(c, row.id); }
  const settings = roundSettings(row.settings), assignments = await effectiveAssignments(c, row.id);
  const visible = screeningReviewsVisible(row, settings, assignments);
  const protocol = independentWorkflow(settings);
  const finalizerId = row.finalizerId ?? (protocol ? "" : c.project.ownerId);
  const finalizer = finalizerId ? await c.tx.user.findUnique({ where: { id: finalizerId }, select: { fullName: true } }) : null;
  const names = await c.tx.user.findMany({ where: { id: { in: assignments.map(a => a.reviewerId) } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true } });
  const assignmentAvatars = names.length
    ? await resolveCanonicalAvatarMap(names, { viewerId: c.actorId, authenticatedViewer: true, db: c.tx })
    : new Map<string, string | undefined>();
  const submitted = assignments.filter(a => a.submittedAt);
  const reviews = await c.tx.screeningReview.findMany({ where: { projectId: c.project.id, OR: assignments.filter(a => visible || a.reviewerId === c.actorId).map(a => ({ assignmentId: a.id, revision: a.revision })) } });
  const shown = reviews.map(r => ({ id: r.id, assignmentId: r.assignmentId, reviewerId: assignments.find(a => a.id === r.assignmentId)!.reviewerId, revision: r.revision, decision: r.decision as "INCLUDE" | "EXCLUDE" | "UNSURE", exclusionReason: r.exclusionReason, comment: r.comment, scope: r.scope as ScreeningReview["scope"], fullTextReference: r.fullTextReference, researchQuestions: r.researchQuestions as unknown as ScreeningReview["researchQuestions"], submittedAt: r.submittedAt.toISOString() }));
  const history = await c.tx.screeningReview.findMany({ where: { projectId: c.project.id, assignmentId: { in: assignments.filter(a => visible || a.reviewerId === c.actorId).map(a => a.id) } }, orderBy: [{ submittedAt: "asc" }, { id: "asc" }] });
  const reviewHistory: ScreeningRoundView["reviewHistory"] = history.map(r => { const reviewerId = assignments.find(a => a.id === r.assignmentId)!.reviewerId; return { id: r.id, assignmentId: r.assignmentId, reviewerId, reviewerName: names.find(p => p.id === reviewerId)?.fullName || "Reviewer", revision: r.revision, phaseMarker: r.revision === 1 ? "INDEPENDENT_INITIAL" : "POST_DISCUSSION_REVISION", decision: r.decision as ScreeningReview["decision"], exclusionReason: r.exclusionReason, comment: r.comment, submittedAt: r.submittedAt.toISOString() }; });
  const own = assignments.find(a => a.reviewerId === c.actorId);
  const final = row.unblindedAt && ["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status) ? await c.tx.screeningFinalDecision.findFirst({ where: { roundId: row.id }, orderBy: { roundVersion: "desc" } }) : null;
  const pendingResolution = visible && row.status === "NEEDS_MORE_INFO" ? await c.tx.screeningFinalDecision.findFirst({ where: { roundId: row.id, decision: "NEEDS_MORE_INFO", roundVersion: row.version }, orderBy: { roundVersion: "desc" } }) : null;
  const activeWritable = !["ARCHIVED", "COMPLETED"].includes(c.project.status) && row.active;
  const writable = activeWritable && !row.legacyNeedsAudit;
  const needsAdjudication = !usesTwoReviewerConsensus(row.settings) && protocol && ["NEEDS_RESOLUTION", "NEEDS_MORE_INFO", "ADJUDICATING"].includes(row.status);
  const discussionReady = needsAdjudication && await screeningDiscussionReady(c, row);
  const adjudicators = needsAdjudication ? await screeningAdjudicators(c, row) : [];
  const provisionalAdvance = Boolean(await c.tx.screeningAudit.findFirst({ where: { projectId: c.project.id, roundId: row.id, type: "STAGE_ADVANCED", details: { path: ["provisional"], equals: true } }, select: { id: true } }));
  const classification = visible ? await screeningClassification(c, row) : null;
  const dispute = visible && !usesTwoReviewerConsensus(row.settings) ? await latestCase(c, row.id) : null;
  const invitation = dispute ? await c.tx.screeningAdjudicationInvitation.findFirst({ where: { caseId: dispute.id, status: { in: ["ASSIGNED", "ACCEPTED"] } }, orderBy: { createdAt: "desc" } }) : null;
  const adjudicator = invitation ? await c.tx.user.findUnique({ where: { id: invitation.userId }, select: { fullName: true } }) : null;
  const statementCount = dispute ? await c.tx.screeningAdjudicationStatement.groupBy({ by: ["reviewerId"], where: { caseId: dispute.id, packetVersion: dispute.packetVersion, reviewerId: { in: dispute.reviewerIds } } }) : [];
  const caseReady = Boolean(dispute && (statementCount.length === dispute.reviewerIds.length || dispute.deadline <= new Date()));
  const adjudicationBlockedReason = usesTwoReviewerConsensus(row.settings) ? null : await adjudicationTeamRequirement(c);
  const openDisagreement = writable && !row.legacyNeedsAudit && !final && Boolean(classification && !classification.startsWith("AGREEMENT")) && ["NEEDS_RESOLUTION", "NEEDS_MORE_INFO", "ADJUDICATING"].includes(row.status);
  const proposerEligibility = await checkProposerEligibility(c, row.paperId, c.actorId, row.id);
  const paperMetadata = await c.tx.paper.findUniqueOrThrow({ where: { id: row.paperId }, select: { title: true, journalName: true, paperKind: true } });
  const livePeople = await screeningPeople(c);
  const liveIds = new Set(livePeople.map(p => p.id));
  const baseCanClaim = writable && protocol && !row.unblindedAt && !row.legacyNeedsAudit && !own && assignments.length < settings.requiredReviewers && !invalidScreeningMetadata(paperMetadata) && proposerEligibility.eligible && liveIds.has(c.actorId);
  const heldTimedClaims = baseCanClaim ? await countActiveTimedQueueClaims(c, c.actorId, new Date(), row.id) : 0;
  const claimLimitReached = baseCanClaim && heldTimedClaims >= MAX_ACTIVE_QUEUE_CLAIMS;
  const canClaim = baseCanClaim && !claimLimitReached;
  const claimBlockedReason = claimLimitReached
    ? `Bạn đang giữ tối đa ${MAX_ACTIVE_QUEUE_CLAIMS}/${MAX_ACTIVE_QUEUE_CLAIMS} bài trong hàng đợi. Hãy hoàn tất hoặc trả bớt bài trước khi nhận thêm.`
    : null;
  const canSoloAutoClaim = Boolean(canClaim && settings.reviewMode === "SIMPLE" && settings.requiredReviewers === 1 && assignments.length === 0 && livePeople.length <= 1);
  const projectSettings = await screeningSettings(c);
  let roundRecovery: ScreeningRoundView["roundRecovery"] = null;
  if (writable && row.active && !["INCLUDED", "EXCLUDED", "BACKGROUND", "WAITING_FULLTEXT", "CLOSED_UNRESOLVED"].includes(row.status) && settings.reviewMode !== "COLLABORATIVE") {
    const submittedIds = new Set(submitted.map(a => a.reviewerId));
    const departedSubmitted = submitted.filter(a => !liveIds.has(a.reviewerId)).map(a => a.reviewerId);
    const freshEligible = livePeople.filter(p => !submittedIds.has(p.id)).length;
    const remainingSlots = Math.max(0, settings.requiredReviewers - submitted.length);
    const settingsChanged = projectSettings.reviewMode !== settings.reviewMode || projectSettings.requiredReviewers !== settings.requiredReviewers || (projectSettings.screeningMode ?? "SINGLE_STAGE") !== (settings.screeningMode ?? "SINGLE_STAGE");
    const isConflictState = ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(row.status);
    const deadlockedByTeamSize = settings.requiredReviewers > livePeople.length;
    if (submitted.length === 0 && (deadlockedByTeamSize || (projectSettings.version > 0 && settingsChanged && assignments.length === 0))) {
      const requiresConfigConfirmation = projectSettings.requiredReviewers > livePeople.length;
      const isSystematicProtocol =
        settings.workflowKind === "SYSTEMATIC_REVIEW" ||
        settings.screeningMode === "TWO_STAGE" ||
        projectSettings.workflowKind === "SYSTEMATIC_REVIEW" ||
        projectSettings.screeningMode === "TWO_STAGE";
      const canAdoptSoloWorkflow =
        c.role === "OWNER" &&
        livePeople.length === 1 &&
        settings.requiredReviewers > 1 &&
        !isSystematicProtocol;
      let unsubmittedMismatchCount: number | undefined;
      if (canAdoptSoloWorkflow) {
        const activeRounds = await c.tx.screeningRound.findMany({
          where: {
            projectId: c.project.id,
            active: true,
            status: { in: ["NOT_REVIEWED", "IN_REVIEW"] },
          },
          select: { id: true, settings: true },
        });
        const candidateIds = activeRounds
          .filter(r => roundSettings(r.settings).requiredReviewers > 1)
          .map(r => r.id);
        if (candidateIds.length > 0) {
          const submittedRounds = await c.tx.screeningAssignment.findMany({
            where: { projectId: c.project.id, roundId: { in: candidateIds }, active: true, submittedAt: { not: null } },
            select: { roundId: true },
          });
          const submittedSet = new Set(submittedRounds.map(a => a.roundId));
          unsubmittedMismatchCount = candidateIds.filter(id => !submittedSet.has(id)).length;
        } else {
          unsubmittedMismatchCount = 1;
        }
      }
      roundRecovery = {
        kind: "UNSUBMITTED_MISMATCH",
        canReplaceUnsubmitted: c.role === "OWNER" && !requiresConfigConfirmation,
        canOpenRecoveryRound: false,
        canAdoptSoloWorkflow,
        ...(unsubmittedMismatchCount !== undefined ? { unsubmittedMismatchCount } : {}),
        requiresConfigConfirmation,
        eligibleReviewerCount: livePeople.length,
        requiredReviewers: settings.requiredReviewers,
      };
    } else if (submitted.length > 0 && submitted.length < settings.requiredReviewers && freshEligible < remainingSlots) {
      const requiresConfigConfirmation = projectSettings.requiredReviewers > livePeople.length;
      roundRecovery = {
        kind: "SUBMITTED_UNDERSTAFFED",
        canReplaceUnsubmitted: false,
        canOpenRecoveryRound: c.role === "OWNER" && !requiresConfigConfirmation,
        requiresConfigConfirmation,
        eligibleReviewerCount: livePeople.length,
        requiredReviewers: settings.requiredReviewers,
        ...(departedSubmitted.length ? { departedReviewerIds: departedSubmitted } : {}),
      };
    } else if (isConflictState && departedSubmitted.length > 0) {
      const requiresConfigConfirmation = projectSettings.requiredReviewers > livePeople.length;
      roundRecovery = {
        kind: "CONFLICT_MISSING_REVIEWER",
        canReplaceUnsubmitted: false,
        canOpenRecoveryRound: c.role === "OWNER" && !requiresConfigConfirmation,
        requiresConfigConfirmation,
        eligibleReviewerCount: livePeople.length,
        requiredReviewers: settings.requiredReviewers,
        departedReviewerIds: departedSubmitted,
      };
    }
  }
  const resolutionType = final?.resolutionType as ScreeningRoundView["resolutionType"] ?? null;
  const adjudicationCase: ScreeningRoundView["adjudicationCase"] = dispute ? { id: dispute.id, status: (dispute.status === "ACCEPTED" && caseReady ? "IN_PROGRESS" : dispute.status) as NonNullable<ScreeningRoundView["adjudicationCase"]>["status"], requestedByIds: dispute.requestedByIds, disputePoints: [], assignedAdjudicator: invitation ? { id: invitation.userId, name: adjudicator?.fullName || "Người phân xử", mentor: invitation.role.includes("MENTOR"), role: invitation.role } : null, ready: caseReady, deadline: dispute.deadline.toISOString(), createdAt: dispute.createdAt.toISOString() } : null;
  const invalidated = !row.active && Boolean(await c.tx.screeningAudit.findFirst({ where: { projectId: c.project.id, roundId: row.id, type: "DEPENDENCY_INVALIDATED" }, select: { id: true } }));
  const outcome = row.status === "CLOSED_UNRESOLVED" ? "CLOSED_UNRESOLVED" as const
    : row.status === "WAITING_FULLTEXT" ? "WAITING_FULLTEXT" as const
      : settings.reviewMode === "SIMPLE" && visible
        ? final ? (final.decision === "INCLUDED" ? "FINAL_INCLUDED" as const : final.decision === "EXCLUDED" ? "EXCLUDED" as const : undefined)
          : evaluateSimpleScreening(settings, row.phase, shown.map(r => ({ ...r, roundId: row.id })))
        : settings.screeningMode && visible
          ? final ? final.decision === "INCLUDED" ? automaticFullTextStage(settings) && row.phase === "TITLE_ABSTRACT" ? "ADVANCE_TO_FULLTEXT" as const : "FINAL_INCLUDED" as const : final.decision === "EXCLUDED" ? "EXCLUDED" as const : undefined
            : evaluateScreeningPair(settings, row.phase, shown.map(r => ({ ...r, roundId: row.id })), !shown.every(r => r.decision === "EXCLUDE") || await screeningExclusionEvidence(c, row.paperId, row.phase))
          : settings.screeningMode && !visible
            ? submitted.length ? "WAITING_SECOND_REVIEW" as const : "WAITING_REVIEWS" as const
            : undefined;
  const link = row.status === "WAITING_FULLTEXT" ? await c.tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId: c.project.id, paperId: row.paperId } }, select: { addedById: true } }) : null;
  const canResumeFullText = writable && row.status === "WAITING_FULLTEXT" && Boolean(c.role === "OWNER" || link?.addedById === c.actorId);
  const published = publishedOverride === undefined ? (await publishedScreeningRounds(c.tx, c.project.id, [row.paperId])).get(row.paperId) : publishedOverride;
  const reopenableStatus = ["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED", "WAITING_FULLTEXT"].includes(row.status);
  const isAssignedLiveReviewer = liveIds.has(c.actorId) && Boolean(own);
  const rescreenGovernance = writable && row.active && reopenableStatus
    ? await evaluateRescreenGovernance(c, row, final?.createdAt ?? null, c.role === "OWNER", isAssignedLiveReviewer)
    : { restrictionReasons: [], canDirectRescreen: false, canProposeRescreen: false };
  const pendingRescreenProposal = reopenableStatus
    ? await loadPendingRescreenProposal(c, row.id, row.paperId)
    : null;
  const canReopenUnresolved = writable && row.active && ((reopenableStatus && rescreenGovernance.canDirectRescreen) || Boolean(roundRecovery?.canOpenRecoveryRound));
  const canProposeRescreen = Boolean(writable && row.active && reopenableStatus && rescreenGovernance.canProposeRescreen && !pendingRescreenProposal);
  const canReviewRescreenProposal = Boolean(writable && row.active && reopenableStatus && c.role === "OWNER" && pendingRescreenProposal);
  const rescreenRestrictionReasons = rescreenGovernance.restrictionReasons;
  const hasEarlierTitleAbstract = (canReopenUnresolved || canProposeRescreen) && row.phase === "FULL_TEXT"
    ? Boolean(await c.tx.screeningRound.findFirst({ where: { projectId: c.project.id, paperId: row.paperId, phase: "TITLE_ABSTRACT", number: { lt: row.number } }, select: { id: true } }))
    : false;
  const canRescreenStages: ScreeningRoundView["canRescreenStages"] = (canReopenUnresolved || canProposeRescreen)
    ? (hasEarlierTitleAbstract ? ["FULL_TEXT", "TITLE_ABSTRACT"] : [row.phase as ScreeningRoundView["phase"]])
    : undefined;
  const rescreenAudit = row.number > 1
    ? await c.tx.screeningAudit.findFirst({ where: { projectId: c.project.id, roundId: row.id, type: "RESCREENING_STARTED" }, orderBy: { createdAt: "desc" } })
    : null;
  const rescreenActor = rescreenAudit
    ? await c.tx.user.findUnique({ where: { id: rescreenAudit.actorId }, select: { fullName: true } })
    : null;
  const rescreenDetails = (rescreenAudit?.details ?? null) as Record<string, unknown> | null;
  const rescreenContext: ScreeningRoundView["rescreenContext"] = rescreenAudit && rescreenDetails
    ? {
      previousRoundId: String(rescreenDetails.previousRoundId ?? ""),
      previousRoundNumber: Number(rescreenDetails.previousRoundNumber ?? Math.max(1, row.number - 1)),
      previousStatus: String(rescreenDetails.previousStatus ?? "INCLUDED") as ScreeningRoundView["status"],
      previousPhase: typeof rescreenDetails.previousPhase === "string" ? rescreenDetails.previousPhase as ScreeningRoundView["phase"] : undefined,
      reasonCategory: typeof rescreenDetails.reasonCategory === "string" ? rescreenDetails.reasonCategory as NonNullable<ScreeningRoundView["rescreenContext"]>["reasonCategory"] : undefined,
      reason: String(rescreenDetails.reason ?? ""),
      openedById: rescreenAudit.actorId,
      openedByName: rescreenActor?.fullName || "Thành viên",
      openedAt: rescreenAudit.createdAt.toISOString(),
      criteriaVersion: typeof rescreenDetails.criteriaVersion === "number" ? rescreenDetails.criteriaVersion : undefined,
      invalidatedRoundIds: Array.isArray(rescreenDetails.invalidatedRoundIds) ? rescreenDetails.invalidatedRoundIds.map(String) : undefined,
      removedReviewerIds: Array.isArray(rescreenDetails.removedReviewerIds) ? rescreenDetails.removedReviewerIds.map(String) : undefined,
    }
    : null;
  const deadlockedUnsubmitted = Boolean(roundRecovery?.kind === "UNSUBMITTED_MISMATCH" && roundRecovery.eligibleReviewerCount < roundRecovery.requiredReviewers);
  const canAssignReviewers = writable && c.role === "OWNER" && !row.unblindedAt && ["NOT_REVIEWED", "IN_REVIEW"].includes(row.status) && assignments.length < settings.requiredReviewers;
  const timedUnfinishedReviewerIds = assignments.filter(a => !a.submittedAt && a.dueAt).map(a => a.reviewerId);
  const assignmentExtensions = timedUnfinishedReviewerIds.length
    ? await countClaimExtensionsByRound(c, [row.id], timedUnfinishedReviewerIds)
    : new Map<string, number>();
  return { rescreening: row.active && Boolean(published && published.id !== row.id), publishedResult: published && published.id !== row.id ? { roundId: published.id, number: published.number, status: published.status as ScreeningRoundView["status"], phase: published.phase as ScreeningRoundView["phase"] } : null, rescreenContext, canRescreenStages, canAssignReviewers, createdAt: row.createdAt.toISOString(), closureDetails: await getClosureDetails(c, row), canReopenUnresolved, canProposeRescreen, canReviewRescreenProposal, ...(rescreenRestrictionReasons.length ? { rescreenRestrictionReasons } : {}), pendingRescreenProposal, consensus: visible ? await consensusView(c, row) : null, adjudicationBlockedReason, invalidated, outcome, canResumeFullText, reviewHistory, canClaim: deadlockedUnsubmitted ? false : canClaim, canSoloAutoClaim: deadlockedUnsubmitted ? false : canSoloAutoClaim, claimBlockedReason, roundRecovery, isProposer: proposerEligibility.isProposer, proposerExcluded: proposerEligibility.proposerExcluded, proposerExceptionGranted: proposerEligibility.hasException, classification, resolutionType, legacyNeedsAudit: row.legacyNeedsAudit, adjudicationCase, canReassess: row.status !== "CLOSED_UNRESOLVED" && (usesTwoReviewerConsensus(row.settings) ? Boolean(writable && row.active && liveIds.has(c.actorId) && own?.submittedAt && ["CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS"].includes(row.status) && row.consensusDeadline) : (settings.screeningMode ? writable && !final : openDisagreement) && !(dispute?.active && caseReady) && !pendingResolution && Boolean(own?.submittedAt)), provisionalAdvance, canAdvanceConservatively: !dispute?.active && !pendingResolution && (settings.workflowVersion ?? 0) < 8 && writable && visible && !row.finalizerId && needsAdjudication && discussionReady && row.phase === "TITLE_ABSTRACT" && settings.allowConservativeFullText === true && Boolean(settings.stages?.includes("FULL_TEXT")) && Boolean(own?.submittedAt) && adjudicators.length === 0, resolution: pendingResolution ? { decision: "NEEDS_MORE_INFO" as const, reason: pendingResolution.reason, createdAt: pendingResolution.createdAt.toISOString() } : null, canRequestAdjudication: !usesTwoReviewerConsensus(row.settings) && !adjudicationBlockedReason && openDisagreement && !pendingResolution && !dispute?.active && settings.resolutionPolicy === "ADJUDICATION" && Boolean(own?.submittedAt), reviewerIntakeClosed: protocol && Boolean(row.unblindedAt), canProposeAgreement: !usesTwoReviewerConsensus(row.settings) && !dispute?.active && (settings.workflowVersion ?? 0) < 8 && writable && protocol && (row.status === "NEEDS_RESOLUTION" || (settings.workflowVersion ?? 0) >= 5 && row.status === "NEEDS_MORE_INFO") && !row.finalizerId && Boolean(own?.submittedAt), agreement: protocol && visible ? await screeningAgreement(c, row) : null, finalizerAssigned: Boolean(row.finalizerId), ...(protocol ? { discussionReady, canReopenOwn: !usesTwoReviewerConsensus(row.settings) && writable && !(dispute?.active && caseReady) && !pendingResolution && !final && Boolean(own?.submittedAt), ...(c.role === "OWNER" ? { adjudicators } : {}) } : {}), id: row.id, paperId: row.paperId, number: row.number, phase: row.phase as ScreeningRoundView["phase"], version: row.version, active: row.active, status: row.status as ScreeningRoundView["status"], settings: { ...settings, researchObjectives: settings.researchObjectives?.length ? settings.researchObjectives : projectSettings.researchObjectives, questionOptions: projectSettings.questionOptions }, extractionReady: row.active && row.status === "INCLUDED" && !(row.phase !== "FULL_TEXT" && automaticFullTextStage(settings)),
    unblindedAt: row.unblindedAt?.toISOString() ?? null, independenceCompromised: row.independenceCompromised, assigned: assignments.length, completed: submitted.length,
    assignments: assignments.map(a => {
      const extensionCount = !a.submittedAt && a.dueAt ? (assignmentExtensions.get(`${row.id}:${a.reviewerId}`) ?? 0) : 0;
      const avatarUrl = assignmentAvatars.get(a.reviewerId);
      return {
        id: a.id, reviewerId: a.reviewerId, name: names.find(n => n.id === a.reviewerId)?.fullName || "Thành viên", ...(avatarUrl ? { avatarUrl } : {}), revision: a.revision, completed: Boolean(a.submittedAt), active: a.active,
        dueAt: a.submittedAt ? null : a.dueAt?.toISOString() ?? null,
        graceEndsAt: a.submittedAt ? null : claimGraceEndsAt(a.dueAt)?.toISOString() ?? null,
        overdue: !a.submittedAt && Boolean(a.dueAt && a.dueAt < new Date()),
        extensionCount,
        maxExtensions: MAX_CLAIM_EXTENSIONS,
        canExtend: Boolean(!a.submittedAt && a.dueAt && !row.unblindedAt && extensionCount < MAX_CLAIM_EXTENSIONS),
      };
    }),
    canDefer: writable && settings.reviewMode === "COLLABORATIVE" && (c.actorId === finalizerId || c.role === "OWNER"),
    finalizer: { id: finalizerId, name: finalizer?.fullName || (protocol ? "Chưa chỉ định" : "Người chốt") }, canFinalize: writable && c.actorId === finalizerId && ["AWAITING_FINALIZATION", "NEEDS_RESOLUTION", "NEEDS_MORE_INFO", "ADJUDICATING"].includes(row.status),
    myAssignmentId: own?.id ?? null, reviews: shown, myReview: shown.find(r => r.reviewerId === c.actorId) ?? null, hiddenReviews: !visible,
    finalDecision: final ? { id: final.id, version: final.roundVersion, decision: final.decision as NonNullable<ScreeningRoundView["finalDecision"]>["decision"], source: final.source as "CONSENSUS" | "MANUAL", reason: final.reason, ...(final.exclusionReason ? { exclusionReason: final.exclusionReason } : {}), ...(final.sourceMaterial ? { sourceMaterial: final.sourceMaterial } : {}), resolverId: final.resolverId, createdAt: final.createdAt.toISOString() } : null,
    canReview: Boolean(!deadlockedUnsubmitted && writable && row.active && liveIds.has(c.actorId) && ((settings.reviewMode === "COLLABORATIVE") || (own && !own.submittedAt) || canSoloAutoClaim) && !["INCLUDED", "EXCLUDED", "BACKGROUND", "CLOSED_UNRESOLVED"].includes(row.status)), canManage: (!usesTwoReviewerConsensus(row.settings) || row.legacyNeedsAudit || Boolean(roundRecovery?.canReplaceUnsubmitted || roundRecovery?.canOpenRecoveryRound || roundRecovery?.canAdoptSoloWorkflow)) && !invalidated && !["ARCHIVED", "COMPLETED"].includes(c.project.status) && c.role === "OWNER", aiVisible: Boolean(row.unblindedAt || settings.aiAssisted) };
}
export function screeningReviewsVisible(row: Pick<ScreeningRound, "unblindedAt">, settings: Settings, assignments: Array<{ submittedAt: Date | null }>) {
  if (independentWorkflow(settings)) return Boolean(row.unblindedAt) && assignments.length >= settings.requiredReviewers && assignments.every(a => a.submittedAt);
  return !settings.blindReview || Boolean(row.unblindedAt);
}
export async function projectScreeningStatus(c: WorkspaceContext, row: ScreeningRound, status: string, reason = "", resolverId: string | null = null) {
  const link = await c.tx.projectPaper.findUniqueOrThrow({ where: { projectId_paperId: { projectId: c.project.id, paperId: row.paperId } } });
  const settings = roundSettings(row.settings);
  if ((!["INCLUDED", "EXCLUDED", "CLOSED_UNRESOLVED", "BACKGROUND"].includes(status) || status === "INCLUDED" && row.phase === "TITLE_ABSTRACT" && automaticFullTextStage(settings)) &&
    await c.tx.screeningAudit.findFirst({ where: { projectId: c.project.id, roundId: row.id, type: "RESCREENING_STARTED" } })) return;
  const awaitingFullText = status === "INCLUDED" && row.phase !== "FULL_TEXT" && automaticFullTextStage(settings);
  const legacyStatus = status === "NOT_REVIEWED" ? "UNDECIDED" : !awaitingFullText && ["INCLUDED", "EXCLUDED"].includes(status) ? status : "MAYBE";
  if (link.screeningStatus !== legacyStatus) await invalidateSourceAssessments(c.tx, c.project.id, c.actorId, { paperId: row.paperId });
  if (link.screeningStatus === "INCLUDED" && legacyStatus !== "INCLUDED") {
    const accepted = await c.tx.projectEvidenceItem.findMany({ where: { projectId: c.project.id, paperId: row.paperId, reviewState: "ACCEPTED" } });
    for (const evidence of accepted) {
      const next = await c.tx.projectEvidenceItem.update({ where: { id: evidence.id }, data: { reviewState: "PENDING", reviewRationale: "Kết quả sàng lọc nguồn đã thay đổi. Cần xem xét lại minh chứng trước khi sử dụng.", reviewedById: null, reviewedAt: null, version: { increment: 1 } } });
      await workspaceRevision(c, "EXTRACTION", next);
      await workspaceEvent(c, "EVIDENCE_SOURCE_CHANGED", "EXTRACTION", next.id, { version: next.version, roundId: row.id });
    }
  }
  await c.tx.projectPaper.update({
    where: { id: link.id }, data: {
      screeningStatus: legacyStatus, screenedById: resolverId, screenedAt: ["INCLUDED", "EXCLUDED"].includes(status) ? new Date() : null,
      inclusionReason: status === "INCLUDED" ? reason : null, exclusionReason: status === "EXCLUDED" ? "OTHER" : null, exclusionNote: status === "EXCLUDED" ? reason : null,
      updatedAt: new Date(Math.max(Date.now(), link.updatedAt.getTime() + 1))
    }
  });
}
export async function recomputeScreening(c: WorkspaceContext, row: ScreeningRound) {
  const assignments = await effectiveAssignments(c, row.id), settings = roundSettings(row.settings);
  const reviews = await c.tx.screeningReview.findMany({ where: { projectId: c.project.id, OR: assignments.filter(a => a.submittedAt).map(a => ({ assignmentId: a.id, revision: a.revision })) } });
  const protocol = independentWorkflow(settings);
  const isSimpleSingle = settings.reviewMode === "SIMPLE" && settings.requiredReviewers === 1;
  const pairWorkflow = usesTwoReviewerConsensus(settings);
  const legacyResult = screeningConsensus(reviews.map(r => r.decision as "INCLUDE" | "EXCLUDE" | "UNSURE"), assignments.length, settings.requiredReviewers, "UNANIMOUS");
  const complete = assignments.length === settings.requiredReviewers && assignments.every(a => a.submittedAt) && reviews.length === settings.requiredReviewers;
  const mappedBallots = reviews.map(r => ({ ...r, roundId: row.id, reviewerId: assignments.find(a => a.id === r.assignmentId)!.reviewerId }));
  const exclusionEvidence = isSimpleSingle || !settings.screeningMode || !reviews.every(r => r.decision === "EXCLUDE") || await screeningExclusionEvidence(c, row.paperId, row.phase);
  const outcome = isSimpleSingle
    ? evaluateSimpleScreening(settings, row.phase, mappedBallots)
    : !pairWorkflow && settings.screeningMode
      ? evaluateScreeningPair(settings, row.phase, mappedBallots, exclusionEvidence)
      : null;
  const result = outcome ? outcomeState(outcome) : legacyResult;
  const reasonMismatch = !isSimpleSingle && !pairWorkflow && protocol && complete && row.phase === "FULL_TEXT" && (settings.workflowVersion ?? 0) >= 6 && differingExclusionReasons(reviews);
  if (pairWorkflow && complete && !["INCLUDED", "EXCLUDED"].includes(result)) {
    const next = await beginConsensus(c, row);
    await c.tx.screeningAssignment.updateMany({ where: { roundId: row.id, active: true }, data: { dueAt: null } });
    return next;
  }
  const automatic = protocol && complete && !reasonMismatch && ["INCLUDED", "EXCLUDED"].includes(result);
  const status = outcome ? result : reasonMismatch ? "NEEDS_RESOLUTION" : protocol && complete && reviews.some(r => r.decision === "UNSURE") ? "NEEDS_MORE_INFO"
    : automatic ? result : result === "NEEDS_RESOLUTION" && protocol && row.finalizerId ? "ADJUDICATING"
      : ["INCLUDED", "EXCLUDED"].includes(result) ? "AWAITING_FINALIZATION" : result;
  const updated = await c.tx.screeningRound.update({ where: { id: row.id }, data: { status, unblindedAt: row.unblindedAt ?? (complete ? new Date() : null), version: { increment: 1 } } });
  if (complete) {
    await c.tx.screeningAssignment.updateMany({ where: { roundId: row.id, active: true, submittedAt: { not: null } }, data: { dueAt: null } });
    if (!row.unblindedAt && !isSimpleSingle) await notifyScreeningParticipants(c, row, "DISCLOSURE", notificationText("screening.disclosure"), updated.version);
  }
  if (complete) await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId: row.id, actorId: c.actorId, type: "REVIEWS_COMPLETED", details: { status, reviewMode: settings.reviewMode, resolutionPolicy: settings.resolutionPolicy, completionRule: "ALL_ASSIGNED", singleReviewer: isSimpleSingle, ruleVersion: settings.version, reviewIds: reviews.map(r => r.id) } } });
  if (complete && ["NEEDS_RESOLUTION", "NEEDS_MORE_INFO"].includes(status) && !isSimpleSingle) {
    const existingStarted = await c.tx.screeningAudit.findFirst({
      where: { projectId: c.project.id, roundId: row.id, type: "DISCUSSION_STARTED" }
    });
    if (!existingStarted) {
      const startedAt = new Date();
      const initialDeadline = new Date(startedAt.getTime() + (settings.discussionWindowHours ?? 48) * 3600 * 1000);
      const hardDeadline = new Date(startedAt.getTime() + ((settings.discussionWindowHours ?? 48) + (settings.maxExtensionHours ?? 24)) * 3600 * 1000);
      await c.tx.screeningAudit.create({
        data: {
          projectId: c.project.id,
          roundId: row.id,
          actorId: c.actorId,
          type: "DISCUSSION_STARTED",
          details: {
            startedAt: startedAt.toISOString(),
            initialDeadline: initialDeadline.toISOString(),
            hardDeadline: hardDeadline.toISOString(),
            reviewIds: reviews.map(r => r.id),
          }
        }
      });
    }
  }
  if (automatic) {
    const advancesToFullText = outcome === "ADVANCE_TO_FULLTEXT" || (result === "INCLUDED" && row.phase === "TITLE_ABSTRACT" && automaticFullTextStage(settings));
    const exclusionReasonsJoined = [...new Set(reviews.map(r => r.exclusionReason.trim()).filter(Boolean))].join("; ");
    const reason = isSimpleSingle
      ? result === "INCLUDED"
        ? (reviews[0]?.comment?.trim() || "Đánh giá đơn lẻ (1 reviewer): Phù hợp theo tiêu chí của vòng")
        : (exclusionReasonsJoined || "Đánh giá đơn lẻ (1 reviewer): Không phù hợp theo tiêu chí của vòng")
      : advancesToFullText
        ? "Đủ điều kiện chuyển đọc toàn văn theo quy tắc vòng đầu. Bài chưa được chấp nhận cuối."
        : result === "INCLUDED"
          ? "Tất cả reviewer xác nhận phù hợp theo tiêu chí của vòng"
          : (exclusionReasonsJoined || "Loại theo tiêu chí của vòng");
    await c.tx.screeningFinalDecision.create({
      data: {
        projectId: c.project.id,
        roundId: row.id,
        roundVersion: updated.version,
        decision: result,
        source: isSimpleSingle ? "MANUAL" : "CONSENSUS",
        exclusionReason: result === "EXCLUDED" && exclusionReasonsJoined ? exclusionReasonsJoined.slice(0, 500) : null,
        sourceMaterial: reviews.map(r => r.fullTextReference || r.comment || r.exclusionReason).filter(Boolean).join("; "),
        resolutionType: isSimpleSingle ? null : reviews.some(r => r.revision > 1) ? "CONSENSUS_AFTER_DISCUSSION" : "AGREEMENT_FROM_REVIEWS",
        reason,
        resolverId: isSimpleSingle ? (assignments[0]?.reviewerId ?? c.actorId) : null,
        reviewIds: reviews.map(r => r.id),
      },
    });
    await c.tx.screeningAudit.create({
      data: {
        projectId: c.project.id,
        roundId: row.id,
        actorId: c.actorId,
        type: isSimpleSingle ? "SIMPLE_DECISION_RECORDED" : "CONSENSUS",
        details: {
          decision: result,
          reviewMode: settings.reviewMode,
          requiredReviewers: settings.requiredReviewers,
          singleReviewer: isSimpleSingle,
          ruleVersion: settings.version,
          workflowVersion: settings.workflowVersion ?? 13,
          reviewIds: reviews.map(r => r.id),
          automated: !isSimpleSingle,
        },
      },
    });
    await projectScreeningStatus(c, row, status, reason, isSimpleSingle ? (assignments[0]?.reviewerId ?? c.actorId) : null);
    await closeCase(c, row.id, "CANCELLED_AS_RESOLVED");
    await notifyScreeningParticipants(
      c,
      updated,
      "FINAL",
      notificationText(
        isSimpleSingle
          ? (result === "INCLUDED" ? "screening.single_included" : "screening.single_excluded")
          : (result === "INCLUDED" ? "screening.included" : "screening.excluded"),
      ),
      updated.version,
      [c.project.ownerId],
    );
    if (result === "INCLUDED" && automaticFullTextStage(settings)) await advanceScreeningStage(c, updated, assignments);
    return screeningRound(c, row.id);
  }
  await projectScreeningStatus(c, row, status, "");
  return updated;
}
export async function advanceScreeningStage(c: WorkspaceContext, row: ScreeningRound, assignments: Awaited<ReturnType<typeof effectiveAssignments>>, provisional = false) {
  const settings = roundSettings(row.settings);
  if (!independentWorkflow(settings) || row.phase !== "TITLE_ABSTRACT" || !settings.stages?.includes("FULL_TEXT")) return;
  if (!provisional && !automaticFullTextStage(settings)) return;
  if (settings.screeningMode && !await screeningFullTextAvailable(c, row.paperId)) {
    await c.tx.screeningRound.update({ where: { id: row.id }, data: { status: "WAITING_FULLTEXT", version: { increment: 1 } } });
    await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId: row.id, actorId: c.actorId, type: "WAITING_FULLTEXT", details: { phase: row.phase, protocolVersion: settings.version } } });
    await projectScreeningStatus(c, row, "WAITING_FULLTEXT");
    return;
  }
  await c.tx.screeningRound.update({ where: { id: row.id }, data: { active: false, status: provisional ? row.status : "INCLUDED" } });
  const latestNumber = await c.tx.screeningRound.aggregate({ where: { projectId: c.project.id, paperId: row.paperId }, _max: { number: true } });
  const next = await c.tx.screeningRound.create({ data: { projectId: c.project.id, paperId: row.paperId, number: (latestNumber._max.number ?? row.number) + 1, phase: "FULL_TEXT", settings: jsonSnapshot(settings), createdById: c.actorId } });
  const activePeople = new Set((await screeningPeople(c)).map(p => p.id));
  if ((settings.workflowVersion ?? 0) < 5) await c.tx.screeningAssignment.createMany({ data: assignments.filter(a => activePeople.has(a.reviewerId)).map(a => ({ projectId: c.project.id, roundId: next.id, reviewerId: a.reviewerId })) });
  await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId: next.id, actorId: c.actorId, type: "STAGE_ADVANCED", details: { previousRoundId: row.id, phase: "FULL_TEXT", workflowVersion: settings.workflowVersion ?? 3, automated: !provisional, provisional } } });
  const parentAttempt = await c.tx.screeningAudit.findFirst({ where: { projectId: c.project.id, roundId: row.id, type: "RESCREENING_STARTED" } });
  if (parentAttempt) await c.tx.screeningAudit.create({
    data: {
      projectId: c.project.id, roundId: next.id, actorId: c.actorId,
      type: "RESCREENING_STARTED", details: jsonSnapshot({ ...(parentAttempt.details as Record<string, unknown>), previousStageRoundId: row.id, newRoundId: next.id })
    }
  });
  await projectScreeningStatus(c, next, "NOT_REVIEWED");
}
export async function screeningCommand<T extends { clientKey: string }>(projectId: string, actorId: string, type: string, input: T, options: { owner?: boolean; accounts?: string[]; mentor?: boolean; mentorScope?: "SHARED_RESOURCES" }, run: (c: WorkspaceContext) => Promise<{ result: { expired?: boolean; roundId?: string | null; version?: number; roundIds?: string[]; id?: string; updatedAt?: string }; details?: unknown; roundId?: string; roundAudits?: { roundId: string; details: unknown }[] }>) {
  let eventToPublish: { type: "comment" | "round_updated"; roundId: string; auditId: string; comment?: string; createdAt: string } | null = null;
  const result = await withWorkspace(projectId, actorId, { write: true, ...options }, async c => {
    if (c.project.status === "COMPLETED") throw AppError.conflict("Dự án đã hoàn tất, sàng lọc chỉ được xem");
    const hash = screeningHash({ type, input });
    const prior = await c.tx.screeningAudit.findUnique({ where: { projectId_actorId_clientKey: { projectId: c.project.id, actorId: c.actorId, clientKey: input.clientKey } } });
    if (prior) { if (prior.requestHash !== hash) throw AppError.conflict("Mã yêu cầu đã được dùng cho nội dung khác"); return prior.result as { expired?: boolean; roundId?: string; version?: number; roundIds?: string[]; id?: string; updatedAt?: string }; }
    await reconcileScreeningObligations(c);
    const value = await run(c);
    const feedback = value.roundId ? await screeningTaskFeedback(c, value.roundId, type) : undefined;
    const result = { ...value.result, ...(feedback ? { taskFeedback: feedback } : {}) };
    const createdAudit = await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId: value.roundId, actorId: c.actorId, type, clientKey: input.clientKey, requestHash: hash, details: jsonSnapshot(value.details ?? input), result: jsonSnapshot(result) } });
    if (type === "DISCUSSION" && value.roundId) await notifyScreeningDiscussion(c, value.roundId, createdAudit.id);
    if (value.roundId) {
      eventToPublish = {
        type: type === "DISCUSSION" ? "comment" : "round_updated",
        roundId: value.roundId,
        auditId: createdAudit.id,
        comment: typeof (value.details as Record<string, unknown> | null | undefined)?.comment === "string" ? ((value.details as Record<string, unknown>).comment as string) : undefined,
        createdAt: createdAudit.createdAt.toISOString(),
      };
    }
    if (value.roundId && ["REVIEW_SUBMITTED", "DISCUSSION", "AGREEMENT_PROPOSED", "AGREEMENT_CONFIRMED", "AGREEMENT_DECLINED", "ADJUDICATION_REQUESTED", "FINALIZED", "REVIEW_REOPENED", "PROVISIONAL_FULL_TEXT"].includes(type)) {
      const round = await screeningRound(c, value.roundId);
      await workspaceEvent(c, "SCREENING_PARTICIPATION", "PAPER", round.paperId, { screeningEvent: type, roundId: round.id, version: value.result.version ?? round.version }, input.clientKey);
    }
    if (value.result.roundIds) for (const roundId of value.result.roundIds) {
      await c.tx.screeningAudit.create({ data: { projectId: c.project.id, roundId, actorId: c.actorId, type, details: jsonSnapshot(value.roundAudits?.find(a => a.roundId === roundId)?.details ?? value.details ?? input), result: jsonSnapshot(value.result) } });
    }
    await reconcileScreeningObligations(c);
    return result;
  });
  if (eventToPublish) {
    const pub: { type: "comment" | "round_updated"; roundId: string; auditId: string; comment?: string; createdAt: string } = eventToPublish;
    screeningEventHub.publish({
      type: pub.type,
      projectId,
      roundId: pub.roundId,
      occurredAt: new Date().toISOString(),
    });
  }
  return result;
}
export async function revokeAdvancedScreeningAssignments(tx: WorkspaceDb, projectId: string, reviewerId: string, actorId: string): Promise<number> {
  const now = new Date();
  const unfinished = await tx.screeningAssignment.findMany({ where: { projectId, reviewerId, active: true, submittedAt: null } });
  for (const a of unfinished) {
    await tx.screeningAssignment.update({ where: { id: a.id }, data: { active: false } });
    await tx.screeningAudit.create({ data: { projectId, roundId: a.roundId, actorId, type: "ASSIGNMENT_REVOKED", details: { assignmentId: a.id, reviewerId } } });
  }

  // Clear departed user as active round finalizer and revoke pending adjudication invitations.
  const finalizerRounds = await tx.screeningRound.findMany({
    where: { projectId, active: true, finalizerId: reviewerId, status: { notIn: ["INCLUDED", "EXCLUDED", "BACKGROUND"] } },
    select: { id: true },
  });
  if (finalizerRounds.length > 0) {
    await tx.screeningRound.updateMany({
      where: { id: { in: finalizerRounds.map(r => r.id) } },
      data: { finalizerId: null },
    });
  }
  await tx.screeningAdjudicationInvitation.updateMany({
    where: { projectId, userId: reviewerId, status: { in: ["SENT", "ACCEPTED", "ASSIGNED"] } },
    data: { status: "REVOKED", respondedAt: now },
  });

  // Prune departed user from ScreeningSettings adjudicator / coordinator config so future settings edits stay valid.
  const settings = await tx.screeningSettings.findUnique({ where: { projectId } });
  if (settings) {
    const nextAuth = settings.authorizedAdjudicatorIds.filter(id => id !== reviewerId);
    const nextCoord = settings.adjudicationCoordinatorIds.filter(id => id !== reviewerId);
    const preferredChanged = settings.preferredAdjudicatorId === reviewerId;
    if (
      preferredChanged ||
      nextAuth.length !== settings.authorizedAdjudicatorIds.length ||
      nextCoord.length !== settings.adjudicationCoordinatorIds.length
    ) {
      await tx.screeningSettings.update({
        where: { projectId },
        data: {
          ...(preferredChanged ? { preferredAdjudicatorId: null } : {}),
          authorizedAdjudicatorIds: nextAuth,
          adjudicationCoordinatorIds: nextCoord,
        },
      });
    }
  }

  const affectedRoundIds = new Set([...unfinished.map(a => a.roundId), ...finalizerRounds.map(r => r.id)]);
  if (affectedRoundIds.size > 0 || settings) {
    const project = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
    // Member departure already holds the project row lock. Re-entering maintenance
    // on another connection would wait for this very transaction to commit.
    const context: WorkspaceContext = { tx, project, actorId, role: project.ownerId === actorId ? "OWNER" : "MEMBER", inTransaction: true };
    for (const roundId of affectedRoundIds) {
      const round = await tx.screeningRound.findUniqueOrThrow({ where: { id: roundId } });
      if (round.active && !["INCLUDED", "EXCLUDED", "BACKGROUND"].includes(round.status)) await recomputeScreening(context, round);
    }
    await reconcileScreeningObligations(context);
  }
  return unfinished.length + finalizerRounds.length;
}

/** Reopening a ballot clears submittedAt on its assignment, but the original review still freezes the protocol. */
export async function roundsWithBallots(c: WorkspaceContext, roundIds: string[]) {
  const reviewed = new Set<string>();
  if (!roundIds.length) return reviewed;
  const assignments = await c.tx.screeningAssignment.findMany({
    where: { projectId: c.project.id, roundId: { in: roundIds } },
    select: { id: true, roundId: true, submittedAt: true },
  });
  const pending = new Map<string, string>();
  for (const assignment of assignments) {
    if (assignment.submittedAt) reviewed.add(assignment.roundId);
    else pending.set(assignment.id, assignment.roundId);
  }
  if (pending.size) {
    const history = await c.tx.screeningReview.findMany({
      where: { projectId: c.project.id, assignmentId: { in: [...pending.keys()] } },
      select: { assignmentId: true },
    });
    for (const review of history) reviewed.add(pending.get(review.assignmentId)!);
  }
  return reviewed;
}

/**
 * Smart auto-upgrade when a project grows from 1 to >= 2 eligible reviewers:
 * - Upgrades persisted solo-default SIMPLE settings (and solo-era criteria saves) to INDEPENDENT (2 reviewers)
 *   and transitions unclaimed, unsubmitted rounds to the 2-reviewer protocol.
 * - Preserves any round that already has an active reviewer claim or submitted ballot.
 * - Never overrides an explicit Owner choice of SIMPLE made while the team already had >= 2 eligible reviewers.
 */
export async function autoUpgradeSoloScreeningOnMemberJoin(
  tx: WorkspaceDb,
  projectId: string,
  joinedUserId: string
): Promise<{ upgraded: boolean; replacedUnsubmittedCount: number }> {
  const project = await tx.project.findUnique({ where: { id: projectId } });
  if (!project || project.deletedAt || ["ARCHIVED", "COMPLETED"].includes(project.status)) {
    return { upgraded: false, replacedUnsubmittedCount: 0 };
  }
  const existing = await tx.screeningSettings.findUnique({ where: { projectId } });
  if (!existing || existing.reviewMode !== "SIMPLE") {
    return { upgraded: false, replacedUnsubmittedCount: 0 };
  }

  const context: WorkspaceContext = {
    tx,
    project,
    actorId: joinedUserId,
    role: project.ownerId === joinedUserId ? "OWNER" : "MEMBER",
  };
  const livePeople = await screeningPeople(context);
  if (livePeople.length < 2) {
    return { upgraded: false, replacedUnsubmittedCount: 0 };
  }

  const latestConfigured = await tx.screeningAudit.findFirst({
    where: { projectId, type: "CONFIGURED" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { details: true },
  });
  if (latestConfigured) {
    const details = (latestConfigured.details ?? null) as Record<string, unknown> | null;
    const savedMode = details?.reviewMode;
    const savedEligibleCount = typeof details?.eligibleReviewerCount === "number" ? details.eligibleReviewerCount : null;
    if (savedMode === "SIMPLE" && (savedEligibleCount === null || savedEligibleCount >= 2)) {
      return { upgraded: false, replacedUnsubmittedCount: 0 };
    }
  }

  const previousSettings = await screeningSettings(context);
  const updatedRow = await tx.screeningSettings.update({
    where: { projectId },
    data: {
      reviewMode: "INDEPENDENT",
      screeningMode: "SINGLE_STAGE",
      requiredReviewers: 2,
      blindReview: true,
      resolutionPolicy: "CONSENSUS",
      stages: ["TITLE_ABSTRACT"],
      version: { increment: 1 },
    },
  });
  await tx.project.update({
    where: { id: projectId },
    data: {
      screeningMode: "INDEPENDENT",
      screeningBlinded: true,
      version: { increment: 1 },
    },
  });

  const nextSettings = await screeningSettings(context);
  const activeRounds = await tx.screeningRound.findMany({
    where: {
      projectId,
      active: true,
      legacyNeedsAudit: false,
      status: { in: ["NOT_REVIEWED", "IN_REVIEW"] },
    },
    orderBy: { createdAt: "asc" },
  });

  const reviewed = await roundsWithBallots(context, activeRounds.map(round => round.id));
  let replacedUnsubmittedCount = 0;
  for (const previous of activeRounds) {
    if (reviewed.has(previous.id)) continue;
    const prevSettings = roundSettings(previous.settings);
    if (prevSettings.reviewMode !== "SIMPLE" && prevSettings.requiredReviewers >= 2) continue;
    const activeUnfinished = await tx.screeningAssignment.findMany({
      where: { projectId, roundId: previous.id, active: true, submittedAt: null },
      select: { active: true, submittedAt: true, dueAt: true },
    });
    if (activeUnfinished.some(a => occupiedScreeningSlot(a))) continue;

    await tx.screeningAssignment.updateMany({
      where: { projectId, roundId: previous.id, active: true, submittedAt: null },
      data: { active: false, dueAt: null },
    });
    await tx.screeningRound.update({
      where: { id: previous.id },
      data: { active: false, version: { increment: 1 } },
    });
    const [lastPaperRound, priorRescreening] = await Promise.all([
      tx.screeningRound.findFirst({
        where: { projectId, paperId: previous.paperId },
        orderBy: { number: "desc" },
        select: { number: true },
      }),
      tx.screeningAudit.findFirst({
        where: { projectId, roundId: previous.id, type: "RESCREENING_STARTED" },
        orderBy: { createdAt: "desc" },
        select: { details: true },
      }),
    ]);
    const created = await tx.screeningRound.create({
      data: {
        projectId,
        paperId: previous.paperId,
        phase: "TITLE_ABSTRACT",
        number: (lastPaperRound?.number ?? previous.number) + 1,
        settings: jsonSnapshot(nextSettings),
        createdById: joinedUserId,
      },
    });
    await tx.screeningAudit.create({
      data: {
        projectId,
        roundId: created.id,
        actorId: joinedUserId,
        type: "ROUND_REPLACED_MISCONFIGURED",
        details: jsonSnapshot({
          previousRoundId: previous.id,
          previousRoundNumber: previous.number,
          previousSettings: prevSettings,
          newSettings: nextSettings,
          eligibleReviewerCount: livePeople.length,
          submittedReviewsPreserved: 0,
          triggeredBy: "TEAM_MEMBER_JOINED",
        }),
      },
    });
    if (priorRescreening) {
      await tx.screeningAudit.create({
        data: {
          projectId,
          roundId: created.id,
          actorId: joinedUserId,
          type: "RESCREENING_STARTED",
          details: jsonSnapshot(priorRescreening.details ?? {}),
        },
      });
    } else {
      await projectScreeningStatus(context, created, "NOT_REVIEWED");
    }
    replacedUnsubmittedCount += 1;
  }

  await tx.screeningAudit.create({
    data: {
      projectId,
      actorId: joinedUserId,
      type: "AUTO_UPGRADED_TEAM_SCREENING",
      details: jsonSnapshot({
        previousVersion: previousSettings.version,
        newVersion: updatedRow.version,
        previousReviewMode: previousSettings.reviewMode,
        newReviewMode: "INDEPENDENT",
        requiredReviewers: 2,
        eligibleReviewerCount: livePeople.length,
        joinedUserId,
        replacedUnsubmittedCount,
      }),
    },
  });

  if (typeof notificationService?.create === "function") {
    await notificationService.create(
      {
        userId: project.ownerId,
        type: "SCREENING_ACTION_REQUIRED",
        ...(replacedUnsubmittedCount > 0
          ? notificationText("screening.auto_upgraded_team_with_rounds", { count: livePeople.length, updated: replacedUnsubmittedCount })
          : notificationText("screening.auto_upgraded_team", { count: livePeople.length })),
        targetKind: "project",
        targetId: projectId,
        eventKey: `SCREENING:AUTO_UPGRADE:${projectId}:v${updatedRow.version}`,
        emailStatus: "SKIPPED",
      },
      tx
    ).catch(() => undefined);
  }

  return { upgraded: true, replacedUnsubmittedCount };
}
