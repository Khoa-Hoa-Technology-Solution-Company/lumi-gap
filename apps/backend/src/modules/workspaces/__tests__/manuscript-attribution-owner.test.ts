import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";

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

import { manuscriptAttributionService, remindPendingAttributions } from "../manuscript-attribution.service.js";

const OWNER = "10000000-0000-4000-8000-000000000001";
const MEMBER = "10000000-0000-4000-8000-000000000002";
const MENTOR = "10000000-0000-4000-8000-000000000003";
const PROJECT_ID = "20000000-0000-4000-8000-000000000001";
const MANUSCRIPT_ID = "30000000-0000-4000-8000-000000000001";
const SNAPSHOT_ID = "40000000-0000-4000-8000-000000000001";

function buildMockTx(options?: { activeMentor?: boolean }) {
  const createdChecks: Array<Record<string, unknown>> = [];
  const createdDecisions: Array<Record<string, unknown>> = [];
  const recordedEvents: Array<Record<string, unknown>> = [];
  mockLedgerRecord.mockImplementation(async (entry: Record<string, unknown>) => {
    recordedEvents.push({
      id: `evt-${recordedEvents.length + 1}`,
      createdAt: new Date(Date.now() + recordedEvents.length * 1000),
      ...entry,
    });
  });

  const draft = { id: MANUSCRIPT_ID, projectId: PROJECT_ID, createdById: OWNER, archivedAt: null, version: 2, attributionLockSnapshotId: null as string | null };
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    project: {
      findUnique: vi.fn().mockResolvedValue({ id: PROJECT_ID, ownerId: OWNER, status: "ACTIVE" }),
    },
    manuscriptAttributionDraft: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
    },
    draftWorkspace: {
      findFirst: vi.fn().mockResolvedValue(draft),
      update: vi.fn(async ({ data }) => Object.assign(draft, data)),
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
        manifest: { title: "Saved paper title", documentType: "RESEARCH_PAPER", files: [] },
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
    manuscriptCompilation: { count: vi.fn().mockResolvedValue(1), findFirst: vi.fn().mockResolvedValue(null) },
    projectContributionProposal: { findMany: vi.fn().mockResolvedValue([]) },
    contributionParticipant: { findMany: vi.fn().mockResolvedValue([]) },
    contributionReview: { findMany: vi.fn().mockResolvedValue([]) },
    allocationRevision: { findMany: vi.fn().mockResolvedValue([]) },
    allocationShare: { findMany: vi.fn().mockResolvedValue([]) },
    mentorAccess: { findMany: vi.fn().mockResolvedValue([]) },
    mentorRelationship: {
      findMany: vi.fn().mockResolvedValue(
        options?.activeMentor ? [{ mentorUserId: MENTOR, status: "ACTIVE" }] : [],
      ),
    },
    mentorFeedback: { findMany: vi.fn().mockResolvedValue([]) },
    mentorResourceShare: { findMany: vi.fn().mockResolvedValue([]) },
    researchIntegrityCase: { findMany: vi.fn().mockResolvedValue([]) },
    submission: { findMany: vi.fn().mockResolvedValue([]) },
    submissionRevision: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    humanReview: { findMany: vi.fn().mockResolvedValue([]) },
    academicIdentityLink: { findMany: vi.fn().mockResolvedValue([]) },
    researchEvidenceEvent: {
      findMany: vi.fn(async ({ where }: { where?: { resourceId?: string; eventType?: { in?: string[] } | string } }) =>
        recordedEvents.filter(ev => {
          if (where?.resourceId && ev.resourceId !== where.resourceId) return false;
          if (typeof where?.eventType === "string" && ev.eventType !== where.eventType) return false;
          if (where?.eventType && typeof where.eventType === "object" && Array.isArray(where.eventType.in)) {
            return where.eventType.in.includes(String(ev.eventType));
          }
          return true;
        }),
      ),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([
        { id: OWNER, email: "owner@example.edu", institution: "FPT University" },
        { id: MEMBER, email: "member@example.edu", institution: "FPT University" },
      ]),
    },
    manuscriptAttributionCheck: {
      findFirst: vi.fn(async ({ where }: { where: { id?: string; status?: unknown } }) =>
        [...createdChecks].reverse().find(row => (!where.id || row.id === where.id) && (!where.status || row.status !== "SUPERSEDED")) ?? null),
      findMany: vi.fn(async () => [...createdChecks].reverse()),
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
          id: `50000000-0000-4000-8000-${String(createdDecisions.length + 1).padStart(12, "0")}`,
          createdAt: new Date("2026-12-23T10:05:01.000Z"),
          ...data,
        };
        createdDecisions.push(row);
        return row;
      }),
    },
  };

  return { tx, draft, createdChecks, createdDecisions };
}

describe("manuscriptAttributionService owner-only & creator auto-confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWorkspacePeople.mockResolvedValue(
      new Map([
        [OWNER, { id: OWNER, name: "Project Owner" }],
        [MEMBER, { id: MEMBER, name: "Team Member" }],
        [MENTOR, { id: MENTOR, name: "Dr. Advisor" }],
      ]),
    );
  });

  it("distinguishes project ownership from permission to edit a stale snapshot", async () => {
    const { tx } = buildMockTx();
    await tx.draftWorkspace.update({ data: { version: 3 } });
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });
    const view = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(view.viewerIsProjectOwner).toBe(true);
    expect(view.manuscriptTitle).toBe("Saved paper title");
    expect(view.viewerCanManage).toBe(false);
  });

  it("requires review of a submitted excerpt reviewer without automatically making them an author or granting the full PDF", async () => {
    const { tx } = buildMockTx({ activeMentor: true });
    const submission = "20000000-0000-4000-8000-000000000002";
    const revision = "40000000-0000-4000-8000-000000000002";
    tx.submission.findMany.mockResolvedValue([{ id: submission }]);
    tx.submissionRevision.findMany.mockResolvedValue([{ id: revision, submissionId: submission, manuscriptSnapshotId: null }]);
    tx.humanReview.findMany.mockResolvedValue([{ id: "submitted-review", revisionId: revision, reviewerId: MENTOR, overallComment: "Please clarify the sampling strategy." }]);
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });

    const view = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(tx.submission.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: PROJECT_ID, reviewSourceManuscriptId: MANUSCRIPT_ID } }));
    expect(tx.humanReview.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { revisionId: { in: [revision] }, status: "SUBMITTED" } }));
    expect(view.detectedContributors).toContainEqual(expect.objectContaining({ userId: MENTOR, sources: ["Submitted review of a manuscript excerpt"] }));
    expect(view.unreviewedContributorIds).toContain(MENTOR);
    expect(view.proposedAuthors.some(author => author.userId === MENTOR)).toBe(false);
    await expect(manuscriptAttributionService.reviewPdf(PROJECT_ID, MENTOR, MANUSCRIPT_ID, SNAPSHOT_ID)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("forbids active non-owner members from creating/editing attribution and sets viewerCanManage=false", async () => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    const view = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(view.viewerCanManage).toBe(false);
    expect(view.viewerIsProjectOwner).toBe(false);
    expect(view.manuscriptTitle).toBeUndefined();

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

  it("rejects an outdated draft before locking or notifying anyone", async () => {
    const { tx } = buildMockTx();
    tx.manuscriptAttributionDraft.findUnique.mockResolvedValue({ ownerId: OWNER, revision: 4, payload: {} });
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });
    for (const expectedDraftRevision of [undefined, 3]) {
      await expect(manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
        expectedDraftRevision,
        proposedAuthors: [{ userId: OWNER, order: 1, creditRoles: ["SOFTWARE"] }],
        acknowledgements: [], omittedContributors: [],
      })).rejects.toMatchObject({ statusCode: 409 });
    }
    expect(tx.draftWorkspace.update).not.toHaveBeenCalled();
    expect(tx.manuscriptAttributionDraft.upsert).not.toHaveBeenCalled();
  });

  it.each(["LaTeX", "PDF", "invalid"])("rejects a conflicting %s contact before locking or notifying", async source => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });
    if (source === "LaTeX") {
      const snapshot = await tx.manuscriptSnapshot.findFirst();
      tx.manuscriptSnapshot.findFirst.mockResolvedValue({
        ...snapshot, manifest: { files: [{ path: "main.tex", text: String.raw`\documentclass{article}\author{Project Owner\thanks{Corresponding author: \texttt{owner@example.edu}}}` }] },
      });
    } else if (source === "PDF") {
      const doc = await PDFDocument.create();
      doc.addPage().drawText("Corresponding author: owner@example.edu");
      tx.manuscriptCompilation.findFirst.mockResolvedValue({ pdfData: await doc.save() });
    }
    await expect(manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [{ userId: OWNER, displayName: "Project Owner", corresponding: true, order: 1,
        email: source === "invalid" ? "owner@bad..edu" : "owner.it@example.edu", affiliation: "FPT", creditRoles: ["SOFTWARE"] }],
      acknowledgements: [], omittedContributors: [],
    })).rejects.toThrow(source === "invalid" ? /Invalid author email/ : new RegExp(source + " differs"));
    expect(tx.draftWorkspace.update).not.toHaveBeenCalled();
    expect(mockNotifyCreate).not.toHaveBeenCalled();
  });

  it("auto-confirms the owner on save and only notifies other co-authors", async () => {
    const { tx, createdDecisions } = buildMockTx();
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(tx)),
    });

    tx.manuscriptAttributionDraft.findUnique.mockResolvedValue({ ownerId: OWNER, revision: 4, payload: {} });
    const saved = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      expectedDraftRevision: 4,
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

  it("records amendmentReason in ledger and includes it in teammate notifications when superseding a declaration", async () => {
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
        [MENTOR, { id: MENTOR, name: "Dr. Advisor" }],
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
        message: expect.stringContaining("Added Formal Analysis role for Team Member"),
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
    expect(mockNotifyCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: MEMBER,
        title: "Manuscript authorship declared (you are not listed)",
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

    await expect(manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "DISPUTE", note: "no!", expectedDecisionId: null,
    })).rejects.toMatchObject({ statusCode: 400 });

    // Unlisted member CAN raise a DISPUTE, blocking clean PDF export
    const disputed = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "DISPUTE",
      note: "I built the data pipeline and experiments for Section 4",
      expectedVersion: v1.version,
      expectedDecisionId: null,
    });
    expect(disputed.status).toBe("DISPUTED");
    expect(disputed.readyForInternalSubmission).toBe(false);
    const released = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "CONFIRM", note: "", expectedDecisionId: disputed.decisions.at(-1)?.id,
    });
    expect(released.readyForInternalSubmission).toBe(true);
    await expect(manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "DISPUTE", note: "I built the data pipeline and experiments for Section 4", expectedDecisionId: released.decisions.at(-1)?.id,
    })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("preserves co-author confirmations and avoids notification spam on minor metadata-only edits", async () => {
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
        [MENTOR, { id: MENTOR, name: "Dr. Advisor" }],
      ]),
    );

    // Owner fixes affiliation typo only (minor metadata edit)
    const v2 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      expectedVersion: v1.version,
      amendmentReason: "Fixed university name spelling",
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

  it("allows only one clarification request per declaration version while permitting confirmation or escalation to dispute", async () => {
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

    const firstClarify = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "CLARIFY",
      note: "Please clarify why my software role is omitted",
      expectedVersion: v1.version,
      expectedDecisionId: null,
    });
    const clarifyId = firstClarify.decisions.filter(d => d.userId === MEMBER).at(-1)!.id;

    // A second CLARIFY with different text on the same declaration version is blocked (409)
    await expect(
      manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
        decision: "CLARIFY",
        note: "Sending another clarification message on the same version",
        expectedVersion: v1.version,
        expectedDecisionId: clarifyId,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Escalating from CLARIFY to DISPUTE is still allowed
    const escalated = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "DISPUTE",
      note: "Formal dispute: my software role must be listed",
      expectedVersion: v1.version,
      expectedDecisionId: clarifyId,
    });
    const disputeId = escalated.decisions.filter(d => d.userId === MEMBER).at(-1)!.id;

    // Duplicate DISPUTE or downgrade to CLARIFY on the same version is blocked (409)
    await expect(
      manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
        decision: "DISPUTE",
        note: "Another dispute note on the same version",
        expectedVersion: v1.version,
        expectedDecisionId: disputeId,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Affected participant can still resolve their own dispute by confirming
    const resolved = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "CONFIRM",
      note: "Resolved after discussing with team",
      expectedVersion: v1.version,
      expectedDecisionId: disputeId,
    });
    expect(resolved.status).toBe("VERIFIED");
  });

  it("never treats a logged reminder or historical override as author consent", async () => {
    const { tx, createdChecks } = buildMockTx();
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

    // Cannot proceed before sending at least one logged reminder
    await expect(
      manuscriptAttributionService.resolveAttributionBlocker(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
        targetUserId: MEMBER,
        kind: "UNRESPONSIVE_PROCEED",
        reason: "Contacted via email and group chat with no response.",
        expectedVersion: v1.version,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Cannot send a reminder immediately (< 24h after sending the declaration)
    const originalCreatedAt = createdChecks[0]!.createdAt;
    createdChecks[0]!.createdAt = new Date();
    await expect(
      manuscriptAttributionService.remindAttributionParticipant(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
        targetUserId: MEMBER,
        expectedVersion: v1.version,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Once 24 hours have passed since declaration was sent, first reminder succeeds
    createdChecks[0]!.createdAt = originalCreatedAt;
    const reminded = await manuscriptAttributionService.remindAttributionParticipant(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
      targetUserId: MEMBER,
      expectedVersion: v1.version,
    });
    expect(reminded.proposedAuthors.find(a => a.userId === MEMBER)?.reminderCount).toBe(1);

    // Repeat reminder within 24h is rate-limited (409)
    await expect(
      manuscriptAttributionService.remindAttributionParticipant(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
        targetUserId: MEMBER,
        expectedVersion: v1.version,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    await expect(manuscriptAttributionService.resolveAttributionBlocker(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
      targetUserId: MEMBER,
      kind: "UNRESPONSIVE_PROCEED",
      reason: "No reply after two messages.",
    })).rejects.toMatchObject({ statusCode: 409 });
    await mockLedgerRecord({ resourceId: v1.checkId, actorId: OWNER, reason: "Historical override",
      eventType: "MANUSCRIPT_ATTRIBUTION_BLOCKER_RESOLVED", metadata: { targetUserId: MEMBER, kind: "UNRESPONSIVE_PROCEED" } });
    const after = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(after.pendingAuthorIds).toEqual([MEMBER]);
    expect(after.readyForInternalSubmission).toBe(false);
    expect(after.responseDueAt).toBe("2026-12-30T10:05:00.000Z");
  });

  it("supports in-place clarification reply, notifies open clarify/dispute on metadata edits, and only accepts the affected person’s consent with or without an advisor", async () => {
    // 1. With active mentor: owner cannot self-override DISPUTE; mentor adjudicates cleanly
    const withMentor = buildMockTx({ activeMentor: true });
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(withMentor.tx)),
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

    await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "CLARIFY",
      note: "Please explain author order and fix my affiliation",
      expectedVersion: v1.version,
      expectedDecisionId: null,
    });

    // Owner replies in-place to clarification
    const replied = await manuscriptAttributionService.replyToClarification(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
      targetUserId: MEMBER,
      reply: "Order follows primary drafting share agreed in meeting #4.",
      expectedVersion: v1.version,
    });
    expect(replied.proposedAuthors.find(a => a.userId === MEMBER)?.clarificationReply?.reply).toContain("meeting #4");

    // Non-material metadata edit (affiliation) still notifies open CLARIFY participant and exposes amendmentReason
    mockNotifyCreate.mockClear();
    const v2 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      expectedVersion: v1.version,
      amendmentReason: "Updated co-author affiliation to FPT University Hanoi.",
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
          affiliation: "FPT University Hanoi",
          corresponding: false,
          creditRoles: ["METHODOLOGY"],
        },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });
    expect(v2.amendmentReason).toBe("Updated co-author affiliation to FPT University Hanoi.");
    expect(mockNotifyCreate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: MEMBER }),
      expect.anything(),
    );

    // Member escalates to DISPUTE on v2
    const carriedId = v2.decisions.filter(d => d.userId === MEMBER).at(-1)!.id;
    const disputed = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v2.checkId!, {
      decision: "DISPUTE",
      note: "Refusing to approve no matter what",
      expectedVersion: v2.version,
      expectedDecisionId: carriedId,
    });
    expect(disputed.hasActiveMentor).toBe(true);

    // Owner is blocked from self-overriding DISPUTE when an active mentor supervises the project
    await expect(
      manuscriptAttributionService.resolveAttributionBlocker(PROJECT_ID, OWNER, MANUSCRIPT_ID, v2.checkId!, {
        targetUserId: MEMBER,
        kind: "PROCEED_WITH_DISSENT",
        reason: "Trying to override despite having an active research mentor.",
        expectedVersion: v2.version,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    await expect(manuscriptAttributionService.resolveAttributionBlocker(PROJECT_ID, MENTOR, MANUSCRIPT_ID, v2.checkId!, {
      targetUserId: MEMBER, kind: "MENTOR_ADJUDICATION", reason: "Advisor reviewed the history.",
    })).rejects.toMatchObject({ statusCode: 409 });
    const mediated = await manuscriptAttributionService.replyToClarification(PROJECT_ID, MENTOR, MANUSCRIPT_ID, v2.checkId!, {
      targetUserId: MEMBER, reply: "Please review this proposed change.",
    });
    expect(mediated.status).toBe("DISPUTED");
    expect(mediated.readyForInternalSubmission).toBe(false);
    const resolved = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v2.checkId!, {
      decision: "CONFIRM", note: "", expectedDecisionId: disputed.decisions.filter(d => d.userId === MEMBER).at(-1)?.id,
    });
    expect(resolved.readyForInternalSubmission).toBe(true);

    const noMentor = buildMockTx({ activeMentor: false });
    mockGetPrisma.mockReturnValue({
      $transaction: vi.fn(async (cb: (client: unknown) => unknown) => cb(noMentor.tx)),
    });
    const m1 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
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
    await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, m1.checkId!, {
      decision: "DISPUTE",
      note: "Blocking submission indefinitely",
      expectedVersion: m1.version,
      expectedDecisionId: null,
    });
    await expect(manuscriptAttributionService.resolveAttributionBlocker(PROJECT_ID, OWNER, MANUSCRIPT_ID, m1.checkId!, {
      targetUserId: MEMBER, kind: "PROCEED_WITH_DISSENT", reason: "I want to proceed without the co-author.",
    })).rejects.toMatchObject({ statusCode: 409 });
    const blocked = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(blocked.readyForInternalSubmission).toBe(false);
    expect(blocked.status).toBe("DISPUTED");
  });

  it("requires personal agreement when an already confirmed author is removed from a later version", async () => {
    const { tx, createdChecks, createdDecisions } = buildMockTx();
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });
    const saved = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [{ userId: OWNER, order: 1, displayName: "Project Owner", email: "owner@example.edu",
        affiliation: "FPT University", corresponding: true, creditRoles: ["CONCEPTUALIZATION"] }],
      acknowledgements: [], omittedContributors: [{ userId: MEMBER, justification: "Former team member" }],
    });
    createdChecks[0]!.createdAt = new Date(Date.now() - 30 * 86400000);
    tx.projectMember.findMany.mockResolvedValue([{ userId: OWNER, status: "ACTIVE" }]);
    tx.projectMembershipPeriod.findMany.mockResolvedValue([{ userId: MEMBER }]);
    const prior = { id: "prior", checkId: "earlier", userId: MEMBER, participantKind: "AUTHOR", decision: "CONFIRM", note: "", createdAt: new Date(0) };
    tx.manuscriptAttributionDecision.findMany.mockImplementation(async (params: { where: { checkId: unknown } }) =>
      typeof params.where.checkId === "string" ? createdDecisions : [prior, ...createdDecisions]);
    const read = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(read.requiredReleaseIds).toEqual([MEMBER]);
    expect(read.readyForInternalSubmission).toBe(false);
    const approved = await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, saved.checkId!, {
      decision: "CONFIRM", note: "I agree with this change.", expectedDecisionId: null,
    });
    expect(approved.readyForInternalSubmission).toBe(true);
  });

  it("gives omitted contributors time to respond and never expires an active objection", async () => {
    const { tx, createdChecks } = buildMockTx();
    tx.manuscriptUpdate.findMany.mockResolvedValue([{ actorId: MEMBER }]);
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });
    const saved = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [{ userId: OWNER, order: 1, displayName: "Project Owner", email: "owner@example.edu",
        affiliation: "FPT University", corresponding: true, creditRoles: ["CONCEPTUALIZATION"] }],
      acknowledgements: [], omittedContributors: [{ userId: MEMBER, justification: "Formatting only" }],
    });
    createdChecks[0]!.createdAt = new Date(Date.now() - 71 * 3600000);
    const read = () => manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect((await read()).pendingOmissionIds).toEqual([MEMBER]);
    createdChecks[0]!.createdAt = new Date(Date.now() - 73 * 3600000);
    expect((await read()).readyForInternalSubmission).toBe(true);
    tx.manuscriptWritingReport.findUnique.mockResolvedValue({ status: "COMPLETED", result: { contributors: [{ userId: MEMBER, retainedWords: 150 }] } });
    expect((await read()).requiredReleaseIds).toEqual([MEMBER]);
    await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, saved.checkId!, {
      decision: "DISPUTE", note: "The results section still uses my work.", expectedDecisionId: null,
    });
    createdChecks[0]!.createdAt = new Date(Date.now() - 30 * 86400000);
    expect((await read()).status).toBe("DISPUTED");
    expect((await read()).readyForInternalSubmission).toBe(false);
  });

  it("sends scheduled reminders only for missing responses and deduplicates worker retries", async () => {
    const { tx, createdChecks } = buildMockTx();
    const db = { $transaction: (cb: (client: unknown) => unknown) => cb(tx),
      manuscriptAttributionCheck: { findMany: vi.fn() } };
    mockGetPrisma.mockReturnValue(db);
    const saved = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [OWNER, MEMBER].map((userId, i) => ({ userId, order: i + 1, displayName: i ? "Team Member" : "Project Owner",
        email: i ? "member@example.edu" : "owner@example.edu", affiliation: "FPT University", corresponding: !i, creditRoles: ["CONCEPTUALIZATION"] })),
      acknowledgements: [], omittedContributors: [],
    });
    const now = new Date();
    db.manuscriptAttributionCheck.findMany.mockImplementation(({ where }) =>
      where.createdAt.lte.getTime() === now.getTime() - 3 * 86400000 ? createdChecks : []);
    mockNotifyCreate.mockClear();
    await remindPendingAttributions(now);
    await remindPendingAttributions(now);
    expect(mockNotifyCreate).toHaveBeenCalledTimes(1);
    expect(mockNotifyCreate).toHaveBeenCalledWith(expect.objectContaining({ userId: MEMBER,
      eventKey: ["ATTRIBUTION_AUTO", saved.checkId, MEMBER, 3].join(":") }), tx);
  });

  it("exposes declaration history and returns superseded historical declaration versions as read-only", async () => {
    const { tx } = buildMockTx();
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });

    const v1 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [
        { userId: OWNER, order: 1, displayName: "Project Owner", email: "owner@example.edu", affiliation: "FPT University", corresponding: true, creditRoles: ["CONCEPTUALIZATION"] },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });
    const v2 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      expectedVersion: v1.version,
      amendmentReason: "Add Team Member as co-author",
      proposedAuthors: [
        { userId: OWNER, order: 1, displayName: "Project Owner", email: "owner@example.edu", affiliation: "FPT University", corresponding: true, creditRoles: ["CONCEPTUALIZATION"] },
        { userId: MEMBER, order: 2, displayName: "Team Member", email: "member@example.edu", affiliation: "FPT University", corresponding: false, creditRoles: ["METHODOLOGY"] },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    const current = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(current.declarationHistory?.map(h => [h.version, h.isCurrent])).toEqual([[2, true], [1, false]]);
    expect(current.isHistoricalDeclaration).toBeUndefined();

    const historical = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, v1.checkId!);
    expect(historical.version).toBe(1);
    expect(historical.status).toBe("SUPERSEDED");
    expect(historical.isHistoricalDeclaration).toBe(true);
    expect(historical.viewerCanManage).toBe(false);
    expect(historical.viewerCanDecide).toBe(false);
    expect(historical.proposedAuthors).toHaveLength(1);
    expect(v2.version).toBe(2);
  });

  it("preserves full chronological exchange replies and redacts sensitive exchange/omission details for unrelated co-authors", async () => {
    const MEMBER_C = "10000000-0000-4000-8000-000000000009";
    const { tx } = buildMockTx({ activeMentor: true });
    tx.projectMember.findMany.mockResolvedValue([
      { userId: OWNER, status: "ACTIVE" },
      { userId: MEMBER, status: "ACTIVE" },
      { userId: MEMBER_C, status: "ACTIVE" },
    ]);
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });

    const v1 = await manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
      proposedAuthors: [
        { userId: OWNER, order: 1, displayName: "Project Owner", email: "owner@example.edu", affiliation: "FPT University", corresponding: true, creditRoles: ["CONCEPTUALIZATION"] },
        { userId: MEMBER, order: 2, displayName: "Team Member", email: "member@example.edu", affiliation: "FPT University", corresponding: false, creditRoles: ["METHODOLOGY"] },
        { userId: MEMBER_C, order: 3, displayName: "Third Author", email: "c@example.edu", affiliation: "FPT University", corresponding: false, creditRoles: ["SOFTWARE"] },
      ],
      acknowledgements: [],
      omittedContributors: [],
    });

    await manuscriptAttributionService.decideAttributionCheck(PROJECT_ID, MEMBER, MANUSCRIPT_ID, v1.checkId!, {
      decision: "CLARIFY",
      note: "Private concern about my methodology role.",
      expectedDecisionId: null,
    });
    await manuscriptAttributionService.replyToClarification(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
      targetUserId: MEMBER,
      reply: "First owner explanation.",
    });
    // Same responder (OWNER) cannot spam a second reply on the same feedback round
    await expect(
      manuscriptAttributionService.replyToClarification(PROJECT_ID, OWNER, MANUSCRIPT_ID, v1.checkId!, {
        targetUserId: MEMBER,
        reply: "Duplicate owner reply.",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    // Neutral active MENTOR can still add 1 independent reply
    await manuscriptAttributionService.replyToClarification(PROJECT_ID, MENTOR, MANUSCRIPT_ID, v1.checkId!, {
      targetUserId: MEMBER,
      reply: "Mentor follow-up explanation.",
    });

    // Owner, affected member, and active mentor see full chronological thread (both replies!)
    for (const viewer of [OWNER, MEMBER, MENTOR]) {
      const view = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, viewer, MANUSCRIPT_ID, SNAPSHOT_ID);
      expect(view.clarificationReplies?.map(r => r.reply)).toEqual([
        "First owner explanation.",
        "Mentor follow-up explanation.",
      ]);
      expect(view.proposedAuthors.find(a => a.userId === MEMBER)?.decisionNote).toContain("Private concern");
    }

    // Unrelated co-author MEMBER_C sees status CLARIFY, NOT private note or replies
    const cView = await manuscriptAttributionService.getAttributionCheck(PROJECT_ID, MEMBER_C, MANUSCRIPT_ID, SNAPSHOT_ID);
    expect(cView.proposedAuthors.find(a => a.userId === MEMBER)?.decision).toBe("CLARIFY");
    expect(cView.proposedAuthors.find(a => a.userId === MEMBER)?.decisionNote).toBeNull();
    expect(cView.proposedAuthors.find(a => a.userId === MEMBER)?.clarificationReply).toBeUndefined();
    expect(cView.clarificationReplies).toBeUndefined();
    expect(cView.decisions.find(d => d.userId === MEMBER)?.note).toBe("");
    expect(JSON.stringify(cView.unresolvedDisputes)).not.toContain("Private concern");
  });

  it("blocks saving an authorship declaration when LaTeX compilation failed with no successful PDF", async () => {
    const { tx } = buildMockTx();
    tx.manuscriptCompilation.count.mockImplementation(
      ({ where }: { where: { status: string | { in: string[] } } }) =>
        Promise.resolve(where.status === "SUCCESS" ? 0 : 1),
    );
    mockGetPrisma.mockReturnValue({ $transaction: (cb: (client: unknown) => unknown) => cb(tx) });

    await expect(
      manuscriptAttributionService.saveAttributionCheck(PROJECT_ID, OWNER, MANUSCRIPT_ID, SNAPSHOT_ID, {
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
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
