import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import {
  CLAIM_GRACE_HOURS,
  CLAIM_HOURS,
  MAX_ACTIVE_QUEUE_CLAIMS,
  claimGraceEndsAt,
  claimScreeningSlot,
  expireScreeningClaims,
  isClaimGraceExpired,
  occupiedScreeningSlot,
} from "../screening-slots.js";
import {
  RESCREEN_PROPOSAL_APPROVED_AUDIT,
  RESCREEN_PROPOSAL_CREATED_AUDIT,
  RESCREEN_PROPOSAL_DECLINED_AUDIT,
  REVIEWER_SELF_RESCREEN_WINDOW_HOURS,
  evaluateRescreenGovernance,
  evaluateRescreenRestrictions,
  loadPendingRescreenProposal,
} from "../screening-rescreen-policy.js";
import {
  screeningRescreenProposalRespondSchema,
  screeningRescreenProposalSchema,
} from "../dto/screening.schema.js";
import type { WorkspaceContext } from "../workspace-access.js";

describe("Queue grace-period auto-release & active claim limit", () => {
  const now = new Date("2026-12-07T12:00:00.000Z");

  it("keeps claims occupied within 24h and during the 12h grace window, then expires after dueAt + 12h", () => {
    expect(CLAIM_HOURS).toBe(24);
    expect(CLAIM_GRACE_HOURS).toBe(12);
    expect(MAX_ACTIVE_QUEUE_CLAIMS).toBe(5);

    const activeNotDue = { active: true, submittedAt: null, dueAt: new Date(now.getTime() + 60_000) };
    expect(isClaimGraceExpired(activeNotDue, now)).toBe(false);
    expect(occupiedScreeningSlot(activeNotDue, now)).toBe(true);

    // 1 second past dueAt -> overdue, but still inside 12h grace period
    const overdueInGrace = { active: true, submittedAt: null, dueAt: new Date(now.getTime() - 1000) };
    expect(isClaimGraceExpired(overdueInGrace, now)).toBe(false);
    expect(occupiedScreeningSlot(overdueInGrace, now)).toBe(true);

    // 11h59m past dueAt -> still inside grace period
    const almostGraceEnd = {
      active: true,
      submittedAt: null,
      dueAt: new Date(now.getTime() - (CLAIM_GRACE_HOURS * 3600000 - 60_000)),
    };
    expect(isClaimGraceExpired(almostGraceEnd, now)).toBe(false);
    expect(occupiedScreeningSlot(almostGraceEnd, now)).toBe(true);

    // Exactly 12h past dueAt -> grace period elapsed, slot auto-releases
    const graceElapsed = {
      active: true,
      submittedAt: null,
      dueAt: new Date(now.getTime() - CLAIM_GRACE_HOURS * 3600000),
    };
    expect(isClaimGraceExpired(graceElapsed, now)).toBe(true);
    expect(occupiedScreeningSlot(graceElapsed, now)).toBe(false);
    expect(claimGraceEndsAt(graceElapsed.dueAt)?.toISOString()).toBe(now.toISOString());

    // Indefinite manual assignments (dueAt === null) never expire
    const indefinite = { active: true, submittedAt: null, dueAt: null };
    expect(isClaimGraceExpired(indefinite, now)).toBe(false);
    expect(occupiedScreeningSlot(indefinite, now)).toBe(true);
    expect(claimGraceEndsAt(null)).toBeNull();

    // Submitted reviews never expire even with an old dueAt
    const submitted = {
      active: true,
      submittedAt: new Date(now.getTime() - 48 * 3600000),
      dueAt: new Date(now.getTime() - 36 * 3600000),
    };
    expect(isClaimGraceExpired(submitted, now)).toBe(false);
    expect(occupiedScreeningSlot(submitted, now)).toBe(true);
  });

  it("expireScreeningClaims deactivates grace-expired slots, logs CLAIM_EXPIRED, and resets empty IN_REVIEW rounds", async () => {
    const expiredDueAt = new Date(now.getTime() - 13 * 3600000);
    const updateManyAssign = vi.fn().mockResolvedValue({ count: 1 });
    const createAudit = vi.fn().mockResolvedValue({ id: "audit-1" });
    const updateManyRound = vi.fn().mockResolvedValue({ count: 1 });
    const createNotif = vi.fn().mockResolvedValue({ id: "notif-1" });

    const tx = {
      screeningAssignment: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            { id: "asg-exp", roundId: "round-1", reviewerId: "rev-b", dueAt: expiredDueAt, revision: 1 },
          ])
          .mockResolvedValueOnce([]),
        updateMany: updateManyAssign,
      },
      screeningRound: {
        findMany: vi.fn().mockResolvedValue([{ id: "round-1", paperId: "paper-1", status: "IN_REVIEW" }]),
        updateMany: updateManyRound,
      },
      screeningAudit: {
        create: createAudit,
      },
      notification: {
        create: createNotif,
      },
    };
    const ctx = {
      tx,
      project: { id: "proj-1", ownerId: "owner-1", status: "ACTIVE" },
      actorId: "actor-1",
      role: "MEMBER",
    } as unknown as WorkspaceContext;

    const released = await expireScreeningClaims(ctx, now);
    expect(released).toBe(1);
    expect(updateManyAssign).toHaveBeenCalledWith({
      where: { id: "asg-exp", active: true, submittedAt: null },
      data: { active: false },
    });
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          projectId: "proj-1",
          roundId: "round-1",
          type: "CLAIM_EXPIRED",
          details: expect.objectContaining({
            assignmentId: "asg-exp",
            reviewerId: "rev-b",
            graceHours: CLAIM_GRACE_HOURS,
          }),
        }),
      })
    );
    expect(updateManyRound).toHaveBeenCalledWith({
      where: { id: "round-1", active: true, status: "IN_REVIEW" },
      data: { status: "NOT_REVIEWED", version: { increment: 1 } },
    });
  });

  it("rejects claiming a 6th concurrent timed queue paper with 409 Conflict", async () => {
    const futureDue = new Date(Date.now() + 12 * 3600000);
    const heldClaims = Array.from({ length: MAX_ACTIVE_QUEUE_CLAIMS }, (_, i) => ({
      id: `asg-${i}`,
      roundId: `held-round-${i}`,
      active: true,
      submittedAt: null,
      dueAt: futureDue,
    }));

    const tx = {
      screeningAssignment: {
        findMany: vi
          .fn()
          // 1. expireScreeningClaims candidates
          .mockResolvedValueOnce([])
          // 2. rows in target round
          .mockResolvedValueOnce([])
          // 3. countActiveTimedQueueClaims activeTimed
          .mockResolvedValueOnce(heldClaims),
      },
      screeningRound: {
        findMany: vi.fn().mockResolvedValue(heldClaims.map(c => ({ id: c.roundId }))),
      },
      paper: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({ title: "Valid Study Title", journalName: "Nature", paperKind: "article" }),
      },
      projectMember: {
        findMany: vi.fn().mockResolvedValue([{ userId: "rev-a" }, { userId: "rev-b" }]),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([
          { id: "owner-1", fullName: "Owner" },
          { id: "rev-a", fullName: "Reviewer A" },
          { id: "rev-b", fullName: "Reviewer B" },
        ]),
      },
      projectPaper: {
        findUnique: vi.fn().mockResolvedValue({ addedById: "owner-1" }),
      },
    };
    const ctx = {
      tx,
      project: { id: "proj-1", ownerId: "owner-1", status: "ACTIVE" },
      actorId: "rev-a",
      role: "MEMBER",
    } as unknown as WorkspaceContext;
    const round = {
      id: "target-round",
      paperId: "paper-target",
      active: true,
      unblindedAt: null,
      legacyNeedsAudit: false,
      status: "NOT_REVIEWED",
      settings: { reviewMode: "INDEPENDENT", requiredReviewers: 2 },
    } as unknown as Parameters<typeof claimScreeningSlot>[1];

    await expect(claimScreeningSlot(ctx, round)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

describe("Balanced Re-screening Governance & Proposal Policy", () => {
  const now = new Date("2026-12-07T12:00:00.000Z");

  it("allows assigned reviewer direct self-reopen only when Round 1, recent (<= 48h), and unused downstream", () => {
    expect(REVIEWER_SELF_RESCREEN_WINDOW_HOURS).toBe(48);

    const allowed = evaluateRescreenRestrictions({
      roundNumber: 1,
      priorRescreenCount: 0,
      downstreamUsed: false,
      finalizedAt: new Date(now.getTime() - 12 * 3600000),
      now,
    });
    expect(allowed).toEqual([]);

    const restricted = evaluateRescreenRestrictions({
      roundNumber: 2,
      priorRescreenCount: 1,
      downstreamUsed: true,
      finalizedAt: new Date(now.getTime() - 72 * 3600000),
      now,
    });
    expect(restricted).toEqual(["ALREADY_RESCREENED", "USED_DOWNSTREAM", "WINDOW_EXPIRED"]);
  });

  it("routes restricted reviewers to proposals while keeping direct reopen for Owner", async () => {
    const tx = {
      projectEvidenceItem: { count: vi.fn().mockResolvedValue(2) },
      researchGap: { findMany: vi.fn().mockResolvedValue([]) },
      projectWorkspaceRevision: { findMany: vi.fn().mockResolvedValue([]) },
      paper: { findUnique: vi.fn().mockResolvedValue(null) },
      screeningRound: { findMany: vi.fn().mockResolvedValue([{ id: "round-1" }]) },
      screeningAudit: { count: vi.fn().mockResolvedValue(0) },
    };
    const ctx = {
      tx,
      project: { id: "proj-1", ownerId: "owner-1", status: "ACTIVE" },
      actorId: "rev-a",
      role: "MEMBER",
    } as unknown as WorkspaceContext;
    const row = {
      id: "round-1",
      paperId: "paper-1",
      number: 1,
      status: "INCLUDED",
      unblindedAt: new Date(now.getTime() - 2 * 3600000),
      createdAt: new Date(now.getTime() - 4 * 3600000),
    };

    const reviewerDecision = await evaluateRescreenGovernance(ctx, row, new Date(now.getTime() - 2 * 3600000), false, true, now);
    expect(reviewerDecision).toEqual({
      restrictionReasons: ["USED_DOWNSTREAM"],
      canDirectRescreen: false,
      canProposeRescreen: true,
    });

    const ownerDecision = await evaluateRescreenGovernance(ctx, row, new Date(now.getTime() - 2 * 3600000), true, false, now);
    expect(ownerDecision).toEqual({
      restrictionReasons: ["USED_DOWNSTREAM"],
      canDirectRescreen: true,
      canProposeRescreen: false,
    });

    const bystanderDecision = await evaluateRescreenGovernance(ctx, row, new Date(now.getTime() - 2 * 3600000), false, false, now);
    expect(bystanderDecision).toEqual({
      restrictionReasons: [],
      canDirectRescreen: false,
      canProposeRescreen: false,
    });
  });

  it("loads pending rescreen proposals and hides resolved ones", async () => {
    const propId = randomUUID();
    const txPending = {
      screeningAudit: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "a1",
            actorId: "rev-a",
            type: RESCREEN_PROPOSAL_CREATED_AUDIT,
            createdAt: now,
            details: {
              proposalId: propId,
              paperId: "paper-1",
              reasonCategory: "NEW_INFORMATION",
              reason: "Phát hiện sai sót phương pháp trong bản toàn văn",
              restrictionReasons: ["USED_DOWNSTREAM", "WINDOW_EXPIRED"],
            },
          },
        ]),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({ fullName: "Trần Reviewer A" }),
      },
    };
    const pending = await loadPendingRescreenProposal(
      { tx: txPending, project: { id: "proj-1" } } as unknown as WorkspaceContext,
      "round-1"
    );
    expect(pending).toMatchObject({
      id: propId,
      roundId: "round-1",
      paperId: "paper-1",
      proposedById: "rev-a",
      proposedByName: "Trần Reviewer A",
      restrictionReasons: ["USED_DOWNSTREAM", "WINDOW_EXPIRED"],
      status: "PENDING",
    });

    const txResolved = {
      screeningAudit: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "a2",
            actorId: "owner-1",
            type: RESCREEN_PROPOSAL_DECLINED_AUDIT,
            createdAt: new Date(now.getTime() + 60_000),
            details: { proposalId: propId },
          },
          {
            id: "a1",
            actorId: "rev-a",
            type: RESCREEN_PROPOSAL_CREATED_AUDIT,
            createdAt: now,
            details: {
              proposalId: propId,
              paperId: "paper-1",
              reasonCategory: "OTHER",
              reason: "Lý do đề xuất",
              restrictionReasons: ["ALREADY_RESCREENED"],
            },
          },
        ]),
      },
    };
    const resolved = await loadPendingRescreenProposal(
      { tx: txResolved, project: { id: "proj-1" } } as unknown as WorkspaceContext,
      "round-1"
    );
    expect(resolved).toBeNull();
    expect(RESCREEN_PROPOSAL_APPROVED_AUDIT).toBe("RESCREEN_PROPOSAL_APPROVED");
  });

  it("validates rescreen proposal and owner response DTO schemas", () => {
    const clientKey = randomUUID();
    const proposal = screeningRescreenProposalSchema.parse({
      expectedVersion: 2,
      reasonCategory: "NEW_INFORMATION",
      reason: "Cần xem xét lại vì có dữ liệu bổ sung",
      clientKey,
    });
    expect(proposal.reasonCategory).toBe("NEW_INFORMATION");

    expect(() =>
      screeningRescreenProposalSchema.parse({
        expectedVersion: 2,
        reason: "Ngắn",
        clientKey,
      })
    ).toThrow();

    const approve = screeningRescreenProposalRespondSchema.parse({
      expectedVersion: 2,
      decision: "APPROVE",
      note: "Đồng ý mở đánh giá lại",
      clientKey,
    });
    expect(approve.decision).toBe("APPROVE");
  });
});
