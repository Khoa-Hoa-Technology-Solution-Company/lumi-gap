import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  db: null as unknown,
  tx: null as unknown,
}));

vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => state.db,
}));

vi.mock("../project-transaction.js", () => ({
  assertActiveProjectAccount: vi.fn().mockResolvedValue(undefined),
  lockProjectAccounts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../workspace-access.js", () => ({
  workspaceId: (id: string) => ({ id }),
  workspacePeople: vi.fn(async (_tx: unknown, ids: string[]) =>
    new Map(
      ids.map(id => [
        id,
        {
          id,
          name:
            id === "mentor-1"
              ? "TS. Phạm Bảo Ngọc"
              : id === "owner-1"
                ? "Nguyễn Đình Thanh"
                : id === "peer-1"
                  ? "Lê Minh Khôi"
                  : "Thành viên",
        },
      ]),
    ),
  ),
}));

vi.mock("../../audit/research-ledger.service.js", () => ({
  researchLedgerService: { record: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock("../mentor-access.service.js", () => ({ effectiveMentorAccess: vi.fn().mockResolvedValue(true) }));

import { contributionProtectionService } from "../contribution-protection.service.js";

describe("contributionProtectionService personal contribution projection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const project = {
      id: "proj-1",
      title: "LumiGap",
      status: "ACTIVE",
      ownerId: "owner-1",
      deletedAt: null,
    };
    const actor = {
      id: "mentor-1",
      fullName: "TS. Phạm Bảo Ngọc",
      isActive: true,
      accountStatus: "ACTIVE",
    };

    const tx = {
      project: { findUniqueOrThrow: vi.fn().mockResolvedValue(project) },
      projectMember: { findUnique: vi.fn().mockResolvedValue(null) },
      projectMembershipPeriod: { findMany: vi.fn().mockResolvedValue([]) },
      projectContributionProposal: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "work-1",
            projectId: "proj-1",
            contributorId: "mentor-1",
            proposedById: "mentor-1",
            title: "Thẩm định thiết kế thực nghiệm",
            description: "Rà soát thiết kế thực nghiệm và bổ sung tiêu chí đối chiếu.",
            outcome: "Chốt 4 chỉ số đánh giá cho tập 500 bài báo.",
            milestoneId: "ms-1",
            category: "CONCEPTUALIZATION_METHODOLOGY",
            source: "MANUAL",
            roles: ["METHODOLOGY"],
            evidence: "Biên bản họp tuần 6",
            evidenceRefs: [{ kind: "TASK", id: "task-1" }],
            externalEvidence: [
              { kind: "LINK", url: "https://example.org/protocol", label: "Protocol v2", version: "v2" },
              { kind: "LINK", url: "javascript:alert(1)", label: "Bad URL" },
            ],
            status: "ACCEPTED",
            version: 2,
            workDate: new Date("2026-11-20T00:00:00Z"),
            createdAt: new Date("2026-11-20T09:00:00Z"),
            updatedAt: new Date("2026-11-21T10:00:00Z"),
          },
        ]),
      },
      allocationRevision: { findMany: vi.fn().mockResolvedValue([]) },
      mentorAccess: {
        findMany: vi.fn().mockResolvedValue([{ id: "acc-1", projectId: "proj-1", mentorUserId: "mentor-1", permissions: ["CONTRIBUTIONS_VIEW"] }]),
      },
      mentorRelationship: {
        findMany: vi.fn().mockResolvedValue([
          { id: "rel-1", projectId: "proj-1", mentorUserId: "mentor-1", status: "ACTIVE", startedAt: new Date("2026-10-01T00:00:00Z") },
        ]),
      },
      submission: {
        findMany: vi.fn().mockResolvedValue([
          { id: "sub-1", title: "Bản thảo LumiGap", status: "under_review", currentRevisionNumber: 2, updatedAt: new Date("2026-11-25T10:00:00Z") },
        ]),
      },
      draftWorkspace: { findMany: vi.fn().mockResolvedValue([]) },
      manuscriptAttributionCheck: { findMany: vi.fn().mockResolvedValue([]) },
      researchIntegrityCase: { findMany: vi.fn().mockResolvedValue([]) },
      projectActivity: { findMany: vi.fn().mockResolvedValue([]) },
      humanReview: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "rev-1",
            assignmentId: "asg-1",
            submissionId: "sub-1",
            revisionId: "subrev-1",
            reviewerId: "mentor-1",
            roundNumber: 2,
            status: "SUBMITTED",
            overallAssessment: "MINOR_REVISION",
            recommendation: "MINOR_REVISION",
            overallComment: "Cấu trúc chặt chẽ, cần bổ sung ablation study.",
            keyStrengths: "Phương pháp trình bày rõ ràng.",
            keyConcerns: "Thiếu phân tích độ nhạy.",
            submittedAt: new Date("2026-11-25T14:00:00Z"),
            createdAt: new Date("2026-11-25T13:00:00Z"),
            updatedAt: new Date("2026-11-25T14:00:00Z"),
          },
        ]),
      },
      reviewerAssignment: {
        findMany: vi.fn().mockResolvedValue([{ id: "asg-1", reviewRequestId: "rr-1", status: "completed" }]),
      },
      submissionRevision: {
        findMany: vi.fn().mockResolvedValue([{ id: "subrev-1", revisionNumber: 1 }]),
      },
      projectContributionHistory: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "hist-1",
            proposalId: "work-1",
            action: "CREATED",
            version: 1,
            actorId: "mentor-1",
            note: null,
            snapshot: { participants: [{ userId: "mentor-1", roles: ["METHODOLOGY"] }] },
            createdAt: new Date("2026-11-20T09:00:00Z"),
          },
        ]),
      },
      projectMilestone: {
        findMany: vi.fn().mockResolvedValue([{ id: "ms-1", title: "Mốc 2: Thực nghiệm" }]),
      },
      contributionParticipant: {
        findMany: vi.fn().mockResolvedValue([{ proposalId: "work-1", userId: "mentor-1", roles: ["METHODOLOGY"] }]),
      },
      contributionReview: {
        findMany: vi.fn().mockResolvedValue([
          {
            proposalId: "work-1",
            userId: "peer-1",
            version: 2,
            decision: "ACCEPT",
            note: "Đã đối chiếu kết quả.",
            createdAt: new Date("2026-11-21T10:00:00Z"),
          },
        ]),
      },
      mentorFeedback: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "fb-1",
            projectId: "proj-1",
            accessId: "acc-1",
            shareId: "share-1",
            authorId: "mentor-1",
            kind: "SUGGESTION",
            body: "Bổ sung so sánh baseline theo độ trễ.",
            creditRoles: [],
            status: "RESOLVED",
            version: 3,
            handledById: "owner-1",
            handledAt: new Date("2026-11-26T08:00:00Z"),
            response: "Nhóm đã bổ sung bảng so sánh ở mục 4.2.",
            resultingRevisionRef: "v2.1",
            createdAt: new Date("2026-11-25T09:00:00Z"),
          },
        ]),
      },
      mentorAgreement: { findMany: vi.fn().mockResolvedValue([]) },
      mentorResourceShare: {
        findMany: vi.fn().mockResolvedValue([{ id: "share-1", kind: "MANUSCRIPT", resourceId: "m-1", title: "Bản thảo chính", revokedAt: null }]),
      },
      projectTask: {
        findMany: vi.fn().mockResolvedValue([{ id: "task-1", title: "Hoàn thiện kịch bản đo", updatedAt: new Date("2026-11-19T00:00:00Z") }]),
      },
      researchGap: { findMany: vi.fn().mockResolvedValue([]) },
      projectDecision: { findMany: vi.fn().mockResolvedValue([]) },
      projectEvidenceItem: { findMany: vi.fn().mockResolvedValue([]) },
      manuscriptSnapshot: { findMany: vi.fn().mockResolvedValue([]) },
    };

    state.tx = tx;
    state.db = {
      project: {
        findUnique: vi.fn().mockResolvedValue(project),
        findMany: vi.fn().mockResolvedValue([]),
      },
      user: { findUnique: vi.fn().mockResolvedValue(actor) },
      projectMember: { findMany: vi.fn().mockResolvedValue([]) },
      projectMembershipPeriod: { findMany: vi.fn().mockResolvedValue([]) },
      contributionParticipant: { findMany: vi.fn().mockResolvedValue([{ proposalId: "work-1" }]) },
      projectContributionProposal: { findMany: vi.fn().mockResolvedValue([{ projectId: "proj-1" }]) },
      mentorRelationship: { findMany: vi.fn().mockResolvedValue([{ projectId: "proj-1" }]) },
      mentorAccess: { findMany: vi.fn().mockResolvedValue([{ projectId: "proj-1" }]) },
      humanReview: { findMany: vi.fn().mockResolvedValue([{ submissionId: "sub-1" }]) },
      submission: { findMany: vi.fn().mockResolvedValue([{ projectId: "proj-1" }]) },
      researchIntegrityCase: { findMany: vi.fn().mockResolvedValue([]) },
      academicIdentityLink: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    };
  });

  it("projects outcomes, real feedback versions, resulting revision evidence, handler acknowledgements, and separates review rounds from record versions", async () => {
    const history = await contributionProtectionService.getMyContributionHistory("proj-1", "mentor-1");
    const records = history.unifiedRecords ?? [];

    // 1. Declared WorkContribution projects outcome, milestone, independent confirmation scope, and strips unsafe URLs
    const work = records.find(r => r.recordKind === "WORK_CONTRIBUTION")!;
    expect(work.outcome).toBe("Chốt 4 chỉ số đánh giá cho tập 500 bài báo.");
    expect(work.milestoneTitle).toBe("Mốc 2: Thực nghiệm");
    expect(work.confirmationScope).toBe("INDEPENDENT_PEER");
    expect(work.confirmedVersion).toBe(2);
    expect(work.acknowledgements[0]?.scope).toBe("INDEPENDENT_PEER");
    expect(work.acknowledgements[0]?.name).toBe("Lê Minh Khôi");
    expect(work.evidenceSources.some(e => e.href?.startsWith("javascript:"))).toBe(false);
    expect(work.historyEvents).toHaveLength(1);

    // 2. AdvisorFeedback uses real version (3), returns 2 actual evidence items matching evidenceCount,
    //    includes handler acknowledgement, labels conversation honestly, and does NOT treat RESOLVED as INDEPENDENT_PEER
    const fb = records.find(r => r.recordKind === "ADVISOR_FEEDBACK")!;
    expect(fb.version).toBe(3);
    expect(fb.evidenceCount).toBe(2);
    expect(fb.evidenceSources).toHaveLength(2);
    expect(fb.evidenceSources[0]?.destinationKind).toBe("RELATED_CONVERSATION");
    expect(fb.evidenceSources[1]?.kind).toBe("RESULTING_REVISION");
    expect(fb.confirmationScope).toBe("ACTIVITY_RESOLUTION");
    expect(fb.reconciliationState).toBe("RECORDED");
    expect(fb.acknowledgements).toHaveLength(1);
    expect(fb.acknowledgements[0]?.name).toBe("Nguyễn Đình Thanh");
    expect(fb.advisorFeedbackContext?.shareTitle).toBe("Bản thảo chính");

    // 3. AcademicReview keeps record version (1) separate from roundNumber (2) and projects strengths/concerns
    const review = records.find(r => r.recordKind === "ACADEMIC_REVIEW")!;
    expect(review.version).toBe(1);
    expect(review.reviewContext?.roundNumber).toBe(2);
    expect(review.reviewContext?.revisionNumber).toBe(1);
    expect(review.reviewContext?.keyStrengths).toBe("Phương pháp trình bày rõ ràng.");
    expect(review.reviewContext?.keyConcerns).toBe("Thiếu phân tích độ nhạy.");
    expect(review.evidenceCount).toBe(2);
    expect(review.evidenceSources.every(e => e.destinationKind === "EXACT_REVIEW")).toBe(true);
  });

  it("filters exportScope CONFIRMED_ONLY to exclude unconfirmed activities and resolved-only feedback", async () => {
    const confirmedExport = await contributionProtectionService.exportGlobalPersonalContributions("mentor-1", {
      exportScope: "CONFIRMED_ONLY",
    });

    expect(confirmedExport.exportScope).toBe("CONFIRMED_ONLY");
    expect(confirmedExport.items).toHaveLength(1);
    expect(confirmedExport.items[0]?.id).toBe("work:work-1");
    expect(confirmedExport.summary.independentConfirmedCount).toBe(1);
    expect(confirmedExport.integrityDigestSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("excludes casual chat messages, does not mark pending advisor feedback as waiting on team confirmation, and resolves MENTOR_FEEDBACK evidence for active mentors", async () => {
    const tx = state.tx as Record<string, { findMany: ReturnType<typeof vi.fn> }>;
    tx.mentorFeedback.findMany.mockResolvedValue([
      {
        id: "chat-1",
        projectId: "proj-1",
        accessId: "acc-1",
        shareId: null,
        authorId: "mentor-1",
        kind: "MESSAGE",
        body: "good",
        creditRoles: [],
        status: "PENDING",
        version: 1,
        handledById: null,
        handledAt: null,
        response: null,
        resultingRevisionRef: null,
        createdAt: new Date("2026-12-06T02:33:00Z"),
      },
      {
        id: "guidance-1",
        projectId: "proj-1",
        accessId: "acc-1",
        shareId: null,
        authorId: "mentor-1",
        kind: "MESSAGE",
        body: "Đề xuất bổ sung thử nghiệm đối chứng trên tập kiểm thử.",
        creditRoles: [],
        status: "PENDING",
        version: 1,
        handledById: null,
        handledAt: null,
        response: null,
        resultingRevisionRef: null,
        createdAt: new Date("2026-12-07T08:00:00Z"),
      },
      {
        id: "fb-linked",
        projectId: "proj-1",
        accessId: "acc-1",
        shareId: null,
        authorId: "mentor-1",
        kind: "MESSAGE",
        body: "Góp ý về hướng triển khai phần thực nghiệm.",
        creditRoles: [],
        status: "PENDING",
        version: 2,
        handledById: null,
        handledAt: null,
        response: null,
        resultingRevisionRef: null,
        createdAt: new Date("2026-12-08T08:00:00Z"),
      },
    ]);
    tx.mentorAccessEvent = {
      findMany: vi.fn().mockResolvedValue([
        { details: { feedbackId: "guidance-1", guidance: { type: "SUGGESTION", title: "Bổ sung đối chứng" } } },
        { details: { feedbackId: "fb-linked", guidance: { type: "SUGGESTION", title: "Góp ý thực nghiệm" } } },
        { details: { feedbackId: "chat-1" } },
      ]),
    };
    tx.mentorAgreement.findMany.mockResolvedValue([
      {
        id: "agr-1",
        projectId: "proj-1",
        accessId: "acc-1",
        proposedById: "mentor-1",
        creditRoles: ["SUPERVISION"],
        acknowledgement: "Hướng dẫn thiết kế nghiên cứu.",
        status: "PROPOSED",
        respondedById: null,
        respondedAt: null,
        note: null,
        createdAt: new Date("2026-12-08T09:00:00Z"),
      },
    ]);
    tx.projectContributionProposal.findMany.mockResolvedValue([
      {
        id: "work-fb",
        projectId: "proj-1",
        contributorId: "mentor-1",
        proposedById: "owner-1",
        title: "Góp ý học thuật",
        description: "Đóng góp từ góp ý hướng dẫn.",
        outcome: null,
        milestoneId: null,
        category: "SUPERVISION_MENTORSHIP",
        source: "WORKSPACE",
        roles: ["SUPERVISION"],
        evidence: "",
        evidenceRefs: [{ kind: "MENTOR_FEEDBACK", id: "fb-linked" }],
        externalEvidence: [],
        status: "SUBMITTED",
        version: 1,
        workDate: new Date("2026-12-08T10:00:00Z"),
        createdAt: new Date("2026-12-08T10:00:00Z"),
        updatedAt: new Date("2026-12-08T10:00:00Z"),
      },
    ]);
    tx.contributionParticipant.findMany.mockResolvedValue([
      { proposalId: "work-fb", userId: "mentor-1", roles: ["SUPERVISION"] },
    ]);
    tx.contributionReview.findMany.mockResolvedValue([]);
    tx.projectContributionHistory.findMany.mockResolvedValue([]);

    const history = await contributionProtectionService.getMyContributionHistory("proj-1", "mentor-1");
    const records = history.unifiedRecords ?? [];

    // Casual chat message is excluded from advisor contributions
    expect(records.some(r => r.sourceRecordId === "chat-1")).toBe(false);

    // Structured pending guidance is recorded without claiming "Đang chờ nhóm xác nhận"
    const guidance = records.find(r => r.sourceRecordId === "guidance-1")!;
    expect(guidance).toBeDefined();
    expect(guidance.waitingOnOthers).toBe(false);
    expect(guidance.reconciliationState).toBe("RECORDED");

    // Proposed credit agreement on active access DOES wait on team confirmation
    const agreement = records.find(r => r.sourceRecordId === "agr-1")!;
    expect(agreement).toBeDefined();
    expect(agreement.waitingOnOthers).toBe(true);

    // Declared work contribution linking MENTOR_FEEDBACK resolves 1 accessible evidence item for active mentor
    const work = records.find(r => r.sourceRecordId === "work-fb")!;
    expect(work.needsMyAction).toBe(true);
    expect(work.evidenceCount).toBe(1);
    expect(work.accessibleEvidenceCount).toBe(1);
    expect(work.evidenceSources[0]?.accessible).toBe(true);
    expect(work.evidenceSources[0]?.href).toContain("feedbackId=fb-linked");
  });
});
