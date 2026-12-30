// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ResearchLiterature } from "../components/research-literature";
import { buildLiteratureViewParams, resolvePrimaryLiteratureTab } from "../utils/literature-navigation";

const navMocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  board: vi.fn(),
  matrix: vi.fn(),
  limitations: vi.fn(),
  evidenceWorkspace: vi.fn(),
  library: vi.fn(),
  evidence: vi.fn(),
  questions: vi.fn(),
}));

vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("@/services/confirmation", () => ({ confirmUnsavedChanges: navMocks.confirm }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (s: { user: { id: string } }) => unknown) => select({ user: { id: "actor" } }) }));

vi.mock("../components/my-work-view", () => ({
  MyWorkView: ({ onOpenAnalysis }: { onOpenAnalysis: (id: string) => void }) => (
    <div>MY_WORK_VIEW<button onClick={() => onOpenAnalysis("chosen")}>Open selected paper</button></div>
  ),
}));
vi.mock("../components/screening-queue-view", () => ({ ScreeningQueueView: () => <div>SCREENING_QUEUE_VIEW</div> }));
vi.mock("../components/my-proposals-view", () => ({ MyProposalsView: () => <div>MY_PROPOSALS_VIEW</div> }));
vi.mock("../components/collaborative-library", () => ({ CollaborativeLibrary: () => <div>COLLABORATIVE_LIBRARY_VIEW</div> }));
vi.mock("../components/screening-workspace", () => ({ ScreeningWorkspace: () => <div>SCREENING_WORKSPACE_VIEW</div> }));
vi.mock("../components/research-evidence", () => ({ ResearchEvidence: () => <div>RESEARCH_EVIDENCE_VIEW</div> }));
vi.mock("../components/reading-paper-modal", () => ({
  ReadingPaperModal: ({ paperId }: { paperId: string }) => <div>READING_MODAL:{paperId}</div>,
}));

vi.mock("../api/screening.api", () => ({ screeningApi: { board: navMocks.board } }));

vi.mock("../api/project-research.api", () => ({
  researchApi: {
    matrix: navMocks.matrix,
    limitations: navMocks.limitations,
    evidenceWorkspace: navMocks.evidenceWorkspace,
    library: navMocks.library,
    evidence: navMocks.evidence,
    questions: navMocks.questions,
  },
}));

let root: Root, container: HTMLDivElement, client: QueryClient;

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="loc">{location.search}</output>;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function renderPath(path: string, children: ReactNode = <div>ORGANIZE_FALLBACK</div>, readOnly = false) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter key={path} initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ResearchLiterature projectId="proj-1" readOnly={readOnly}>
            {children}
          </ResearchLiterature>
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
}

function primaryTabs() {
  return [...document.querySelectorAll<HTMLButtonElement>('.papers-primary-tabs [role="tab"]')];
}

function selectedTabLabels(selector: string) {
  return [...document.querySelectorAll<HTMLButtonElement>(`${selector} [role="tab"][aria-selected="true"]`)]
    .map((el) => el.textContent?.trim());
}

async function clickTab(selector: string, label: string) {
  const target = [...document.querySelectorAll<HTMLButtonElement>(selector)]
    .find((btn) => btn.textContent?.includes(label));
  expect(target, label).toBeDefined();
  await act(async () => {
    target!.click();
  });
  await settle();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  sessionStorage.clear();
  navMocks.confirm.mockResolvedValue(true);
  navMocks.board.mockResolvedValue({ items: [], total: 0, hasNext: false });
  navMocks.matrix.mockResolvedValue({ canEdit: true, criteria: [], rows: [], total: 0, truncated: false, questions: [], themes: [] });
  navMocks.limitations.mockResolvedValue({ canEdit: true, ungrouped: [], items: [] });
  navMocks.evidenceWorkspace.mockResolvedValue({ items: [], questions: [], total: 0 });
  navMocks.library.mockResolvedValue({ items: [], total: 0 });
  navMocks.evidence.mockResolvedValue({ items: [], total: 0 });
  navMocks.questions.mockResolvedValue([]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("resolves primary tabs correctly across all view URL values", () => {
  expect(resolvePrimaryLiteratureTab(undefined)).toBe("my-work");
  expect(resolvePrimaryLiteratureTab("my-work")).toBe("my-work");
  expect(resolvePrimaryLiteratureTab("queue")).toBe("queue");
  expect(resolvePrimaryLiteratureTab("my-proposals")).toBe("queue");
  expect(resolvePrimaryLiteratureTab("screening")).toBe("queue");
  expect(resolvePrimaryLiteratureTab("library")).toBe("library");
  expect(resolvePrimaryLiteratureTab("organize")).toBe("library");
  expect(resolvePrimaryLiteratureTab("clusters")).toBe("analysis");
  const switched = buildLiteratureViewParams(new URLSearchParams("tab=papers&view=queue&paper=p1&round=r1&section=s1"), "clusters");
  expect(switched.get("tab")).toBe("papers");
  expect(switched.get("view")).toBe("clusters");
  expect(switched.get("paper")).toBeNull();
  expect(switched.get("round")).toBeNull();
  expect(switched.get("section")).toBeNull();
});

it.each(["my-work", "queue", "my-proposals", "screening", "library", "clusters"])(
  "keeps the mentor composer and its helper text out of the %s literature view",
  async view => {
    await renderPath("/projects/proj-1?tab=papers&view=" + view);
    expect(container.querySelector('a[href*="guidanceCompose=1"]')).toBeNull();
    expect(container.textContent).not.toContain("mentorGuidance.shareHint");
    expect(primaryTabs()).toHaveLength(4);
  },
);

it("renders exactly 4 primary tabs and preserves existing views", async () => {
  await renderPath("/projects/proj-1?tab=papers");
  expect(primaryTabs().map((b) => b.textContent?.trim())).toEqual([
    "Việc của tôi",
    "Hàng đợi đánh giá",
    "Thư viện",
    "Phân tích tài liệu",
  ]);
  expect(selectedTabLabels(".papers-primary-tabs")).toEqual(["Việc của tôi"]);
  expect(container.textContent).toContain("MY_WORK_VIEW");
  expect(container.querySelector('a[href*="guidanceCompose=1"]')).toBeNull();
  expect(container.textContent).not.toContain("mentorGuidance.shareHint");

  await clickTab(".papers-primary-tabs button", "Hàng đợi đánh giá");
  expect(selectedTabLabels(".papers-primary-tabs")).toEqual(["Hàng đợi đánh giá"]);
  expect(selectedTabLabels(".papers-subnav-bar")).toEqual(["Hàng đợi chung"]);
  expect(container.textContent).toContain("SCREENING_QUEUE_VIEW");
  expect(container.querySelector('a[href*="guidanceCompose=1"]')).toBeNull();

  await clickTab(".papers-subnav-bar button", "Tôi đã đề xuất");
  expect(selectedTabLabels(".papers-primary-tabs")).toEqual(["Hàng đợi đánh giá"]);
  expect(selectedTabLabels(".papers-subnav-bar")).toEqual(["Tôi đã đề xuất"]);
  expect(container.textContent).toContain("MY_PROPOSALS_VIEW");
  expect(container.querySelector('[data-testid="loc"]')?.textContent).toContain("view=my-proposals");
  expect(container.querySelector(".papers-queue-workflow-btn")).toBeNull();

  await clickTab(".papers-primary-tabs button", "Thư viện");
  expect(selectedTabLabels(".papers-primary-tabs")).toEqual(["Thư viện"]);
  expect(container.textContent).toContain("COLLABORATIVE_LIBRARY_VIEW");

  await clickTab(".papers-primary-tabs button", "Phân tích tài liệu");
  expect(selectedTabLabels(".papers-primary-tabs")).toEqual(["Phân tích tài liệu"]);
  expect(container.querySelector('a[href*="guidanceCompose=1"]')).toBeNull();
  expect(container.querySelector('[data-testid="loc"]')?.textContent).toContain("view=clusters");
  expect(container.querySelector(".papers-subnav-bar")).toBeNull();
  expect(container.querySelector("#literature-clusters-heading")).not.toBeNull();
  expect(container.textContent).not.toContain("Tổng hợp bằng chứng");
});

it("keeps the screening route available to read-only users without the mentor composer", async () => {
  await renderPath("/projects/proj-1?tab=papers&view=screening", null, true);
  expect(container.textContent).toContain("SCREENING_WORKSPACE_VIEW");
  expect(container.querySelector('a[href*="guidanceCompose=1"]')).toBeNull();
});

it.each([
  ["?tab=papers&view=my-proposals", "Hàng đợi đánh giá", "Tôi đã đề xuất", "MY_PROPOSALS_VIEW"],
  ["?tab=papers&view=screening", "Hàng đợi đánh giá", null, "SCREENING_WORKSPACE_VIEW"],
  ["?tab=papers&view=evidence", "Việc của tôi", null, "RESEARCH_EVIDENCE_VIEW"],
])("resolves direct deep link %s accurately on initial load", async (search, expectedPrimary, expectedSecondary, expectedContent) => {
  await renderPath(`/projects/proj-1${search}`);
  if (expectedPrimary) {
    expect(selectedTabLabels(".papers-primary-tabs")).toEqual([expectedPrimary]);
  }
  if (expectedSecondary) {
    const secondary = [...document.querySelectorAll<HTMLButtonElement>('.papers-subnav-tab[aria-selected="true"]')].map((e) => e.textContent?.trim());
    expect(secondary).toEqual([expectedSecondary]);
  }
  expect(container.textContent).toContain(expectedContent);
});

it.each(["matrix", "limitations"])("routes old %s links to the research workspace without fetching a duplicate view", async (view) => {
  await renderPath(`/projects/proj-1?tab=papers&view=${view}&analysisSet=set-1&compare=stale`);
  expect(container.querySelector('[data-testid="loc"]')?.textContent).toBe(`?tab=gaps&analysisSet=set-1&research=${view}`);
  expect(navMocks.matrix).not.toHaveBeenCalled();
  expect(navMocks.limitations).not.toHaveBeenCalled();
});

it("supports keyboard arrow navigation and respects unsaved workspace guard", async () => {
  await renderPath("/projects/proj-1?tab=papers&view=queue&paper=paper-99");
  expect(container.textContent).toContain("READING_MODAL:paper-99");

  const blockLeave = (event: Event) => {
    event.preventDefault();
  };
  window.addEventListener("project-workspace-leave", blockLeave);
  try {
    // Unsaved work blocks navigation when confirmation is declined
    navMocks.confirm.mockResolvedValueOnce(false);
    await clickTab(".papers-primary-tabs button", "Thư viện");
    expect(navMocks.confirm).toHaveBeenCalledTimes(1);
    expect(selectedTabLabels(".papers-primary-tabs")).toEqual(["Hàng đợi đánh giá"]);
    expect(container.textContent).toContain("READING_MODAL:paper-99");

    // Confirmed keyboard ArrowRight from Queue advances to Library and clears stale modal params
    navMocks.confirm.mockResolvedValueOnce(true);
    const queueTab = primaryTabs()[1]!;
    await act(async () => {
      queueTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    await settle();
    expect(selectedTabLabels(".papers-primary-tabs")).toEqual(["Thư viện"]);
    expect(container.textContent).not.toContain("READING_MODAL:paper-99");
  } finally {
    window.removeEventListener("project-workspace-leave", blockLeave);
  }
});

it("shows contextual empty guidance in Analysis for no papers and no verified evidence, never when backend fails", async () => {
  await renderPath("/projects/proj-1?tab=papers&view=clusters");
  expect(container.textContent).toContain("Chưa có tài liệu được chấp nhận");
  expect(container.querySelector('a[href="/projects/proj-1?tab=papers&view=queue"]')).not.toBeNull();

  // Has papers, zero verified evidence
  client.clear();
  navMocks.evidenceWorkspace.mockResolvedValue({ items: [{ paperId: "p-1", title: "Paper 1", eligible: true, verifiedCount: 0, extractionCount: 1, themes: [], questions: [] }], questions: [], total: 1 });
  await renderPath("/projects/proj-1?tab=papers&view=clusters");
  expect(container.textContent).toContain("Chưa có bằng chứng đã kiểm chứng. Hãy hoàn thành trích xuất và kiểm chứng tài liệu trước khi so sánh.");
  expect(container.querySelector('a[href="/projects/proj-1?tab=gaps&research=evidence"]')).not.toBeNull();

  // Backend failure shows WorkspaceError, never empty library message
  client.clear();
  navMocks.evidenceWorkspace.mockRejectedValue(new Error("Network error"));
  await renderPath("/projects/proj-1?tab=papers&view=clusters");
  expect(container.textContent).not.toContain("Chưa có tài liệu được chấp nhận");
});

it("builds clusters and comparison only from eligible papers, across result pages", async () => {
  const paper = { doi: null, publicationYear: 2025, verifiedCount: 1, extractionCount: 1, themes: ["Shared topic"], questions: [] };
  navMocks.evidenceWorkspace
    .mockResolvedValueOnce({
      items: [
        { ...paper, paperId: "accepted-1", title: "Accepted first paper", eligible: true },
        { ...paper, paperId: "awaiting-full-text", title: "Awaiting full text", eligible: false, screeningStatus: "INCLUDED", themes: ["Ineligible topic"] },
      ],
      questions: [], page: 1, hasNext: true,
    })
    .mockResolvedValueOnce({
      items: [{ ...paper, paperId: "accepted-2", title: "Accepted second paper", eligible: true }],
      questions: [], page: 2, hasNext: false,
    });

  await renderPath("/projects/proj-1?tab=papers&view=clusters&compare=awaiting-full-text");
  expect(navMocks.evidenceWorkspace).toHaveBeenNthCalledWith(1, "proj-1", { page: 1, pageSize: 50, view: "CLUSTERS", eligibility: "ELIGIBLE" });
  expect(navMocks.evidenceWorkspace).toHaveBeenNthCalledWith(2, "proj-1", { page: 2, pageSize: 50, view: "CLUSTERS", eligibility: "ELIGIBLE" });
  expect(navMocks.library).not.toHaveBeenCalled();
  expect(navMocks.evidence).not.toHaveBeenCalled();
  expect(container.textContent).toContain("2 tài liệu đã chấp nhận");
  expect(container.textContent).toContain("Accepted first paper");
  expect(container.textContent).toContain("Accepted second paper");
  expect(container.textContent).not.toContain("Ineligible topic");
  expect(container.textContent).not.toContain("Awaiting full text");
  expect(container.textContent).not.toContain("So sánh đối chiếu tài liệu");

  await clickTab("button", "So sánh cụm (2)");
  expect(container.textContent).toContain("So sánh đối chiếu tài liệu (2/5 đã chọn)");
  expect(container.textContent).not.toContain("Awaiting full text");
});

it("renders each multi-topic paper once in its primary cluster so comparing does not light up duplicate cards", async () => {
  navMocks.evidenceWorkspace.mockResolvedValue({
    items: [
      {
        paperId: "p-multi",
        title: "Qualitative Research Methods for LLMs",
        doi: null,
        publicationYear: 2023,
        eligible: true,
        verifiedCount: 0,
        extractionCount: 1,
        themes: ["large language models", "qualitative research", "chatgpt", "bard"],
        questions: [],
      },
      {
        paperId: "p-plain",
        title: "AI in Medicine",
        doi: null,
        publicationYear: 2020,
        eligible: true,
        verifiedCount: 0,
        extractionCount: 0,
        themes: [],
        questions: [],
      },
    ],
    questions: [],
    total: 2,
    page: 1,
    hasNext: false,
  });

  await renderPath("/projects/proj-1?tab=papers&view=clusters");
  expect(container.textContent).toContain("2 tài liệu đã chấp nhận");
  expect(container.textContent).toContain("2 cụm");
  expect(container.querySelectorAll("article")).toHaveLength(2);

  const compareButtons = Array.from(container.querySelectorAll("button")).filter(
    (btn) => btn.textContent?.trim() === "So sánh"
  );
  expect(compareButtons).toHaveLength(2);
  const [firstCompareButton] = compareButtons;
  if (!firstCompareButton) throw new Error("Expected a paper comparison button");

  await act(async () => {
    firstCompareButton.click();
  });
  await settle();

  const activeCompareButtons = Array.from(container.querySelectorAll("button")).filter(
    (btn) => btn.textContent?.trim() === "Đang so sánh"
  );
  expect(activeCompareButtons).toHaveLength(1);
});

it("redirects the former analysis list to accepted papers and opens the focused reader directly", async () => {
  await renderPath("/projects/proj-1?tab=papers&view=paper-analysis");
  const location = container.querySelector('[data-testid="loc"]');
  expect(location?.textContent).toBe("?tab=papers&view=my-work&workTab=ACCEPTED");
  expect(container.textContent).toContain("MY_WORK_VIEW");
  expect(navMocks.evidenceWorkspace).not.toHaveBeenCalled();

  await clickTab("button", "Open selected paper");
  const params = new URLSearchParams(location?.textContent ?? "");
  expect(Object.fromEntries(params)).toEqual({
    tab: "papers", view: "paper-analysis", extract: "chosen", paper: "chosen", from: "paper-analysis",
  });
  expect(container.textContent).toContain("RESEARCH_EVIDENCE_VIEW");
});

it("redirects an older paper analysis URL to the canonical evidence reader", async () => {
  await renderPath("/projects/proj-1?tab=papers&view=paper-analysis&paper=chosen&compare=stale", null, true);
  const params = new URLSearchParams(container.querySelector('[data-testid="loc"]')?.textContent ?? "");
  expect(Object.fromEntries(params)).toEqual({
    tab: "papers", view: "paper-analysis", extract: "chosen", paper: "chosen", from: "paper-analysis",
  });
});
