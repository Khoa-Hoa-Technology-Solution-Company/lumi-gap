import { describe, expect, it, vi } from "vitest";
import { extractReferencesFromPages, runPdfReferenceChecker } from "../pdf-reference-checker.js";
import { verifyQuoteInPages } from "../review-ai-integrity.js";

describe("PDF Reference Checker & AI Quote Grounding — Acceptance Cases 1–8", () => {
  it("Case 1: extracts references with DOI from PDF text and verifies metadata via Crossref", async () => {
    const pages = [
      { pageNumber: 1, text: "Introduction\nSystematic reviews follow PRISMA [1]." },
      {
        pageNumber: 2,
        text: "References\n[1] Page, M. J. et al. (2021). The PRISMA 2020 statement: an updated guideline for reporting systematic reviews. BMJ, 372, n71. https://doi.org/10.1136/bmj.n71",
      },
    ];
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        message: {
          title: ["The PRISMA 2020 statement: an updated guideline for reporting systematic reviews"],
          issued: { "date-parts": [[2021]] },
          author: [{ given: "Matthew J.", family: "Page" }],
          DOI: "10.1136/bmj.n71",
        },
      }),
    });

    const result = await runPdfReferenceChecker({
      pages,
      pageCount: 2,
      reviewScopeMode: "FULL",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.extractionState).toBe("EXTRACTED_WITH_REFERENCES");
    expect(result.referenceCount).toBe(1);
    expect(result.sources[0]?.verificationStatus).toBe("VERIFIED");
    expect(result.sources[0]?.doi).toBe("10.1136/bmj.n71");
    expect(result.sources[0]?.locator).toBe("Page 2 ([1])");
  });

  it("Case 2: extracts references WITHOUT DOI and resolves via Title + Author + Year lookup", async () => {
    const pages = [
      { pageNumber: 1, text: "Methodology\nWe follow Kitchenham [1] and missing [2]." },
      {
        pageNumber: 3,
        text: "References\n[1] Kitchenham, B., & Charters, S. (2007). Guidelines for Performing Systematic Literature Reviews in Software Engineering. Keele University Technical Report.",
      },
    ];
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        message: {
          items: [
            {
              title: ["Guidelines for Performing Systematic Literature Reviews in Software Engineering"],
              issued: { "date-parts": [[2007]] },
              author: [{ given: "Barbara", family: "Kitchenham" }],
              DOI: "10.1000/kitchenham2007",
            },
          ],
        },
      }),
    });

    const result = await runPdfReferenceChecker({
      pages,
      pageCount: 3,
      reviewScopeMode: "FULL",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.referenceCount).toBe(1);
    expect(result.sources.find(s => s.key === "[1]")?.verificationStatus).toBe("VERIFIED");
    expect(result.sources.find(s => s.key === "[1]")?.provider).toBe("crossref");
    // Step E: detects in-text citation [2] missing from References
    expect(result.sources.find(s => s.key === "[2]")?.verificationStatus).toBe("MISSING_ENTRY");
  });

  it("Case 3: detects scanned/image-only PDF without text layer and reports UNAVAILABLE honestly", async () => {
    const result = await runPdfReferenceChecker({
      pages: [{ pageNumber: 1, text: "" }],
      pageCount: 5,
      isLikelyScanned: true,
      reviewScopeMode: "FULL",
    });

    expect(result.status).toBe("UNAVAILABLE");
    expect(result.extractionState).toBe("SCANNED_PDF_NO_TEXT");
    expect(result.summary).toContain("scan/ảnh");
    expect(result.sources).toHaveLength(0);
  });

  it("Case 8: reports honest excerpt scope when shared excerpt has no References section", async () => {
    const pages = [
      {
        pageNumber: 1,
        text: "1 Conclusion and Future Work\nThis manuscript presents LumiGap for undergraduate research support.",
      },
    ];
    const result = await runPdfReferenceChecker({
      pages,
      pageCount: 1,
      reviewScopeMode: "EXCERPT",
      sharedSectionTitles: ["Conclusion and Future Work"],
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.extractionState).toBe("EXCERPT_WITHOUT_REFERENCES");
    expect(result.summary).toBe("Không có danh mục tài liệu tham khảo trong phần được chia sẻ.");
    expect(result.limitations[0]).toContain("bản trích");
  });

  it("verifies AI evidence quotes and page locators against actual extracted pages (strips hallucinated page numbers)", () => {
    const pages = [
      { pageNumber: 1, text: "The study surveyed 150 undergraduate students across three departments." },
      { pageNumber: 2, text: "Final regression analysis was conducted on 120 valid responses." },
    ];

    const grounded = verifyQuoteInPages("surveyed 150 undergraduate students across three departments", 1, pages);
    expect(grounded.quoteVerified).toBe(true);
    expect(grounded.verifiedPage).toBe(1);

    const hallucinated = verifyQuoteInPages("totally fabricated sentence not in paper at all", 99, pages);
    expect(hallucinated.quoteVerified).toBe(false);
    expect(hallucinated.verifiedPage).toBeNull();
  });

  it("extractReferencesFromPages handles Vietnamese heading 'Tài liệu tham khảo'", () => {
    const extracted = extractReferencesFromPages([
      {
        pageNumber: 4,
        text: "Tài liệu tham khảo\n1. Nguyễn Văn A (2023). Ứng dụng học máy trong phân tích dữ liệu giáo dục. Tạp chí Khoa học Công nghệ.",
      },
    ]);
    expect(extracted.hasReferencesHeading).toBe(true);
    expect(extracted.references).toHaveLength(1);
    expect(extracted.references[0]?.year).toBe("2023");
  });
});
