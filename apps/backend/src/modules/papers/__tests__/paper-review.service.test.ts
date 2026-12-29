import { describe, expect, it } from "vitest";
import { serializeFormatCheckRecord } from "../paper-review.service.js";

describe("serializeFormatCheckRecord", () => {
  const createdAt = new Date("2026-12-29T10:00:00Z");

  it("returns structured 3-state outcome, counts, findings, and limitations from stored _meta", () => {
    const serialized = serializeFormatCheckRecord({
      id: "11111111-1111-4111-8111-111111111111",
      fileName: "manuscript-v3.pdf",
      preset: "IEEE Conference · A4",
      passed: false,
      summary: "0 lỗi bắt buộc · 12 mục đạt, 3 cần đối chiếu, 2 kiểm tra thủ công.",
      measurements: {
        page_count: 5,
        pages: [{ page: 1, width_mm: 210, height_mm: 297, char_count: 900, dominant_font_pt: 10, dominant_font: "Times", dominant_font_share: 0.9, text_margins_mm: { left: 18, right: 18, top: 19, bottom: 25 }, estimated_columns: 2 }],
        _meta: {
          outcome: "needs_manual_review",
          counts: { pass: 12, fail: 0, warning: 3, not_assessed: 2 },
          findings: [
            { rule: "Khổ giấy", status: "pass", page: 1, evidence: "210 × 297 mm", expected: "210 × 297 mm", correction: "OK" },
          ],
          limitations: ["Chỉ đánh giá các quy tắc đã cấu hình."],
          sourceUrl: "https://conferences.ieeeauthorcenter.ieee.org/",
        },
      },
      reportMarkdown: "# Report",
      createdAt,
    });

    expect(serialized.outcome).toBe("needs_manual_review");
    expect(serialized.counts).toEqual({ pass: 12, fail: 0, warning: 3, not_assessed: 2 });
    expect(serialized.findings).toHaveLength(1);
    expect(serialized.sourceUrl).toBe("https://conferences.ieeeauthorcenter.ieee.org/");
    expect(serialized.measurements?.page_count).toBe(5);
  });

  it("maps legacy needs_manual_review history records cleanly instead of marking them as needs_changes", () => {
    const legacy = serializeFormatCheckRecord({
      id: "22222222-2222-4222-8222-222222222222",
      fileName: "old.pdf",
      preset: "IEEE Conference · A4",
      passed: false,
      summary: "Kết quả: needs_manual_review. Lỗi: 0, Cảnh báo: 4",
      measurements: {},
      reportMarkdown: "# Legacy\nSHA-256 PDF: `" + "a".repeat(64) + "`\n",
      createdAt,
    });

    expect(legacy.outcome).toBe("needs_manual_review");
    expect(legacy.pdfSha256).toBe("a".repeat(64));
    expect(legacy.counts).toMatchObject({ fail: 0, warning: 4 });
  });

  it("maps legacy records with real failures to needs_changes", () => {
    const legacyFail = serializeFormatCheckRecord({
      id: "33333333-3333-4333-8333-333333333333",
      fileName: "bad.pdf",
      preset: "IEEE Conference · A4",
      passed: false,
      summary: "Kết quả: needs_changes. Lỗi: 2, Cảnh báo: 3",
      measurements: {},
      reportMarkdown: "# Legacy",
      createdAt,
    });

    expect(legacyFail.outcome).toBe("needs_changes");
    expect(legacyFail.counts).toMatchObject({ fail: 2, warning: 3 });
  });
});
