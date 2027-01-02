// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ProjectPaperAnalysis,
  ScreeningBoard,
  ScreeningPaperRow,
  ScreeningRoundView,
  ScreeningSettings,
} from "@trend/shared-types";
import { ReadingPaperModal } from "../components/reading-paper-modal";

const screeningMocks = vi.hoisted(() => ({
  board: vi.fn(),
  detail: vi.fn(),
  rounds: vi.fn(),
  history: vi.fn(),
  action: vi.fn(),
  claim: vi.fn(),
  extend: vi.fn(),
  proposal: vi.fn(),
  ai: vi.fn(),
  requestAi: vi.fn(),
  begin: vi.fn(),
  advanceConservatively: vi.fn(),
  resumeFullText: vi.fn(),
  adoptSolo: vi.fn(),
}));

const researchMocks = vi.hoisted(() => ({
  paperAnalysis: vi.fn(),
  requestPaperAnalysis: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
}));

const papersMocks = vi.hoisted(() => ({
  translate: vi.fn(),
}));

vi.mock("../api/screening.api", () => ({ screeningApi: screeningMocks }));
vi.mock("../api/project-research.api", () => ({ researchApi: researchMocks }));
vi.mock("@/features/papers/api/papers.api", () => ({ papersApi: papersMocks }));
vi.mock("@/services/confirmation", () => ({ confirmUnsavedChanges: vi.fn().mockResolvedValue(true) }));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) =>
    select({ user: { id: "user-me" } }),
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const baseSettings: ScreeningSettings = {
  reviewMode: "INDEPENDENT",
  workflowKind: "TEAM_SCREENING",
  workflowVersion: 11,
  screeningMode: "TWO_STAGE",
  stages: ["TITLE_ABSTRACT", "FULL_TEXT"],
  blindReview: true,
  resolutionPolicy: "CONSENSUS",
  consensusPolicy: "UNANIMOUS",
  requiredReviewers: 2,
  aiAssisted: false,
  version: 2,
  researchQuestions: ["RQ1: Công cụ hỗ trợ đọc ảnh hưởng thế nào đến độ chính xác sàng lọc?"],
  questionOptions: [{ id: "rq-1", text: "Công cụ hỗ trợ đọc ảnh hưởng thế nào đến độ chính xác sàng lọc?" }],
  inclusionCriteria: ["Nghiên cứu thực nghiệm có đối chứng về sàng lọc tài liệu"],
  exclusionCriteria: ["Bài ý kiến không có dữ liệu thực nghiệm"],
};

const baseRound: ScreeningRoundView = {
  id: "round-1",
  paperId: "paper-1",
  number: 1,
  phase: "TITLE_ABSTRACT",
  version: 1,
  status: "IN_REVIEW",
  active: true,
  settings: baseSettings,
  unblindedAt: null,
  independenceCompromised: false,
  assigned: 1,
  completed: 0,
  assignments: [
    { id: "asg-peer", reviewerId: "user-peer", name: "Lê Thu Hà", revision: 1, completed: false, active: true, dueAt: null, overdue: false },
  ],
  myAssignmentId: null,
  reviews: [],
  myReview: null,
  hiddenReviews: true,
  finalDecision: null,
  finalizer: { id: "user-owner", name: "Chủ dự án" },
  canFinalize: false,
  canReview: false,
  canClaim: true,
  canManage: false,
  proposerExcluded: false,
  isProposer: false,
  aiVisible: false,
  extractionReady: false,
};

const basePaper: ScreeningPaperRow = {
  paperId: "paper-1",
  title: "Controlled Evaluation of Reading Aids in Dual-Reviewer Literature Screening",
  abstractText:
    "Background: Literature screening requires blind reliability. Methods: Controlled crossover study with 64 graduate researchers evaluating 420 papers. Results: Structured reading support improved speed by 28% with kappa = 0.84.",
  doi: "10.1007/s10639-024-12580-1",
  publicationYear: 2024,
  journalName: "Education and Information Technologies",
  authors: ["Minh-Anh Nguyen", "Daniele Agostini", "Federica Picasso", "Thanh-Binh Tran"],
  paperLink: "https://link.springer.com/article/10.1007/s10639-024-12580-1",
  fullTextAvailable: false,
  fullTextStatus: "LANDING_PAGE_ONLY",
  paperKind: "article",
  openAccessStatus: "hybrid",
  citationCount: 42,
  keywords: ["literature screening", "inter-rater reliability"],
  importSource: "OpenAlex",
  proposer: { id: "user-proposer", name: "Trần Minh Khoa" },
  proposedAt: "2026-11-20T08:00:00.000Z",
  proposalReason: "Cung cấp thực nghiệm đối chứng phù hợp RQ1.",
  updatedAt: "2026-11-20T08:00:00.000Z",
  canEditProposal: false,
  legacyStatus: "NOT_REVIEWED",
  legacyProvenance: false,
  round: baseRound,
};

const baseAnalysis: ProjectPaperAnalysis = {
  paperId: "paper-1",
  screeningStatus: "UNDECIDED",
  title: basePaper.title,
  abstractText: basePaper.abstractText,
  doi: basePaper.doi,
  publicationYear: 2024,
  journalName: basePaper.journalName,
  authors: basePaper.authors ?? [],
  fullTextAvailable: false,
  fullTextStatus: "LANDING_PAGE_ONLY",
  sources: [
    {
      id: "ext-oa",
      kind: "EXTERNAL_LANDING_PAGE",
      label: "Trang xuất bản bên ngoài (Landing page)",
      url: "https://link.springer.com/article/10.1007/s10639-024-12580-1",
      availability: "EXTERNAL_LANDING_PAGE",
      accessState: "EXTERNAL_OPEN",
      verificationState: "UNVERIFIED_EXTERNAL",
      readableInWorkspace: false,
      usableForFullTextScreening: false,
    },
    {
      id: "doi-link",
      kind: "DOI_RESOLVER",
      label: "Liên kết DOI (10.1007/s10639-024-12580-1)",
      url: "https://doi.org/10.1007/s10639-024-12580-1",
      availability: "EXTERNAL_LANDING_PAGE",
      accessState: "EXTERNAL_OPEN",
      verificationState: "UNVERIFIED_EXTERNAL",
      readableInWorkspace: false,
      usableForFullTextScreening: false,
    },
  ],
  projectFiles: [],
  corpusPdf: { available: false, paperStatus: "UNAVAILABLE", requiresEntitlement: false },
  bibliographic: {
    openalexId: "W4390123456",
    arxivId: null,
    pubmedId: null,
    language: "en",
    paperKind: "article",
    primaryProvider: "openalex",
    openAccessStatus: "hybrid",
    licenseName: "CC-BY-4.0",
    citationCount: 42,
    fwci: 1.85,
    referencedWorksCount: 48,
    keywords: ["literature screening", "inter-rater reliability"],
    topics: [{ topicName: "Systematic Review Methodology" }],
    dataQualityScore: 0.92,
  },
  cachedTranslations: [],
  analysis: {
    extractedBy: "llm", analysisPromptVersion: "fixture-v1", extractedAt: "2026-11-26T00:00:00Z",
    summary: "Nghiên cứu thực nghiệm đối chứng với 64 học viên cao học trên 420 bài báo khoa học máy tính.",
    researchQuestions: ["Hỗ trợ đọc hiểu có cải thiện tốc độ sàng lọc mà vẫn giữ độ đồng thuận mù không?"],
    methods: "Thử nghiệm chéo ngẫu nhiên có đối chứng (randomized crossover evaluation).",
    dataset: "420 bài báo khoa học máy tính được bình duyệt, 64 học viên cao học.",
    findings: ["Giảm 28% thời gian đọc (p < 0.01) trong khi giữ nguyên Cohen's kappa = 0.84."],
    contributions: ["Chứng minh công cụ hỗ trợ đọc trung lập không làm giảm độ đồng thuận độc lập."],
    limitations: ["Chỉ đánh giá trên lĩnh vực khoa học máy tính."],
    futureWork: [],
    keyTerms: ["systematic screening", "Cohen's kappa"],
  },
  knowledge: {
    paperId: "paper-1",
    warnings: [],
    nodes: [],
    passages: [],
    status: "ready",
    sourceKind: "abstract",
    pageCount: undefined,
    edges: [
      {
        id: "edge-1",
        targetId: "claim-1",
        kind: "SUPPORTS",
        chunkId: "chunk-1",
        quote: "Structured reading support improved speed by 28% with kappa = 0.84.",
        pageNumber: null,
      },
    ],
  },
};

function makeBoard(paper: ScreeningPaperRow = basePaper): ScreeningBoard {
  return {
    items: [paper],
    total: 1,
    page: 1,
    pageSize: 1,
    hasNext: false,
    filters: { proposers: [], reviewers: [] },
    progress: { total: 1, reviewed: 0, finalized: 0, legacy: 0 },
    myProgress: { assigned: 0, completed: 0, pending: 0, overdue: 0 },
    canManage: false,
    people: [
      { id: "user-me", name: "Tôi" },
      { id: "user-peer", name: "Lê Thu Hà" },
    ],
    settings: baseSettings,
  };
}

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 25));
  });
}

async function renderModal(node: ReactNode, path = "/projects/p1?tab=papers&view=queue&round=round-1&section=source&paper=paper-1") {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          {node}
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
}

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  screeningMocks.board.mockResolvedValue(makeBoard());
  screeningMocks.detail.mockResolvedValue(baseRound);
  screeningMocks.rounds.mockResolvedValue({ items: [baseRound], total: 1, page: 1, pageSize: 10, hasNext: false, legacy: null });
  screeningMocks.history.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });
  screeningMocks.claim.mockResolvedValue({ roundId: "round-1", assignmentId: "asg-me" });
  researchMocks.paperAnalysis.mockResolvedValue(baseAnalysis);
  papersMocks.translate.mockResolvedValue({
    paperId: "paper-1",
    targetLanguage: "vi",
    translatedTitle: "Đánh giá có đối chứng công cụ hỗ trợ đọc trong sàng lọc tài liệu hai người đọc",
    translatedAbstract: "Bối cảnh: Sàng lọc tài liệu hệ thống đòi hỏi độ tin cậy mù cao. Phương pháp: Nghiên cứu chéo có đối chứng với 64 học viên cao học.",
    provider: "Gemini",
    cached: false,
  });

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

describe("Paper Reading & Assessment Workspace", () => {
  it("shows single minimal header, direct frozen criteria, Reviewer Claim CTA, and hides extraction until eligible", async () => {
    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    const headerText = document.querySelector(".library-dialog-header")?.textContent ?? "";
    expect(headerText).toContain("Quay lại hàng đợi");
    expect(headerText).toContain(basePaper.title);
    expect(headerText).toContain(`DOI: ${basePaper.doi}`);
    expect(document.body.textContent ?? "").not.toContain("Có toàn văn");

    // Frozen criteria are rendered directly (no collapsed accordion, no forced per-criterion checkboxes)
    const criteria = document.querySelector('[data-screening-section="criteria"]');
    expect(criteria).not.toBeNull();
    expect(criteria?.textContent).toContain("RQ1: Công cụ hỗ trợ đọc ảnh hưởng thế nào");
    expect(criteria?.textContent).toContain("Nghiên cứu thực nghiệm có đối chứng");
    expect(criteria?.textContent).toContain("Bài ý kiến không có dữ liệu thực nghiệm");
    expect(criteria?.querySelector('input[type="checkbox"]')).toBeNull();

    // Unassigned eligible reviewer sees explicit Claim CTA
    const claimBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Nhận lượt đánh giá"),
    );
    expect(claimBtn).toBeDefined();
    await act(async () => claimBtn!.click());
    await settle();
    expect(screeningMocks.claim).toHaveBeenCalledWith("p1", "round-1", expect.objectContaining({ clientKey: expect.any(String) }));

    // Extraction CTA is hidden prior to final inclusion (no wasted footer warning space)
    const extractBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Trích xuất minh chứng"),
    );
    expect(extractBtn).toBeUndefined();
  });

  it("keeps abstract toolbar minimal without translate, search, or copy buttons and preserves font size controls", async () => {
    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    expect(papersMocks.translate).not.toHaveBeenCalled();

    const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.find(b => b.textContent?.includes("Dịch tiếng Việt"))).toBeUndefined();
    expect(buttons.find(b => b.textContent?.includes("Tìm kiếm"))).toBeUndefined();
    expect(buttons.find(b => b.textContent?.includes("Sao chép"))).toBeUndefined();

    // Font size controls and original abstract remain visible
    expect(buttons.find(b => b.textContent?.trim() === "A+")).toBeDefined();
    expect(document.body.textContent ?? "").toContain("Background: Literature screening requires blind reliability.");
  });

  it("renders unified neutral AI reading profile (no duplicate infographic), grouped missing fields, and ZERO include/exclude recommendation", async () => {
    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    const understandingTab = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(t =>
      t.textContent?.trim() === "Đọc hiểu",
    );
    expect(understandingTab).toBeDefined();
    await act(async () => understandingTab!.click());
    await settle();

    const text = document.body.textContent ?? "";
    expect(text).toContain("Phạm vi nguồn: Chỉ tiêu đề & tóm tắt");
    expect(text).toContain("PDF chưa lập chỉ mục");
    expect(text).not.toContain("Tổng quan trực quan");
    expect(text).toContain("Thử nghiệm chéo ngẫu nhiên có đối chứng");
    // Missing fields grouped into ONE clean "Thông tin chưa xác định" section
    const missingSection = document.querySelector('[data-reading-section="missing-fields"]');
    expect(missingSection).not.toBeNull();
    expect(missingSection?.textContent).toContain("Thông tin chưa xác định");
    expect(missingSection?.textContent).toContain("Hướng nghiên cứu tiếp theo");
    // Must NEVER recommend include/exclude or display AI Score
    expect(text).not.toContain("Khuyến nghị chọn");
    expect(text).not.toContain("Khuyến nghị loại");
    expect(text).not.toContain("Đề xuất AI");
    expect(text).not.toContain("AI Score");

    // Clicking "Xem căn cứ" jumps back to Abstract tab with quote highlighted
    const jumpBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Xem căn cứ"),
    );
    expect(jumpBtn).toBeDefined();
    await act(async () => jumpBtn!.click());
    await settle();
    const abstractTab = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(t =>
      t.textContent?.includes("Tóm tắt"),
    );
    expect(abstractTab?.getAttribute("aria-selected")).toBe("true");
  });

  it("explains proposer exclusion cleanly and keeps blind proposal context protected inside single History dialog", async () => {
    const proposerRound: ScreeningRoundView = {
      ...baseRound,
      canClaim: false,
      proposerExcluded: true,
      isProposer: true,
    };
    screeningMocks.detail.mockResolvedValue(proposerRound);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: proposerRound }));

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    const text = document.body.textContent ?? "";
    expect(text).toContain("Quy tắc độc lập với người đề xuất");
    expect(text).not.toContain("Nhận lượt đánh giá");
    // Proposal reason is NOT leaked directly on the main screen during blind review
    expect(text).not.toContain(basePaper.proposalReason);

    // Single access point: clicking Lịch sử in footer opens History dialog with blind protection
    const historyBtn = [...document.querySelectorAll<HTMLButtonElement>(".library-dialog-footer button")].find(b =>
      b.textContent?.includes("Lịch sử"),
    );
    expect(historyBtn).toBeDefined();
    await act(async () => historyBtn!.click());
    await settle();
    expect(document.body.textContent).toContain("Lý do đề xuất được bảo vệ trong vòng đánh giá mù");
  });

  it("preserves unsaved ballot drafts when switching mobile panes and expands optional note cleanly", async () => {
    const assignedRound: ScreeningRoundView = {
      ...baseRound,
      assigned: 2,
      myAssignmentId: "asg-me",
      canClaim: false,
      canReview: true,
      assignments: [
        ...baseRound.assignments,
        { id: "asg-me", reviewerId: "user-me", name: "Tôi", revision: 1, completed: false, active: true, dueAt: null, overdue: false },
      ],
    };
    screeningMocks.detail.mockResolvedValue(assignedRound);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: assignedRound }));

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    // Select INCLUDE and open optional note
    const includeRadio = document.querySelector<HTMLInputElement>('input[type="radio"][value="INCLUDE"]')!;
    await act(async () => includeRadio.click());
    await settle();
    const addNoteBtn = [...document.querySelectorAll<HTMLButtonElement>('[data-screening-section="review"] button')].find(b =>
      b.textContent?.includes("Thêm ghi chú hoặc căn cứ"),
    )!;
    await act(async () => addNoteBtn.click());
    await settle();

    const textarea = document.querySelector<HTMLTextAreaElement>('[data-screening-section="review"] textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        textarea,
        "Bản nháp đánh giá độc lập cần được bảo toàn",
      );
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();

    // Switch mobile pane back and forth — textarea remains mounted with draft intact
    const assessmentPaneBtn = [...document.querySelectorAll<HTMLButtonElement>(".paper-mobile-pane-btn")].find(b =>
      b.textContent?.includes("Đánh giá"),
    )!;
    const readingPaneBtn = [...document.querySelectorAll<HTMLButtonElement>(".paper-mobile-pane-btn")].find(b =>
      b.textContent?.includes("Đọc tài liệu"),
    )!;
    await act(async () => assessmentPaneBtn.click());
    await act(async () => readingPaneBtn.click());
    await act(async () => assessmentPaneBtn.click());
    expect(
      document.querySelector<HTMLTextAreaElement>('[data-screening-section="review"] textarea')?.value,
    ).toBe("Bản nháp đánh giá độc lập cần được bảo toàn");
  });

  it("handles missing abstract honestly without fabricating text", async () => {
    const noAbstractPaper: ScreeningPaperRow = { ...basePaper, abstractText: null, fullTextStatus: "UNAVAILABLE" };
    screeningMocks.board.mockResolvedValue(makeBoard(noAbstractPaper));
    researchMocks.paperAnalysis.mockResolvedValue({ ...baseAnalysis, abstractText: null, fullTextStatus: "UNAVAILABLE", sources: [] });

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    const text = document.body.textContent ?? "";
    expect(text).toContain("Chưa có tóm tắt trong kho dữ liệu.");
  });

  it("renders unified sticky footer CTAs (Lưu đánh giá và đọc bài tiếp theo / Lưu đánh giá) and advances after submit", async () => {
    const assignedOverdueRound: ScreeningRoundView = {
      ...baseRound,
      assigned: 2,
      myAssignmentId: "asg-me",
      canClaim: false,
      canReview: true,
      assignments: [
        ...baseRound.assignments,
        {
          id: "asg-me",
          reviewerId: "user-me",
          name: "Tôi",
          revision: 1,
          completed: false,
          active: true,
          dueAt: "2026-11-20T00:00:00.000Z",
          overdue: true,
        },
      ],
    };
    screeningMocks.detail.mockResolvedValue(assignedOverdueRound);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: assignedOverdueRound }));
    screeningMocks.action.mockResolvedValue({ id: "rev-1" });
    const onSelectPaper = vi.fn();

    await renderModal(
      <ReadingPaperModal
        projectId="p1"
        paperId="paper-1"
        readOnly={false}
        onClose={vi.fn()}
        paperIds={["paper-1", "paper-2"]}
        onSelectPaper={onSelectPaper}
      />,
    );

    const text = document.body.textContent ?? "";
    const headerText = document.querySelector(".library-dialog-header")?.textContent ?? "";
    expect(headerText).not.toContain("0/2 phiếu");
    expect(headerText).toContain("1 / 2");

    expect(text).toContain("Tài liệu có phù hợp không?");
    expect(text).toContain("Không phù hợp");

    // Select INCLUDE and optionally add note
    const includeRadio = document.querySelector<HTMLInputElement>('input[type="radio"][value="INCLUDE"]')!;
    await act(async () => includeRadio.click());
    await settle();
    const addNoteBtn = [...document.querySelectorAll<HTMLButtonElement>('[data-screening-section="review"] button')].find(b =>
      b.textContent?.includes("Thêm ghi chú hoặc căn cứ"),
    )!;
    await act(async () => addNoteBtn.click());
    await settle();
    const textarea = document.querySelector<HTMLTextAreaElement>('[data-screening-section="review"] textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        textarea,
        "Đáp ứng tiêu chí nghiên cứu thực nghiệm",
      );
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();

    const submitNextBtn = [...document.querySelectorAll<HTMLButtonElement>(".library-dialog-footer button")].find(b =>
      b.textContent?.includes("Lưu đánh giá và đọc bài tiếp theo"),
    );
    expect(submitNextBtn).toBeDefined();
    expect(submitNextBtn?.disabled).toBe(false);

    await act(async () => submitNextBtn!.click());
    await settle();
    expect(screeningMocks.action).toHaveBeenCalledWith(
      "p1",
      "round-1",
      "reviews",
      expect.objectContaining({ decision: "INCLUDE", comment: "Đáp ứng tiêu chí nghiên cứu thực nghiệm" }),
    );
    expect(onSelectPaper).toHaveBeenCalledWith("paper-2");
  });

  it("defaults to Toàn văn tab in FULL_TEXT stage, allows INCLUDE without comment, and supports EXCLUDE preset criterion without re-entry or custom 'Lý do khác'", async () => {
    const fullTextRound: ScreeningRoundView = {
      ...baseRound,
      phase: "FULL_TEXT",
      assigned: 2,
      myAssignmentId: "asg-me",
      canClaim: false,
      canReview: true,
      settings: {
        ...baseRound.settings,
        researchObjectives: ["Đánh giá công cụ đọc trong sàng lọc học thuật"],
      },
      assignments: [
        ...baseRound.assignments,
        { id: "asg-me", reviewerId: "user-me", name: "Tôi", revision: 1, completed: false, active: true, dueAt: null, overdue: false },
      ],
    };
    screeningMocks.detail.mockResolvedValue(fullTextRound);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: fullTextRound }));
    screeningMocks.action.mockResolvedValue({ id: "rev-ft" });

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    // Default tab follows stage (FULL_TEXT -> Toàn văn)
    const fulltextTab = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(t =>
      t.textContent?.includes("Toàn văn"),
    );
    expect(fulltextTab?.getAttribute("aria-selected")).toBe("true");
    // Objective shown directly in snapshot
    expect(document.querySelector('[data-screening-section="criteria"]')?.textContent).toContain("Đánh giá công cụ đọc trong sàng lọc học thuật");

    // INCLUDE works with NO comment once FULL_TEXT source reference is provided
    await act(async () => document.querySelector<HTMLInputElement>('input[type="radio"][value="INCLUDE"]')!.click());
    await settle();
    const submitBtn = () => [...document.querySelectorAll<HTMLButtonElement>(".library-dialog-footer button")].find(b => b.textContent === "Lưu đánh giá")!;
    expect(submitBtn().disabled).toBe(true); // FULL_TEXT reference still required

    const ftInput = document.querySelector<HTMLInputElement>(".assessment-fulltext-input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(ftInput, "PDF dự án trang 4, mục Methods");
      ftInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
    expect(submitBtn().disabled).toBe(false); // No comment needed for INCLUDE!

    // Switch to EXCLUDE: selecting a real criterion enables submit WITHOUT forcing re-entry
    await act(async () => document.querySelector<HTMLInputElement>('input[type="radio"][value="EXCLUDE"]')!.click());
    await settle();
    expect(submitBtn().disabled).toBe(true);
    const select = document.querySelector<HTMLSelectElement>('[data-screening-section="review"] select')!;
    await act(async () => {
      select.value = "Bài ý kiến không có dữ liệu thực nghiệm";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(submitBtn().disabled).toBe(false);
    await act(async () => submitBtn().click());
    await settle();
    expect(screeningMocks.action).toHaveBeenCalledWith(
      "p1",
      "round-1",
      "reviews",
      expect.objectContaining({
        decision: "EXCLUDE",
        exclusionReason: "Bài ý kiến không có dữ liệu thực nghiệm",
        comment: "",
        fullTextReference: "PDF dự án trang 4, mục Methods",
      }),
    );
  });

  it("renders clean Solo UI (no 0/2, no claim wall, no blind/team noise), allows direct submit, and reports unknown AI provenance honestly", async () => {
    const soloRound: ScreeningRoundView = {
      ...baseRound,
      assigned: 0,
      completed: 0,
      assignments: [],
      myAssignmentId: null,
      canClaim: true,
      canSoloAutoClaim: true,
      canReview: true,
      hiddenReviews: false,
      settings: {
        ...baseRound.settings,
        reviewMode: "SIMPLE",
        requiredReviewers: 1,
        blindReview: false,
        screeningMode: "SINGLE_STAGE",
        workflowKind: "TEAM_SCREENING",
      },
    };
    screeningMocks.detail.mockResolvedValue(soloRound);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: soloRound }));
    screeningMocks.action.mockResolvedValue({ roundId: "round-1", version: 2 });
    researchMocks.paperAnalysis.mockResolvedValue({
      ...baseAnalysis,
      knowledge: { ...baseAnalysis.knowledge, sourceKind: undefined },
      analysisProvenance: {
        analysisSourceScope: "unknown",
        indexedSourceKind: null,
        knowledgeStatus: "ready",
        pdfAvailable: false,
        pdfIndexed: false,
        bibliographicKind: "article",
        studyTypeClassified: false,
        findingsOriginNote: "UNCLASSIFIED_SOURCE_STATEMENTS",
      },
    });

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    const panelText = document.querySelector(".paper-reading-assessment")?.textContent ?? "";
    expect(panelText).toContain("Đánh giá cá nhân");
    expect(panelText).not.toContain("0/2");
    expect(panelText).not.toContain("Phiếu nhóm");
    expect(panelText).not.toContain("Nhận lượt đánh giá");

    // Submit INCLUDE directly without comment and without assignmentId
    await act(async () => document.querySelector<HTMLInputElement>('input[type="radio"][value="INCLUDE"]')!.click());
    await settle();
    const submitBtn = [...document.querySelectorAll<HTMLButtonElement>(".library-dialog-footer button")].find(b => b.textContent === "Lưu đánh giá")!;
    expect(submitBtn.disabled).toBe(false);
    await act(async () => submitBtn.click());
    await settle();
    expect(screeningMocks.action).toHaveBeenCalledWith(
      "p1",
      "round-1",
      "reviews",
      expect.objectContaining({ decision: "INCLUDE", comment: "", expectedRevision: 1 }),
    );
    expect(screeningMocks.action.mock.calls[0]?.[3]).not.toHaveProperty("assignmentId");

    // Unknown provenance is NEVER faked as abstract
    const understandingTab = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(t => t.textContent?.trim() === "Đọc hiểu")!;
    await act(async () => understandingTab.click());
    await settle();
    expect(document.body.textContent).toContain("Phạm vi nguồn: Chưa xác định");
  });

  it("offers one-step atomic solo recovery ('Chuyển sang 1 người đánh giá') on legacy 0/2 solo rounds without showing a deadlocked review form", async () => {
    const legacySolo0of2: ScreeningRoundView = {
      ...baseRound,
      assigned: 0,
      completed: 0,
      assignments: [],
      myAssignmentId: null,
      canClaim: false,
      canSoloAutoClaim: false,
      canReview: false,
      canManage: true,
      roundRecovery: {
        kind: "UNSUBMITTED_MISMATCH",
        eligibleReviewerCount: 1,
        requiredReviewers: 2,
        requiresConfigConfirmation: true,
        canReplaceUnsubmitted: false,
        canOpenRecoveryRound: false,
        canAdoptSoloWorkflow: true,
        unsubmittedMismatchCount: 3,
      },
    };
    screeningMocks.detail.mockResolvedValue(legacySolo0of2);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: legacySolo0of2 }));
    screeningMocks.adoptSolo.mockResolvedValue({ roundId: "round-solo-2", settingsVersion: 2, replacedCount: 3 });

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    expect(document.querySelector('[data-screening-section="round-recovery"]')).not.toBeNull();
    // Deadlocked submit form MUST NOT be displayed
    expect(document.querySelector('input[type="radio"][value="INCLUDE"]')).toBeNull();

    const adoptBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Chuyển sang 1 người đánh giá"),
    );
    expect(adoptBtn).toBeDefined();
    await act(async () => adoptBtn!.click());
    await settle();

    expect(screeningMocks.adoptSolo).toHaveBeenCalledWith(
      "p1",
      "round-1",
      expect.objectContaining({ expectedVersion: 1, applyToFutureRounds: true, replaceAllUnsubmitted: true }),
    );
  });

  it("shows Gia hạn +24h inside the reading modal for an active timed claim and extends via screeningApi.extend", async () => {
    const claimedRound: ScreeningRoundView = {
      ...baseRound,
      myAssignmentId: "assign-1",
      canClaim: false,
      canReview: true,
      assigned: 1,
      assignments: [
        {
          id: "assign-1",
          reviewerId: "user-1",
          name: "Reviewer 1",
          revision: 1,
          completed: false,
          active: true,
          dueAt: "2026-12-09T12:00:00.000Z",
          overdue: false,
        },
      ],
    };
    screeningMocks.detail.mockResolvedValue(claimedRound);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: claimedRound }));
    screeningMocks.extend.mockResolvedValue({ roundId: "round-1", dueAt: "2026-12-10T12:00:00.000Z" });

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    const extendBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Gia hạn +24h"),
    );
    expect(extendBtn).toBeDefined();
    await act(async () => extendBtn!.click());
    await settle();

    expect(screeningMocks.extend).toHaveBeenCalledWith(
      "p1",
      "round-1",
      expect.objectContaining({ clientKey: expect.any(String) }),
    );
  });

  it("shows exact hour and date on dueAt and hides Gia hạn +24h once the single extension is used", async () => {
    const extendedRound: ScreeningRoundView = {
      ...baseRound,
      myAssignmentId: "assign-1",
      canClaim: false,
      canReview: true,
      assigned: 1,
      assignments: [
        {
          id: "assign-1",
          reviewerId: "user-1",
          name: "Reviewer 1",
          revision: 1,
          completed: false,
          active: true,
          dueAt: "2026-12-09T12:30:00.000Z",
          overdue: false,
          extensionCount: 1,
          maxExtensions: 1,
          canExtend: false,
        },
      ],
    };
    screeningMocks.detail.mockResolvedValue(extendedRound);
    screeningMocks.board.mockResolvedValue(makeBoard({ ...basePaper, round: extendedRound }));

    await renderModal(<ReadingPaperModal projectId="p1" paperId="paper-1" readOnly={false} onClose={vi.fn()} />);

    const claimSection = document.querySelector('[data-screening-section="claim-slot"]')!;
    expect(claimSection.textContent).toMatch(/\d{2}:\d{2}/);
    expect(claimSection.textContent).toContain("Đã gia hạn 1/1");
    const extendBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Gia hạn +24h"),
    );
    expect(extendBtn).toBeUndefined();
  });
});
