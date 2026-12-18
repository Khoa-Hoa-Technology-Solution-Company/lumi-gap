import { describe, expect, it, vi } from "vitest";
import { applyScopeAwareGuardrails, compareFeedback, presentComparison, runAiIntegrityAnalysis, verifyQuoteInPages, type RawAiIntegrityFinding } from "../review-ai-integrity.js";
import { cachedGenerateJSON } from "../../llm/llm.run.js";

vi.mock("../../llm/llm.run.js", () => ({ cachedGenerateJSON: vi.fn() }));

const excerptPages = [
  {
    pageNumber: 1,
    text: "Conclusion and Future Work. In this study we proposed LumiGap to assist student research workflows. Expected Contributions include structured gap detection and collaborative review. Our survey included 500 participants on page 1, though later we mention only 50 responses.",
  },
];

describe("Scope-aware AI Integrity Guardrails & Human-confirmed Suggestions", () => {
  const feedback = { revisionNumber: 2, reviewId: "review-2", total: 2, points: ["Give the sample size", "Explain exclusions"] };

  it("requires a complete matching quote on a real page, even when the prefix matches", () => {
    const pages = [{ pageNumber: 7, text: excerptPages[0]!.text }];
    expect(verifyQuoteInPages("Our survey included 500 participants", 1, pages)).toEqual({ quoteVerified: true, verifiedPage: 7 });
    expect(verifyQuoteInPages("", 1, pages).verifiedPage).toBeNull();
    expect(verifyQuoteInPages(pages[0]!.text.slice(0, 85) + " invented ending", 7, pages).quoteVerified).toBe(false);
    expect(verifyQuoteInPages("Our survey included 100 participants", 7, pages).quoteVerified).toBe(false);
  });

  it("only displays feedback that is still authorized and never infers an unresolved item from missing pages", () => {
    const rows = compareFeedback(feedback, [
      { index: 0, status: "ADDRESSED", evidenceQuote: "Our survey included 500 participants" },
      { index: 1, status: "NOT_ADDRESSED", evidenceQuote: "only 50 responses" },
    ], excerptPages, true);
    expect(rows.matches.map(m => m.status)).toEqual(["ADDRESSED", "UNCLEAR"]);
    expect(JSON.stringify(rows)).not.toContain("Explain exclusions");
    expect(presentComparison({ ...feedback, reviewId: "another-review" }, rows)).toBeUndefined();
    expect(presentComparison(feedback, rows)?.items[0]).toMatchObject({ feedback: feedback.points[0], pageNumber: 1 });
  });

  it("does not accept proof from pages that were never passed to the model", async () => {
    vi.mocked(cachedGenerateJSON).mockResolvedValueOnce({
      findings: [], limitations: [], summary: "Review complete",
      comparison: [{ index: 0, status: "ADDRESSED", evidenceQuote: "Our survey included 500 participants", pageNumber: 2 }],
    });
    const result = await runAiIntegrityAnalysis({
      revisionId: "rev-3", title: "Test", reviewScopeMode: "FULL", feedback,
      pages: [{ pageNumber: 1, text: "Methods. ".repeat(3400) }, { pageNumber: 2, text: excerptPages[0]!.text }],
    });
    expect(result.analyzedPages).toBe(1);
    expect(result.limitations[0]).toContain("28.000");
    expect(result.comparison?.matches.map(m => m.status)).toEqual(["UNCLEAR", "UNCLEAR"]);
    const call = vi.mocked(cachedGenerateJSON).mock.calls.at(-1)![0];
    expect(call.prompt).toContain("Give the sample size");
    expect(call.prompt).not.toContain("Our survey included 500 participants");
  });

  it("never flags missing AI disclosure, ethics, COI, authorship, or references inside an EXCERPT as integrity findings", () => {
    const rawFindings: RawAiIntegrityFinding[] = [
      {
        criterionKey: "ai_disclosure",
        category: "REAL_CONCERN",
        findingType: "MISSING_AI_DISCLOSURE",
        title: "Thiếu công bố về việc sử dụng AI",
        description: "Không thấy phần khai báo sử dụng công cụ AI trong văn bản này.",
        rationale: "Không đề cập đến việc sử dụng AI trong phần kết luận.",
        evidenceQuote: "",
        pageNumber: 1,
        suggestedStatus: "CONCERN",
        suggestedExplanation: "Bản thảo thiếu công bố việc sử dụng AI.",
        suggestedClarification: "Đề nghị nhóm bổ sung khai báo AI.",
        severity: "WARNING",
      },
      {
        criterionKey: "ethics",
        category: "REAL_CONCERN",
        findingType: "MISSING_ETHICS",
        title: "Thiếu phê duyệt đạo đức nghiên cứu",
        description: "Không có mã chấp thuận đạo đức trong đoạn trích.",
        rationale: "Chưa thấy thông tin hội đồng đạo đức.",
        evidenceQuote: "",
        pageNumber: 1,
        suggestedStatus: "CONCERN",
        suggestedExplanation: "Thiếu mã đạo đức.",
        suggestedClarification: "Bổ sung mã hội đồng đạo đức.",
        severity: "WARNING",
      },
      {
        criterionKey: "sources",
        category: "OUT_OF_SHARED_SCOPE",
        findingType: "MISSING_REFERENCES",
        title: "Không có tài liệu tham khảo",
        description: "Phần kết luận không có danh mục tài liệu tham khảo.",
        rationale: "References nằm ở phần khác.",
        evidenceQuote: "",
        pageNumber: 1,
        suggestedStatus: "INSUFFICIENT_EVIDENCE",
        suggestedExplanation: "Không thấy references.",
        suggestedClarification: "Cung cấp danh mục tài liệu tham khảo.",
        severity: "INFO",
      },
    ];

    const result = applyScopeAwareGuardrails({
      revisionId: "rev-excerpt-1",
      rawFindings,
      pages: excerptPages,
      reviewScopeMode: "EXCERPT",
      sharedSectionTitles: ["Conclusion and Future Work", "Expected Contributions"],
      checkedAt: "2026-12-07T08:00:00Z",
    });

    // Zero false-positive findings or accusations generated for excerpt-missing declarations!
    expect(result.findings).toHaveLength(0);
    expect(result.suggestions).toHaveLength(0);
    expect(result.scopeLimitations.some(line => line.includes("Không tìm thấy khai báo sử dụng AI trong phạm vi bản trích"))).toBe(true);
    expect(result.scopeLimitations.some(line => line.includes("Chưa đủ thông tin để đánh giá toàn bộ bản thảo"))).toBe(true);
  });

  it("preserves concrete textual issues inside an EXCERPT with verified page locator, scope note, and safe suggestedStatus", () => {
    const rawFindings: RawAiIntegrityFinding[] = [
      {
        criterionKey: "data",
        category: "REAL_CONCERN",
        findingType: "SAMPLE_SIZE_MISMATCH",
        title: "Mâu thuẫn số lượng mẫu khảo sát trong phần kết luận",
        description: "Đoạn văn nêu 500 người tham gia nhưng câu sau ghi chỉ có 50 phản hồi.",
        rationale: "Hai con số mẫu khác nhau trong cùng một đoạn kết luận.",
        evidenceQuote: "Our survey included 500 participants on page 1, though later we mention only 50 responses",
        pageNumber: 1,
        suggestedStatus: "CONCERN",
        suggestedExplanation: "Cần làm rõ sự chênh lệch giữa 500 người tham gia và 50 phản hồi được nêu ở trang 1.",
        suggestedClarification: "Vui lòng xác nhận cỡ mẫu thực tế (500 hay 50 phản hồi) và lý do chênh lệch.",
        severity: "WARNING",
      },
    ];

    const result = applyScopeAwareGuardrails({
      revisionId: "rev-excerpt-1",
      rawFindings,
      pages: excerptPages,
      reviewScopeMode: "EXCERPT",
      sharedSectionTitles: ["Conclusion and Future Work"],
      checkedAt: "2026-12-07T08:00:00Z",
    });

    expect(result.findings).toHaveLength(1);
    expect(result.suggestions).toHaveLength(1);
    const sug = result.suggestions[0]!;
    expect(sug.criterionKey).toBe("data");
    expect(sug.category).toBe("REAL_CONCERN");
    expect(sug.suggestedStatus).toBe("CONCERN");
    expect(sug.locator).toBe("Trang 1");
    expect(sug.evidenceQuote).toContain("500 participants");
    expect(sug.scopeLimitationNote).toContain("trích đoạn");
  });

  it("never permits NOT_APPLICABLE on criteria with allowNotApplicable=false and downgrades missing declarations in FULL mode to INSUFFICIENT_EVIDENCE", () => {
    const rawFindings: RawAiIntegrityFinding[] = [
      {
        criterionKey: "authorship",
        category: "REAL_CONCERN",
        findingType: "MISSING_AUTHORSHIP",
        title: "Thiếu khai báo đóng góp tác giả trong toàn văn",
        description: "Không thấy phần khai báo vai trò từng tác giả ở cuối bài.",
        rationale: "Toàn văn không có tuyên bố đóng góp tác giả.",
        evidenceQuote: "",
        pageNumber: 99, // invalid page -> must be stripped!
        suggestedStatus: "NOT_APPLICABLE", // disallowed on authorship!
        suggestedExplanation: "Chưa thấy khai báo đóng góp của các tác giả trong toàn văn bản thảo.",
        suggestedClarification: "Đề nghị bổ sung tuyên bố đóng góp CRediT của từng tác giả.",
        severity: "WARNING",
      },
    ];

    const result = applyScopeAwareGuardrails({
      revisionId: "rev-full-1",
      rawFindings,
      pages: excerptPages,
      reviewScopeMode: "FULL",
      checkedAt: "2026-12-07T08:00:00Z",
    });

    expect(result.suggestions).toHaveLength(1);
    const sug = result.suggestions[0]!;
    expect(sug.category).toBe("INSUFFICIENT_EVIDENCE");
    expect(sug.suggestedStatus).toBe("INSUFFICIENT_EVIDENCE");
    expect(sug.locator).toBeUndefined(); // Hallucinated page 99 stripped!
  });
});
