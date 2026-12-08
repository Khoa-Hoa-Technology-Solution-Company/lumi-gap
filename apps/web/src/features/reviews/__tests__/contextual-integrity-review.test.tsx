// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcademicReviewInput, ReviewIntegrityEvidenceMap } from "@trend/shared-types";
import { ReviewIntegrityChecklist } from "../components/review-integrity-checklist";
import { computeRubricReadiness } from "../review-readiness";
import { scientificIntegrityChecks } from "@trend/shared-types";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "vi",
    t: (key: string, values?: Record<string, string | number>) => {
      if (!values) return key;
      let out = key;
      for (const [k, v] of Object.entries(values)) out += `:${k}=${v}`;
      return out;
    },
  }),
}));

const sampleEvidence: ReviewIntegrityEvidenceMap = {
  sources: {
    access: "AVAILABLE",
    executionStatus: "COMPLETED",
    facts: [{ label: "citation_metadata_verified", value: "10/12", tone: "attention" }],
    findings: [
      {
        id: "f-page-4",
        criterionKey: "sources",
        checker: "CITATION_CHECKER",
        code: "UNDEFINED_CITATION",
        severity: "WARNING",
        title: 'Citation key "smith2024" not found in bibliography',
        description: "Key smith2024 appears in manuscript text without a bibliography entry.",
        sourceProvider: "LATEX_CITATIONS_V1",
        locator: "main.tex · Page 4",
        recommendedAction: "Add smith2024 to references.bib",
        checkedAt: "2026-12-07T00:00:00Z",
      },
      {
        id: "f-no-page",
        criterionKey: "sources",
        checker: "REFERENCE_VALIDATOR",
        code: "NO_DOI_MANUAL_VERIFICATION",
        severity: "INFO",
        title: "1 reference without DOI",
        description: "Manual check supported.",
        sourceProvider: "REFERENCE_VALIDATOR",
        locator: "references.bib (book2020)",
        checkedAt: "2026-12-07T00:00:00Z",
      },
    ],
  },
  data: {
    access: "AVAILABLE",
    facts: [{ label: "research_outputs_registered", value: "outputs:2:1", tone: "attention" }],
  },
};

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Result-Centric Research Integrity Screening & Human Review UX", () => {
  it("renders 3 sections (Results -> Issues -> Mentor Assessment), localizes evidence facts, jumps only to valid PDF pages, and enforces EXCERPT & INSUFFICIENT_EVIDENCE approval gates", async () => {
    const onChange = vi.fn();
    const onJumpToPdfPage = vi.fn();
    const onCreateRevision = vi.fn().mockReturnValue({ added: true });

    await act(async () => {
      root.render(
        <ReviewIntegrityChecklist
          value={{}}
          onChange={onChange}
          disabled={false}
          evidence={sampleEvidence}
          revisionNumber={3}
          onJumpToPdfPage={onJumpToPdfPage}
          onCreateRevisionFromConcern={onCreateRevision}
        />,
      );
    });

    // Section A: Revision badge v3 & progressive disclosure label (not misleading "có minh chứng" headline)
    expect(document.body.textContent).toContain("v3");
    expect(document.body.textContent).toContain("Chi tiết rà soát");
    expect(document.body.textContent).toContain("2/8 tiêu chí có thông tin hỗ trợ");

    // Section B: Real finding appears with "Xem minh chứng & tiêu chí" and valid page 4 jump
    const issuesSection = document.querySelector('[data-section="screening-issues"]')!;
    expect(issuesSection).not.toBeNull();
    expect(issuesSection.textContent).toContain("smith2024");

    const openCriterionBtn = [...issuesSection.querySelectorAll("button")].find(b =>
      b.textContent?.includes("Xem minh chứng & tiêu chí"),
    ) as HTMLButtonElement;
    await act(async () => openCriterionBtn.click());

    // `sources` detail opens with valid PDF jump button ONLY for `Page 4` (never fabricated for `book2020`)
    const sourcesDetail = document.getElementById("integrity-detail-sources")!;
    expect(sourcesDetail).not.toBeNull();
    const jumpBtns = [...sourcesDetail.querySelectorAll("button")].filter(b => b.textContent?.includes("Đi tới trang 4"));
    expect(jumpBtns).toHaveLength(1);
    await act(async () => jumpBtns[0]!.click());
    expect(onJumpToPdfPage).toHaveBeenCalledWith(4);

    // Single-open accordion: opening `data` closes `sources` and renders localized Vietnamese fact (zero raw "with version/DOI/hash")
    const dataTitleBtn = document.querySelector("#integrity-row-data .rw-integrity-title-btn") as HTMLButtonElement;
    await act(async () => dataTitleBtn.click());
    const dataDetail = document.getElementById("integrity-detail-data")!;
    expect(dataDetail).not.toBeNull();
    expect(document.getElementById("integrity-detail-sources")).toBeNull();
    expect(dataDetail.textContent).toContain("2 sản phẩm (1 có phiên bản/DOI)");
    expect(dataDetail.textContent).not.toContain("with version/DOI/hash");

    // Select INSUFFICIENT_EVIDENCE on `data`
    const insufficientBtn = document.querySelector('#integrity-row-data button[data-choice="insufficient"]') as HTMLButtonElement;
    await act(async () => insufficientBtn.click());
    expect(onChange).toHaveBeenLastCalledWith({ data: { status: "INSUFFICIENT_EVIDENCE" } });

    // Readiness: INSUFFICIENT_EVIDENCE blocks STRONG approval, and EXCERPT scope ALSO blocks STRONG approval
    const allChecked = Object.fromEntries(scientificIntegrityChecks.map(c => [c.key, { status: "CHECKED" as const }]));
    const withInsufficient = {
      ...allChecked,
      data: { status: "INSUFFICIENT_EVIDENCE" as const, note: "Thiếu link dataset và mã commit cho bảng kết quả 2." },
    };
    const readinessInsufficient = computeRubricReadiness({
      criteria: [],
      responses: {},
      reviewMode: "RUBRIC_ASSESSMENT",
      commentOnly: false,
      overallAssessment: "STRONG",
      overallComment: "Good draft overall.",
      requiredRevisions: [],
      integrityChecks: withInsufficient,
      guidelines: ["LumiGap Scientific Manuscript Review Rubric v2.0"],
      origin: "MENTOR_GUIDANCE",
      previousRevisionItems: [],
    });
    expect(readinessInsufficient.hasIntegrityInsufficient).toBe(true);
    expect(readinessInsufficient.issues.some(i => i.labelKey === "reviewWorkspace.readiness.integrityInsufficientBlocksApproval")).toBe(true);

    const readinessExcerptStrong = computeRubricReadiness({
      criteria: [],
      responses: {},
      reviewMode: "RUBRIC_ASSESSMENT",
      commentOnly: false,
      overallAssessment: "STRONG",
      overallComment: "Excerpt looks good.",
      requiredRevisions: [],
      integrityChecks: allChecked,
      guidelines: ["LumiGap Scientific Manuscript Review Rubric v2.0"],
      origin: "MENTOR_GUIDANCE",
      isExcerptScope: true,
      previousRevisionItems: [],
    });
    expect(readinessExcerptStrong.isReadyToSubmit).toBe(false);
    expect(readinessExcerptStrong.issues.some(i => i.labelKey === "reviewWorkspace.readiness.excerptBlocksApproval")).toBe(true);
  });

  it("shows single optional external similarity CTA (no duplicate header button), localizes citation statuses, and supports AI CTA when not yet run", async () => {
    const onRunAssistedChecks = vi.fn();
    const onAttachSimilarityReport = vi.fn().mockResolvedValue(undefined);
    const onChange = vi.fn();

    await act(async () => {
      root.render(
        <ReviewIntegrityChecklist
          value={{}}
          onChange={onChange}
          disabled={false}
          evidence={sampleEvidence}
          revisionNumber={3}
          onRunAssistedChecks={onRunAssistedChecks}
          onAttachSimilarityReport={onAttachSimilarityReport}
          integrityTools={{
            revisionId: "rev-3",
            revisionNumber: 3,
            reviewScopeMode: "FULL",
            aiJobStatus: "NOT_RUN",
            canAttachSimilarity: true,
            canRunChecks: true,
            similarityReport: null,
            citationSources: [
              {
                key: "smith2024",
                title: "Evaluated Paper",
                doi: "10.1000/smith2024",
                provider: "crossref",
                verificationStatus: "RETRACTED",
                reason: "Retraction notice reported",
                checkedAt: "2026-12-07T00:00:00Z",
              },
            ],
            tools: [
              { toolId: "similarity", status: "NOT_RUN", summary: "Chưa có báo cáo được cung cấp.", findingCount: 0, canRun: true },
              { toolId: "references", status: "COMPLETED", summary: "1 nguồn cần xem xét", findingCount: 1, canRun: true },
              { toolId: "ai_assistant", status: "NOT_RUN", summary: "AI chưa rà soát phiên bản này.", findingCount: 0, canRun: true },
              { toolId: "research_evidence", status: "COMPLETED", summary: "2/8 tiêu chí có thông tin hỗ trợ.", findingCount: 0, canRun: false },
            ],
          }}
        />,
      );
    });

    // Always-visible limitation in Section A: similarity not checked
    expect(document.body.textContent).toContain("Chưa kiểm tra tương đồng văn bản.");
    // No duplicate "Đính kèm Turnitin" button in header; only ONE "Bổ sung báo cáo" entry point inside Chi tiết rà soát
    const addSimBtns = [...document.querySelectorAll("button")].filter(
      b => b.textContent?.includes("Bổ sung báo cáo") || b.textContent?.includes("Đính kèm Turnitin"),
    );
    expect(addSimBtns).toHaveLength(1);

    // Primary CTA when refs done & AI not run: "Rà soát bằng AI"
    const aiCta = [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === "Rà soát bằng AI") as HTMLButtonElement;
    expect(aiCta).toBeDefined();
    await act(async () => aiCta.click());
    expect(onRunAssistedChecks).toHaveBeenCalledWith(["ai_assistant"], false);

    // View citation source -> localized Vietnamese "Đã thu hồi" (not raw English RETRACTED)
    const viewSourcesBtn = [...document.querySelectorAll("button")].find(b => b.textContent?.includes("Xem 1 nguồn")) as HTMLButtonElement;
    await act(async () => viewSourcesBtn.click());
    expect(document.body.textContent).toContain("Evaluated Paper");
    expect(document.body.textContent).toContain("Đã thu hồi");

    // Click single "Bổ sung báo cáo" opens external similarity form
    await act(async () => addSimBtns[0]!.click());
    expect(document.body.textContent).toContain("Bổ sung báo cáo tương đồng bên ngoài");
  });

  it("handles Case A (1-page excerpt, 0 findings) without fake alerts, and enforces human-confirmed AI suggestions + non-overwrite in Case B", async () => {
    let currentValue: NonNullable<AcademicReviewInput["integrityChecks"]> = {};
    const onChange = vi.fn((next: NonNullable<AcademicReviewInput["integrityChecks"]>) => {
      currentValue = next;
    });
    const onSuggestionDecision = vi.fn();
    const onCreateRevision = vi.fn().mockReturnValue({ added: true });
    const onJumpToPdfPage = vi.fn();

    // Case A: 1-page excerpt with 0 findings -> honest message, always-visible limitations, NO Section B card!
    await act(async () => {
      root.render(
        <ReviewIntegrityChecklist
          value={{}}
          onChange={onChange}
          disabled={false}
          commentOnly
          revisionNumber={1}
          integrityTools={{
            revisionId: "rev-excerpt",
            revisionNumber: 1,
            reviewScopeMode: "EXCERPT",
            sharedSectionTitles: ["Conclusion and Future Work", "Expected Contributions"],
            analyzedPageCount: 1,
            actualFindingCount: 0,
            missingEvidenceCount: 5,
            aiJobStatus: "COMPLETED",
            canAttachSimilarity: true,
            canRunChecks: true,
            similarityReport: null,
            citationSources: [],
            aiSuggestions: [],
            dismissedSuggestionIds: [],
            tools: [
              { toolId: "similarity", status: "NOT_RUN", summary: "Chưa có báo cáo được cung cấp.", findingCount: 0, canRun: true },
              { toolId: "references", status: "COMPLETED", summary: "Không có danh mục tài liệu tham khảo trong phần được chia sẻ.", findingCount: 0, canRun: true },
              { toolId: "ai_assistant", status: "COMPLETED", summary: "AI chưa phát hiện vấn đề cụ thể trong phần đã phân tích.", findingCount: 0, canRun: true },
              { toolId: "research_evidence", status: "COMPLETED", summary: "3/8 tiêu chí có thông tin hỗ trợ từ bản nộp.", findingCount: 0, canRun: false },
            ],
          }}
        />,
      );
    });

    expect(document.body.textContent).toContain("Bản trích 1 trang");
    expect(document.body.textContent).toContain("AI chưa phát hiện vấn đề cụ thể trong phần đã phân tích.");
    expect(document.body.textContent).toContain("Chưa kiểm tra tương đồng văn bản.");
    expect(document.body.textContent).toContain("Không có danh mục tài liệu tham khảo trong phạm vi này.");
    expect(document.body.textContent).toContain("Không bắt buộc hoàn thành toàn bộ tiêu chí để gửi góp ý.");
    expect(document.querySelector('[data-section="screening-issues"]')).toBeNull(); // Zero empty/fake finding box!

    // Case B: AI findings & suggestions -> Mentor progress MUST stay 0/8 until explicit apply; dismiss never marks CHECKED
    const toolsWithSuggestions = {
      revisionId: "rev-2",
      revisionNumber: 2,
      reviewScopeMode: "EXCERPT" as const,
      sharedSectionTitles: ["Conclusion and Future Work", "Expected Contributions"],
      analyzedPageCount: 1,
      actualFindingCount: 2,
      missingEvidenceCount: 4,
      aiJobStatus: "COMPLETED" as const,
      canAttachSimilarity: true,
      canRunChecks: true,
      similarityReport: null,
      citationSources: [],
      dismissedSuggestionIds: [],
      aiSuggestions: [
        {
          id: "sug-data-1",
          criterionKey: "data" as const,
          findingId: "f-data-1",
          category: "REAL_CONCERN" as const,
          title: "Mâu thuẫn cỡ mẫu trong phần kết luận",
          rationale: "Đoạn văn nêu 500 người tham gia nhưng phần sau ghi 50 phản hồi.",
          suggestedStatus: "CONCERN" as const,
          suggestedExplanation: "Cần làm rõ sự chênh lệch giữa 500 người tham gia và 50 phản hồi ở trang 1.",
          suggestedClarification: "Đề nghị nhóm xác nhận cỡ mẫu thực tế đã phân tích.",
          locator: "Trang 1",
          evidenceQuote: "Our survey included 500 participants... only 50 responses",
          scopeLimitationNote: "Đề xuất dựa trên phạm vi trích đoạn được chia sẻ.",
          createdAt: "2026-12-07T08:00:00Z",
        },
        {
          id: "sug-sources-1",
          criterionKey: "sources" as const,
          findingId: "f-src-1",
          category: "INSUFFICIENT_EVIDENCE" as const,
          title: "Chưa thấy nguồn cho nhận định định lượng",
          rationale: "Câu khẳng định tăng hiệu quả 40% chưa có dẫn nguồn trong trích đoạn.",
          suggestedStatus: "INSUFFICIENT_EVIDENCE" as const,
          suggestedExplanation: "Cần bổ sung trích dẫn nguồn cho số liệu tăng hiệu quả 40%.",
          suggestedClarification: "Vui lòng bổ sung tài liệu tham khảo cho số liệu 40%.",
          locator: "Trang 1",
          createdAt: "2026-12-07T08:00:00Z",
        },
      ],
      tools: [
        { toolId: "similarity" as const, status: "NOT_RUN" as const, summary: "Chưa có báo cáo được cung cấp.", findingCount: 0, canRun: true },
        { toolId: "references" as const, status: "COMPLETED" as const, summary: "Không có danh mục tài liệu tham khảo trong phần được chia sẻ.", findingCount: 0, canRun: true },
        { toolId: "ai_assistant" as const, status: "COMPLETED" as const, summary: "Đã phân tích 1 trang · 2 vấn đề cần xem xét.", findingCount: 2, canRun: true },
        { toolId: "research_evidence" as const, status: "COMPLETED" as const, summary: "4/8 tiêu chí có thông tin hỗ trợ.", findingCount: 0, canRun: false },
      ],
    };

    const renderWithValue = async (val: NonNullable<AcademicReviewInput["integrityChecks"]>) => {
      await act(async () => {
        root.render(
          <ReviewIntegrityChecklist
            value={val}
            onChange={onChange}
            disabled={false}
            evidence={sampleEvidence}
            integrityTools={toolsWithSuggestions}
            revisionNumber={2}
            onSuggestionDecision={onSuggestionDecision}
            onCreateRevisionFromConcern={onCreateRevision}
            onJumpToPdfPage={onJumpToPdfPage}
          />,
        );
      });
    };

    await renderWithValue(currentValue);

    // Mentor progress stays 0/8 even with 2 AI issues + 1 citation issue, and NO bulk apply button exists
    expect(document.body.textContent).toContain("0/8 tiêu chí đã nhận định");
    expect(document.body.textContent).not.toContain("Áp dụng tất cả");
    expect(document.querySelectorAll('.rw-integrity-choice-btn[aria-pressed="true"]')).toHaveLength(0);

    // Create clarification directly from Section B finding -> passes integrityCheckKey="data" and valid locator!
    const dataIssueEl = document.querySelector('[data-screening-issue-id="sug:sug-data-1"]')!;
    const createFromIssueBtn = [...dataIssueEl.querySelectorAll("button")].find(b =>
      b.textContent?.includes("Tạo yêu cầu làm rõ"),
    ) as HTMLButtonElement;
    await act(async () => createFromIssueBtn.click());
    const confirmBtn = [...document.querySelectorAll("#integrity-detail-data button")].find(b =>
      b.textContent?.includes("reviewWorkspace.matrix.confirmAddRevision"),
    ) as HTMLButtonElement;
    await act(async () => confirmBtn.click());
    expect(onCreateRevision).toHaveBeenCalledWith({
      description: "Đề nghị nhóm xác nhận cỡ mẫu thực tế đã phân tích.",
      priority: "MINOR",
      locator: "Trang 1",
      integrityCheckKey: "data",
    });

    // Apply AI suggestion on `data` -> updates ONLY `data` -> progress becomes 1/8
    const dataSuggestionSection = document.querySelector('[data-ai-suggestion-section="data"]')!;
    const applyBtn = [...dataSuggestionSection.querySelectorAll("button")].find(b =>
      b.textContent?.includes("Áp dụng đề xuất"),
    ) as HTMLButtonElement;
    await act(async () => applyBtn.click());
    expect(onChange).toHaveBeenLastCalledWith({
      data: {
        status: "CONCERN",
        note: "Cần làm rõ sự chênh lệch giữa 500 người tham gia và 50 phản hồi ở trang 1.",
      },
    });
    await renderWithValue(currentValue);
    expect(document.body.textContent).toContain("1/8 tiêu chí đã nhận định");
    const updatedDataSection = document.querySelector('[data-ai-suggestion-section="data"]')!;
    expect(updatedDataSection.textContent).toContain("Bạn đã có nhận định");
    expect(updatedDataSection.textContent).not.toContain("không tự động ghi đè nhận định của bạn");
    expect(updatedDataSection.textContent).toContain("Đã áp dụng đề xuất");
    expect(updatedDataSection.textContent).not.toContain("Cập nhật theo đề xuất");
    expect(updatedDataSection.textContent).not.toContain("Bỏ qua đề xuất");
    expect(updatedDataSection.textContent).toContain("Đã tạo yêu cầu làm rõ");
    expect(updatedDataSection.querySelector('[data-ai-suggestion-id="sug-data-1"]')?.getAttribute("data-applied")).toBe("true");

    // If the mentor manually edits the explanation, the suggestion diverges and offers "Cập nhật theo đề xuất" again
    const noteTextarea = document.getElementById("integrity-note-data") as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(noteTextarea, "Nhận định đã chỉnh sửa bởi giảng viên để kiểm tra.");
      noteTextarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await renderWithValue(currentValue);
    const divergedSection = document.querySelector('[data-ai-suggestion-section="data"]')!;
    expect(divergedSection.textContent).toContain("Cập nhật theo đề xuất");
    expect(divergedSection.textContent).toContain("không tự động ghi đè nhận định của bạn");
    expect(divergedSection.querySelector('[data-ai-suggestion-id="sug-data-1"]')?.getAttribute("data-applied")).toBeNull();

    // Dismiss AI suggestion on `sources` -> persists DISMISS, NEVER marks CHECKED, progress stays 1/8
    const sourcesTitleBtn = document.querySelector("#integrity-row-sources .rw-integrity-title-btn") as HTMLButtonElement;
    await act(async () => sourcesTitleBtn.click());
    const sourcesSuggestionSection = document.querySelector('[data-ai-suggestion-section="sources"]')!;
    const dismissBtn = [...sourcesSuggestionSection.querySelectorAll("button")].find(b =>
      b.textContent?.includes("Bỏ qua đề xuất"),
    ) as HTMLButtonElement;
    const prevCallCount = onChange.mock.calls.length;
    await act(async () => dismissBtn.click());
    expect(onSuggestionDecision).toHaveBeenCalledWith("sug-sources-1", "DISMISS");
    expect(onChange.mock.calls.length).toBe(prevCallCount);
    expect(currentValue.sources).toBeUndefined();
    expect(document.body.textContent).toContain("1/8 tiêu chí đã nhận định");
  });
});
