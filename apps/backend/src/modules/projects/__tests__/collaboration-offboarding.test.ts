import { beforeEach, describe, expect, it, vi } from "vitest";

const UUID_OWNER = "11111111-1111-4111-8111-111111111111";
const UUID_MEMBER = "22222222-2222-4222-8222-222222222222";
const UUID_MENTOR = "33333333-3333-4333-8333-333333333333";
const UUID_PROJECT = "44444444-4444-4444-8444-444444444444";
const UUID_REL = "55555555-5555-4555-8555-555555555555";
const UUID_ACCESS = "66666666-6666-4666-8666-666666666666";
const UUID_REQ = "77777777-7777-4777-8777-777777777777";
const UUID_SUB = "88888888-8888-4888-8888-888888888888";
const UUID_REVIEW_REQ = "99999999-9999-4999-8999-999999999999";

const mocks = vi.hoisted(() => ({
  ledgerRecord: vi.fn().mockResolvedValue({}),
  notificationCreate: vi.fn().mockResolvedValue({ id: "notif-1" }),
  mentorshipNotification: vi.fn().mockResolvedValue(undefined),
  closeAcceptedApplication: vi.fn().mockResolvedValue(undefined),
  refreshSubmissionReviewStatus: vi.fn().mockResolvedValue(undefined),
  revokeProjectScreeningAssignments: vi.fn().mockResolvedValue(2),
  currentProjectMembership: vi.fn(),
  tx: {} as Record<string, unknown>,
  prisma: {} as Record<string, unknown>,
}));

vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => mocks.prisma,
}));

vi.mock("../../audit/research-ledger.service.js", () => ({
  researchLedgerService: { record: mocks.ledgerRecord },
}));

vi.mock("../../notifications/notification.service.js", () => ({
  notificationService: { create: mocks.notificationCreate },
}));

vi.mock("../mentorship-notifications.js", () => ({
  mentorshipNotification: mocks.mentorshipNotification,
  dispatchMentorshipNotifications: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../mentorship-application-context.js", () => ({
  closeAcceptedApplication: mocks.closeAcceptedApplication,
  syncApplicationRequest: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../reviews/peer-review-access.js", async () => {
  const actual = await vi.importActual<typeof import("../../reviews/peer-review-access.js")>("../../reviews/peer-review-access.js");
  return {
    ...actual,
    refreshSubmissionReviewStatus: mocks.refreshSubmissionReviewStatus,
  };
});

vi.mock("../project-screening.service.js", () => ({
  revokeProjectScreeningAssignments: mocks.revokeProjectScreeningAssignments,
}));

vi.mock("../../authorization/project-membership.js", () => ({
  currentProjectMembership: mocks.currentProjectMembership,
}));

vi.mock("../../identity/email-ownership.service.js", () => ({
  mailboxPolicyForUser: vi.fn().mockResolvedValue({ primaryTrusted: true }),
}));

import { buildMentorOffboardingImpact, terminateMentorRelationshipTx } from "../mentor-offboarding.js";
import { canDeliverWorkspaceNotification } from "../workspace-notification-access.js";
import { manuscriptEvents, publishMemberRevoked } from "../../workspaces/manuscript-events.js";
import { assertReviewAdmission } from "../../reviews/peer-review-access.js";
import { projectService } from "../project.service.js";

describe("Research Collaboration Offboarding & Contribution Protection (Scenarios A–M)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Scenario E & L: publishMemberRevoked fires immediately and workspace notification guard blocks private workspace notices while preserving offboarding/attribution notices", async () => {
    const received: Array<{ projectId: string; userId: string }> = [];
    const listener = (payload: { projectId: string; userId: string }) => received.push(payload);
    manuscriptEvents.on("member-revoked", listener);
    try {
      publishMemberRevoked({ projectId: UUID_PROJECT, userId: UUID_MEMBER });
      expect(received).toEqual([{ projectId: UUID_PROJECT, userId: UUID_MEMBER }]);
    } finally {
      manuscriptEvents.off("member-revoked", listener);
    }

    // Revoked user no longer holds active project membership
    mocks.currentProjectMembership.mockResolvedValue(null);

    expect(
      await canDeliverWorkspaceNotification({
        type: "PROJECT_WORKSPACE_ASSIGNMENT",
        userId: UUID_MEMBER,
        targetUuid: UUID_PROJECT,
      }),
    ).toBe(false);
    expect(
      await canDeliverWorkspaceNotification({
        type: "project_team_chat",
        userId: UUID_MEMBER,
        targetUuid: UUID_PROJECT,
      }),
    ).toBe(false);
    expect(
      await canDeliverWorkspaceNotification({
        type: "SCREENING_ACTION_REQUIRED",
        userId: UUID_MEMBER,
        targetUuid: UUID_PROJECT,
      }),
    ).toBe(false);
    expect(
      await canDeliverWorkspaceNotification({
        type: "project_source_pdf_uploaded",
        userId: UUID_MEMBER,
        targetUuid: UUID_PROJECT,
      }),
    ).toBe(false);

    // Offboarding, authorship attribution, and contribution notices MUST still be delivered to former members!
    expect(
      await canDeliverWorkspaceNotification({
        type: "PROJECT_MEMBER_REMOVED",
        userId: UUID_MEMBER,
        targetUuid: UUID_PROJECT,
      }),
    ).toBe(true);
    expect(
      await canDeliverWorkspaceNotification({
        type: "MANUSCRIPT_ATTRIBUTION_REQUEST",
        userId: UUID_MEMBER,
        targetUuid: UUID_PROJECT,
      }),
    ).toBe(true);
    expect(
      await canDeliverWorkspaceNotification({
        type: "PROJECT_CONTRIBUTION_UPDATE",
        userId: UUID_MEMBER,
        targetUuid: UUID_PROJECT,
      }),
    ).toBe(true);
  });

  it("Scenario F, G & M: terminateMentorRelationshipTx unifies end() and revoke(), cancels only pending mentor reviews, preserves completed reviews, writes ledger/audit/notifications, and is idempotent on retry", async () => {
    const startedAt = new Date("2026-10-01T00:00:00Z");
    const project = {
      id: UUID_PROJECT,
      title: "Clinical AI Benchmark",
      ownerId: UUID_OWNER,
      status: "ACTIVE",
    } as never;
    const activeRel = {
      id: UUID_REL,
      projectId: UUID_PROJECT,
      mentorUserId: UUID_MENTOR,
      sourceRequestId: UUID_REQ,
      status: "ACTIVE",
      startedAt,
      endedAt: null,
      endedById: null,
      endReason: null,
    } as never;
    const activeAccess = {
      id: UUID_ACCESS,
      projectId: UUID_PROJECT,
      requestId: UUID_REQ,
      relationshipId: UUID_REL,
      mentorUserId: UUID_MENTOR,
      version: 2,
      revokedAt: null,
      permissions: ["OVERVIEW_VIEW", "MANUSCRIPTS_VIEW"],
    } as never;

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      mentorRelationship: {
        update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          ...(activeRel as object),
          ...data,
        })),
      },
      mentorshipRequest: {
        findUnique: vi.fn().mockResolvedValue({ id: UUID_REQ, projectId: UUID_PROJECT, mentorUserId: UUID_MENTOR }),
      },
      mentorAccess: {
        update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          ...(activeAccess as object),
          revokedAt: data.revokedAt,
          version: 3,
        })),
      },
      mentorAccessEvent: { create: vi.fn().mockResolvedValue({}) },
      mentorResourceShare: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      planShare: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      mentorAgreement: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      submission: {
        findMany: vi.fn().mockResolvedValue([{ id: UUID_SUB, sourceReportId: "rep-1" }]),
      },
      reviewerAssignment: {
        findMany: vi.fn().mockResolvedValue([
          { id: "assign-pending", submissionId: UUID_SUB, reviewRequestId: UUID_REVIEW_REQ, status: "accepted", mentorAccessId: UUID_ACCESS },
        ]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      reviewRequest: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(0),
      },
      report: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      screeningRound: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      screeningAdjudicationInvitation: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      projectTask: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      mentorInvitationPlan: { findFirst: vi.fn().mockResolvedValue({ id: "plan-1" }) },
      mentorCandidate: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      projectActivity: { create: vi.fn().mockResolvedValue({}) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      projectMember: {
        findMany: vi.fn().mockResolvedValue([{ userId: UUID_OWNER }, { userId: UUID_MEMBER }]),
      },
    };

    const result = await terminateMentorRelationshipTx({
      tx: tx as never,
      project,
      relationship: activeRel,
      access: activeAccess,
      actorId: UUID_OWNER,
      reason: "Completed advisory phase",
    });

    expect(result.alreadyEnded).toBe(false);
    expect(result.cancelledReviewRequestCount).toBe(1);
    expect(result.unassignedTaskCount).toBe(2);
    expect(result.revokedShareCount).toBe(3);
    expect(result.withdrawnAgreementCount).toBe(1);

    // Pending mentor review assignment cancelled, submission refreshed, report released from REVIEWING
    expect(tx.reviewerAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["assign-pending"] } },
      data: { status: "cancelled" },
    });
    expect(tx.reviewRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          origin: "MENTOR_GUIDANCE",
          status: { notIn: ["COMPLETED", "CANCELLED", "DECLINED", "EXPIRED"] },
        }),
        data: expect.objectContaining({ status: "CANCELLED" }),
      }),
    );
    expect(mocks.refreshSubmissionReviewStatus).toHaveBeenCalledWith(tx, UUID_SUB);
    expect(tx.report.updateMany).toHaveBeenCalledWith({
      where: { id: "rep-1", projectId: UUID_PROJECT, artifactStatus: "REVIEWING" },
      data: { artifactStatus: "DRAFT" },
    });

    // Only non-DONE tasks are unassigned (completed tasks strictly preserved!)
    expect(tx.projectTask.updateMany).toHaveBeenCalledWith({
      where: { projectId: UUID_PROJECT, assigneeId: UUID_MENTOR, deletedAt: null, status: { not: "DONE" } },
      data: { assigneeId: null, version: { increment: 1 } },
    });

    // AuditLog + ResearchLedger + Notifications (to owner, mentor, and active teammates)
    expect(tx.auditLog.create).toHaveBeenCalledOnce();
    expect(mocks.ledgerRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "MENTORSHIP_ENDED",
        resourceKind: "MENTOR_RELATIONSHIP",
        resourceId: UUID_REL,
      }),
    );
    expect(mocks.mentorshipNotification).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        event: "MENTORSHIP_ENDED",
        recordId: UUID_REL,
        recipients: expect.arrayContaining([UUID_OWNER, UUID_MENTOR, UUID_MEMBER]),
      }),
    );

    // Scenario M: Idempotent retry when already ended + revoked performs zero duplicate writes or notifications
    vi.clearAllMocks();
    const retry = await terminateMentorRelationshipTx({
      tx: tx as never,
      project,
      relationship: result.relationship,
      access: result.access,
      actorId: UUID_OWNER,
      reason: "Retry",
    });
    expect(retry.alreadyEnded).toBe(true);
    expect(mocks.ledgerRecord).not.toHaveBeenCalled();
    expect(mocks.mentorshipNotification).not.toHaveBeenCalled();
  });

  it("computes real mentor offboarding impact counts from DB state", async () => {
    const tx = {
      mentorAccess: {
        findUnique: vi.fn().mockResolvedValue({
          id: UUID_ACCESS,
          revokedAt: null,
          permissions: ["OVERVIEW_VIEW", "PAPERS_VIEW", "MANUSCRIPTS_VIEW"],
        }),
      },
      submission: { findMany: vi.fn().mockResolvedValue([{ id: UUID_SUB }]) },
      reviewerAssignment: { count: vi.fn().mockResolvedValue(2) },
      mentorFeedback: {
        count: vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(3),
      },
      projectTask: { count: vi.fn().mockResolvedValue(1) },
      mentorResourceShare: { count: vi.fn().mockResolvedValue(4) },
      planShare: { count: vi.fn().mockResolvedValue(1) },
    };

    const impact = await buildMentorOffboardingImpact(tx as never, UUID_PROJECT, UUID_REL, UUID_MENTOR);
    expect(impact).toEqual({
      relationshipId: UUID_REL,
      mentorUserId: UUID_MENTOR,
      pendingReviewRequests: 2,
      unrespondedProgressReports: 1,
      pendingTaskProposals: 3,
      openAssignedTasks: 1,
      activeSharesCount: 5,
      permissionsToRevoke: ["OVERVIEW_VIEW", "PAPERS_VIEW", "MANUSCRIPTS_VIEW"],
    });
  });

  it("Scenario L (COI): blocks departed members (REMOVED/LEFT) and ended mentors (ENDED) from independent peer review admission", async () => {
    const baseTx = (overrides: { member?: unknown; pastPeriod?: unknown; mentorRel?: unknown }) => ({
      $queryRaw: vi.fn().mockResolvedValue([]),
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: UUID_MENTOR,
          isActive: true,
          accountStatus: "ACTIVE",
          emailVerifiedAt: new Date("2026-01-01T00:00:00Z"),
        }),
      },
      academicProfile: {
        findUnique: vi.fn().mockResolvedValue({
          userId: UUID_MENTOR,
          academicRole: "LECTURER",
          roleVerificationStatus: "VERIFIED",
          positionStatus: "VERIFIED",
          academicRestrictionCaseId: null,
          reviewAvailability: { enabled: true, maximumActiveReviews: 5 },
        }),
      },
      submission: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: UUID_SUB,
          projectId: UUID_PROJECT,
          createdById: UUID_OWNER,
          status: "submitted",
        }),
      },
      submissionAuthor: { findUnique: vi.fn().mockResolvedValue(null) },
      submissionDeclaredConflict: { findUnique: vi.fn().mockResolvedValue(null) },
      reviewConflict: { findUnique: vi.fn().mockResolvedValue(null) },
      project: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: UUID_PROJECT,
          ownerId: UUID_OWNER,
          status: "ACTIVE",
          deletedAt: null,
        }),
      },
      projectMember: { findFirst: vi.fn().mockResolvedValue(overrides.member ?? null) },
      projectMembershipPeriod: { findFirst: vi.fn().mockResolvedValue(overrides.pastPeriod ?? null) },
      mentorRelationship: { findFirst: vi.fn().mockResolvedValue(overrides.mentorRel ?? null) },
      reviewerAssignment: {
        findFirst: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(0),
      },
    });

    // 1. Ended mentor MUST be rejected as independent peer reviewer
    await expect(
      assertReviewAdmission(baseTx({ mentorRel: { status: "ENDED" } }) as never, UUID_SUB, UUID_MENTOR),
    ).rejects.toMatchObject({ statusCode: 409 });

    // 2. Former member (REMOVED/LEFT) MUST be rejected as independent peer reviewer
    await expect(
      assertReviewAdmission(baseTx({ member: { status: "REMOVED" } }) as never, UUID_SUB, UUID_MENTOR),
    ).rejects.toMatchObject({ statusCode: 409 });

    // 3. Past membership period MUST also be rejected even if member row was later changed
    await expect(
      assertReviewAdmission(baseTx({ pastPeriod: { id: "period-1" } }) as never, UUID_SUB, UUID_MENTOR),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("Scenario A, B, C, D & M: removeMemberFromProject and leaveProject unassign open tasks while keeping DONE tasks, reset mentorship consent, cancel email invites, notify affected users, and stay idempotent on retry", async () => {
    const projectRow = {
      id: UUID_PROJECT,
      legacyMongoId: null,
      title: "Clinical AI Benchmark",
      description: "",
      ownerId: UUID_OWNER,
      status: "ACTIVE",
      visibility: "PRIVATE",
      deletedAt: null,
      version: 1,
      createdAt: new Date("2026-09-01T00:00:00Z"),
      updatedAt: new Date("2026-10-01T00:00:00Z"),
    };
    const ownerUser = { id: UUID_OWNER, legacyMongoId: null, email: "owner@test.dev", fullName: "Owner", isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: new Date("2026-01-01T00:00:00Z") };
    const memberUser = { id: UUID_MEMBER, legacyMongoId: null, email: "member@test.dev", fullName: "Member", isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: new Date("2026-01-01T00:00:00Z") };

    let memberStatus: "ACTIVE" | "REMOVED" | "LEFT" = "ACTIVE";
    const taskUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    const memberUpdateMany = vi.fn().mockImplementation(async ({ data }: { data: { status: "REMOVED" | "LEFT" } }) => {
      memberStatus = data.status;
      return { count: 1 };
    });
    const invitationUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const activityCreate = vi.fn().mockResolvedValue({});

    const fakeTx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      user: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { id: string } }) => (where.id === UUID_OWNER ? ownerUser : memberUser)),
        findMany: vi.fn().mockResolvedValue([ownerUser]),
      },
      project: {
        findUnique: vi.fn().mockResolvedValue(projectRow),
        findUniqueOrThrow: vi.fn().mockResolvedValue(projectRow),
      },
      projectMember: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { projectId_userId: { userId: string } } }) => {
          if (where.projectId_userId.userId === UUID_OWNER) return { projectId: UUID_PROJECT, userId: UUID_OWNER, role: "OWNER", status: "ACTIVE" };
          return { projectId: UUID_PROJECT, userId: UUID_MEMBER, role: "MEMBER", status: memberStatus };
        }),
        updateMany: memberUpdateMany,
        findMany: vi.fn().mockResolvedValue([{ projectId: UUID_PROJECT, userId: UUID_OWNER, role: "OWNER", status: "ACTIVE", joinedAt: new Date("2026-09-01T00:00:00Z") }]),
      },
      projectTask: {
        findMany: vi.fn().mockResolvedValue([{ id: "task-in-progress" }, { id: "task-blocked" }]),
        updateMany: taskUpdateMany,
      },
      userEmail: {
        findMany: vi.fn().mockResolvedValue([{ normalizedEmail: "member.alt@test.dev" }]),
      },
      projectInvitation: {
        updateMany: invitationUpdateMany,
        findMany: vi.fn().mockResolvedValue([]),
      },
      projectActivity: { create: activityCreate },
      projectPaper: { findMany: vi.fn().mockResolvedValue([]) },
    };

    Object.assign(mocks.prisma, {
      project: { findUnique: vi.fn().mockResolvedValue(projectRow) },
      researchPlan: { findUnique: vi.fn().mockResolvedValue(null) },
      projectActivity: { findMany: vi.fn().mockResolvedValue([]) },
      academicProfile: { findMany: vi.fn().mockResolvedValue([]) },
      user: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { id: string } }) => (where.id === UUID_OWNER ? ownerUser : memberUser)),
        findMany: vi.fn().mockResolvedValue([ownerUser]),
      },
      projectMember: fakeTx.projectMember,
      projectPaper: fakeTx.projectPaper,
      projectInvitation: fakeTx.projectInvitation,
      $transaction: vi.fn().mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx)),
    });

    const removedEvents: Array<{ projectId: string; userId: string }> = [];
    const onRevoked = (ev: { projectId: string; userId: string }) => removedEvents.push(ev);
    manuscriptEvents.on("member-revoked", onRevoked);
    try {
      // 1. OWNER removes member -> REMOVED, open tasks unassigned (status != DONE), email invites cancelled, notification sent
      const res = await projectService.removeMemberFromProject(UUID_PROJECT, UUID_MEMBER, UUID_OWNER, "Scope change");
      expect(res.offboardingSummary).toEqual({ alreadyEnded: false, unassignedTaskCount: 2, revokedScreeningCount: 2 });
      expect(memberUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "REMOVED",
            mentorshipProfileShared: false,
            mentorshipRoleNote: null,
            mentorshipConsentUpdatedAt: null,
          }),
        }),
      );
      expect(taskUpdateMany).toHaveBeenCalledWith({
        where: { id: { in: ["task-in-progress", "task-blocked"] } },
        data: { assigneeId: null, version: { increment: 1 } },
      });
      expect(invitationUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              { invitedUserId: UUID_MEMBER },
              { email: { in: expect.arrayContaining(["member@test.dev", "member.alt@test.dev"]) } },
            ]),
          }),
        }),
      );
      expect(mocks.notificationCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: UUID_MEMBER,
          type: "PROJECT_MEMBER_REMOVED",
        }),
        fakeTx,
      );
      expect(removedEvents).toEqual([{ projectId: UUID_PROJECT, userId: UUID_MEMBER }]);

      // 2. Scenario M: Idempotent retry on double-click produces zero duplicate notifications or events
      vi.clearAllMocks();
      const retry = await projectService.removeMemberFromProject(UUID_PROJECT, UUID_MEMBER, UUID_OWNER, "Scope change");
      expect(retry.offboardingSummary).toEqual({ alreadyEnded: true, unassignedTaskCount: 0, revokedScreeningCount: 0 });
      expect(mocks.notificationCreate).not.toHaveBeenCalled();

      // 3. Scenario D: Voluntary departure transitions to LEFT and notifies owner
      memberStatus = "ACTIVE";
      const leaveRes = await projectService.leaveProject(UUID_PROJECT, UUID_MEMBER, "Moving to another lab");
      expect(leaveRes).toEqual({
        left: true,
        offboardingSummary: { alreadyEnded: false, unassignedTaskCount: 2, revokedScreeningCount: 2 },
      });
      expect(memberStatus).toBe("LEFT");
      expect(mocks.notificationCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: UUID_OWNER,
          type: "PROJECT_MEMBER_LEFT",
        }),
        fakeTx,
      );
    } finally {
      manuscriptEvents.off("member-revoked", onRevoked);
    }
  });
});
