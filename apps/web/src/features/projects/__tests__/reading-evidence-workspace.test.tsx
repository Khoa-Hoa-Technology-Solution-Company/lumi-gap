// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectEvidence, ResearchSynthesisPaper } from "@trend/shared-types";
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
  updatePaper: vi.fn(),
  paperNotes: vi.fn(),
  createPaperNote: vi.fn(),
  chatListHistory: vi.fn(),
  chatSendMessage: vi.fn(),
  chatClearPaperHistory: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("../api/project-research.api", () => ({ researchApi: mocks }));
vi.mock("../api/project-chat.api", () => ({
  projectChatApi: {
    listHistory: (...args: unknown[]) => mocks.chatListHistory(...args),
    sendMessage: (...args: unknown[]) => mocks.chatSendMessage(...args),
    clearPaperHistory: (...args: unknown[]) => mocks.chatClearPaperHistory(...args),
  },
}));
vi.mock("../api/projects.api", () => ({ projectsApi: { updatePaper: mocks.updatePaper } }));
vi.mock("@/services/confirmation", () => ({ confirmUnsavedChanges: mocks.confirm }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (value: { user: { id: string } }) => unknown) => select({ user: { id: "actor" } }) }));
vi.mock("@/i18n", async () => {
  const { vietnameseWorkspaceI18n } = await import("./workspace-ui-locale");
  return { useI18n: vietnameseWorkspaceI18n };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const paper: ResearchSynthesisPaper = {
  paperId: "paper-1",
  title: "Hybrid Retrieval for Clinical QA",
  doi: "10.1000/clinical-qa",
  publicationYear: 2025,
  authors: ["Nguyen Van A", "Tran Thi B"],
  journalName: "JAMIA",
  abstractText: "We propose a dual-encoder retrieval method combined with BM25 reranking on 500 clinical queries.",
  notes: "Initial team thought about dataset split.",
  paperUpdatedAt: "2026-12-06T00:00:00Z",
  fullTextAvailable: false,
  eligible: true,
  eligibilityReason: null,
  screeningStatus: "INCLUDED",
  extractionCount: 1,
  verifiedCount: 0,
  entries: [],
  themes: ["retrieval"],
  questions: [],
};

const existingLegacyItem: ProjectEvidence = {
  id: "ev-legacy",
  projectId: "proj-1",
  paperId: "paper-1",
  version: 2,
  origin: "HUMAN",
  reviewState: "PENDING",
  reviewRationale: "",
  extractedById: "actor",
  extractedByName: "Nguyen Van A",
  reviewedById: null,
  reviewedByName: null,
  reviewedAt: null,
  createdAt: "2026-12-05T00:00:00Z",
  updatedAt: "2026-12-05T00:00:00Z",
  claim: "Dual-encoder improved Recall@10 by 12%.",
  methodology: "5-fold cross-validation with BM25 reranking",
  population: "500 clinical queries",
  results: "Recall@10 = 0.89",
  limitations: "Single hospital dataset",
  context: "Clinical question answering",
  quotation: "Dual-encoder improved Recall@10 by 12%.",
  locator: "Abstract",
  themes: ["retrieval"],
  criteriaValues: { "crit-1": "BERT-base" },
  sourceSnapshot: { sourceKind: "ABSTRACT" },
  sourceTitle: paper.title,
  sourceScope: "ABSTRACT",
  verificationStatus: "NEEDS_VERIFICATION",
};

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 30));
  });
}

async function renderAt(path: string, readOnly = false) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ResearchEvidence projectId="proj-1" readOnly={readOnly} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
}

async function fillTextarea(labelPrefix: string, value: string) {
  const label = [...container.querySelectorAll("label")].find(el => el.textContent?.includes(labelPrefix));
  expect(label, `label "${labelPrefix}"`).toBeDefined();
  const control = label!.querySelector<HTMLTextAreaElement | HTMLInputElement>("textarea,input")!;
  await act(async () => {
    const proto = control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(control, value);
    control.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  mocks.evidenceWorkspace.mockResolvedValue({ page: 1, pageSize: 20, total: 1, hasNext: false, items: [paper], questions: [], themes: ["retrieval"] });
  mocks.evidence.mockResolvedValue({ page: 1, pageSize: 20, total: 1, hasNext: false, items: [existingLegacyItem] });
  mocks.matrixCriteria.mockResolvedValue([{ id: "crit-1", label: "Model architecture", description: "", position: 0, version: 1, createdById: "actor", createdAt: "", updatedAt: "" }]);
  mocks.suggestions.mockResolvedValue([]);
  mocks.createEvidence.mockResolvedValue({});
  mocks.editEvidence.mockResolvedValue({});
  mocks.updatePaper.mockResolvedValue({});
  mocks.paperNotes.mockResolvedValue({ items: [], legacyNote: paper.notes });
  mocks.chatListHistory.mockResolvedValue([]);
  mocks.chatClearPaperHistory.mockResolvedValue({ deletedCount: 0 });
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Reading-first Evidence & Notes Workspace", () => {
  it("opens directly into focused reading workspace without overview table, source picker, or auto-AI calls, and supports 1-field Quick Capture", async () => {
    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-1&from=my-work");

    // Focused reading workspace: no overview table, no overview filters, no redundant source picker
    expect(container.querySelector("table.evidence-table")).toBeNull();
    expect(container.querySelector(".evidence-inline-picker")).toBeNull();
    expect(container.textContent).toContain("Quay lại Bài được chấp nhận");
    expect(container.textContent).toContain("Hybrid Retrieval for Clinical QA");
    expect(container.textContent).toContain("We propose a dual-encoder retrieval method");

    // Zero auto-AI or suggestions fetch on mount
    expect(mocks.suggestions).not.toHaveBeenCalled();
    expect(mocks.paperAnalysis).not.toHaveBeenCalled();

    // Default Quick Capture renders ONLY 1 textarea (no 6-textarea form wall!)
    const formTextareas = container.querySelectorAll("form.evidence-capture-composer textarea");
    expect(formTextareas).toHaveLength(1);

    // Select optional Phương pháp via compact dropdown (no 7-chip clutter) and save draft without opening advanced fields
    expect(container.querySelectorAll(".evidence-kind-chip")).toHaveLength(0);
    const kindSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Phân loại nội dung"]')!;
    expect(kindSelect).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(kindSelect, "METHOD");
      kindSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await fillTextarea("Nội dung trích xuất", "Kết hợp dual-encoder với BM25 reranking.");

    const saveDraftBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === "Lưu bản nháp")!;
    await act(async () => saveDraftBtn.click());
    await settle();

    expect(mocks.createEvidence).toHaveBeenCalledWith(
      "proj-1",
      expect.objectContaining({
        paperId: "paper-1",
        claim: "Kết hợp dual-encoder với BM25 reranking.",
        evidenceKind: "METHOD",
        draft: true,
        origin: "HUMAN",
      }),
    );
  });

  it("switches cleanly between Quick Capture and Structured Analysis without losing entered fields or custom criteria", async () => {
    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-1&from=my-work");

    await fillTextarea("Nội dung trích xuất", "Core method insight");
    const expandToggle = container.querySelector<HTMLButtonElement>(".evidence-disclosure-toggle")!;
    await act(async () => expandToggle.click());
    await settle();
    const structuredToggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Phân tích có cấu trúc"))!;
    await act(async () => structuredToggle.click());
    await settle();

    await fillTextarea("Hạn chế", "Small single-hospital sample");
    await fillTextarea("Model architecture", "DeBERTa-v3");

    // Collapse back to Quick Capture and verify structured values remain preserved on save
    await act(async () => expandToggle.click());
    await settle();

    const saveBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === "Lưu để kiểm chứng")!;
    await act(async () => saveBtn.click());
    await settle();

    expect(mocks.createEvidence).toHaveBeenCalledWith(
      "proj-1",
      expect.objectContaining({
        claim: "Core method insight",
        limitations: "Small single-hospital sample",
        criteriaValues: { "crit-1": "DeBERTa-v3" },
        draft: false,
      }),
    );
  });

  it("preserves earlier reading notes and posts a new team note without writing evidence", async () => {
    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-1&from=my-work");

    const notesTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(b => b.textContent?.includes("Ghi chú nhóm"))!;
    await act(async () => notesTab.click());
    await settle();

    // Old project notes stay visible alongside the per-person notes feed.
    expect(container.querySelector('[data-testid="saved-team-notes"]')).not.toBeNull();
    expect(container.textContent).toContain("Initial team thought about dataset split.");
    expect(container.textContent).toContain("không phải minh chứng đã kiểm chứng");
    const content = "Có thể áp dụng cách chia 5-fold cho thực nghiệm của nhóm.";
    const composer = container.querySelector<HTMLTextAreaElement>(".evidence-notes-panel textarea")!;
    mocks.createPaperNote.mockImplementation(async () => {
      mocks.paperNotes.mockResolvedValue({ legacyNote: paper.notes, items: [{
        id: "note-1", authorName: "Nguyen Van A", content,
        createdAt: paper.paperUpdatedAt, updatedAt: paper.paperUpdatedAt, canEdit: true, canDelete: true,
      }] });
    });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(composer, content);
      composer.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const saveNoteBtn = container.querySelector<HTMLButtonElement>(".evidence-note-composer button[type=submit]")!;
    await act(async () => saveNoteBtn.click());
    await settle();

    expect(mocks.createPaperNote).toHaveBeenCalledWith("proj-1", "paper-1", { content });
    expect(mocks.updatePaper).not.toHaveBeenCalled();
    expect(mocks.createEvidence).not.toHaveBeenCalled();

    expect(composer.value).toBe("");
    expect(container.querySelector('[data-testid="saved-team-notes"]')?.textContent).toContain(
      "Có thể áp dụng cách chia 5-fold cho thực nghiệm của nhóm.",
    );
  });

  it("preserves legacy multi-field extractions when editing and enforces read-only view cleanly", async () => {
    // 1. Read-only mode hides composer and save actions while retaining reading panel and saved evidence
    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-1&from=my-work", true);
    expect(container.querySelector("form.evidence-capture-composer")).toBeNull();
    expect(container.textContent).toContain("Dual-encoder improved Recall@10 by 12%.");

    // 2. Writable mode: clicking Edit on legacy multi-field item opens Structured mode with all fields retained
    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-1&from=my-work", false);
    const editBtn = [...container.querySelectorAll<HTMLButtonElement>(".evidence-saved-card button")].find(b => b.textContent?.trim() === "Sửa")!;
    await act(async () => editBtn.click());
    await settle();

    expect(container.textContent).toContain("Chỉnh sửa minh chứng (v2)");
    expect(container.querySelector(".evidence-structured-section")).not.toBeNull();

    const updateBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === "Cập nhật trích xuất")!;
    await act(async () => updateBtn.click());
    await settle();

    expect(mocks.editEvidence).toHaveBeenCalledWith(
      "proj-1",
      "ev-legacy",
      expect.objectContaining({
        expectedVersion: 2,
        methodology: "5-fold cross-validation with BM25 reranking",
        limitations: "Single hospital dataset",
        criteriaValues: { "crit-1": "BERT-base" },
      }),
    );
  });

  it("loads persisted per-paper private AI history, saves new turns across re-entry, and allows clearing the conversation", async () => {
    const savedHistory = [
      {
        id: "msg-u-1",
        projectId: "proj-1",
        userId: "actor",
        paperId: "paper-1",
        scope: "private" as const,
        role: "user" as const,
        content: "Giải thích phương pháp nghiên cứu của bài báo này.",
        selectedPassage: { quote: "dual-encoder retrieval method", locator: "Abstract", sourceScope: "ABSTRACT" as const },
        citedPaperIds: [],
        createdAt: "2026-12-29T10:00:00Z",
      },
      {
        id: "msg-a-1",
        projectId: "proj-1",
        userId: "actor",
        paperId: "paper-1",
        scope: "private" as const,
        role: "assistant" as const,
        content: "Bài báo kết hợp dual-encoder với BM25 reranking trên 500 câu hỏi lâm sàng.",
        citedPaperIds: ["paper-1"],
        citations: [{
          citationNumber: 1,
          paperId: "paper-1",
          title: paper.title,
          authors: paper.authors,
          publicationYear: 2025,
          journalName: "JAMIA",
          doi: paper.doi,
          sourceKind: "ABSTRACT" as const,
          excerpt: paper.abstractText,
          pageNumber: null,
          chunkId: null,
          screeningStatus: "INCLUDED" as const,
          available: true,
        }],
        createdAt: "2026-12-29T10:00:01Z",
      },
    ];
    mocks.chatListHistory.mockResolvedValue(savedHistory);
    mocks.chatClearPaperHistory.mockResolvedValue({ deletedCount: 2 });

    await renderAt("/projects/proj-1?tab=papers&view=evidence&extract=paper-1&from=my-work");
    expect(mocks.chatListHistory).not.toHaveBeenCalled();

    const aiTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(b => b.textContent?.includes("Trợ lý AI"))!;
    await act(async () => aiTab.click());
    await settle();

    expect(mocks.chatListHistory).toHaveBeenCalledWith("proj-1", 100, "private", undefined, "paper-1");
    expect(container.textContent).toContain("Bài báo kết hợp dual-encoder với BM25 reranking");
    expect(container.textContent).toContain("Đoạn đính kèm (Abstract)");
    expect(container.textContent).toContain("Lịch sử riêng của bạn cho bài báo này");

    const clearTrigger = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Xóa hội thoại"))!;
    await act(async () => clearTrigger.click());
    await settle();

    const confirmClear = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === "Xóa")!;
    await act(async () => confirmClear.click());
    await settle();

    expect(mocks.chatClearPaperHistory).toHaveBeenCalledWith("proj-1", "paper-1");
    expect(container.textContent).toContain("Bạn muốn tìm hiểu điều gì?");
  });
});
