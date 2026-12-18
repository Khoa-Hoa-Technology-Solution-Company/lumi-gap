// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManuscriptResearchSourceEvidence, ManuscriptResearchSourcesResponse } from "@trend/shared-types";
import { ManuscriptResearchSources } from "../manuscript-research-sources";
import { ManuscriptAi } from "../manuscript-ai";

const mocks = vi.hoisted(() => ({
  researchSources: vi.fn(),
  assist: vi.fn(),
  aiRun: vi.fn(),
  cancelAi: vi.fn(),
}));

vi.mock("../manuscripts.api", () => ({ manuscriptsApi: mocks }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const verifiedItem: ManuscriptResearchSourceEvidence = {
  id: "ev-1",
  version: 2,
  paperId: "paper-1",
  paperTitle: "Transformer Retrieval Study",
  publicationYear: 2025,
  journalName: "ACL",
  authors: ["Jane Doe"],
  citationKey: "doe2025",
  inBib: true,
  citedInTex: false,
  claim: "Hybrid retrieval improved recall by 14%.",
  quotation: "Hybrid retrieval improved recall by 14% over BM25.",
  locator: "Section 4.2, Table 2",
  context: "Benchmark evaluation",
  methodology: "Controlled retrieval benchmark",
  population: "10,000 scientific abstracts",
  results: "Recall@10 = 0.88",
  limitations: "Evaluated only on English corpora",
  themes: ["Retrieval"],
  criteriaValues: {},
  origin: "HUMAN",
  reviewState: "ACCEPTED",
  verificationStatus: "VERIFIED",
  sourceScope: "ABSTRACT",
  sourceNeedsReview: false,
  eligible: true,
  extractedByName: "Nguyen Van A",
  reviewedByName: "Tran Thi B",
  relatedQuestions: [{ id: "rq-1", text: "How does hybrid retrieval compare?" }],
  relatedGaps: [],
  adoptedInManuscript: null,
  updatedAt: "2026-12-06T00:00:00Z",
};

describe("ManuscriptResearchSources & Evidence-Assisted ManuscriptAi (P1/P2)", () => {
  it("renders verified evidence, stale adopted warnings, citation insertion, and non-auto AI selection", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const response: ManuscriptResearchSourcesResponse = {
      evidence: { items: [verifiedItem], total: 1, page: 1, pageSize: 15, hasNext: false },
      notes: [
        {
          paperId: "paper-1",
          paperTitle: "Transformer Retrieval Study",
          publicationYear: 2025,
          authors: ["Jane Doe"],
          citationKey: "doe2025",
          notes: "Remember to contrast with sparse-only baseline.",
          tags: ["rag"],
          screeningStatus: "INCLUDED",
          eligible: true,
          inBib: true,
          citedInTex: false,
          updatedAt: "2026-12-06T00:00:00Z",
        },
      ],
      themes: ["Retrieval"],
      questions: [{ id: "rq-1", text: "How does hybrid retrieval compare?" }],
      criteria: [],
      adoptedEvidence: [
        {
          evidenceId: "ev-stale",
          adoptedVersion: 1,
          currentVersion: 2,
          paperId: "paper-2",
          paperTitle: "Older Study",
          citationKey: "old2023",
          claim: "Old claim",
          adoptedAt: "2026-12-05T00:00:00Z",
          adoptedByName: "Alice",
          mode: "AI",
          stale: true,
          staleReasons: ["Minh chứng đã được chỉnh sửa từ v1 lên v2."],
          currentReviewState: "PENDING",
          eligible: true,
        },
      ],
    };
    mocks.researchSources.mockResolvedValue(response);

    const onToggleSelectEvidence = vi.fn();
    const onInsertCitation = vi.fn().mockResolvedValue(true);
    const onOpenAiWithSelection = vi.fn();

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={client}>
            <ManuscriptResearchSources
              projectId="proj-1"
              manuscriptId="ms-1"
              contextData={{
                references: [
                  { id: "paper-1", title: "Transformer Retrieval Study", authors: ["Jane Doe"], year: 2025, doi: null, citationKey: "doe2025", bibtex: "", screeningStatus: "INCLUDED", eligible: true, evidenceStatus: "COMPLETED", extractionCount: 1, verifiedCount: 1, inBib: true, citedInTex: false },
                ],
                plan: null,
                gaps: [],
                evidence: [],
              }}
              contextLoading={false}
              contextError={false}
              canWrite={true}
              canCiteHere={true}
              canInsertInTex={true}
              busy={false}
              bibKeySet={new Set(["doe2025"])}
              citedKeySet={new Set()}
              missingKeys={[]}
              compiledSuccess={false}
              selectedEvidence={[]}
              onToggleSelectEvidence={onToggleSelectEvidence}
              onOpenAiWithSelection={onOpenAiWithSelection}
              onInsertCitation={onInsertCitation}
              onOpenCitationPicker={vi.fn()}
            />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });

    // Stale adopted warning displayed
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("1 minh chứng từng sử dụng trong bản thảo đã thay đổi");
    // Evidence card renders claim, abstract-only badge, verified badge
    expect(host.textContent).toContain("Hybrid retrieval improved recall by 14%.");
    expect(host.textContent).toContain("Chỉ tóm tắt");
    expect(host.textContent).toContain("Đã kiểm chứng · v2");

    // Clicking "Sử dụng để viết" selects evidence without firing any AI call
    const useBtn = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Sử dụng để viết"))!;
    await act(async () => { useBtn.click(); });
    expect(onToggleSelectEvidence).toHaveBeenCalledWith(verifiedItem);
    expect(mocks.assist).not.toHaveBeenCalled();

    // Clicking "Chèn trích dẫn" invokes existing citation pipeline
    const citeBtn = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Chèn trích dẫn"))!;
    await act(async () => { citeBtn.click(); });
    expect(onInsertCitation).toHaveBeenCalledWith("paper-1");

    // Switch to Papers tab -> View evidence uses &paper= (NOT &extract=)
    const papersTab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(b => b.textContent?.includes("Tài liệu"))!;
    await act(async () => { papersTab.click(); });
    const evLink = [...host.querySelectorAll<HTMLAnchorElement>("a")].find(a => a.textContent?.includes("View evidence"))!;
    expect(evLink.getAttribute("href")).toContain("view=evidence&paper=paper-1");
    expect(evLink.getAttribute("href")).not.toContain("extract=");

    // Switch to Notes tab -> explicitly warns unverified working notes
    const notesTab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(b => b.textContent?.includes("Ghi chú"))!;
    await act(async () => { notesTab.click(); });
    expect(host.textContent).toContain("Ghi chú tự do chưa kiểm chứng");
    expect(host.textContent).toContain("Remember to contrast with sparse-only baseline.");
  });

  it("sends explicit selectedEvidence + sectionIntent to ManuscriptAi only on submit and never records acceptance on reject", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const completedRun = {
      id: "run-1",
      status: "completed" as const,
      input: {
        fileId: "file-1",
        action: "continue" as const,
        from: 0,
        to: 0,
        original: "",
        instruction: "Write related work",
        language: "English",
        sectionIntent: "related_work" as const,
        selectedEvidence: [{ evidenceId: "ev-1", expectedVersion: 2 }],
      },
      result: {
        text: "Doe et al. \\cite{doe2025} reported a 14% recall gain.",
        explanation: "Grounded on verified evidence v2.",
        citations: [],
        usedEvidence: [{ evidenceId: "ev-1", version: 2, paperId: "paper-1", citationKey: "doe2025", sourceScope: "ABSTRACT" as const, claim: verifiedItem.claim }],
        warnings: [],
        scope: { fileId: "file-1", path: "main.tex", sourceSequence: 1, sourceVersion: 1 },
      },
      error: null,
    };
    mocks.assist.mockResolvedValue(completedRun);
    mocks.aiRun.mockResolvedValue(completedRun);

    const onAccepted = vi.fn();
    const apply = vi.fn().mockResolvedValue(undefined);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={client}>
            <ManuscriptAi
              project="proj-1"
              manuscript="ms-1"
              filename="main.tex"
              selectionLength={0}
              canWrite={true}
              capture={() => ({
                target: { fileId: "file-1", original: "", before: "", after: "", start: {} as never, end: {} as never },
                input: { fileId: "file-1", from: 0, to: 0, original: "", sourceSequence: 1 },
              })}
              apply={apply}
              onAccepted={onAccepted}
              selectedEvidence={[verifiedItem]}
            />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });

    // No AI request fired on mount with selectedEvidence
    expect(mocks.assist).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Minh chứng làm ngữ cảnh (1/10)");

    // Select action "continue" + sectionIntent "related_work" and submit
    const selects = [...host.querySelectorAll("select")];
    await act(async () => {
      selects[0]!.value = "continue";
      selects[0]!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      selects[1]!.value = "related_work";
      selects[1]!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const form = host.querySelector("form")!;
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });

    expect(mocks.assist).toHaveBeenCalledWith(
      "proj-1",
      "ms-1",
      expect.objectContaining({
        action: "continue",
        sectionIntent: "related_work",
        selectedEvidence: [{ evidenceId: "ev-1", expectedVersion: 2 }],
      }),
    );

    // Proposal preview lists grounded evidence
    expect(host.textContent).toContain("Minh chứng đã dùng để tạo đề xuất:");
    expect(host.textContent).toContain("[doe2025] v2");

    // Reject proposal -> must NOT modify manuscript or call onAccepted
    const rejectBtn = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Reject suggestion"))!;
    await act(async () => { rejectBtn.click(); });
    expect(apply).not.toHaveBeenCalled();
    expect(onAccepted).not.toHaveBeenCalled();
  });
});
