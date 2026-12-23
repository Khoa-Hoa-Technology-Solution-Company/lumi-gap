import { createHash } from "node:crypto";
import {
  contributionCategories,
  creditRoles,
  inferContributionCategoryFromRoles,
  type ContributionCategoryKey,
  type ContributorOrcidReference,
  type CreditRole,
  type GlobalPersonalContributionProjectSummary,
  type GlobalPersonalContributionsView,
  type IntegrityCaseKind,
  type IntegrityCaseStatus,
  type IntegrityTargetKind,
  type ManuscriptAttributionStatus,
  type PersonalAcademicReviewItem,
  type PersonalAdvisorContributionItem,
  type PersonalAllocationHistoryItem,
  type PersonalContributionAcknowledgement,
  type PersonalContributionConfirmationScope,
  type PersonalContributionEvidenceItem,
  type PersonalContributionExportScope,
  type PersonalContributionHistoryExport,
  type PersonalContributionHistoryItem,
  type PersonalContributionRecord,
  type PersonalContributionRecordKind,
  type PersonalIntegrityCaseSummary,
  type PersonalManuscriptAttributionItem,
  type PersonalPublicationOutcomeItem,
  type PersonalReconciliationState,
  type PersonalSystemActivityItem,
  type ProjectAdvisorContributionSummary,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { declarationSource, isMeaningfulResearchActivity } from "./research-contribution.rules.js";
import { effectiveMentorAccess } from "./mentor-access.service.js";
import { mentorshipHistoryStatuses } from "./mentorship-history.js";
import { assertActiveProjectAccount, lockProjectAccounts } from "./project-transaction.js";
import { workspaceId, workspacePeople } from "./workspace-access.js";
import { meaningfulActivity, suggestedCreditRoles } from "./research-contribution.rules.js";

function formatBasisPoints(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = bps % 100;
  return `${whole}.${String(frac).padStart(2, "0")}%`;
}

function resolveCategory(category: string | null | undefined, roles: string[]): ContributionCategoryKey {
  if (category && (contributionCategories as readonly string[]).includes(category)) {
    return category as ContributionCategoryKey;
  }
  return inferContributionCategoryFromRoles(roles as CreditRole[]);
}

function mapWorkReconciliationState(
  status: string,
  needsMyAck: boolean,
  isSelfCreatedOnly: boolean,
): PersonalReconciliationState {
  if (status === "DISPUTED") return "DISPUTED";
  if (status === "NEEDS_CHANGES") return "CLARIFICATION_REQUESTED";
  if (status === "ACCEPTED" || status === "CONFIRMED") return "ACKNOWLEDGED";
  // Only mark PENDING_RESPONSE when the authenticated viewer actually has an outstanding action.
  // Items submitted by the viewer or awaiting other teammates stay SELF_DECLARED / RECORDED so
  // row-level badges never contradict "Mục cần bạn phản hồi" / "Cần tôi phản hồi" counters.
  if (needsMyAck) return "PENDING_RESPONSE";
  if (status === "SELF_RECORDED" || status === "DRAFT" || isSelfCreatedOnly) return "SELF_DECLARED";
  return "RECORDED";
}

function advisorFeedbackTitle(kind: string): string {
  switch (kind.toUpperCase()) {
    case "COMMENT":
      return "Nhận xét hướng dẫn nghiên cứu";
    case "SUGGESTION":
      return "Đề xuất chỉnh sửa hướng dẫn";
    case "REVIEW":
      return "Đánh giá tài liệu chia sẻ";
    case "MESSAGE":
    default:
      return "Góp ý hướng dẫn nghiên cứu";
  }
}

function extractGuidanceFeedbackIds(events: Array<{ details: unknown }>): Set<string> {
  const ids = new Set<string>();
  for (const event of events) {
    if (!event.details || typeof event.details !== "object") continue;
    const details = event.details as Record<string, unknown>;
    const feedbackId = typeof details.feedbackId === "string" ? details.feedbackId : null;
    if (feedbackId && ("guidance" in details || "guidanceRootId" in details)) {
      ids.add(feedbackId);
    }
  }
  return ids;
}

/**
 * Plain mentor chat messages (kind=MESSAGE, no shared resource, no CRediT roles,
 * no structured guidance, never handled/linked to a revision) belong in chat history,
 * not as research contribution records awaiting team confirmation.
 */
function isSubstantiveAdvisorFeedback(
  f: {
    id: string;
    kind: string;
    shareId: string | null;
    creditRoles: string[];
    status: string;
    resultingRevisionRef: string | null;
    handledById: string | null;
  },
  guidanceFeedbackIds: ReadonlySet<string>,
): boolean {
  if (f.kind !== "MESSAGE") return true;
  if (f.shareId) return true;
  if (f.creditRoles.length > 0) return true;
  if (f.resultingRevisionRef?.trim()) return true;
  if (f.handledById || f.status !== "PENDING") return true;
  return guidanceFeedbackIds.has(f.id);
}

function assessmentSummaryVi(assessment: string | null | undefined): string | null {
  switch (assessment) {
    case "READY":
    case "ACCEPT":
    case "APPROVE":
      return "Sẵn sàng chuyển bước tiếp theo (đánh giá nội bộ)";
    case "MINOR_REVISION":
      return "Đề nghị chỉnh sửa nhỏ";
    case "MAJOR_REVISION":
      return "Đề nghị chỉnh sửa lớn";
    case "NOT_READY":
    case "REJECT":
      return "Chưa đạt yêu cầu nội bộ";
    case "COMMENT_ONLY":
      return "Góp ý định hướng";
    default:
      return null;
  }
}

function activityTitleForType(type: string): string {
  const map: Record<string, string> = {
    TASK_COMPLETED: "Hoàn thành nhiệm vụ nghiên cứu",
    PAPER_SCREENED: "Sàng lọc tài liệu nghiên cứu",
    EVIDENCE_EXTRACTED: "Trích xuất minh chứng nghiên cứu",
    EVIDENCE_REVIEWED: "Kiểm chứng minh chứng nghiên cứu",
    EVIDENCE_REVISED: "Chỉnh sửa minh chứng nghiên cứu",
    GAP_CREATED: "Đề xuất khoảng trống nghiên cứu",
    GAP_UPDATED: "Cập nhật phân tích khoảng trống",
    PLAN_UPDATED: "Cập nhật thiết kế nghiên cứu",
    DECISION_RECORDED: "Ghi nhận quyết định nghiên cứu",
    MANUSCRIPT_SNAPSHOT_CREATED: "Lưu phiên bản bản thảo",
    MANUSCRIPT_SAVED: "Chỉnh sửa bản thảo nghiên cứu",
    SUBMISSION_CREATED: "Chuẩn bị bản nộp nghiên cứu",
  };
  return map[type] ?? type.replaceAll("_", " ");
}

function categoryFromActivityType(type: string): ContributionCategoryKey {
  if (type.includes("GAP") || type.includes("PLAN") || type.includes("DECISION")) return "CONCEPTUALIZATION_METHODOLOGY";
  if (type.includes("PAPER") || type.includes("EVIDENCE")) return "LITERATURE_DATA";
  if (type.includes("MANUSCRIPT") || type.includes("SUBMISSION") || type.includes("MENTOR") || type.includes("REVIEW")) return "WRITING_REVISION";
  return "EXECUTION_VALIDATION";
}

function safeEvidenceRefs(raw: unknown): Array<{ kind: string; id: string }> {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Array<{ kind: string; id: string }> = [];
  for (const item of raw) {
    if (item && typeof item === "object" && "kind" in item && "id" in item) {
      const kind = String((item as { kind: unknown }).kind);
      const id = String((item as { id: unknown }).id);
      const key = `${kind}:${id}`;
      if (kind && id && !seen.has(key)) {
        seen.add(key);
        out.push({ kind, id });
      }
    }
  }
  return out;
}

function safeExternalEvidence(raw: unknown): Array<{ kind: string; url: string; label: string; version?: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ kind: string; url: string; label: string; version?: string }> = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as { kind?: unknown; url?: unknown; label?: unknown; version?: unknown };
    const urlStr = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!urlStr) continue;
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      const href = parsed.href;
      if (seen.has(href)) continue;
      seen.add(href);
      out.push({
        kind: typeof rec.kind === "string" && rec.kind ? rec.kind : "LINK",
        url: href,
        label: typeof rec.label === "string" && rec.label.trim() ? rec.label.trim() : parsed.hostname,
        ...(typeof rec.version === "string" && rec.version.trim() ? { version: rec.version.trim() } : {}),
      });
    } catch {
      // Skip malformed external URLs
    }
  }
  return out;
}

function isConfirmedContributionRecord(item: PersonalContributionRecord): boolean {
  if (item.recordKind === "ADVISOR_AGREEMENT" || item.recordKind === "MANUSCRIPT_ATTRIBUTION") return false;
  if (
    item.confirmationScope === "INDEPENDENT_PEER" ||
    item.confirmationScope === "AGREEMENT_CONSENT" ||
    item.confirmationScope === "ATTRIBUTION_CONFIRMATION"
  ) {
    return true;
  }
  if (item.confirmationScope === "ACTIVITY_RESOLUTION") {
    return false;
  }
  return item.reconciliationState === "ACKNOWLEDGED";
}

function evidenceKindLabelVi(kind: string): string {
  const map: Record<string, string> = {
    TASK: "Nhiệm vụ nghiên cứu",
    MANUSCRIPT: "Bản thảo nghiên cứu",
    MANUSCRIPT_SNAPSHOT: "Phiên bản bản thảo",
    SUBMISSION: "Hồ sơ bản nộp",
    SUBMISSION_REVISION: "Phiên bản bản nộp",
    HUMAN_REVIEW: "Bản ghi phản biện học thuật",
    PAPER: "Tài liệu tham khảo",
    EVIDENCE: "Minh chứng trích xuất",
    GAP: "Khoảng trống nghiên cứu",
    PLAN: "Kế hoạch nghiên cứu",
    PLAN_REVISION: "Phiên bản kế hoạch",
    RESEARCH_DECISION: "Quyết định nghiên cứu",
    SYNTHESIS: "Tổng hợp tài liệu",
    MENTOR_FEEDBACK: "Góp ý hướng dẫn",
    MENTOR_AGREEMENT: "Thỏa thuận hướng dẫn",
    RESULTING_REVISION: "Phiên bản cập nhật sau góp ý",
  };
  return map[kind] ?? kind.replaceAll("_", " ");
}

const VALID_MEANINGFUL_TYPES = [
  ...new Set(
    Object.values(meaningfulActivity)
      .flat()
      .filter(type => !["MENTOR_REVIEW_SUBMITTED", "MENTOR_FEEDBACK_RECORDED", "TASK_CREATED"].includes(type)),
  ),
];

const ATTRIBUTION_LIMITATIONS: string[] = [
  "Các công việc thực hiện ngoài LumiGap hoặc trên tài liệu cục bộ chỉ xuất hiện khi được khai báo kèm minh chứng.",
  "Số lượt hoạt động hoặc số từ viết không được dùng để chấm điểm hay tự động quyết định quyền tác giả.",
];

export type GlobalPersonalContributionsQuery = {
  projectId?: string;
  role?: string;
  source?: "SYSTEM_RECORDED" | "SELF_DECLARED" | "TEAM_DECLARED" | "MENTOR_RECORDED" | "IMPORTED";
  recordKind?: PersonalContributionRecordKind;
  status?: PersonalReconciliationState;
  view?: "mine" | "pending" | "saved";
  exportScope?: PersonalContributionExportScope;
  q?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export const contributionProtectionService = {
  async getMyContributionHistory(
    projectInput: string,
    actorInput: string,
  ): Promise<PersonalContributionHistoryExport> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput) }),
    ]);
    // Soft-deleted projects retain read-only historical contribution access for people with valid links.
    if (!projectRow || !actorRow) throw AppError.notFound("Contribution history not found");

    const accountRestricted = !actorRow.isActive || actorRow.accountStatus !== "ACTIVE";

    // Read-only historical projection: never acquire FOR UPDATE write locks on GET.
    return db.$transaction(async tx => {
      const project = await tx.project.findUniqueOrThrow({ where: { id: projectRow.id } });
      const projectDeleted = Boolean(project.deletedAt);

      const [
        membership,
        periods,
        allProjectProposals,
        projectRevisions,
        mentorAccesses,
        mentorRelationships,
        projectSubmissions,
        projectDrafts,
        projectAttributionChecks,
        myCases,
        myActivities,
      ] = await Promise.all([
        tx.projectMember.findUnique({
          where: { projectId_userId: { projectId: project.id, userId: actorRow.id } },
        }),
        tx.projectMembershipPeriod.findMany({
          where: { projectId: project.id, userId: actorRow.id },
          orderBy: { joinedAt: "asc" },
        }),
        tx.projectContributionProposal.findMany({
          where: { projectId: project.id },
          orderBy: { createdAt: "desc" },
        }),
        tx.allocationRevision.findMany({
          where: { projectId: project.id, status: { not: "DRAFT" } },
          orderBy: [{ createdAt: "desc" }, { revision: "desc" }],
        }),
        tx.mentorAccess.findMany({
          where: { projectId: project.id, mentorUserId: actorRow.id },
          orderBy: { createdAt: "desc" },
        }),
        tx.mentorRelationship.findMany({
          where: { projectId: project.id, mentorUserId: actorRow.id },
          orderBy: { startedAt: "desc" },
        }),
        tx.submission.findMany({
          where: { projectId: project.id },
          select: { id: true, title: true, status: true, currentRevisionNumber: true, updatedAt: true },
          orderBy: { updatedAt: "desc" },
        }),
        tx.draftWorkspace.findMany({
          where: { projectId: project.id },
          select: { id: true, name: true },
        }),
        tx.manuscriptAttributionCheck.findMany({
          where: { projectId: project.id },
          orderBy: [{ createdAt: "desc" }, { version: "desc" }],
          take: 40,
        }),
        tx.researchIntegrityCase.findMany({
          where: {
            projectId: project.id,
            OR: [{ reporterId: actorRow.id }, { respondentUserId: actorRow.id }],
          },
          orderBy: { updatedAt: "desc" },
        }),
        tx.projectActivity.findMany({
          where: {
            projectId: project.id,
            actorId: actorRow.id,
            type: { in: VALID_MEANINGFUL_TYPES },
          },
          orderBy: { createdAt: "desc" },
          take: 80,
        }),
      ]);

      const submissionIds = projectSubmissions.map(s => s.id);
      const myHumanReviews = submissionIds.length
        ? await tx.humanReview.findMany({
            where: {
              submissionId: { in: submissionIds },
              reviewerId: actorRow.id,
              status: "SUBMITTED",
            },
            orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
          })
        : [];
      const [reviewAssignmentRows, reviewRevisionRows] = myHumanReviews.length
        ? await Promise.all([
            tx.reviewerAssignment.findMany({
              where: { id: { in: [...new Set(myHumanReviews.map(r => r.assignmentId))] } },
              select: { id: true, reviewRequestId: true, status: true, mentorAccessId: true, anonymousCode: true },
            }),
            tx.submissionRevision.findMany({
              where: { id: { in: [...new Set(myHumanReviews.map(r => r.revisionId))] } },
              select: { id: true, revisionNumber: true },
            }),
          ])
        : [[], []];
      const reviewAssignmentMap = new Map(reviewAssignmentRows.map(a => [a.id, a]));
      const reviewRevisionMap = new Map(reviewRevisionRows.map(v => [v.id, v]));

      const checkIds = projectAttributionChecks.map(c => c.id);
      const [myAttrDecisions, snapshotRows] = checkIds.length
        ? await Promise.all([
            tx.manuscriptAttributionDecision.findMany({
              where: { checkId: { in: checkIds }, userId: actorRow.id },
              orderBy: { createdAt: "desc" },
            }),
            tx.manuscriptSnapshot.findMany({
              where: { id: { in: [...new Set(projectAttributionChecks.map(c => c.snapshotId))] } },
              select: { id: true, label: true },
            }),
          ])
        : [[], []];

      const proposalIds = allProjectProposals.map(p => p.id);
      const milestoneIds = [...new Set(allProjectProposals.map(p => p.milestoneId).filter((id): id is string => Boolean(id)))];
      const [historicalParticipantRecords, milestoneRows] = await Promise.all([
        proposalIds.length
          ? tx.projectContributionHistory.findMany({
              where: { proposalId: { in: proposalIds } },
              select: { id: true, proposalId: true, action: true, version: true, actorId: true, note: true, snapshot: true, createdAt: true },
              orderBy: { createdAt: "desc" },
            })
          : [],
        milestoneIds.length
          ? tx.projectMilestone.findMany({
              where: { id: { in: milestoneIds }, projectId: project.id },
              select: { id: true, title: true },
            })
          : [],
      ]);
      const milestoneMap = new Map(milestoneRows.map(m => [m.id, m.title]));
      const historyByProposal = new Map<string, typeof historicalParticipantRecords>();
      const historicalRoles = new Map<string, CreditRole[]>();
      for (const record of historicalParticipantRecords) {
        const list = historyByProposal.get(record.proposalId) ?? [];
        list.push(record);
        historyByProposal.set(record.proposalId, list);
        const snapshot = record.snapshot as { participants?: { userId: string; roles?: CreditRole[] }[] };
        const participant = snapshot.participants?.find(person => person.userId === actorRow.id);
        if (participant && !historicalRoles.has(record.proposalId)) {
          historicalRoles.set(record.proposalId, participant.roles ?? []);
        }
      }
      const [myParticipantRows, allParticipantRows, allReviewRows] = proposalIds.length
        ? await Promise.all([
            tx.contributionParticipant.findMany({
              where: { proposalId: { in: proposalIds }, userId: actorRow.id },
            }),
            tx.contributionParticipant.findMany({
              where: { proposalId: { in: proposalIds } },
            }),
            tx.contributionReview.findMany({
              where: { proposalId: { in: proposalIds } },
              orderBy: { createdAt: "desc" },
            }),
          ])
        : [[], [], []];

      const revisionIds = projectRevisions.map(r => r.id);
      const [myShares, myApprovals, allocationPeriods] = revisionIds.length
        ? await Promise.all([
            tx.allocationShare.findMany({
              where: { revisionId: { in: revisionIds }, userId: actorRow.id },
            }),
            tx.allocationApproval.findMany({
              where: { revisionId: { in: revisionIds }, userId: actorRow.id },
            }),
            tx.allocationPeriod.findMany({
              where: { id: { in: [...new Set(projectRevisions.map(r => r.periodId))] } },
            }),
          ])
        : [[], [], []];

      const isOwner = project.ownerId === actorRow.id;
      const isActiveMember = !projectDeleted && !accountRestricted && (isOwner || membership?.status === "ACTIVE");
      const activeMentorAccessIds = new Set<string>();
      if (!projectDeleted && !accountRestricted && mentorRelationships.some(row => row.status === "ACTIVE")) {
        const effective = await Promise.all(mentorAccesses.filter(access => access.permissions.includes("CONTRIBUTIONS_VIEW"))
          .map(async access => await effectiveMentorAccess(tx, access) ? access.id : undefined));
        for (const id of effective) if (id) activeMentorAccessIds.add(id);
      }
      const isActiveMentor = activeMentorAccessIds.size > 0;

      const hasHistoricalLink =
        isOwner ||
        Boolean(membership) ||
        periods.length > 0 ||
        myParticipantRows.length > 0 ||
        historicalRoles.size > 0 ||
        allProjectProposals.some(p => p.contributorId === actorRow.id || p.proposedById === actorRow.id) ||
        myShares.length > 0 ||
        mentorAccesses.length > 0 ||
        mentorRelationships.length > 0 ||
        myHumanReviews.length > 0 ||
        myCases.length > 0;

      if (!hasHistoricalLink) {
        throw AppError.notFound("Contribution history not found");
      }

      const membershipStatus: PersonalContributionHistoryExport["membershipStatus"] = isOwner
        ? "OWNER"
        : membership?.status === "ACTIVE"
          ? "ACTIVE"
          : membership?.status === "REMOVED"
            ? "REMOVED"
            : membership?.status === "LEFT"
              ? "LEFT"
              : mentorAccesses.length > 0 || mentorRelationships.length > 0
                ? "ADVISOR"
                : "HISTORICAL";

      const privacyRedacted = !isActiveMember || projectDeleted || accountRestricted;
      const canViewWorkspace = isActiveMember || isActiveMentor;
      const canDeclareInProject =
        (isActiveMember || isActiveMentor) && project.status !== "ARCHIVED" && !projectDeleted;
      const canFileReviewRequest = !accountRestricted;

      const mentorshipStatuses = await mentorshipHistoryStatuses(tx, mentorRelationships);
      const mentorships = mentorRelationships.map(row => ({
        status: mentorshipStatuses.get(row.id) ?? "ENDED" as const,
        startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString(),
      }));

      const myParticipantByProposal = new Map(myParticipantRows.map(p => [p.proposalId, p]));
      const myProposals = allProjectProposals.filter(
        p =>
          myParticipantByProposal.has(p.id) ||
          historicalRoles.has(p.id) ||
          (p.source === "LEGACY" && p.contributorId === actorRow.id) ||
          (p.proposedById === actorRow.id && p.source === "LEGACY"),
      );

      // Track artifact keys already linked in declared work contributions for clean deduplication
      const coveredArtifactKeys = new Set<string>();
      for (const row of myProposals) {
        const origin = declarationSource(historyByProposal.get(row.id) ?? []);
        if (origin) { coveredArtifactKeys.add(`${origin.kind}:${origin.id}`); continue; }
        for (const ref of safeEvidenceRefs(row.evidenceRefs)) {
          coveredArtifactKeys.add(`${ref.kind}:${ref.id}`);
        }
      }

      const workContributions: PersonalContributionHistoryItem[] = myProposals.map(row => {
        const myPart = myParticipantByProposal.get(row.id);
        const participants = allParticipantRows.filter(p => p.proposalId === row.id);
        const reviews = allReviewRows.filter(r => r.proposalId === row.id && r.version === row.version);
        const myRoles = (myPart?.roles.length ? myPart.roles : historicalRoles.get(row.id) ?? row.roles) as CreditRole[];
        return {
          id: row.id,
          title: row.title || row.description.slice(0, 120),
          category: resolveCategory(row.category, myRoles),
          source: (row.source === "MANUAL" || row.source === "WORKSPACE" ? row.source : "LEGACY") as
            | "MANUAL"
            | "WORKSPACE"
            | "LEGACY",
          workDate: row.workDate.toISOString(),
          status: row.status,
          version: row.version,
          myRoles,
          participantCount: Math.max(participants.length, 1),
          acceptedReviewCount: reviews.filter(r => ["ACCEPT", "ACKNOWLEDGE"].includes(r.decision)).length,
          disputedReviewCount: reviews.filter(r => r.decision === "DISPUTE").length,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        };
      });

      const periodMap = new Map(allocationPeriods.map(p => [p.id, p]));
      const shareMap = new Map(myShares.map(s => [s.revisionId, s]));
      const approvalMap = new Map(myApprovals.map(a => [a.revisionId, a]));
      const allocations: PersonalAllocationHistoryItem[] = projectRevisions
        .filter(r => shareMap.has(r.id))
        .map(r => {
          const share = shareMap.get(r.id)!;
          const period = periodMap.get(r.periodId);
          const approval = approvalMap.get(r.id);
          return {
            revisionId: r.id,
            periodId: r.periodId,
            periodTitle: period?.title ?? "Allocation period",
            scope: period?.scope ?? "",
            revision: r.revision,
            status: r.status,
            myBasisPoints: share.basisPoints,
            myPercentage: formatBasisPoints(share.basisPoints),
            myDecision:
              approval?.decision === "APPROVE"
                ? "APPROVE"
                : approval?.decision === "DISPUTE"
                  ? "DISPUTE"
                  : "PENDING",
            submittedAt: r.submittedAt?.toISOString() ?? null,
            finalizedAt: r.finalizedAt?.toISOString() ?? null,
          };
        });

      const accessIds = mentorAccesses.map(a => a.id);
      const [allMentorFeedbackRows, mentorAgreementRows, mentorShareRows, mentorFeedbackEvents] = accessIds.length
        ? await Promise.all([
            tx.mentorFeedback.findMany({
              where: { accessId: { in: accessIds }, authorId: actorRow.id },
              orderBy: { createdAt: "desc" },
            }),
            tx.mentorAgreement.findMany({
              where: { accessId: { in: accessIds } },
              orderBy: { createdAt: "desc" },
            }),
            tx.mentorResourceShare.findMany({
              where: { accessId: { in: accessIds } },
              select: { id: true, kind: true, resourceId: true, title: true, revokedAt: true },
            }),
            tx.mentorAccessEvent?.findMany
              ? tx.mentorAccessEvent.findMany({
                  where: { accessId: { in: accessIds }, type: "FEEDBACK_CREATED" },
                  select: { details: true },
                })
              : Promise.resolve([]),
          ])
        : [[], [], [], []];
      const guidanceFeedbackIds = extractGuidanceFeedbackIds(mentorFeedbackEvents);
      const mentorFeedbackRows = allMentorFeedbackRows.filter(f =>
        isSubstantiveAdvisorFeedback(f, guidanceFeedbackIds),
      );
      const mentorShareMap = new Map(mentorShareRows.map(s => [s.id, s]));

      const allPeopleIds = [
        ...new Set([
          actorRow.id,
          ...allReviewRows.map(r => r.userId),
          ...myProposals.map(p => p.proposedById),
          ...allParticipantRows.map(p => p.userId),
          ...historicalParticipantRecords.map(h => h.actorId),
          ...mentorFeedbackRows.map(f => f.handledById).filter((id): id is string => Boolean(id)),
          ...mentorAgreementRows.map(a => a.proposedById),
          ...mentorAgreementRows.map(a => a.respondedById).filter((id): id is string => Boolean(id)),
        ]),
      ];
      const peopleMap = allPeopleIds.length ? await workspacePeople(tx, allPeopleIds) : new Map();
      const actorDisplayName = actorRow.fullName || peopleMap.get(actorRow.id)?.name || "Researcher";

      // Resolve actual artifact titles & availability for work contribution evidence refs (batch, zero N+1)
      const allWorkEvidenceRefs = myProposals.flatMap(row => safeEvidenceRefs(row.evidenceRefs));
      const taskRefIds = [...new Set(allWorkEvidenceRefs.filter(r => r.kind === "TASK").map(r => r.id))];
      const gapRefIds = [...new Set(allWorkEvidenceRefs.filter(r => r.kind === "GAP").map(r => r.id))];
      const decisionRefIds = [...new Set(allWorkEvidenceRefs.filter(r => r.kind === "RESEARCH_DECISION").map(r => r.id))];
      const evidenceRefIds = [...new Set(allWorkEvidenceRefs.filter(r => r.kind === "EVIDENCE").map(r => r.id))];
      const snapshotRefIds = [...new Set(allWorkEvidenceRefs.filter(r => r.kind === "MANUSCRIPT_SNAPSHOT").map(r => r.id))];
      const mentorFeedbackRefIds = [...new Set(allWorkEvidenceRefs.filter(r => r.kind === "MENTOR_FEEDBACK").map(r => r.id))];
      const knownMentorFeedbackById = new Map(allMentorFeedbackRows.map(f => [f.id, f]));
      const missingMentorFeedbackRefIds = mentorFeedbackRefIds.filter(id => !knownMentorFeedbackById.has(id));
      const [refTasks, refGaps, refDecisions, refEvidenceItems, refSnapshots, extraRefFeedbacks] = await Promise.all([
        taskRefIds.length
          ? tx.projectTask.findMany({ where: { id: { in: taskRefIds }, projectId: project.id, deletedAt: null }, select: { id: true, title: true, updatedAt: true } })
          : [],
        gapRefIds.length
          ? tx.researchGap.findMany({ where: { id: { in: gapRefIds }, projectId: project.id }, select: { id: true, title: true, updatedAt: true } })
          : [],
        decisionRefIds.length
          ? tx.projectDecision.findMany({ where: { id: { in: decisionRefIds }, projectId: project.id }, select: { id: true, decision: true, createdAt: true } })
          : [],
        evidenceRefIds.length
          ? tx.projectEvidenceItem.findMany({ where: { id: { in: evidenceRefIds }, projectId: project.id }, select: { id: true, claim: true, createdAt: true } })
          : [],
        snapshotRefIds.length
          ? tx.manuscriptSnapshot.findMany({ where: { id: { in: snapshotRefIds }, projectId: project.id }, select: { id: true, label: true, sourceVersion: true, createdAt: true } })
          : [],
        missingMentorFeedbackRefIds.length
          ? tx.mentorFeedback.findMany({
              where: { id: { in: missingMentorFeedbackRefIds }, projectId: project.id },
              select: { id: true, accessId: true, authorId: true, kind: true, body: true, version: true, createdAt: true },
            })
          : [],
      ]);
      const refTaskMap = new Map(refTasks.map(r => [r.id, r]));
      const refGapMap = new Map(refGaps.map(r => [r.id, r]));
      const refDecisionMap = new Map(refDecisions.map(r => [r.id, r]));
      const refEvidenceMap = new Map(refEvidenceItems.map(r => [r.id, r]));
      const refSnapshotMap = new Map(refSnapshots.map(r => [r.id, r]));
      const refMentorFeedbackMap = new Map(
        [...allMentorFeedbackRows, ...extraRefFeedbacks].map(r => [r.id, r]),
      );

      const advisorContributions: PersonalAdvisorContributionItem[] = [
        ...mentorAgreementRows.map(a => ({
          id: a.id,
          recordType: "AGREEMENT" as const,
          kind: "CREDIT_AGREEMENT",
          creditRoles: a.creditRoles as CreditRole[],
          status: a.status,
          acknowledgementOrSummary: a.acknowledgement,
          resultingRevisionRef: null,
          createdAt: a.createdAt.toISOString(),
        })),
        ...mentorFeedbackRows.map(f => ({
          id: f.id,
          recordType: "FEEDBACK" as const,
          kind: f.kind,
          creditRoles: f.creditRoles as CreditRole[],
          status: f.status,
          acknowledgementOrSummary: f.body,
          resultingRevisionRef: f.resultingRevisionRef ?? null,
          createdAt: f.createdAt.toISOString(),
        })),
      ];

      const submissionMap = new Map(projectSubmissions.map(s => [s.id, s]));
      const academicReviews: PersonalAcademicReviewItem[] = myHumanReviews.map(rev => ({
        id: rev.id,
        assignmentId: rev.assignmentId,
        submissionId: rev.submissionId,
        submissionTitle: (!privacyRedacted && submissionMap.get(rev.submissionId)?.title) || "Bản thảo nghiên cứu",
        roundNumber: rev.roundNumber,
        status: rev.status,
        overallAssessment: rev.overallAssessment ?? null,
        submittedAt: (rev.submittedAt ?? rev.createdAt).toISOString(),
      }));

      const draftMap = new Map(projectDrafts.map(d => [d.id, d.name]));
      const snapshotMap = new Map(snapshotRows.map(s => [s.id, s.label]));
      const decisionByCheck = new Map<string, (typeof myAttrDecisions)[number]>();
      for (const d of myAttrDecisions) {
        if (!decisionByCheck.has(d.checkId)) decisionByCheck.set(d.checkId, d);
      }

      // Latest attribution check per manuscript involving actorRow
      const seenManuscriptCheck = new Set<string>();
      const manuscriptAttributions: PersonalManuscriptAttributionItem[] = [];
      for (const chk of projectAttributionChecks) {
        if (seenManuscriptCheck.has(chk.workspaceId)) continue;
        const authors = Array.isArray(chk.proposedAuthors)
          ? (chk.proposedAuthors as Array<{ userId?: string; creditRoles?: CreditRole[] }>)
          : [];
        const acks = Array.isArray(chk.acknowledgements)
          ? (chk.acknowledgements as Array<{ userId?: string | null; creditRoles?: CreditRole[] }>)
          : [];
        const omitted = Array.isArray(chk.omittedContributors)
          ? (chk.omittedContributors as Array<{ userId?: string; justification?: string }>)
          : [];

        const authorEntry = authors.find(a => a.userId === actorRow.id);
        const ackEntry = acks.find(a => a.userId === actorRow.id);
        const omitEntry = omitted.find(o => o.userId === actorRow.id);
        const decision = decisionByCheck.get(chk.id);
        if (!authorEntry && !ackEntry && !omitEntry && !decision) continue;

        seenManuscriptCheck.add(chk.workspaceId);
        const myClassification: PersonalManuscriptAttributionItem["myClassification"] = authorEntry
          ? "AUTHOR"
          : ackEntry
            ? "ACKNOWLEDGED"
            : omitEntry
              ? "OMITTED"
              : "UNREVIEWED";
        const myDecision: PersonalManuscriptAttributionItem["myDecision"] =
          decision?.decision === "CONFIRM"
            ? "CONFIRM"
            : decision?.decision === "CLARIFY"
              ? "CLARIFY"
              : decision?.decision === "DISPUTE"
                ? "DISPUTE"
                : "PENDING";

        manuscriptAttributions.push({
          checkId: chk.id,
          manuscriptId: chk.workspaceId,
          manuscriptTitle: (!privacyRedacted && draftMap.get(chk.workspaceId)) || "Bản thảo nghiên cứu",
          snapshotId: chk.snapshotId,
          snapshotLabel: snapshotMap.get(chk.snapshotId) ?? `v${chk.version}`,
          version: chk.version,
          attributionStatus: chk.status as ManuscriptAttributionStatus,
          myClassification,
          myRoles: (authorEntry?.creditRoles ?? ackEntry?.creditRoles ?? []).filter(r =>
            (creditRoles as readonly string[]).includes(r),
          ),
          myDecision,
          omissionJustification: omitEntry?.justification ?? null,
          needsMyConfirmation:
            !projectDeleted &&
            !accountRestricted &&
            chk.status === "PENDING_CONFIRMATION" &&
            (myClassification === "AUTHOR" || myClassification === "ACKNOWLEDGED" || myClassification === "OMITTED") &&
            myDecision === "PENDING",
          updatedAt: chk.createdAt.toISOString(),
        });
      }

      const integrityCases: PersonalIntegrityCaseSummary[] = myCases.map(c => ({
        id: c.id,
        projectId: project.id,
        projectTitle: project.title,
        kind: c.kind as IntegrityCaseKind,
        status: c.status as IntegrityCaseStatus,
        title: c.title,
        myRole: c.reporterId === actorRow.id ? "REPORTER" : "RESPONDENT",
        targetKind: c.targetKind as IntegrityTargetKind,
        targetId: c.targetId,
        resolutionSummary: c.resolutionSummary,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }));

      const publicationOutcomes: PersonalPublicationOutcomeItem[] = privacyRedacted ? [] : projectSubmissions.map(s => ({
        submissionId: s.id,
        title: s.title,
        status: s.status,
        revisionCount: s.currentRevisionNumber,
        updatedAt: s.updatedAt.toISOString(),
      }));

      // Deduplicate system activities: group by (entityKind, entityId) AND skip artifacts already linked in workContributions
      const activityBuckets = new Map<string, { item: (typeof myActivities)[number]; count: number }>();
      for (const act of myActivities) {
        if (!isMeaningfulResearchActivity(act)) continue;
        const entityKind = act.entityKind ?? "ACTIVITY";
        const entityId = act.entityId ?? act.id;
        const normalizedKind =
          entityKind === "EXTRACTION"
            ? "EVIDENCE"
            : entityKind === "DECISION"
              ? "RESEARCH_DECISION"
              : entityKind;
        const artifactKey = `${normalizedKind}:${entityId}`;
        if (coveredArtifactKeys.has(`PROJECT_ACTIVITY:${act.id}`) || coveredArtifactKeys.has(artifactKey)) continue;
        const existing = activityBuckets.get(artifactKey);
        if (existing) {
          existing.count += 1;
        } else {
          activityBuckets.set(artifactKey, { item: act, count: 1 });
        }
      }

      const systemActivities: PersonalSystemActivityItem[] = [...activityBuckets.values()]
        .slice(0, 30)
        .map(({ item, count }) => ({
          id: item.id,
          type: item.type,
          category: categoryFromActivityType(item.type),
          title: activityTitleForType(item.type),
          sourceKind: item.entityKind ?? "PROJECT_ACTIVITY",
          sourceId: item.entityId ?? item.id,
          occurredAt: item.createdAt.toISOString(),
          evidenceCount: count,
        }));

      const latestPubStatus = publicationOutcomes[0]?.status ?? null;
      const unifiedRecords: PersonalContributionRecord[] = [];

      // 1. Work contributions
      for (const row of myProposals) {
        const myPart = myParticipantByProposal.get(row.id);
        const proposalParticipants = allParticipantRows.filter(p => p.proposalId === row.id);
        const reviews = allReviewRows.filter(r => r.proposalId === row.id && r.version === row.version);
        const myRoles = (myPart?.roles.length ? myPart.roles : historicalRoles.get(row.id) ?? row.roles) as CreditRole[];
        const myHasResponded = reviews.some(
          r => r.userId === actorRow.id && ["ACKNOWLEDGE", "ACCEPT"].includes(r.decision),
        );
        const proposedByOther = row.proposedById !== actorRow.id;
        const needsMyAction =
          !projectDeleted &&
          !accountRestricted &&
          project.status !== "ARCHIVED" &&
          proposedByOther &&
          Boolean(myPart) &&
          !myHasResponded &&
          ["SUBMITTED", "ACCEPTED", "SELF_RECORDED"].includes(row.status);

        const refs = safeEvidenceRefs(row.evidenceRefs);
        const workspaceEvidence: PersonalContributionEvidenceItem[] = refs.map(ref => {
          let label = evidenceKindLabelVi(ref.kind);
          let versionLabel: string | undefined;
          let recordedAt: string | null = null;
          let availableInProject = true;
          let href: string | undefined;

          if (ref.kind === "TASK") {
            const found = refTaskMap.get(ref.id);
            availableInProject = Boolean(found);
            if (found && !privacyRedacted) label = found.title;
            if (found) recordedAt = found.updatedAt.toISOString();
            if (isActiveMember && found) href = `/projects/${encodeURIComponent(project.id)}?tab=tasks`;
          } else if (ref.kind === "MANUSCRIPT") {
            const title = draftMap.get(ref.id);
            availableInProject = Boolean(title);
            if (title && !privacyRedacted) label = title;
            if (isActiveMember && title) href = `/projects/${encodeURIComponent(project.id)}?tab=manuscripts`;
          } else if (ref.kind === "MANUSCRIPT_SNAPSHOT") {
            const snap = refSnapshotMap.get(ref.id);
            availableInProject = Boolean(snap);
            if (snap) {
              if (!privacyRedacted) label = snap.label;
              versionLabel = `v${snap.sourceVersion}`;
              recordedAt = snap.createdAt.toISOString();
            }
            if (isActiveMember && snap) href = `/projects/${encodeURIComponent(project.id)}?tab=manuscripts`;
          } else if (ref.kind === "SUBMISSION") {
            const sub = submissionMap.get(ref.id);
            availableInProject = Boolean(sub);
            if (sub && !privacyRedacted) label = sub.title;
            if (isActiveMember && sub) href = `/submissions/${encodeURIComponent(sub.id)}`;
          } else if (ref.kind === "GAP") {
            const gap = refGapMap.get(ref.id);
            availableInProject = Boolean(gap);
            if (gap && !privacyRedacted) label = gap.title;
            if (gap) recordedAt = gap.updatedAt.toISOString();
            if (isActiveMember && gap) href = `/projects/${encodeURIComponent(project.id)}?tab=gaps`;
          } else if (ref.kind === "RESEARCH_DECISION") {
            const dec = refDecisionMap.get(ref.id);
            availableInProject = Boolean(dec);
            if (dec && !privacyRedacted) label = dec.decision.slice(0, 120);
            if (dec) recordedAt = dec.createdAt.toISOString();
          } else if (ref.kind === "EVIDENCE") {
            const ev = refEvidenceMap.get(ref.id);
            availableInProject = Boolean(ev);
            if (ev && !privacyRedacted) label = ev.claim.slice(0, 120);
            if (ev) recordedAt = ev.createdAt.toISOString();
          } else if (ref.kind === "MENTOR_FEEDBACK") {
            const fb = refMentorFeedbackMap.get(ref.id);
            availableInProject = Boolean(fb);
            if (fb) {
              if (!privacyRedacted) {
                const snippet = fb.body.trim().slice(0, 80);
                label = snippet ? `${advisorFeedbackTitle(fb.kind)} · ${snippet}` : advisorFeedbackTitle(fb.kind);
              }
              versionLabel = `v${fb.version}`;
              recordedAt = fb.createdAt.toISOString();
              if (isActiveMember) {
                href = `/projects/${encodeURIComponent(project.id)}?tab=support&view=mentors`;
              } else if (isActiveMentor && (fb.authorId === actorRow.id || activeMentorAccessIds.has(fb.accessId))) {
                href = `/mentor-workspace?view=project&projectId=${encodeURIComponent(project.id)}&tab=chat&channel=mentors&feedbackId=${encodeURIComponent(fb.id)}`;
              }
            }
          }

          const accessible =
            ref.kind === "MENTOR_FEEDBACK"
              ? availableInProject &&
                (isActiveMember ||
                  Boolean(
                    isActiveMentor &&
                      refMentorFeedbackMap.get(ref.id) &&
                      (refMentorFeedbackMap.get(ref.id)!.authorId === actorRow.id ||
                        activeMentorAccessIds.has(refMentorFeedbackMap.get(ref.id)!.accessId)),
                  ))
              : isActiveMember && availableInProject;
          return {
            kind: ref.kind,
            id: ref.id,
            label,
            accessible,
            ...(versionLabel ? { versionLabel } : {}),
            ...(recordedAt ? { recordedAt } : {}),
            relationship: "LINKED_WORKSPACE_ARTIFACT",
            destinationKind: accessible && href ? "EXACT_RECORD" : "METADATA_ONLY",
            unavailableReason: !availableInProject
              ? "Tài liệu gốc không còn tồn tại trong dự án."
              : !isActiveMember
                ? "Ngoài phạm vi truy cập không gian dự án hiện tại."
                : null,
            ...(accessible && href ? { href } : {}),
          };
        });

        const externalLinks: PersonalContributionEvidenceItem[] = !privacyRedacted
          ? safeExternalEvidence(row.externalEvidence).map((ext, idx) => ({
              kind: ext.kind,
              id: `ext:${row.id}:${idx}`,
              label: ext.label,
              accessible: true,
              ...(ext.version ? { versionLabel: ext.version } : {}),
              relationship: "EXTERNAL_LINK",
              destinationKind: "EXTERNAL_URL",
              href: ext.url,
            }))
          : [];

        const evidenceSources: PersonalContributionEvidenceItem[] = [...workspaceEvidence, ...externalLinks];
        const accessibleEvidenceCount = evidenceSources.filter(e => e.accessible).length;

        const independentReview = reviews.find(
          r =>
            r.decision === "ACCEPT" &&
            r.userId !== row.proposedById &&
            !proposalParticipants.some(p => p.userId === r.userId),
        );
        const participantAck = reviews.find(r => r.decision === "ACKNOWLEDGE");
        const confirmationScope: PersonalContributionConfirmationScope = independentReview
          ? "INDEPENDENT_PEER"
          : participantAck
            ? "PARTICIPANT_ACKNOWLEDGEMENT"
            : "NONE";

        const acknowledgements: PersonalContributionAcknowledgement[] = reviews.map(r => {
          const isParticipant = proposalParticipants.some(p => p.userId === r.userId);
          const scope: PersonalContributionAcknowledgement["scope"] =
            r.decision === "ACCEPT" && r.userId !== row.proposedById && !isParticipant
              ? "INDEPENDENT_PEER"
              : r.decision === "ACKNOWLEDGE"
                ? isParticipant
                  ? "SELF"
                  : "AFFECTED_CONTRIBUTOR"
                : "UNDETERMINED";
          return {
            userId: r.userId,
            name: peopleMap.get(r.userId)?.name ?? "Thành viên",
            decision: r.decision,
            scope,
            version: r.version,
            note: privacyRedacted && r.userId !== actorRow.id ? undefined : r.note || undefined,
            createdAt: r.createdAt.toISOString(),
          };
        });

        const historyRows = historyByProposal.get(row.id) ?? [];
        const trimmedOutcome = row.outcome?.trim() || null;
        const trimmedEvidenceNote = !privacyRedacted && row.evidence?.trim() ? row.evidence.trim() : null;

        unifiedRecords.push({
          id: `work:${row.id}`,
          sourceRecordId: row.id,
          sourceRecord: declarationSource(historyRows),
          projectId: project.id,
          projectTitle: project.title,
          projectStatus: projectDeleted ? "DELETED" : project.status,
          projectDeleted,
          membershipStatus,
          recordKind: "WORK_CONTRIBUTION",
          title: row.title || row.description.slice(0, 120),
          summary: privacyRedacted ? row.description.slice(0, 180) : row.description,
          outcome: privacyRedacted && trimmedOutcome ? trimmedOutcome.slice(0, 180) : trimmedOutcome,
          milestoneTitle: row.milestoneId ? (milestoneMap.get(row.milestoneId) ?? null) : null,
          contributorName: actorDisplayName,
          recordedByName: peopleMap.get(row.proposedById)?.name ?? null,
          category: resolveCategory(row.category, myRoles),
          workDate: row.workDate.toISOString(),
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          roles: myRoles,
          sourceKind:
            row.source === "LEGACY"
              ? "IMPORTED"
              : row.proposedById === actorRow.id
                ? "SELF_DECLARED"
                : "TEAM_DECLARED",
          reconciliationState: mapWorkReconciliationState(
            row.status,
            needsMyAction,
            row.proposedById === actorRow.id && reviews.length === 0,
          ),
          rawStatus: row.status,
          confirmationScope,
          confirmedVersion: confirmationScope !== "NONE" ? row.version : null,
          version: row.version,
          evidenceCount: evidenceSources.length + (trimmedEvidenceNote ? 1 : 0),
          accessibleEvidenceCount: accessibleEvidenceCount + (trimmedEvidenceNote ? 1 : 0),
          evidenceSources,
          evidenceAccessRestricted: evidenceSources.some(e => !e.accessible),
          acknowledgements,
          historyEvents: historyRows.slice(0, 15).map(h => ({
            id: h.id,
            action: h.action,
            version: h.version,
            actorName: peopleMap.get(h.actorId)?.name ?? "Thành viên",
            note: privacyRedacted && h.actorId !== actorRow.id ? null : h.note,
            createdAt: h.createdAt.toISOString(),
          })),
          workContext: {
            evidenceNote: trimmedEvidenceNote,
            participants: proposalParticipants.map(p => ({
              userId: p.userId,
              name: peopleMap.get(p.userId)?.name ?? "Thành viên",
              roles: p.roles as CreditRole[],
            })),
          },
          manuscriptContext: latestPubStatus
            ? { title: project.title, publicationStatus: latestPubStatus }
            : undefined,
          waitingOnOthers:
            !needsMyAction &&
            !projectDeleted &&
            ["SUBMITTED", "PENDING_CONFIRMATION"].includes(row.status),
          needsMyAction,
          actionKind: needsMyAction ? "ACKNOWLEDGE_CONTRIBUTION" : undefined,
          canViewWorkspace,
          canRequestEdit: !accountRestricted && !projectDeleted && project.status !== "ARCHIVED",
          canOpenReviewRequest: canFileReviewRequest,
          privacyRedacted,
        });
      }

      const agreementById = new Map(mentorAgreementRows.map(a => [a.id, a]));
      const feedbackById = new Map(mentorFeedbackRows.map(f => [f.id, f]));
      // 2. Advisor contributions (Agreements & Feedback)
      for (const adv of advisorContributions) {
        const isAgreement = adv.recordType === "AGREEMENT";
        if (!isAgreement && coveredArtifactKeys.has(`MENTOR_FEEDBACK:${adv.id}`)) continue;
        const rawAgreement = isAgreement ? agreementById.get(adv.id) : undefined;
        const rawFeedback = !isAgreement ? feedbackById.get(adv.id) : undefined;
        const sharedResource = rawFeedback?.shareId ? mentorShareMap.get(rawFeedback.shareId) : undefined;
        const canOpenAdvisorSource = isActiveMember || Boolean(
          (rawFeedback ? activeMentorAccessIds.has(rawFeedback.accessId) : rawAgreement && activeMentorAccessIds.has(rawAgreement.accessId)) &&
          !sharedResource?.revokedAt,
        );

        const agreementNeedsMyAction = Boolean(
          isAgreement &&
            rawAgreement &&
            rawAgreement.status === "PROPOSED" &&
            canOpenAdvisorSource &&
            rawAgreement.proposedById !== actorRow.id &&
            !projectDeleted &&
            !accountRestricted &&
            project.status !== "ARCHIVED",
        );
        const waitingOnOthers = Boolean(
          isAgreement &&
            !agreementNeedsMyAction &&
            !projectDeleted &&
            canOpenAdvisorSource &&
            adv.status === "PROPOSED",
        );

        // Distinguish accepted scholarly agreement/feedback from resolved activity (RESOLVED != independent scholarly credit)
        const confirmationScope: PersonalContributionConfirmationScope = isAgreement
          ? adv.status === "ACCEPTED"
            ? "AGREEMENT_CONSENT"
            : "NONE"
          : adv.status === "ACCEPTED"
            ? "PARTICIPANT_ACKNOWLEDGEMENT"
            : adv.status === "RESOLVED"
              ? "ACTIVITY_RESOLUTION"
              : "NONE";

        const state: PersonalReconciliationState =
          adv.status === "ACCEPTED"
            ? "ACKNOWLEDGED"
            : adv.status === "REJECTED"
              ? "DISPUTED"
              : agreementNeedsMyAction
                ? "PENDING_RESPONSE"
                : projectDeleted
                  ? "HISTORICAL"
                  : "RECORDED";

        const acknowledgements: PersonalContributionAcknowledgement[] = [];
        if (rawAgreement?.respondedById && rawAgreement.respondedAt) {
          acknowledgements.push({
            userId: rawAgreement.respondedById,
            name: peopleMap.get(rawAgreement.respondedById)?.name ?? "Thành viên dự án",
            decision: rawAgreement.status,
            scope: "AGREEMENT_PARTY",
            version: 1,
            note: rawAgreement.note || undefined,
            createdAt: rawAgreement.respondedAt.toISOString(),
          });
        }
        if (rawFeedback?.handledById && rawFeedback.handledAt) {
          acknowledgements.push({
            userId: rawFeedback.handledById,
            name: peopleMap.get(rawFeedback.handledById)?.name ?? "Thành viên dự án",
            decision: rawFeedback.status,
            scope: "FEEDBACK_HANDLER",
            version: rawFeedback.version,
            note: !privacyRedacted && rawFeedback.response?.trim() ? rawFeedback.response.trim() : undefined,
            createdAt: rawFeedback.handledAt.toISOString(),
          });
        }

        const evidenceSources: PersonalContributionEvidenceItem[] = [];
        if (isAgreement && rawAgreement) {
          evidenceSources.push({
            kind: "MENTOR_AGREEMENT",
            id: rawAgreement.id,
            label: "Bản ghi thỏa thuận hướng dẫn",
            accessible: canOpenAdvisorSource,
            recordedAt: rawAgreement.createdAt.toISOString(),
            excerpt: rawAgreement.acknowledgement.slice(0, 220),
            relationship: "PRIMARY_SOURCE",
            destinationKind: canOpenAdvisorSource ? "SHARED_RESOURCE" : "METADATA_ONLY",
            ...(canOpenAdvisorSource
              ? { href: `/mentor-workspace?view=project&projectId=${encodeURIComponent(project.id)}&tab=contributions` }
              : {}),
          });
        } else if (rawFeedback) {
          evidenceSources.push({
            kind: "MENTOR_FEEDBACK",
            id: rawFeedback.id,
            label: canOpenAdvisorSource && sharedResource?.title
              ? `${advisorFeedbackTitle(rawFeedback.kind)} · ${sharedResource.title}`
              : `${advisorFeedbackTitle(rawFeedback.kind)} (kênh cố vấn)`,
            accessible: canOpenAdvisorSource,
            versionLabel: `v${rawFeedback.version}`,
            recordedAt: rawFeedback.createdAt.toISOString(),
            excerpt: rawFeedback.body.slice(0, 220),
            relationship: "RELATED_CONVERSATION",
            destinationKind: canOpenAdvisorSource ? "RELATED_CONVERSATION" : "METADATA_ONLY",
            ...(canOpenAdvisorSource
              ? {
                  href: `/mentor-workspace?view=project&projectId=${encodeURIComponent(project.id)}&tab=chat&channel=mentors&feedbackId=${encodeURIComponent(rawFeedback.id)}`,
                }
              : {}),
          });
          if (rawFeedback.resultingRevisionRef?.trim()) {
            evidenceSources.push({
              kind: "RESULTING_REVISION",
              id: rawFeedback.resultingRevisionRef.trim(),
              label: `Phiên bản cập nhật sau góp ý: ${rawFeedback.resultingRevisionRef.trim()}`,
              accessible: canOpenAdvisorSource,
              versionLabel: rawFeedback.resultingRevisionRef.trim(),
              relationship: "RESULTING_ARTIFACT",
              destinationKind: canOpenAdvisorSource ? "SHARED_RESOURCE" : "METADATA_ONLY",
              ...(canOpenAdvisorSource
                ? { href: `/mentor-workspace?view=project&projectId=${encodeURIComponent(project.id)}&tab=overview` }
                : {}),
            });
          }
        }

        const accessibleEvidenceCount = evidenceSources.filter(e => e.accessible).length;

        unifiedRecords.push({
          id: `advisor:${adv.recordType.toLowerCase()}:${adv.id}`,
          sourceRecordId: adv.id,
          ...(!isAgreement ? { sourceRecord: { kind: "MENTOR_FEEDBACK" as const, id: adv.id } } : {}),
          projectId: project.id,
          projectTitle: project.title,
          projectStatus: projectDeleted ? "DELETED" : project.status,
          projectDeleted,
          membershipStatus,
          recordKind: isAgreement ? "ADVISOR_AGREEMENT" : "ADVISOR_FEEDBACK",
          title: isAgreement
            ? "Thỏa thuận ghi nhận vai trò hướng dẫn"
            : advisorFeedbackTitle(adv.kind),
          summary: adv.acknowledgementOrSummary,
          outcome: !privacyRedacted ? rawFeedback?.response?.trim() || null : null,
          contributorName: actorDisplayName,
          recordedByName: rawAgreement
            ? (peopleMap.get(rawAgreement.proposedById)?.name ?? null)
            : actorDisplayName,
          category: "WRITING_REVISION",
          workDate: adv.createdAt,
          createdAt: adv.createdAt,
          updatedAt:
            rawAgreement?.respondedAt?.toISOString() ??
            rawFeedback?.handledAt?.toISOString() ??
            adv.createdAt,
          roles: adv.creditRoles,
          suggestedRoles: undefined,
          sourceKind: "MENTOR_RECORDED",
          reconciliationState: state,
          rawStatus: adv.status,
          confirmationScope,
          confirmedVersion: confirmationScope !== "NONE" ? (rawFeedback?.version ?? 1) : null,
          version: rawFeedback?.version ?? 1,
          evidenceCount: evidenceSources.length,
          accessibleEvidenceCount,
          evidenceSources,
          evidenceAccessRestricted: !canOpenAdvisorSource && evidenceSources.length > 0,
          acknowledgements,
          ...(rawFeedback
            ? {
                advisorFeedbackContext: {
                  kind: rawFeedback.kind,
                  status: rawFeedback.status,
                  shareId: rawFeedback.shareId ?? null,
                  shareTitle: canOpenAdvisorSource ? sharedResource?.title ?? null : null,
                  resultingRevisionRef: rawFeedback.resultingRevisionRef ?? null,
                  response: !privacyRedacted && rawFeedback.response?.trim() ? rawFeedback.response.trim() : null,
                  handledAt: rawFeedback.handledAt?.toISOString() ?? null,
                  handledByName: !privacyRedacted && rawFeedback.handledById
                    ? (peopleMap.get(rawFeedback.handledById)?.name ?? null)
                    : null,
                },
              }
            : {}),
          ...(rawAgreement
            ? {
                advisorAgreementContext: {
                  status: rawAgreement.status,
                  acknowledgement: rawAgreement.acknowledgement,
                  note: rawAgreement.note?.trim() || null,
                  proposedByName: peopleMap.get(rawAgreement.proposedById)?.name ?? null,
                  respondedByName: rawAgreement.respondedById
                    ? (peopleMap.get(rawAgreement.respondedById)?.name ?? null)
                    : null,
                  respondedAt: rawAgreement.respondedAt?.toISOString() ?? null,
                },
              }
            : {}),
          waitingOnOthers,
          needsMyAction: agreementNeedsMyAction,
          canViewWorkspace,
          canRequestEdit: false,
          canOpenReviewRequest: canFileReviewRequest,
          privacyRedacted,
        });
      }

      // 3. Academic Reviews (submitted peer/mentor manuscript reviews)
      const humanReviewById = new Map(myHumanReviews.map(r => [r.id, r]));
      for (const rev of academicReviews) {
        if (coveredArtifactKeys.has(`HUMAN_REVIEW:${rev.id}`)) continue;
        const rawReview = humanReviewById.get(rev.id);
        const assignment = rawReview ? reviewAssignmentMap.get(rawReview.assignmentId) : undefined;
        const revision = rawReview ? reviewRevisionMap.get(rawReview.revisionId) : undefined;
        const revisionNumber = revision?.revisionNumber ?? null;
        const isMentorshipCoupledReview = Boolean(assignment?.mentorAccessId || assignment?.anonymousCode?.startsWith("mentor-"));
        const canOpenReview = !projectDeleted && !accountRestricted && (!isMentorshipCoupledReview || Boolean(assignment?.mentorAccessId && activeMentorAccessIds.has(assignment.mentorAccessId)));
        const exactReviewHref = canOpenReview
          ? assignment?.reviewRequestId
            ? `/mentor-workspace?view=review-request&requestId=${encodeURIComponent(assignment.reviewRequestId)}&round=${rev.roundNumber}`
            : `/mentor-workspace?view=review&assignmentId=${encodeURIComponent(rev.assignmentId)}`
          : undefined;
        const overallComment = rawReview?.overallComment?.trim() || null;
        const commentExcerpt = overallComment?.slice(0, 600) ?? null;
        const keyStrengths = rawReview?.keyStrengths?.trim() || null;
        const keyConcerns = rawReview?.keyConcerns?.trim() || null;
        const assessmentText = assessmentSummaryVi(rev.overallAssessment);
        const reviewEvidence: PersonalContributionEvidenceItem[] = [
          {
            kind: "HUMAN_REVIEW",
            id: rev.id,
            label: `Bản ghi phản biện học thuật · Vòng ${rev.roundNumber}`,
            versionLabel: revisionNumber ? `Bản thảo v${revisionNumber}` : undefined,
            roundLabel: `Vòng ${rev.roundNumber}`,
            recordedAt: rev.submittedAt ?? rawReview?.createdAt.toISOString() ?? null,
            excerpt: commentExcerpt ? commentExcerpt.slice(0, 180) : null,
            accessible: canOpenReview,
            relationship: "PRIMARY_SOURCE",
            destinationKind: canOpenReview ? "EXACT_REVIEW" : "METADATA_ONLY",
            ...(exactReviewHref ? { href: exactReviewHref } : {}),
          },
          ...(revisionNumber && rawReview
            ? [
                {
                  kind: "SUBMISSION_REVISION",
                  id: rawReview.revisionId,
                  label: privacyRedacted ? `Phiên bản bản thảo v${revisionNumber}` : `${rev.submissionTitle} (v${revisionNumber})`,
                  versionLabel: `v${revisionNumber}`,
                  accessible: canOpenReview,
                  relationship: "REVIEWED_REVISION" as const,
                  destinationKind: canOpenReview ? ("EXACT_REVIEW" as const) : ("METADATA_ONLY" as const),
                  ...(exactReviewHref ? { href: exactReviewHref } : {}),
                },
              ]
            : []),
        ];
        unifiedRecords.push({
          id: `review:${rev.id}`,
          sourceRecordId: rev.id,
          sourceRecord: { kind: "HUMAN_REVIEW", id: rev.id },
          projectId: project.id,
          projectTitle: project.title,
          projectStatus: projectDeleted ? "DELETED" : project.status,
          projectDeleted,
          membershipStatus,
          recordKind: "ACADEMIC_REVIEW",
          title: `Phản biện bản thảo · Vòng ${rev.roundNumber}`,
          summary: commentExcerpt ?? assessmentText ?? (privacyRedacted ? "Đã nộp bản phản biện học thuật." : `Phản biện bản thảo ${rev.submissionTitle}`),
          outcome: assessmentText,
          contributorName: actorDisplayName,
          recordedByName: actorDisplayName,
          category: "WRITING_REVISION",
          workDate: rev.submittedAt ?? new Date().toISOString(),
          createdAt: rawReview?.createdAt.toISOString() ?? rev.submittedAt ?? new Date().toISOString(),
          updatedAt: rawReview?.updatedAt.toISOString() ?? rev.submittedAt ?? new Date().toISOString(),
          roles: [],
          suggestedRoles: ["WRITING_REVIEW_EDITING"],
          sourceKind: "SYSTEM_RECORDED",
          reconciliationState: projectDeleted ? "HISTORICAL" : "RECORDED",
          rawStatus: rev.status,
          confirmationScope: "NONE",
          confirmedVersion: null,
          // Keep record version separate from review round number (stored in reviewContext.roundNumber)
          version: 1,
          evidenceCount: reviewEvidence.length,
          accessibleEvidenceCount: reviewEvidence.filter(e => e.accessible).length,
          evidenceSources: reviewEvidence,
          evidenceAccessRestricted: !canOpenReview,
          acknowledgements: [],
          manuscriptContext: {
            title: privacyRedacted ? "Bản thảo nghiên cứu" : rev.submissionTitle,
            publicationStatus: !privacyRedacted ? submissionMap.get(rev.submissionId)?.status : undefined,
          },
          reviewContext: {
            assignmentId: rev.assignmentId,
            reviewRequestId: assignment?.reviewRequestId ?? null,
            submissionId: rev.submissionId,
            revisionId: rawReview?.revisionId ?? null,
            revisionNumber,
            roundNumber: rev.roundNumber,
            overallAssessment: rev.overallAssessment ?? null,
            recommendation: rawReview?.recommendation ?? null,
            reviewStatus: rev.status,
            commentExcerpt,
            overallComment,
            weightedScore: rawReview?.weightedScore ?? null,
            keyStrengths,
            keyConcerns,
            submittedAt: rev.submittedAt ?? new Date().toISOString(),
          },
          waitingOnOthers: false,
          needsMyAction: false,
          canViewWorkspace,
          canRequestEdit: false,
          canOpenReviewRequest: canFileReviewRequest,
          privacyRedacted,
        });
      }

      // 4. Manuscript Attribution records
      for (const attr of manuscriptAttributions) {
        const myDecisionRow = decisionByCheck.get(attr.checkId);
        const recState: PersonalReconciliationState =
          attr.myDecision === "DISPUTE" || attr.attributionStatus === "DISPUTED"
            ? "DISPUTED"
            : attr.myDecision === "CLARIFY"
              ? "CLARIFICATION_REQUESTED"
              : attr.myDecision === "CONFIRM" || attr.attributionStatus === "VERIFIED"
                ? "ACKNOWLEDGED"
                : attr.needsMyConfirmation
                  ? "PENDING_RESPONSE"
                  : "RECORDED";
        const attrAcknowledgements: PersonalContributionAcknowledgement[] = myDecisionRow
          ? [
              {
                userId: actorRow.id,
                name: actorDisplayName,
                decision: myDecisionRow.decision,
                scope: "ATTRIBUTION_CONFIRMATION",
                version: attr.version,
                note: myDecisionRow.note || undefined,
                createdAt: myDecisionRow.createdAt.toISOString(),
              },
            ]
          : [];
        unifiedRecords.push({
          id: `attribution:${attr.checkId}`,
          sourceRecordId: attr.checkId,
          projectId: project.id,
          projectTitle: project.title,
          projectStatus: projectDeleted ? "DELETED" : project.status,
          projectDeleted,
          membershipStatus,
          recordKind: "MANUSCRIPT_ATTRIBUTION",
          title: `Rà soát ghi nhận bản thảo: ${privacyRedacted ? "Bản thảo dự án" : attr.manuscriptTitle}`,
          summary:
            attr.omissionJustification ??
            `Xác nhận phân loại ghi nhận cho phiên bản ${attr.snapshotLabel} (v${attr.version})`,
          outcome: null,
          contributorName: actorDisplayName,
          category: "WRITING_REVISION",
          workDate: attr.updatedAt,
          createdAt: attr.updatedAt,
          updatedAt: myDecisionRow?.createdAt.toISOString() ?? attr.updatedAt,
          roles: attr.myRoles,
          sourceKind: "TEAM_DECLARED",
          reconciliationState: recState,
          rawStatus: attr.attributionStatus,
          confirmationScope:
            attr.myDecision === "CONFIRM" || attr.attributionStatus === "VERIFIED"
              ? "ATTRIBUTION_CONFIRMATION"
              : "NONE",
          confirmedVersion:
            attr.myDecision === "CONFIRM" || attr.attributionStatus === "VERIFIED"
              ? attr.version
              : null,
          version: attr.version,
          evidenceCount: 1,
          accessibleEvidenceCount: !projectDeleted && !accountRestricted ? 1 : 0,
          evidenceSources: [
            {
              kind: "MANUSCRIPT_SNAPSHOT",
              id: attr.snapshotId,
              label: attr.snapshotLabel,
              versionLabel: `v${attr.version}`,
              recordedAt: attr.updatedAt,
              accessible: !projectDeleted && !accountRestricted,
              relationship: "PRIMARY_SOURCE",
              destinationKind: canViewWorkspace ? "SHARED_RESOURCE" : !projectDeleted && !accountRestricted ? "EXACT_REVIEW" : "METADATA_ONLY",
              ...(!projectDeleted && !accountRestricted
                ? {
                    href: canViewWorkspace
                      ? `/projects/${encodeURIComponent(project.id)}?tab=manuscripts`
                      : `/projects/${encodeURIComponent(project.id)}/manuscripts/${encodeURIComponent(attr.manuscriptId)}/attribution/${encodeURIComponent(attr.snapshotId)}`,
                  }
                : {}),
            },
          ],
          evidenceAccessRestricted: !canViewWorkspace,
          acknowledgements: attrAcknowledgements,
          manuscriptContext: {
            manuscriptId: attr.manuscriptId,
            snapshotId: attr.snapshotId,
            snapshotLabel: attr.snapshotLabel,
            title: privacyRedacted ? "Bản thảo dự án" : attr.manuscriptTitle,
            classification: attr.myClassification,
            attributionStatus: attr.attributionStatus,
            publicationStatus: latestPubStatus ?? undefined,
          },
          needsMyAction: attr.needsMyConfirmation,
          actionKind: attr.needsMyConfirmation ? "CONFIRM_ATTRIBUTION" : undefined,
          canViewWorkspace,
          canRequestEdit: false,
          canOpenReviewRequest: canFileReviewRequest,
          privacyRedacted,
        });
      }

      // 5. Deduplicated System Activities
      for (const act of systemActivities) {
        unifiedRecords.push({
          id: `activity:${act.id}`,
          sourceRecordId: act.sourceId,
          sourceRecord: { kind: "PROJECT_ACTIVITY", id: act.id },
          projectId: project.id,
          projectTitle: project.title,
          projectStatus: projectDeleted ? "DELETED" : project.status,
          projectDeleted,
          membershipStatus,
          recordKind: "SYSTEM_ACTIVITY",
          title: act.title,
          summary: `Ghi nhận tự động từ ${evidenceKindLabelVi(act.sourceKind).toLowerCase()} (${act.evidenceCount} dấu vết liên quan)`,
          outcome: null,
          contributorName: actorDisplayName,
          recordedByName: actorDisplayName,
          category: act.category,
          workDate: act.occurredAt,
          createdAt: act.occurredAt,
          updatedAt: act.occurredAt,
          roles: [],
          suggestedRoles: suggestedCreditRoles(act.type),
          sourceKind: "SYSTEM_RECORDED",
          reconciliationState: projectDeleted ? "HISTORICAL" : "RECORDED",
          rawStatus: "RECORDED",
          confirmationScope: "NONE",
          confirmedVersion: null,
          version: 1,
          evidenceCount: act.evidenceCount,
          accessibleEvidenceCount: canViewWorkspace ? act.evidenceCount : 0,
          evidenceSources: [
            {
              kind: act.sourceKind,
              id: act.sourceId,
              label: act.title,
              recordedAt: act.occurredAt,
              accessible: canViewWorkspace,
              relationship: "PRIMARY_SOURCE",
              destinationKind: canViewWorkspace ? "SHARED_RESOURCE" : "METADATA_ONLY",
            },
          ],
          evidenceAccessRestricted: !canViewWorkspace,
          acknowledgements: [],
          needsMyAction: false,
          canViewWorkspace,
          canRequestEdit: false,
          canOpenReviewRequest: canFileReviewRequest,
          privacyRedacted,
        });
      }

      unifiedRecords.sort((a, b) => new Date(b.workDate).getTime() - new Date(a.workDate).getTime());

      const generatedAt = new Date().toISOString();
      const unsignedPayload = {
        schemaVersion: "LUMIGAP_CONTRIBUTION_EVIDENCE_V1" as const,
        projectId: project.id,
        projectTitle: project.title,
        projectStatus: projectDeleted ? "DELETED" : project.status,
        projectDeleted,
        accountRestricted,
        canViewWorkspace,
        canDeclareInProject,
        canFileReviewRequest,
        userId: actorRow.id,
        userName: actorRow.fullName || "Researcher",
        membershipStatus,
        membershipIntervals: periods.map(p => ({
          joinedAt: p.joinedAt.toISOString(),
          leftAt: p.leftAt?.toISOString() ?? null,
        })),
        workContributions,
        allocations,
        advisorContributions,
        academicReviews,
        mentorships,
        manuscriptAttributions,
        integrityCases,
        publicationOutcomes,
        systemActivities,
        unifiedRecords,
        attributionLimitations: ATTRIBUTION_LIMITATIONS,
        privacyRedacted,
        generatedAt,
      };
      const integrityDigestSha256 = createHash("sha256")
        .update(JSON.stringify(unsignedPayload))
        .digest("hex");

      return {
        ...unsignedPayload,
        integrityDigestSha256,
      };
    });
  },

  async exportMyContributionHistory(
    projectInput: string,
    actorInput: string,
  ): Promise<PersonalContributionHistoryExport> {
    const exported = await this.getMyContributionHistory(projectInput, actorInput);
    await researchLedgerService.record({
      projectId: exported.projectId,
      actorId: exported.userId,
      eventType: "CONTRIBUTION_EVIDENCE_EXPORTED",
      resourceKind: "CONTRIBUTION_HISTORY",
      resourceId: exported.userId,
      checksumSha256: exported.integrityDigestSha256,
      visibility: "CONTRIBUTOR_SCOPED",
      retentionClass: "RESEARCH_EVIDENCE",
      metadata: {
        membershipStatus: exported.membershipStatus,
        privacyRedacted: exported.privacyRedacted,
        workContributionCount: exported.workContributions.length,
        advisorContributionCount: exported.advisorContributions.length,
        allocationCount: exported.allocations.length,
      },
    });
    return exported;
  },

  async getGlobalPersonalContributions(
    actorInput: string,
    query: GlobalPersonalContributionsQuery = {},
    fullExport = false,
  ): Promise<GlobalPersonalContributionsView> {
    const db = getPrisma();
    const actorRow = await db.user.findUnique({ where: workspaceId(actorInput) });
    if (!actorRow) throw AppError.unauthorized("User not found");

    const accountRestricted = !actorRow.isActive || actorRow.accountStatus !== "ACTIVE";

    // Discover every project where actor has a legitimate direct or historical contribution link
    const [
      owned,
      memberships,
      periods,
      participantLinks,
      legacyProposals,
      mentorRels,
      mentorAccesses,
      reviews,
      cases,
    ] = await Promise.all([
      db.project.findMany({ where: { ownerId: actorRow.id }, select: { id: true } }),
      db.projectMember.findMany({ where: { userId: actorRow.id }, select: { projectId: true } }),
      db.projectMembershipPeriod.findMany({ where: { userId: actorRow.id }, select: { projectId: true } }),
      db.contributionParticipant.findMany({
        where: { userId: actorRow.id },
        select: { proposalId: true },
      }),
      db.projectContributionProposal.findMany({
        where: { OR: [{ contributorId: actorRow.id }, { proposedById: actorRow.id }] },
        select: { projectId: true },
      }),
      db.mentorRelationship.findMany({ where: { mentorUserId: actorRow.id }, select: { projectId: true } }),
      db.mentorAccess.findMany({ where: { mentorUserId: actorRow.id }, select: { projectId: true } }),
      db.humanReview.findMany({
        where: { reviewerId: actorRow.id, status: "SUBMITTED" },
        select: { submissionId: true },
      }),
      db.researchIntegrityCase.findMany({
        where: { OR: [{ reporterId: actorRow.id }, { respondentUserId: actorRow.id }] },
        select: { projectId: true },
      }),
    ]);

    const participantProposalIds = [...new Set(participantLinks.map(r => r.proposalId))];
    const reviewSubmissionIds = [...new Set(reviews.map(r => r.submissionId))];
    const [participantProposals, reviewSubmissions] = await Promise.all([
      participantProposalIds.length
        ? db.projectContributionProposal.findMany({
            where: { id: { in: participantProposalIds } },
            select: { projectId: true },
          })
        : [],
      reviewSubmissionIds.length
        ? db.submission.findMany({
            where: { id: { in: reviewSubmissionIds } },
            select: { projectId: true },
          })
        : [],
    ]);

    const projectIdSet = new Set<string>([
      ...owned.map(r => r.id),
      ...memberships.map(r => r.projectId),
      ...periods.map(r => r.projectId),
      ...participantProposals.map(r => r.projectId),
      ...legacyProposals.map(r => r.projectId),
      ...mentorRels.map(r => r.projectId),
      ...mentorAccesses.map(r => r.projectId),
      ...reviewSubmissions.map(r => r.projectId),
      ...cases.map(r => r.projectId),
    ]);

    const candidateIds = [...projectIdSet];
    const histories: PersonalContributionHistoryExport[] = [];
    for (const pid of candidateIds) {
      try {
        histories.push(await this.getMyContributionHistory(pid, actorRow.id));
      } catch (error) {
        if (!(error instanceof AppError && error.statusCode === 404)) throw error;
      }
    }

    const projects: GlobalPersonalContributionProjectSummary[] = histories.map(h => {
      const records = h.unifiedRecords ?? [];
      return {
        projectId: h.projectId,
        title: h.projectTitle,
        membershipStatus: h.membershipStatus,
        projectStatus: h.projectStatus ?? "ACTIVE",
        projectDeleted: Boolean(h.projectDeleted),
        canViewWorkspace: Boolean(h.canViewWorkspace),
        canDeclareContribution: Boolean(h.canDeclareInProject),
        recordCount: records.length,
        pendingCount: records.filter(r => r.needsMyAction).length,
        publicationStatus: h.publicationOutcomes?.[0]?.status ?? null,
        mentorships: h.mentorships,
      };
    });

    const allItems = histories
      .flatMap(h => h.unifiedRecords ?? [])
      .sort((a, b) => new Date(b.workDate).getTime() - new Date(a.workDate).getTime());

    const allCases = histories
      .flatMap(h => h.integrityCases ?? [])
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    const summary = {
      recordedWorkCount: allItems.length,
      acknowledgedCount: allItems.filter(i => i.reconciliationState === "ACKNOWLEDGED").length,
      independentConfirmedCount: allItems.filter(isConfirmedContributionRecord).length,
      waitingOnOthersCount: allItems.filter(i => Boolean(i.waitingOnOthers)).length,
      needsMyResponseCount:
        allItems.filter(i => i.needsMyAction).length +
        allCases.filter(c => !["RESOLVED", "CLOSED"].includes(c.status) && c.myRole === "RESPONDENT").length,
      projectCount: projects.length,
    };

    const view = query.view ?? "mine";
    const exportScope: PersonalContributionExportScope = query.exportScope ?? "FULL_HISTORY";
    const qLower = query.q?.trim().toLowerCase() ?? "";
    const fromTime = query.from ? new Date(query.from).getTime() : null;
    const toTime = query.to ? new Date(query.to).getTime() : null;

    const filtered = allItems.filter(item => {
      if (exportScope === "CONFIRMED_ONLY" && !isConfirmedContributionRecord(item)) return false;
      if (query.projectId && item.projectId !== query.projectId) return false;
      if (query.recordKind && item.recordKind !== query.recordKind) return false;
      if (view === "pending" && !item.needsMyAction) return false;
      if (
        view === "saved" &&
        !(
          item.reconciliationState === "ACKNOWLEDGED" ||
          item.reconciliationState === "HISTORICAL" ||
          item.projectDeleted ||
          ["LEFT", "REMOVED", "HISTORICAL"].includes(item.membershipStatus) ||
          (item.membershipStatus === "ADVISOR" && !item.canViewWorkspace)
        )
      ) {
        return false;
      }
      if (query.role && !item.roles.includes(query.role as CreditRole) && !item.suggestedRoles?.includes(query.role as CreditRole)) {
        return false;
      }
      if (query.source && item.sourceKind !== query.source) return false;
      if (query.status && item.reconciliationState !== query.status) return false;
      if (fromTime && !Number.isNaN(fromTime) && new Date(item.workDate).getTime() < fromTime) return false;
      if (toTime && !Number.isNaN(toTime) && new Date(item.workDate).getTime() > toTime) return false;
      if (qLower) {
        const hay = `${item.title} ${item.summary} ${item.outcome ?? ""} ${item.projectTitle} ${item.roles.join(" ")}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    // Attach authenticated ORCID identity metadata (read-only, respects visibility/self-ownership; never write-back)
    const orcidLink = await db.academicIdentityLink.findFirst({
      where: {
        userId: actorRow.id,
        provider: "ORCID",
        verificationStatus: "PROVIDER_CONNECTED",
      },
      select: { identifier: true, profileUrl: true, visibility: true },
    });
    const orcidProfileUrl = orcidLink?.profileUrl ?? null;
    const isOrcidSandbox = Boolean(orcidProfileUrl?.startsWith("https://sandbox.orcid.org/"));
    const orcidRef: ContributorOrcidReference | undefined =
      orcidLink?.identifier && orcidLink.visibility !== "PRIVATE"
        ? {
            identifier: orcidLink.identifier,
            profileUrl:
              orcidProfileUrl ??
              `${isOrcidSandbox ? "https://sandbox.orcid.org" : "https://orcid.org"}/${orcidLink.identifier}`,
            authenticated: true,
            environment: isOrcidSandbox ? "SANDBOX" : "PRODUCTION",
          }
        : undefined;

    const pageSize = fullExport ? Math.max(1, filtered.length) : Math.min(50, Math.max(1, Number(query.pageSize) || 20));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(totalPages, Math.max(1, Number(query.page) || 1));
    const items = filtered.slice((page - 1) * pageSize, page * pageSize);

    const generatedAt = new Date().toISOString();
    return {
      userId: actorRow.id,
      userName: actorRow.fullName || "Researcher",
      accountRestricted,
      ...(orcidRef ? { orcid: orcidRef } : {}),
      exportScope,
      summary,
      projects: projects.sort((a, b) => b.recordCount - a.recordCount || a.title.localeCompare(b.title)),
      items,
      cases: allCases,
      attributionLimitations: ATTRIBUTION_LIMITATIONS,
      meta: {
        page,
        pageSize,
        total,
        totalPages,
        hasNext: page < totalPages,
      },
      generatedAt,
    };
  },

  async exportGlobalPersonalContributions(
    actorInput: string,
    query: GlobalPersonalContributionsQuery = {},
  ): Promise<GlobalPersonalContributionsView> {
    const view = await this.getGlobalPersonalContributions(actorInput, { ...query, page: 1 }, true);
    const integrityDigestSha256 = createHash("sha256").update(JSON.stringify(view)).digest("hex");
    return {
      ...view,
      integrityDigestSha256,
    };
  },

  async listAdvisorContributions(
    projectInput: string,
    actorInput: string,
  ): Promise<ProjectAdvisorContributionSummary[]> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput) }),
    ]);
    if (!projectRow || Boolean(projectRow.deletedAt) || !actorRow) throw AppError.notFound("Project not found");

    return db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      await assertActiveProjectAccount(tx, actorRow.id);
      const project = await tx.project.findUniqueOrThrow({ where: { id: projectRow.id } });
      const membership = await tx.projectMember.findUnique({
        where: { projectId_userId: { projectId: project.id, userId: actorRow.id } },
      });
      const isTeamMember = project.ownerId === actorRow.id || membership?.status === "ACTIVE";
      const mentorAccessRows = await tx.mentorAccess.findMany({
        where: {
          projectId: project.id,
          ...(isTeamMember ? {} : { mentorUserId: actorRow.id }),
        },
        orderBy: { createdAt: "desc" },
      });
      if (!isTeamMember && mentorAccessRows.length === 0) {
        throw AppError.notFound("Project not found");
      }

      const mentorIds = [...new Set(mentorAccessRows.map(r => r.mentorUserId))];
      if (!mentorIds.length) return [];

      const accessIds = mentorAccessRows.map(r => r.id);
      const [users, relationships, agreements, rawFeedbackRows, shares, feedbackEvents] = await Promise.all([
        tx.user.findMany({
          where: { id: { in: mentorIds } },
          select: { id: true, fullName: true },
        }),
        tx.mentorRelationship.findMany({
          where: { projectId: project.id, mentorUserId: { in: mentorIds } },
        }),
        tx.mentorAgreement.findMany({
          where: { accessId: { in: accessIds } },
          orderBy: { createdAt: "desc" },
        }),
        tx.mentorFeedback.findMany({
          where: { accessId: { in: accessIds } },
          orderBy: { createdAt: "desc" },
        }),
        tx.mentorResourceShare.findMany({
          where: { accessId: { in: accessIds } },
          select: { id: true, title: true },
        }),
        tx.mentorAccessEvent?.findMany
          ? tx.mentorAccessEvent.findMany({
              where: { accessId: { in: accessIds }, type: "FEEDBACK_CREATED" },
              select: { details: true },
            })
          : Promise.resolve([]),
      ]);
      const advisorGuidanceIds = extractGuidanceFeedbackIds(feedbackEvents);
      const feedbackRows = rawFeedbackRows.filter(f => isSubstantiveAdvisorFeedback(f, advisorGuidanceIds));

      const userMap = new Map(users.map(u => [u.id, u.fullName || "Advisor"]));
      const shareTitleMap = new Map(shares.map(s => [s.id, s.title]));

      return mentorIds.map(mentorId => {
        const mentorAccessIds = new Set(
          mentorAccessRows.filter(a => a.mentorUserId === mentorId).map(a => a.id),
        );
        const rels = relationships.filter(r => r.mentorUserId === mentorId);
        const relationshipStatus: ProjectAdvisorContributionSummary["relationshipStatus"] = rels.some(
          r => r.status === "ACTIVE",
        )
          ? "ACTIVE"
          : rels.length > 0
            ? "ENDED"
            : "INVITED";

        return {
          mentorId,
          mentorName: userMap.get(mentorId) ?? "Advisor",
          relationshipStatus,
          agreements: agreements
            .filter(a => mentorAccessIds.has(a.accessId))
            .map(a => ({
              id: a.id,
              creditRoles: a.creditRoles as CreditRole[],
              acknowledgement: a.acknowledgement,
              status: a.status as "PROPOSED" | "ACCEPTED" | "REJECTED" | "WITHDRAWN",
              createdAt: a.createdAt.toISOString(),
            })),
          feedbackItems: feedbackRows
            .filter(f => mentorAccessIds.has(f.accessId) && f.authorId === mentorId)
            .map(f => ({
              id: f.id,
              kind: f.kind as "MESSAGE" | "COMMENT" | "SUGGESTION" | "REVIEW",
              creditRoles: f.creditRoles as CreditRole[],
              status: f.status as "PENDING" | "ACCEPTED" | "REJECTED" | "RESOLVED",
              shareTitle: f.shareId ? (shareTitleMap.get(f.shareId) ?? null) : null,
              resultingRevisionRef: f.resultingRevisionRef ?? null,
              createdAt: f.createdAt.toISOString(),
            })),
        };
      });
    });
  },
};
