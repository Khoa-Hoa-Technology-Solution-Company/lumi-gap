// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResearchSynthesisPaper } from "@trend/shared-types";
import { ResearchEvidence } from "../components/research-evidence";

const mocks = vi.hoisted(() => ({
  evidenceWorkspace: vi.fn(),
  evidence: vi.fn(),
  createEvidence: vi.fn(),
  editEvidence: vi.fn(),
  reviewEvidence: vi.fn(),
  evidenceHistory: vi.fn(),
  suggestions: vi.fn(),
  paperAnalysis: vi.fn(),
  matrixCriteria: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
  updatePaper: vi.fn(),
  sendChatMessage: vi.fn(),
  listChatHistory: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/features/academic-profile/components/private-evidence-pdf-preview", () => ({
  default: ({
    selectable,
    pinMode,
    pins,
    onSelectText,
    onPoint,
    onPinClick,
  }: {
    selectable?: boolean;
    pinMode?: boolean;
    pins?: Array<{ id: string; page: number; label?: string }>;
    onSelectText?: (s: { page: number; text: string }) => void;
    onPoint?: (page: number, x: number, y: number, xPct?: number, yPct?: number) => void;
    onPinClick?: (pinId: string) => void;
  }) => (
    <div data-testid="mock-pdf-preview" data-selectable={String(Boolean(selectable))} data-pin-mode={String(Boolean(pinMode))}>
      <button
        type="button"
        data-testid="mock-pdf-select"
        onClick={() => onSelectText?.({ page: 3, text: "Dual-encoder retrieval achieved 0.91 Recall@10." })}
      >
        Simulate PDF highlight
      </button>
      <button
        type="button"
        data-testid="mock-pdf-pin"
        onClick={() => onPoint?.(4, 120, 240, 0.35, 0.42)}
      >
        Simulate PDF pin
      </button>
      {pins?.map(pin => (
        <button key={pin.id} type="button" data-pdf-pin={pin.id} onClick={() => onPinClick?.(pin.id)}>
          {pin.label ?? `Trang ${pin.page}`}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("../api/project-research.api", () => ({ researchApi: mocks }));
vi.mock("../api/projects.api", () => ({ projectsApi: { updatePaper: mocks.updatePaper } }));
vi.mock("../api/project-chat.api", () => ({
  projectChatApi: { listHistory: mocks.listChatHistory, sendMessage: mocks.sendChatMessage },
}));
vi.mock("@/services/confirmation", () => ({ confirmUnsavedChanges: mocks.confirm }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (value: { user: { id: string } }) => unknown) => select({ user: { id: "actor" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const paperNoPdf: ResearchSynthesisPaper = {
  paperId: "paper-nopdf",
  title: "Abstract-Only Clinical Study",
  doi: "10.1000/nopdf",
  publicationYear: 2025,
  authors: ["Le Van C"],
  journalName: "BMJ Open",
  paperLink: "https://example.org/paper",
  abstractText: "We studied hybrid clinical retrieval across 300 cases with clear methodological constraints.",
  notes: "",
  paperUpdatedAt: "2026-12-06T00:00:00Z",
  fullTextAvailable: false,
  fullTextStatus: "LANDING_PAGE_ONLY",
  projectFileCount: 0,
  contributorCount: 2,
  eligible: true,
  eligibilityReason: null,
  screeningStatus: "INCLUDED",
  extractionCount: 3,
  verifiedCount: 1,
  entries: [],
  themes: [],
  questions: [],
};

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 35));
  });
}

function LocationProbe() {
  return <output data-testid="location">{useLocation().search}</output>;
}

async function renderAt(path: string, readOnly = false) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ResearchEvidence projectId="proj-1" readOnly={readOnly} />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
}

const scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  vi.resetAllMocks();
  mocks.evidenceWorkspace.mockResolvedValue({ page: 1, pageSize: 20, total: 1, hasNext: false, items: [paperNoPdf], questions: [], themes: [] });
  mocks.evidence.mockResolvedValue({ page: 1, pageSize: 20, total: 0, hasNext: false, items: [] });
  mocks.paperAnalysis.mockResolvedValue(null);
  mocks.matrixCriteria.mockResolvedValue([]);
  mocks.suggestions.mockResolvedValue([]);
  mocks.listChatHistory.mockResolvedValue([]);
  mocks.upload.mockResolvedValue({ id: "file-new", sha256: "a".repeat(64), byteSize: 4096, duplicate: false, identityStatus: "DOI_MATCHED" });
  mocks.sendChatMessage.mockResolvedValue({
    scope: "private",
    answer: "Nghiên cứu áp dụng thiết kế đánh giá hồi cứu trên 300 ca [1].",
    citedPaperIds: ["paper-nopdf"],
    citations: [{ citationNumber: 1, paperId: "paper-nopdf", title: paperNoPdf.title, sourceKind: "ABSTRACT", available: true }],
    creditCost: 1,
  });
  mocks.confirm.mockResolvedValue(true);

  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  if (scrollIntoViewDescriptor) {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollIntoViewDescriptor);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PDF-First Deep Research Workspace & Minimal 3-Tab Research Panel", () => {
  it.each([
    ["INCLUDED", "Chưa hoàn tất sàng lọc toàn văn"],
    ["EXCLUDED", "Bài đã bị loại qua sàng lọc"],
    ["UNDECIDED", "Bài còn chờ sàng lọc"],
  ])("blocks deep links for an ineligible source with %s status", async (screeningStatus, eligibilityReason) => {
    mocks.evidenceWorkspace.mockResolvedValue({
      page: 1, pageSize: 20, total: 1, hasNext: false,
      items: [{ ...paperNoPdf, eligible: false, screeningStatus, eligibilityReason }], questions: [], themes: [],
    });

    await renderAt("/projects/proj-1?tab=papers&view=paper-analysis&extract=paper-nopdf&from=paper-analysis");

    expect(container.textContent).toContain(eligibilityReason);
    expect(container.textContent).toContain("projectLiterature.backToApproved");
    expect(container.querySelector(".evidence-reading-grid")).toBeNull();
    expect(mocks.paperAnalysis).not.toHaveBeenCalled();
    expect(mocks.sendChatMessage).not.toHaveBeenCalled();
  });

  it.each([
    "?tab=gaps&research=evidence&extract=paper-nopdf&from=my-work",
    "?tab=papers&view=paper-analysis&extract=paper-nopdf&from=paper-analysis",
  ])("returns the reader to accepted papers from %s", async (search) => {
    await renderAt(`/projects/proj-1${search}`);

    const back = container.querySelector<HTMLButtonElement>(".evidence-back-btn");
    expect(back).not.toBeNull();
    await act(async () => back!.click());

    expect(container.querySelector('[data-testid="location"]')?.textContent)
      .toBe("?tab=papers&view=my-work&workTab=ACCEPTED");
  });

  it("distinguishes an external PDF link from the abstract actually indexed for AI", async () => {
    mocks.evidenceWorkspace.mockResolvedValue({
      page: 1, pageSize: 20, total: 1, hasNext: false, questions: [], themes: [],
      items: [{ ...paperNoPdf, fullTextAvailable: true, fullTextStatus: "EXTERNAL_PDF_LINK" }],
    });
    mocks.paperAnalysis.mockResolvedValue({
      knowledge: { status: "ready", sourceKind: "abstract", passages: [], warnings: [] },
      analysisProvenance: { analysisSourceScope: "abstract", pdfAvailable: true, pdfIndexed: false },
    });

    await renderAt("/projects/proj-1?tab=papers&view=paper-analysis&extract=paper-nopdf&from=paper-analysis");

    await vi.waitFor(async () => {
      await settle();
      expect(container.querySelector(".evidence-ai-grounding-bar")?.textContent).toContain("projectLiterature.aiScopeAbstract");
    });
    expect(mocks.paperAnalysis).toHaveBeenCalledTimes(1);
    expect(mocks.sendChatMessage).not.toHaveBeenCalled();
  });

  it("shows calm Missing-PDF strip with Tải PDF lên + Mở nguồn gốc above Abstract, real contributor signal, and collapsible focus reading", async () => {
    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-nopdf&from=my-work");

    // Missing PDF experience: keeps Abstract readable + inline upload strip (no error screen)
    expect(container.textContent).toContain("Chưa có PDF toàn văn · Hiện chỉ có Abstract");
    expect(container.textContent).toContain("Tải PDF lên");
    expect(container.textContent).toContain("Mở nguồn gốc");
    expect(container.textContent).toContain("We studied hybrid clinical retrieval across 300 cases");

    // Real DB collaboration signal (never fake online presence)
    expect(container.textContent).toContain("2 người đóng góp");

    // Focus reading collapses right research panel cleanly
    const collapseBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Đọc tập trung"))!;
    await act(async () => collapseBtn.click());
    await settle();
    expect(container.querySelector(".evidence-reading-grid.is-panel-collapsed")).not.toBeNull();

    const reopenBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Mở panel"))!;
    await act(async () => reopenBtn.click());
    await settle();
    expect(container.querySelector(".evidence-reading-grid.is-panel-collapsed")).toBeNull();
  });

  it("scopes Q&A to the current paper and formats the AI answer as Markdown", async () => {
    mocks.sendChatMessage.mockResolvedValueOnce({
      answer: "**Phương pháp nghiên cứu**\n\n- Thiết kế đánh giá hồi cứu trên 300 ca [1].\n- Ký hiệu chưa có nguồn [8].",
      citations: [{
        citationNumber: 1,
        paperId: "paper-nopdf",
        title: paperNoPdf.title,
        authors: ["Nguyen An"],
        sourceKind: "ABSTRACT",
        excerpt: "We studied hybrid clinical retrieval across 300 cases.",
        available: true,
      }],
    });
    await renderAt("/projects/proj-1?tab=papers&view=paper-analysis&extract=paper-nopdf&from=paper-analysis");

    const tabs = [...container.querySelectorAll<HTMLButtonElement>(".evidence-work-tabs [role='tab']")];
    expect(tabs.map(t => t.textContent?.trim())).toEqual(["Trợ lý AI", "Minh chứng", "Ghi chú nhóm"]);

    // Switch to Trợ lý AI tab — zero auto-AI call!
    await act(async () => tabs[0]!.click());
    await settle();
    expect(mocks.sendChatMessage).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Bạn muốn tìm hiểu điều gì?");
    expect(container.textContent).toContain("Hiện chỉ có Abstract");

    // Click one quick prompt chip → invokes existing projectChatApi.sendMessage scoped to paperId
    const promptChip = [...container.querySelectorAll<HTMLButtonElement>(".evidence-ai-prompt-chip")][0]!;
    await act(async () => promptChip.click());
    await settle();

    expect(mocks.sendChatMessage).toHaveBeenCalledWith(
      "proj-1",
      "Giải thích phương pháp nghiên cứu của bài báo này.",
      "private",
      expect.any(String),
      { paperId: "paper-nopdf" },
    );
    const answer = container.querySelector(".evidence-ai-turn.is-assistant");
    expect(answer?.querySelector("strong")?.textContent).toBe("Phương pháp nghiên cứu");
    expect(answer?.querySelector("ul > li")?.textContent).toBe("Thiết kế đánh giá hồi cứu trên 300 ca [1].");
    expect(answer?.textContent).toContain("Nguồn tham chiếu: Tóm tắt");
    expect(container.textContent).toContain("không phải minh chứng đã kiểm chứng");

    const citation = Array.from(answer?.querySelectorAll("button") ?? []);
    expect(citation.map(button => button.textContent)).toEqual(["[1]"]);
    await act(async () => citation[0]!.click());

    const preview = document.body.querySelector('[role="dialog"]');
    expect(preview?.textContent).toContain(paperNoPdf.title);
    expect(preview?.textContent).toContain("Abstract");
    expect(preview?.querySelector("blockquote")?.textContent).toBe("We studied hybrid clinical retrieval across 300 cases.");
    expect(preview?.querySelector('a[href*="view=library"]')?.getAttribute("href"))
      .toBe("/projects/proj-1?tab=papers&view=library&source=paper-nopdf");
  });

  it("supports direct PDF text selection and Pin-on-PDF into Evidence and Notes with exact PDF page locator", async () => {
    const paperWithPdf: ResearchSynthesisPaper = {
      ...paperNoPdf,
      paperId: "paper-pdf",
      title: "Full-Text Clinical Retrieval Study",
      fullTextAvailable: true,
      fullTextStatus: "AUTHORIZED_PROJECT_PDF",
      projectFileCount: 1,
    };
    mocks.evidenceWorkspace.mockResolvedValue({ page: 1, pageSize: 20, total: 1, hasNext: false, items: [paperWithPdf], questions: [], themes: [] });
    mocks.paperAnalysis.mockResolvedValue({
      paperId: "paper-pdf",
      title: paperWithPdf.title,
      authors: paperWithPdf.authors,
      abstractText: paperWithPdf.abstractText,
      fullTextAvailable: true,
      fullTextStatus: "AUTHORIZED_PROJECT_PDF",
      projectFiles: [{ id: "file-1", originalName: "paper.pdf", version: 1, createdAt: "2026-12-06T00:00:00Z" }],
      sources: [
        {
          id: "project-pdf:file-1",
          kind: "PROJECT_PDF",
          label: "PDF do nhóm bổ sung",
          availability: "PROJECT_PDF_READY",
          accessState: "PROJECT_PRIVATE",
          verificationState: "PROJECT_PRIVATE_PDF",
          fileId: "file-1",
          readableInWorkspace: true,
          usableForFullTextScreening: true,
        },
      ],
      knowledge: null,
      analysis: null,
    });
    mocks.download.mockResolvedValue(new Blob(["%PDF-1.4"], { type: "application/pdf" }));

    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-pdf&from=my-work");
    // Allow detailQuery → download → React.lazy Suspense chain to resolve cleanly
    await settle();
    await settle();

    // Minimal composer: no bulky standalone AI card on mount, only compact toolbar with dropdown + Mở rộng + Gợi ý AI
    expect(container.textContent).not.toContain("Gợi ý AI có sẵn cho bài báo này");
    expect(container.querySelector('select[aria-label="Phân loại nội dung"]')).not.toBeNull();

    // PDF preview rendered with selectable=true
    const pdfMock = container.querySelector('[data-testid="mock-pdf-preview"]');
    expect(pdfMock?.getAttribute("data-selectable")).toBe("true");

    // 1. Highlight text on PDF page 3 → click "Lưu minh chứng" → attaches exact quote + "PDF p. 3"
    const highlightTrigger = container.querySelector<HTMLButtonElement>('[data-testid="mock-pdf-select"]')!;
    await act(async () => highlightTrigger.click());
    await settle();
    expect(container.textContent).toContain("Trang 3");
    const saveEvAction = [...container.querySelectorAll<HTMLButtonElement>(".evidence-pdf-action-bar button")].find(b => b.textContent?.includes("Lưu minh chứng"))!;
    await act(async () => saveEvAction.click());
    await settle();

    expect(container.textContent).toContain("PDF p. 3");
    expect(container.textContent).toContain("Dual-encoder retrieval achieved 0.91 Recall@10.");

    // 2. Pin-on-PDF mode → toggle shows clear non-loading label, supports multiple pins without replacing previous pins, and never reloads PDF
    const pinModeBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Ghim vào PDF"))!;
    await act(async () => pinModeBtn.click());
    await settle();
    expect(container.querySelector('[data-testid="mock-pdf-preview"]')?.getAttribute("data-pin-mode")).toBe("true");
    expect(container.textContent).toContain("Tắt chế độ ghim");
    expect(container.textContent).not.toContain("Đang ghim…");
    expect(mocks.download).toHaveBeenCalledTimes(1);

    const pinTrigger = container.querySelector<HTMLButtonElement>('[data-testid="mock-pdf-pin"]')!;
    await act(async () => pinTrigger.click());
    await settle();
    expect(container.textContent).toContain("Đã ghim vị trí · Trang 4");
    expect(container.querySelectorAll('[data-pdf-pin^="session-"]')).toHaveLength(1);

    // Placing a second pin keeps the first pin instead of overwriting it
    await act(async () => pinTrigger.click());
    await settle();
    expect(container.querySelectorAll('[data-pdf-pin^="session-"]')).toHaveLength(2);
    expect(mocks.download).toHaveBeenCalledTimes(1);

    const noteHereBtn = [...container.querySelectorAll<HTMLButtonElement>(".evidence-pdf-action-bar button")].find(b => b.textContent?.includes("Ghi chú tại đây"))!;
    await act(async () => noteHereBtn.click());
    await settle();

    const notesTextarea = container.querySelector<HTMLTextAreaElement>(".evidence-notes-panel textarea")!;
    expect(notesTextarea.value).toBe("");
    expect(container.querySelector('[aria-label="Đoạn nguồn đính kèm cho ghi chú"]')?.textContent).toContain("PDF p. 4");
    expect(container.querySelectorAll('[data-pdf-pin^="session-"]')).toHaveLength(2);
  });
});
