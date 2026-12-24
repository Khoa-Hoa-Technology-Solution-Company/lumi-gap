import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPrisma = vi.fn();
const mockNotifyCreate = vi.fn();
const mockLedgerRecord = vi.fn();
const mockWorkspacePeople = vi.fn();

vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => mockGetPrisma(),
}));
vi.mock("../../notifications/notification.service.js", () => ({
  notificationService: { create: (...args: unknown[]) => mockNotifyCreate(...args) },
}));
vi.mock("../../audit/research-ledger.service.js", () => ({
  researchLedgerService: { record: (...args: unknown[]) => mockLedgerRecord(...args) },
}));
vi.mock("../../projects/project-transaction.js", () => ({
  lockProjectAccounts: vi.fn().mockResolvedValue(undefined),
  assertActiveProjectAccount: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../projects/workspace-access.js", async importOriginal => {
  const original = await importOriginal<typeof import("../../projects/workspace-access.js")>();
  return {
    ...original,
    assertActiveProjectAccount: vi.fn().mockResolvedValue(undefined),
    lockProjectAccounts: vi.fn().mockResolvedValue(undefined),
    workspacePeople: (...args: unknown[]) => mockWorkspacePeople(...args),
  };
});

import { manuscriptAttributionService } from "../manuscript-attribution.service.js";

const OWNER = "10000000-0000-4000-8000-000000000001";
const MEMBER = "10000000-0000-4000-8000-000000000002";
const PROJECT_ID = "20000000-0000-4000-8000-000000000001";
const MANUSCRIPT_ID = "30000000-0000-4000-8000-000000000001";
const SNAPSHOT_ID = "40000000-0000-4000-8000-000000000001";

function buildMockTx() {
  const createdChecks: Array<Record<string, unknown>> = [];
  const createdDecisions: Array<Record<string, unknown>> = [];

  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    project: {
      findUnique: vi.fn().mockResolvedValue({ id: PROJECT_ID, ownerId: OWNER, status: "ACTIVE" }),
    },
    draftWorkspace: {
      findFirst: vi.fn().mockResolvedValue({
        id: MANUSCRIPT_ID,
        projectId: PROJECT_ID,
        createdById: OWNER,
        archivedAt: null,
      }),
    },
    manuscriptSnapshot: {
      findFirst: vi.fn().mockResolvedValue({
        id: SNAPSHOT_ID,
        projectId: PROJECT_ID,
        workspaceId: MANUSCRIPT_ID,
        createdById: OWNER,
        createdAt: new Date("2026-12-23T10:00:00.000Z"),
        label: "v2",
        sourceVersion: 2,
        checksum: "a".repeat(64),
        manifest: { documentType: "RESEARCH_PAPER", files: [] },
      }),
      findMany: vi.fn().mockResolvedValue([{ id: SNAPSHOT_ID }]),
    },
    projectMember: {
      findMany: vi.fn().mockResolvedValue([
        { userId: OWNER, status: "ACTIVE" },
        { userId: MEMBER, status: "ACTIVE" },
      ]),
    },
    projectMembershipPeriod: { findMany: vi.fn().mockResolvedValue([]) },
    manuscriptFile: { findMany: vi.fn().mockResolvedValue([]) },
    manuscriptUpdate: { findMany: vi.fn().mockResolvedValue([]) },
    manuscriptSuggestion: { findMany: vi.fn().mockResolvedValue([]) },
    manuscriptWritingReport: { findUnique: vi.fn().mockResolvedValue(null) },
    manuscriptCompilation: { count: vi.fn().mockResolvedValue(1) },
    projectContributionProposal: { findMany: vi.fn().mockResolvedValue([]) },
    contributionParticipant: { findMany: vi.fn().mockResolvedValue([]) },
    contributionReview: { findMany: vi.fn().mockResolvedValue([]) },
    allocationRevision: { findMany: vi.fn().mockResolvedValue([]) },
    allocationShare: { findMany: vi.fn().mockResolvedValue([]) },
    mentorAccess: { findMany: vi.fn().mockResolvedValue([]) },
    mentorRelationship: { findMany: vi.fn().mockResolvedValue([]) },
    mentorFeedback: { findMany: vi.fn().mockResolvedValue([]) },
    mentorResourceShare: { findMany: vi.fn().mockResolvedValue([]) },
    researchIntegrityCase: { findMany: vi.fn().mockResolvedValue([]) },
    submissionRevision: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    humanReview: { findMany: vi.fn().mockResolvedValue([]) },
    academicIdentityLink: { findMany: vi.fn().mockResolvedValue([]) },
    researchEvidenceEvent: { findMany: vi.fn().mockResolvedValue([]) },
    user: {
      findMany: vi.fn().mockResolvedValue([
        { id: OWNER, email: "owner@example.edu", institution: "FPT University" },
        { id: MEMBER, email: "member@example.edu", institution: "FPT University" },
      ]),
    },
    manuscriptAttributionCheck: {
      findFirst: vi.fn(async () => createdChecks.at(-1) ?? null),
      findMany: vi.fn(async () => createdChecks.map(c => ({ id: c.id }))),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => createdChecks.find(c => c.id === where.id) ?? null),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `chk-${createdChecks.length + 1}`,
          createdAt: new Date("2026-12-23T10:05:00.000Z"),
          verifiedAt: null,
          ...data,
        };
        createdChecks.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const target = createdChecks.find(c => c.id === where.id);
        if (target) Object.assign(target, data);
        return target;
      }),
    },
    manuscriptAttributionDecision: {
      findMany: vi.fn(async () => createdDecisions),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `dec-${createdDecisions.length + 1}`,
          createdAt: new Date("2026-12-23T10:05:01.000Z"),
          ...data,
        };
        createdDecisions.push(row);
        return row;
      }),
    },
  };

  return { tx, createdChecks, createdDecisions };
}

describe("manuscriptAttributionService owner-only & creator auto-confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWorkspacePeople.mockResolvedValue(
      new Map([
        [OWNER, { id: OWNER, name: "Project Owner" }],
        [MEMBER, { id: MEMBER, name: "Team Member" }],
      ]),
    );
  });

  it("forbids active non-owner members from creating/editing attribution and sets viewerCanManage=false", async () => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    const view = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(view.viewerCanManage).toBe(false);

    await expect(
      manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, SNAPSHOT_ID, {
        proposedAuthors: [
          {
            userId: OWNER,
            order: 1,
            displayName: "Project Owner",
            email: "owner@example.edu",
            affiliation: "FPT University",
            corresponding: true,
            creditRoles: ["CONCEPTUALIZATION"],
          },
        ],
        acknowledgements: [],
        omittedContributors: [],
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("confirms only the owner after an explicit save-and-confirm request", async () => {
    const { tx, createdDecisions } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    const saved = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      confirmOwnAttribution: true,
      proposedAuthors: [
        {
          userId: OWNER,
          order: 1,
          displayName: "Project Owner",
          email: "owner@example.edu",
          affiliation: "FPT University",
          corresponding: true,
          creditRoles: ["CONCEPTUALIZATION"],
        },
        {
          userId: MEMBER,
          order: 2,
          displayName: "Team Member",
          email: "member@example.edu",
          affiliation: "FPT University",
          corresponding: false,
          creditRoles: ["METHODOLOGY"],
        },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    expect(saved.viewerCanManage).toBe(true);
    expect(createdDecisions).toHaveLength(1);
    expect(createdDecisions[0]).toMatchObject({
      userId: OWNER,
      participantKind: "AUTHOR",
      decision: "CONFIRM",
    });
    expect(saved.pendingAuthorIds).toEqual([MEMBER]);

    const notifiedUserIds = mockNotifyCreate.mock.calls.map(call => call[0].userId);
    expect(notifiedUserIds).toEqual([MEMBER]);
    expect(notifiedUserIds).not.toContain(OWNER);
  });

  it("records amendmentReason in the ledger and alerts teammates when superseding a declaration", async () => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    const v1 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [
        {
          userId: OWNER,
          order: 1,
          displayName: "Project Owner",
          email: "owner@example.edu",
          affiliation: "FPT University",
          corresponding: true,
          creditRoles: ["CONCEPTUALIZATION"],
        },
        {
          userId: MEMBER,
          order: 2,
          displayName: "Team Member",
          email: "member@example.edu",
          affiliation: "FPT University",
          corresponding: false,
          creditRoles: ["METHODOLOGY"],
        },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    vi.clearAllMocks();
    mockWorkspacePeople.mockResolvedValue(
      new Map([
        [OWNER, { id: OWNER, name: "Project Owner" }],
        [MEMBER, { id: MEMBER, name: "Team Member" }],
      ]),
    );

    await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      expectedVersion: v1.version,
      amendmentReason: "Added Formal Analysis role for Team Member",
      proposedAuthors: [
        {
          userId: OWNER,
          order: 1,
          displayName: "Project Owner",
          email: "owner@example.edu",
          affiliation: "FPT University",
          corresponding: true,
          creditRoles: ["CONCEPTUALIZATION"],
        },
        {
          userId: MEMBER,
          order: 2,
          displayName: "Team Member",
          email: "member@example.edu",
          affiliation: "FPT University",
          corresponding: false,
          creditRoles: ["METHODOLOGY", "FORMAL_ANALYSIS"],
        },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    expect(mockLedgerRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "MANUSCRIPT_ATTRIBUTION_SAVED",
        reason: "Added Formal Analysis role for Team Member",
        metadata: expect.objectContaining({
          supersedesVersion: 1,
          amendmentReason: "Added Formal Analysis role for Team Member",
        }),
      }),
    );
    expect(mockNotifyCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: MEMBER,
        title: "Manuscript attribution amended (#2)",
        messageKey: "manuscript.attribution_amended",
      }),
      tx,
    );
  });

  it("exposes non-LaTeX active project members in eligibleProjectParticipants without blocking unreviewedContributorIds", async () => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    const view = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID);

    // OWNER created the manuscript/snapshot -> in detectedContributors; MEMBER has no LaTeX edits -> in eligibleProjectParticipants
    expect(view.detectedContributors.map(c => c.userId)).toEqual([OWNER]);
    expect(view.eligibleProjectParticipants?.map(c => c.userId)).toEqual([MEMBER]);
    expect(view.unreviewedContributorIds).toEqual([OWNER]);
    expect(view.unreviewedContributorIds).not.toContain(MEMBER);
  });

  it("transparently notifies unlisted active project members and allows them to raise a dispute (but not confirm)", async () => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    // Owner declares ONLY themselves, omitting active project member MEMBER
    const v1 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [
        {
          userId: OWNER,
          order: 1,
          displayName: "Project Owner",
          email: "owner@example.edu",
          affiliation: "FPT University",
          corresponding: true,
          creditRoles: ["CONCEPTUALIZATION"],
        },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    // Unlisted active member is notified transparently
    expect(v1.pendingAuthorIds).toContain(OWNER);
    expect(mockNotifyCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: MEMBER,
        messageKey: "manuscript.attribution_unlisted",
      }),
      tx,
    );

    const memberView = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(memberView.viewerCanDecide).toBe(true);

    // Unlisted member cannot CONFIRM a list they are not on
    await expect(
      manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
        decision: "CONFIRM",
        note: "",
        expectedVersion: v1.version,
        expectedDecisionId: null,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    // Unlisted member CAN raise a DISPUTE, blocking clean PDF export
    const disputed = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "DISPUTE",
      note: "I built the data pipeline and experiments for Section 4",
      expectedVersion: v1.version,
      expectedDecisionId: null,
    });
    expect(disputed.status).toBe("DISPUTED");
    expect(disputed.readyForInternalSubmission).toBe(false);
  });

  it("preserves co-author confirmations and avoids notification spam on minor metadata-only edits", async () => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    const v1 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      confirmOwnAttribution: true,
      proposedAuthors: [
        {
          userId: OWNER,
          order: 1,
          displayName: "Project Owner",
          email: "owner@example.edu",
          affiliation: "FPT Uni",
          corresponding: true,
          creditRoles: ["CONCEPTUALIZATION"],
        },
        {
          userId: MEMBER,
          order: 2,
          displayName: "Team Member",
          email: "member@example.edu",
          affiliation: "FPT Uni",
          corresponding: false,
          creditRoles: ["METHODOLOGY"],
        },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    // Team Member confirms v1
    await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "CONFIRM",
      note: "",
      expectedVersion: v1.version,
      expectedDecisionId: null,
    });

    vi.clearAllMocks();
    mockWorkspacePeople.mockResolvedValue(
      new Map([
        [OWNER, { id: OWNER, name: "Project Owner" }],
        [MEMBER, { id: MEMBER, name: "Team Member" }],
      ]),
    );

    // The owner updates an internal rationale without changing details shared by authors.
    const v2 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      expectedVersion: v1.version,
      amendmentReason: "Clarified internal rationale",
      proposedAuthors: [
        {
          userId: OWNER,
          order: 1,
          displayName: "Project Owner",
          email: "owner@example.edu",
          affiliation: "FPT Uni",
          corresponding: true,
          creditRoles: ["CONCEPTUALIZATION"],
          rationale: "Clarified project planning work",
        },
        {
          userId: MEMBER,
          order: 2,
          displayName: "Team Member",
          email: "member@example.edu",
          affiliation: "FPT Uni",
          corresponding: false,
          creditRoles: ["METHODOLOGY"],
        },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    expect(v2.version).toBe(2);
    expect(v2.pendingAuthorIds).toEqual([]);
    expect(v2.status).toBe("VERIFIED");
    expect(mockNotifyCreate).not.toHaveBeenCalled();
    expect(mockLedgerRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ materialChange: false }),
      }),
    );
  });
});
