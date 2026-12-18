import { describe, expect, it, vi, beforeEach } from "vitest";
import { getProjectPurgeHoldStatus, purgeProjectRecord } from "../src/modules/projects/project-purge.js";
import { reconcileManuscriptSnapshotAuthors } from "../src/modules/workspaces/manuscript-author-reconciliation.js";
import type { ProposedManuscriptAuthor } from "@trend/shared-types";

function makeAuthor(overrides: Partial<ProposedManuscriptAuthor> = {}): ProposedManuscriptAuthor {
  return {
    userId: "00000000-0000-4000-8000-000000000001",
    name: "Nguyễn Văn An",
    displayName: "Nguyễn Văn An",
    order: 1,
    creditRoles: ["WRITING_ORIGINAL_DRAFT"],
    rationale: "Lead author",
    ...overrides,
  };
}

describe("Project Purge Evidence Preservation Hold", () => {
  const projectId = "00000000-0000-4000-8000-000000000111";

  it("blocks permanent deletion when an open integrity case exists", async () => {
    const tx = {
      researchIntegrityCase: {
        findMany: vi.fn().mockResolvedValue([
          { id: "case-1", status: "REPORTED", preservedSnapshot: null },
        ]),
      },
      manuscriptAttributionCheck: {
        count: vi.fn().mockResolvedValue(0),
      },
      $executeRawUnsafe: vi.fn(),
      auditLog: { create: vi.fn() },
      project: { delete: vi.fn() },
    };

    const hold = await getProjectPurgeHoldStatus(tx as never, projectId);
    expect(hold.blocked).toBe(true);
    expect(hold.openCaseCount).toBe(1);

    await expect(
      purgeProjectRecord(tx as never, projectId, "actor-1", { trigger: "OWNER_MANUAL_AFTER_RETENTION" }),
    ).rejects.toThrow(/evidence preservation hold/i);
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
    expect(tx.project.delete).not.toHaveBeenCalled();
  });

  it("blocks permanent deletion when a resolved case still has an active admin evidence hold", async () => {
    const tx = {
      researchIntegrityCase: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "case-2",
            status: "RESOLVED",
            preservedSnapshot: { evidenceHold: { active: true, reason: "Institutional inquiry pending" } },
          },
        ]),
      },
      manuscriptAttributionCheck: {
        count: vi.fn().mockResolvedValue(0),
      },
    };

    const hold = await getProjectPurgeHoldStatus(tx as never, projectId);
    expect(hold.blocked).toBe(true);
    expect(hold.activeHoldCount).toBe(1);
    expect(hold.openCaseCount).toBe(0);
  });

  it("blocks permanent deletion when a pending appeal or disputed attribution check exists", async () => {
    const tx = {
      researchIntegrityCase: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "case-3",
            status: "RESOLVED",
            preservedSnapshot: {
              evidenceHold: { active: false },
              appeals: [{ id: "app-1", status: "PENDING" }],
            },
          },
        ]),
      },
      manuscriptAttributionCheck: {
        count: vi.fn().mockResolvedValue(1),
      },
    };

    const hold = await getProjectPurgeHoldStatus(tx as never, projectId);
    expect(hold.blocked).toBe(true);
    expect(hold.pendingAppealCount).toBe(1);
    expect(hold.disputedAttributionCount).toBe(1);
  });

  it("allows permanent deletion only when no open cases, holds, appeals, or disputes remain", async () => {
    const tx = {
      researchIntegrityCase: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "case-4",
            status: "CLOSED",
            preservedSnapshot: {
              evidenceHold: { active: false },
              appeals: [{ id: "app-2", status: "UPHELD" }],
            },
          },
        ]),
      },
      manuscriptAttributionCheck: {
        count: vi.fn().mockResolvedValue(0),
      },
      $executeRawUnsafe: vi.fn().mockResolvedValue(0),
      auditLog: { create: vi.fn().mockResolvedValue({}) },
      project: { delete: vi.fn().mockResolvedValue({}) },
    };

    const hold = await getProjectPurgeHoldStatus(tx as never, projectId);
    expect(hold.blocked).toBe(false);

    await purgeProjectRecord(tx as never, projectId, "actor-1", { trigger: "RETENTION_WORKER_AUTO_PURGE" });
    expect(tx.project.delete).toHaveBeenCalledWith({ where: { id: projectId } });
  });
});

describe("Manuscript LaTeX Author Reconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns MATCHED when LaTeX \\author{} matches declared authors including diacritics", () => {
    const result = reconcileManuscriptSnapshotAuthors({
      manifest: {
        files: [
          {
            path: "main.tex",
            text: `
              \\title{Research Study}
              \\author{Nguyen Van An\\thanks{Equal contribution} \\and Tran Thi Binh\\inst{1}}
              \\begin{document}\\maketitle\\end{document}
            `,
          },
        ],
      },
      proposedAuthors: [
        makeAuthor({ userId: "u1", displayName: "Nguyễn Văn An", name: "Nguyễn Văn An", order: 1 }),
        makeAuthor({ userId: "u2", displayName: "Trần Thị Bình", name: "Trần Thị Bình", order: 2 }),
      ],
    });

    expect(result.status).toBe("MATCHED");
    expect(result.missingDeclaredAuthors).toEqual([]);
    expect(result.unlistedManuscriptAuthors).toEqual([]);
  });

  it("returns MISMATCH when a declared author is omitted or an unlisted name appears in LaTeX", () => {
    const result = reconcileManuscriptSnapshotAuthors({
      manifest: {
        files: [
          {
            path: "main.tex",
            text: `\\author{Nguyen Van An \\and Ghost Unlisted Author}`,
          },
        ],
      },
      proposedAuthors: [
        makeAuthor({ userId: "u1", displayName: "Nguyễn Văn An", name: "Nguyễn Văn An", order: 1 }),
        makeAuthor({ userId: "u2", displayName: "TS. Lê Minh Quân", name: "TS. Lê Minh Quân", order: 2 }),
      ],
    });

    expect(result.status).toBe("MISMATCH");
    expect(result.missingDeclaredAuthors).toContain("TS. Lê Minh Quân");
    expect(result.unlistedManuscriptAuthors).toContain("Ghost Unlisted Author");
  });

  it("returns DOUBLE_BLIND_CONFIRMED for anonymous submissions or doubleBlind policy", () => {
    const viaMacro = reconcileManuscriptSnapshotAuthors({
      manifest: {
        files: [{ path: "main.tex", text: `\\author{Anonymous Author(s)}` }],
      },
      proposedAuthors: [makeAuthor()],
    });
    expect(viaMacro.status).toBe("DOUBLE_BLIND_CONFIRMED");
    expect(viaMacro.doubleBlind).toBe(true);

    const viaPolicy = reconcileManuscriptSnapshotAuthors({
      manifest: {
        files: [{ path: "main.tex", text: `\\section{Intro}` }],
      },
      proposedAuthors: [makeAuthor()],
      doubleBlindPolicy: true,
    });
    expect(viaPolicy.status).toBe("DOUBLE_BLIND_CONFIRMED");
    expect(viaPolicy.doubleBlind).toBe(true);
  });

  it("returns MANUAL_REVIEW_REQUIRED (never MATCHED) when template has no parseable \\author macro", () => {
    const result = reconcileManuscriptSnapshotAuthors({
      manifest: {
        files: [{ path: "main.tex", text: `\\documentclass{article}\\begin{document}Hello\\end{document}` }],
      },
      proposedAuthors: [makeAuthor()],
    });

    expect(result.status).toBe("MANUAL_REVIEW_REQUIRED");
    expect(result.status).not.toBe("MATCHED");
  });
});
