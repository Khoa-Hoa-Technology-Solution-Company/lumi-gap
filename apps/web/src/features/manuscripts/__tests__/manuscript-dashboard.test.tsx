// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ManuscriptSummary } from "@trend/shared-types";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  listDeleted: vi.fn(),
  create: vi.fn(),
  openChat: vi.fn(),
  githubOpen: false,
  pdfOpen: false,
}));

vi.mock("../manuscripts.api", () => ({
  manuscriptsApi: {
    list: mocks.list,
    listDeleted: mocks.listDeleted,
    create: mocks.create,
  },
}));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string, values?: Record<string, string | number>) =>
      values ? key.replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k] ?? "")) : key,
  }),
}));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: "u-owner" } }),
}));
vi.mock("@/features/projects/stores/quick-chat-store", () => ({
  useQuickChatStore: {
    getState: () => ({ openChat: mocks.openChat }),
  },
}));
vi.mock("@/features/projects/components/workspace-common", () => ({
  canLeaveWorkspace: async () => true,
  useUnsavedWorkspace: vi.fn(),
}));
vi.mock("../manuscript-github", () => ({
  ManuscriptGithub: ({ open }: { open?: boolean }) =>
    open ? <div role="dialog" data-testid="github-dialog">GitHub source sync</div> : null,
}));
vi.mock("../manuscript-pdf-import", () => ({
  ImportManuscriptPdf: ({ open }: { open?: boolean }) =>
    open ? <div role="dialog" data-testid="pdf-dialog">PDF to LaTeX</div> : null,
}));

import { ManuscriptsPanel } from "../manuscripts-panel";

const sampleRows: ManuscriptSummary[] = [
  {
    id: "m-shared",
    projectId: "proj-1",
    title: "Collaborative Clinical Evidence Study",
    description: "Main empirical manuscript.",
    documentType: "RESEARCH_PAPER",
    template: "IEEE_CONFERENCE",
    version: 10,
    mainFileId: "f1",
    archived: false,
    createdAt: "2026-11-01T08:00:00.000Z",
    updatedAt: "2026-11-28T16:00:00.000Z",
    canWrite: true,
    canDelete: false,
    latestFeedback: {
      snapshotId: "snap-10",
      snapshotLabel: "Round 1 draft",
      requestedAt: "2026-11-25T10:00:00.000Z",
      status: "RESPONDED",
    },
    governance: {
      ownershipScope: "COLLABORATIVE",
      createdBy: { id: "u-owner", name: "Alice Nguyen" },
      contributors: [
        { id: "u-owner", name: "Alice Nguyen" },
        { id: "u-2", name: "Bao Tran" },
        { id: "u-3", name: "Cuong Le" },
      ],
      contributorCount: 3,
      snapshotCount: 4,
      submissionCount: 1,
      reviewThreadCount: 1,
      commentCount: 5,
      hasReviewsOrSubmissions: true,
      remoteBinding: { provider: "GITHUB", repository: "lab/clinical-paper", branch: "main" },
      canArchive: true,
      canUnarchive: false,
      canRestore: false,
      deleteBlockedReason: "HAS_SUBMISSIONS_OR_REVIEWS",
      requiresCoAuthorApprovalForDelete: false,
      approvalStatus: "PROTECTED_RECORD",
    },
  },
  {
    id: "m-personal",
    projectId: "proj-1",
    title: "Appendix Notes",
    description: "Personal scratchpad.",
    documentType: "TECHNICAL_REPORT",
    template: "REPORT",
    version: 2,
    mainFileId: "f2",
    archived: false,
    createdAt: "2026-11-10T08:00:00.000Z",
    updatedAt: "2026-11-20T09:00:00.000Z",
    canWrite: true,
    canDelete: true,
    governance: {
      ownershipScope: "PERSONAL_DRAFT",
      createdBy: { id: "u-owner", name: "Alice Nguyen" },
      contributors: [{ id: "u-owner", name: "Alice Nguyen" }],
      contributorCount: 1,
      snapshotCount: 1,
      submissionCount: 0,
      reviewThreadCount: 0,
      commentCount: 0,
      hasReviewsOrSubmissions: false,
      remoteBinding: null,
      canArchive: true,
      canUnarchive: false,
      canRestore: false,
      deleteBlockedReason: null,
      requiresCoAuthorApprovalForDelete: false,
      approvalStatus: "NOT_APPLICABLE",
    },
  },
  {
    id: "m-archived",
    projectId: "proj-1",
    title: "Archived Thesis Proposal",
    description: "Frozen historical version.",
    documentType: "THESIS",
    template: "THESIS",
    version: 7,
    mainFileId: "f3",
    archived: true,
    archivedAt: "2026-11-05T12:00:00.000Z",
    createdAt: "2026-10-01T08:00:00.000Z",
    updatedAt: "2026-11-05T12:00:00.000Z",
    canWrite: false,
    canDelete: false,
    governance: {
      ownershipScope: "COLLABORATIVE",
      createdBy: { id: "u-owner", name: "Alice Nguyen" },
      contributors: [
        { id: "u-owner", name: "Alice Nguyen" },
        { id: "u-2", name: "Bao Tran" },
      ],
      contributorCount: 2,
      snapshotCount: 3,
      submissionCount: 0,
      reviewThreadCount: 0,
      commentCount: 2,
      hasReviewsOrSubmissions: false,
      remoteBinding: null,
      canArchive: false,
      canUnarchive: true,
      canRestore: false,
      deleteBlockedReason: "COLLABORATIVE_MANUSCRIPT",
      requiresCoAuthorApprovalForDelete: true,
      approvalStatus: "REQUIRES_COAUTHOR_APPROVAL",
    },
  },
];

describe("ManuscriptsPanel redesigned dashboard", () => {
  let host: HTMLDivElement;
  let root: Root;
  let client: QueryClient;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.list.mockResolvedValue(sampleRows);
    mocks.listDeleted.mockResolvedValue([]);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    client.clear();
    vi.resetAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderPanel(readOnly = false) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <ManuscriptsPanel projectId="proj-1" readOnly={readOnly} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise(r => setTimeout(r, 25));
    });
  }

  it("keeps only Import manuscript and Create manuscript in the header, puts GitHub in Import menu, and shows truthful linked metadata", async () => {
    await renderPanel();
    expect(host.querySelector(".writing-section-badge")).toBeNull();
    expect(host.querySelector("h2")?.textContent).toBe("Manuscripts");
    expect(host.querySelector('button[aria-label="GitHub"]')).toBeNull();

    const headerButtons = [...host.querySelectorAll<HTMLButtonElement>(".writing-section-heading .writing-actions > button")];
    expect(headerButtons).toHaveLength(2);

    const importTrigger = headerButtons.find(b => b.textContent?.includes("Import manuscript"))!;
    expect(importTrigger).toBeDefined();
    await act(async () => {
      importTrigger.focus();
      importTrigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    const items = [...document.querySelectorAll('[role="menuitem"]')].map(el => el.textContent?.trim());
    expect(items).toEqual(["Import source ZIP", "PDF to LaTeX", "Import from GitHub"]);

    const githubItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(el =>
      el.textContent?.includes("Import from GitHub"),
    )!;
    await act(async () => githubItem.click());
    expect(document.querySelector('[data-testid="github-dialog"]')).not.toBeNull();

    // Linked manuscript shows one small metadata line with repo + Linked (never "Synced").
    const sharedRow = [...host.querySelectorAll(".writing-doc-row")].find(row =>
      row.textContent?.includes("Collaborative Clinical Evidence Study"),
    )!;
    const githubMeta = sharedRow.querySelector(".writing-doc-github-meta");
    expect(githubMeta?.textContent).toContain("lab/clinical-paper");
    expect(githubMeta?.textContent).toContain("Linked");
    expect(githubMeta?.textContent).not.toContain("Synced");

    // Unlinked manuscripts show no GitHub metadata.
    const personalRow = [...host.querySelectorAll(".writing-doc-row")].find(row =>
      row.textContent?.includes("Appendix Notes"),
    )!;
    expect(personalRow.querySelector(".writing-doc-github-meta")).toBeNull();
  });

  it("renders recently updated continuation bar, truthful attribution semantics, feedback snapshot links, and Integrity links", async () => {
    await renderPanel();
    const recent = host.querySelector(".writing-recent-bar")!;
    expect(recent).not.toBeNull();
    expect(recent.textContent).toContain("Recently updated");
    expect(recent.textContent).toContain("Collaborative Clinical Evidence Study");
    expect(recent.textContent).toContain("Continue writing");

    // Personal draft uses "Created by" instead of falsely labeling as "Author"
    const personalRow = [...host.querySelectorAll(".writing-doc-row")].find(row =>
      row.textContent?.includes("Appendix Notes"),
    )!;
    expect(personalRow.textContent).toContain("Created by: Alice Nguyen");
    expect(personalRow.textContent).not.toContain("Author:");

    // Feedback link preserves exact snapshot association
    const feedbackLink = host.querySelector<HTMLAnchorElement>(".writing-feedback-link")!;
    expect(feedbackLink.getAttribute("href")).toBe("/projects/proj-1/manuscripts/m-shared?snapshot=snap-10");
    expect(feedbackLink.textContent).toContain("Round 1 draft");

    // Integrity Center remains accessible with compact label
    const integrityLinks = host.querySelectorAll<HTMLAnchorElement>(".writing-integrity-link");
    expect(integrityLinks).toHaveLength(3);
    expect(integrityLinks[0]!.getAttribute("href")).toBe("/projects/proj-1/manuscripts/m-shared/integrity");

    // Team discussion button opens chat with exact snapshot context
    const sharedChatBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Team discussion"]')!;
    await act(async () => sharedChatBtn.click());
    expect(mocks.openChat).toHaveBeenCalledWith("proj-1", { kind: "MANUSCRIPT_SNAPSHOT", id: "snap-10" });
  });

  it("filters by search, scope, and document type, reports result counts, and resets cleanly", async () => {
    await renderPanel();
    expect(host.querySelectorAll(".writing-doc-row")).toHaveLength(3);
    expect(host.querySelector(".writing-result-count")?.textContent).toContain("3 manuscripts");

    const personalBtn = [...host.querySelectorAll<HTMLButtonElement>(".writing-scope-segment button")].find(b =>
      b.textContent === "Personal drafts",
    )!;
    await act(async () => personalBtn.click());
    expect(host.querySelectorAll(".writing-doc-row")).toHaveLength(1);
    expect(host.querySelector(".writing-doc-title")?.textContent).toBe("Appendix Notes");
    expect(host.querySelector(".writing-result-count")?.textContent).toContain("Showing 1 of 3 manuscripts");

    const resetBtn = host.querySelector<HTMLButtonElement>(".writing-reset-btn")!;
    await act(async () => resetBtn.click());
    expect(host.querySelectorAll(".writing-doc-row")).toHaveLength(3);
  });

  it("shows View manuscript instead of Continue writing for read-only projects and hides creation/import actions", async () => {
    await renderPanel(true);
    expect(host.querySelector(".writing-recent-bar")?.textContent).toContain("View manuscript");
    expect(host.querySelector(".writing-recent-bar")?.textContent).not.toContain("Continue writing");
    expect(host.querySelector('button[aria-label="GitHub"]')).toBeNull();
    expect(host.textContent).not.toContain("Import manuscript");
    expect(host.querySelectorAll(".writing-open-doc-btn")[0]?.textContent).toBe("View");
  });
});
