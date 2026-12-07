// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScreeningWorkspaceSummary } from "@trend/shared-types";
import { MyWorkView } from "../components/my-work-view";
import { ResearchEvidence } from "../components/research-evidence";
import { buildEvidenceParams, buildPaperEvidenceIntent } from "../utils/literature-navigation";

const mocks = vi.hoisted(() => ({
  workspaceSummary: vi.fn(),
  evidenceWorkspace: vi.fn(),
  evidence: vi.fn(),
  matrixCriteria: vi.fn().mockResolvedValue([]),
  suggestions: vi.fn().mockResolvedValue({ items: [] }),
  paperAnalysis: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/i18n", async () => {
  const { vietnameseWorkspaceI18n } = await import("./workspace-ui-locale");
  return { useI18n: vietnameseWorkspaceI18n };
});

vi.mock("../api/screening.api", () => ({ screeningApi: { workspaceSummary: mocks.workspaceSummary } }));
vi.mock("../api/project-research.api", () => ({
  researchApi: {
    evidenceWorkspace: mocks.evidenceWorkspace,
    evidence: mocks.evidence,
    matrixCriteria: mocks.matrixCriteria,
    suggestions: mocks.suggestions,
    paperAnalysis: mocks.paperAnalysis,
  },
}));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: Object.assign((select: (s: { user: { id: string } }) => unknown) => select({ user: { id: "u1" } }), {
    getState: () => ({ user: { id: "u1" } }),
  }),
}));
vi.mock("../components/screening-discussion-unread", () => ({ ScreeningDiscussionUnread: () => null }));
vi.mock("../components/screening-adjudication", () => ({ ScreeningAdjudicationDialog: () => null }));
vi.mock("../components/workspace-common", () => ({
  WorkspaceLoading: () => <div>Loading…</div>,
  WorkspaceError: () => <div>Error</div>,
  useUnsavedWorkspace: () => {},
  canLeaveWorkspace: async () => true,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("Accepted Papers workflow (P0)", () => {
  it("opens reading context on Xem bài báo, preserves history action, renders dynamic CTAs and distinguishes body vs bib-only citations", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const summary: ScreeningWorkspaceSummary = {
      myActiveClaims: [],
      pendingConsensus: [],
      pendingAdjudications: [],
      myProposalsCount: 0,
      recentProposals: [],
      eligibleQueueCount: 0,
      nextEligiblePaperId: null,
      discoveryGoal: { enabled: false, target: 0, period: "WEEKLY", paused: false, currentCount: 0, remaining: 0 },
      capacityAdvice: { queueStatus: "NORMAL", message: "" },
      acceptedPapers: [
        {
          paperId: "p-not-started",
          roundId: "r-1",
          title: "Paper Not Started",
          authors: ["Alice Smith", "Bob Jones"],
          publicationYear: 2025,
          journalName: "Nature AI",
          phase: "TITLE_ABSTRACT",
          acceptedAt: "2026-12-01T10:00:00Z",
          isAdjudicated: false,
          resolverName: null,
          evidenceSummary: { status: "NOT_STARTED", extractionCount: 0, verifiedCount: 0, eligible: true },
          manuscriptCitationCount: 0,
          bibliographyManuscriptCount: 1,
          citedInManuscripts: [{ id: "m-1", title: "Draft Alpha", citationKey: "smith2025", inBib: true, citedInTex: false }],
        },
        {
          paperId: "p-completed",
          roundId: "r-2",
          title: "Paper Verified Evidence",
          authors: ["Carol Lee"],
          publicationYear: 2024,
          journalName: "IEEE Access",
          phase: "FULL_TEXT",
          acceptedAt: "2026-12-02T10:00:00Z",
          isAdjudicated: true,
          resolverName: "Dr. Reviewer",
          evidenceSummary: { status: "COMPLETED", extractionCount: 3, verifiedCount: 2, eligible: true },
          manuscriptCitationCount: 1,
          bibliographyManuscriptCount: 0,
          citedInManuscripts: [{ id: "m-2", title: "Main Paper", citationKey: "lee2024", inBib: true, citedInTex: true }],
          usageSummary: { gapCount: 1, analysisSetCount: 2, synthesisCount: 1 },
        },
      ],
    };
    mocks.workspaceSummary.mockResolvedValue(summary);

    const onOpenPaper = vi.fn();
    const onOpenEvidence = vi.fn();
    const onSwitchView = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={client}>
            <MyWorkView
              projectId="proj-1"
              readOnly={false}
              onOpenPaper={onOpenPaper}
              onOpenEvidence={onOpenEvidence}
              onSwitchView={onSwitchView}
            />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });
    await act(async () => { await new Promise(r => setTimeout(r, 15)); });

    // Switch to Accepted tab
    const acceptedTab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')][2]!;
    await act(async () => { acceptedTab.click(); });

    expect(host.textContent).toContain("Dùng các bài đã chọn để phân tích");

    // List-level CTA: Mở trong Thư viện -> library filtered to INCLUDED
    const openLibBtn = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Mở trong Thư viện"))!;
    expect(openLibBtn).toBeDefined();
    await act(async () => { openLibBtn.click(); });
    expect(onSwitchView).toHaveBeenCalledWith("library", { status: "INCLUDED" });

    const articles = [...host.querySelectorAll("article")];
    expect(articles).toHaveLength(2);

    // Card 1: NOT_STARTED -> Phân tích bằng chứng + .bib-only distinction
    expect(articles[0]!.textContent).toContain("Trong danh mục tài liệu của “Draft Alpha” · Chưa trích dẫn trong nội dung");
    expect(articles[0]!.textContent).not.toContain("Đã trích dẫn trong");
    const analyzeBtn = [...articles[0]!.querySelectorAll("button")].find(b => b.textContent?.includes("Phân tích bằng chứng"))!;
    await act(async () => { analyzeBtn.click(); });
    expect(onOpenEvidence).toHaveBeenCalledWith("p-not-started", "NOT_STARTED");

    // Xem bài báo opens section: "reading" (NOT "history")
    const viewPaperBtn = [...articles[0]!.querySelectorAll("button")].find(b => b.textContent?.includes("Xem bài báo"))!;
    await act(async () => { viewPaperBtn.click(); });
    expect(onOpenPaper).toHaveBeenCalledWith("p-not-started", { roundId: "r-1", section: "reading" });

    // Lịch sử đánh giá opens section: "history" preserving roundId
    const historyBtn = [...articles[0]!.querySelectorAll("button")].find(b => b.textContent?.includes("Lịch sử đánh giá"))!;
    await act(async () => { historyBtn.click(); });
    expect(onOpenPaper).toHaveBeenCalledWith("p-not-started", { roundId: "r-1", section: "history" });

    // Card 2: COMPLETED -> Xem minh chứng + verified count + body citation + usage
    expect(articles[1]!.textContent).toContain("Minh chứng đã kiểm chứng: 2/3");
    expect(articles[1]!.textContent).toContain("1 Research Gap · Tổng hợp: 1 · Bộ phân tích: 2");
    expect(articles[1]!.textContent).toContain("Đã trích dẫn trong “Main Paper”");
    const viewEvBtn = [...articles[1]!.querySelectorAll("button")].find(b => b.textContent?.includes("Xem minh chứng"))!;
    await act(async () => { viewEvBtn.click(); });
    expect(onOpenEvidence).toHaveBeenCalledWith("p-completed", "COMPLETED");
  });

  it("canonical evidence navigation distinguishes view-paper from create-extraction and respects readOnly", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

    // Helper contract
    const completedParams = buildEvidenceParams(undefined, buildPaperEvidenceIntent("p-1", "COMPLETED", false, "library"));
    expect(completedParams.get("paper")).toBe("p-1");
    expect(completedParams.get("extract")).toBeNull();
    expect(completedParams.get("from")).toBe("library");

    const notStartedWritable = buildEvidenceParams(undefined, buildPaperEvidenceIntent("p-1", "NOT_STARTED", false, "my-work"));
    expect(notStartedWritable.get("extract")).toBe("p-1");
    expect(notStartedWritable.get("paper")).toBe("p-1");

    const inProgressWritable = buildEvidenceParams(undefined, buildPaperEvidenceIntent("p-1", "IN_PROGRESS", false, "my-work"));
    expect(inProgressWritable.get("extract")).toBe("p-1");
    expect(inProgressWritable.get("paper")).toBe("p-1");

    const aiSuggestedWritable = buildEvidenceParams(undefined, buildPaperEvidenceIntent("p-1", "AI_SUGGESTED", false, "my-work"));
    expect(aiSuggestedWritable.get("extract")).toBe("p-1");
    expect(aiSuggestedWritable.get("paper")).toBe("p-1");

    const notStartedReadOnly = buildEvidenceParams(undefined, buildPaperEvidenceIntent("p-1", "NOT_STARTED", true, "my-work"));
    expect(notStartedReadOnly.get("extract")).toBeNull();
    expect(notStartedReadOnly.get("paper")).toBe("p-1");

    // ResearchEvidence with ?paper=p-1 auto-expands existing extractions WITHOUT opening create editor
    mocks.evidenceWorkspace.mockResolvedValue({
      items: [
        {
          paperId: "p-1",
          title: "Verified Study",
          publicationYear: 2024,
          eligible: true,
          extractionCount: 1,
          verifiedCount: 1,
          questions: [],
          entries: [{ id: "ev-1", version: 1, claim: "Found 20% gain", methodology: "RCT", limitations: "Small N", origin: "HUMAN", verificationStatus: "VERIFIED", sourceScope: "FULL_TEXT" }],
        },
      ],
      questions: [],
      themes: [],
      total: 1,
      hasNext: false,
    });
    mocks.evidence.mockResolvedValue({
      items: [{ id: "ev-1", paperId: "p-1", version: 1, claim: "Found 20% gain", quotation: "20% gain", locator: "p.3", context: "", methodology: "RCT", population: "", results: "", limitations: "Small N", themes: [], origin: "HUMAN", reviewState: "ACCEPTED", verificationStatus: "VERIFIED", sourceSnapshot: {}, extractedById: "u1", extractedByName: "Alice" }],
      hasNext: false,
    });

    function Probe() {
      const loc = useLocation();
      return <span data-testid="loc">{loc.search}</span>;
    }

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/projects/proj-1?tab=papers&view=evidence&paper=p-1"]}>
          <QueryClientProvider client={client}>
            <Probe />
            <ResearchEvidence projectId="proj-1" readOnly={false} />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });
    await act(async () => { await new Promise(r => setTimeout(r, 25)); });

    expect(mocks.evidenceWorkspace).toHaveBeenCalledWith("proj-1", expect.objectContaining({ paperId: "p-1", eligibility: "ALL" }));
    expect(host.textContent).toContain("Trích xuất của bài báo");
    expect(host.textContent).toContain("Found 20% gain");
    // Must NOT have opened create editor
    expect(host.querySelector("form.evidence-editor")).toBeNull();
  });
});
