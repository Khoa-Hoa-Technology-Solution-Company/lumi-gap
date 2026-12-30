import { describe, expect, it } from "vitest";
import type { OpportunityLabel, TrendForecastResearchDirection } from "@trend/shared-types";
import { researchBriefViStrings } from "@/i18n/locales/research-briefs";
import { englishCoverageTranslate, explainOpportunity, sortDirections } from "../coverage-format";

const vi = (key: string, values?: Record<string, string | number>) =>
  ((researchBriefViStrings as Record<string, string>)[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? ""));

const direction = (opportunity: OpportunityLabel, over: Partial<TrendForecastResearchDirection> = {}): TrendForecastResearchDirection => ({
  topicId: "T1", topicName: "Alpha", subfieldName: "AI", kind: "transfer", signals: [], researchQuestion: "Q?", scope: "S", evidenceToSeek: "E", searchQuery: "q",
  probability: 0.6, outlook: "possible", opportunity, lensMedianCoverage: 0.041,
  coverage: { kind: "transfer", yearFrom: 2022, yearTo: 2024, topicPapers: 59342, lensPapers: 475, coverage: 0.008, searchTerms: ["transfer learning", "domain adaptation"], computedAt: "2026-12-01T00:00:00Z" },
  ...over,
});
const ctx = { rank: 3, total: 40, horizonEndYear: 2028, outlookWord: "có thể" };

describe("explainOpportunity", () => {
  it("explains rising_low_coverage with Vietnamese numbers, terms and the caveat", () => {
    const lines = explainOpportunity(direction("rising_low_coverage"), ctx, "vi", vi);
    expect(lines[0]).toBe("Đang lên: mô hình ước tính 60% khả năng chủ đề lọt nhóm 10% tăng tỷ trọng nhanh nhất đến hết 2028 (hạng 3/40).");
    expect(lines[1]).toContain("Ít bài phủ: trong 2022–2024 có 475/59.342 bài của chủ đề (0,8%)");
    expect(lines[1]).toContain("thấp hơn trung vị 4,1%");
    expect(lines[2]).toBe("Từ khóa đã tìm: transfer learning, domain adaptation");
    expect(lines[3]).toContain("khoảng trống chỉ được xác nhận ở bước Phân tích khoảng trống");
    expect(lines).toHaveLength(4);
  });

  it("says that no study of the kind was found, and lists such directions after those worth a first look", () => {
    const base = direction("no_study_of_kind");
    const none = { ...base, coverage: { ...base.coverage!, coverage: 0.001, sameKind: { papers: 0, yearFrom: 2022, yearTo: 2025, searchTerms: ["domain shift"] } } };
    const lines = explainOpportunity(none, ctx, "vi", vi);
    expect(lines[1]).toContain("Ít bài phủ");
    expect(lines[3]).toContain("trong 2022–2025 không bài nào của chủ đề nêu kiểu nghiên cứu này trong tiêu đề (đã tìm: domain shift)");
    expect(lines).toHaveLength(5);
    const low = direction("rising_low_coverage");
    expect(sortDirections([none, low], "look-first")).toEqual([low, none]);
  });

  it("explains rising_covered as at or above the median", () => {
    const lines = explainOpportunity(direction("rising_covered"), ctx, "vi", vi);
    expect(lines[1]).toContain("bằng hoặc cao hơn trung vị 4,1%");
  });

  it("explains coverage_not_comparable without a median", () => {
    const lines = explainOpportunity(direction("coverage_not_comparable", { lensMedianCoverage: null }), ctx, "vi", vi);
    expect(lines[1]).toContain("475/59.342");
    expect(lines[1]).toContain("Chưa đủ 5 hướng cùng lăng kính có số để so");
  });

  it("explains coverage_unknown and omits terms", () => {
    const lines = explainOpportunity(direction("coverage_unknown", { coverage: null }), ctx, "vi", vi);
    expect(lines[1]).toBe("Chưa có số độ phủ cho hướng này (chưa tính hoặc OpenAlex chưa trả lời).");
    expect(lines.some((line) => line.startsWith("Từ khóa đã tìm"))).toBe(false);
    expect(lines).toHaveLength(3);
  });

  it("explains unclear_momentum with the outlook word and no coverage verdict", () => {
    const lines = explainOpportunity(direction("unclear_momentum", { probability: 0.31, outlook: "unlikely" }), { ...ctx, outlookWord: "khó" }, "vi", vi);
    expect(lines[0]).toBe("Chưa rõ đà tăng: xác suất 31% (khó) chưa đủ để coi là đang lên.");
    expect(lines.some((line) => line.includes("Ít bài phủ") || line.includes("Đã nhiều bài"))).toBe(false);
  });

  it("omits missing rank, year and probability", () => {
    const lines = explainOpportunity(direction("rising_low_coverage"), {}, "vi", vi);
    expect(lines[0]).toBe("Đang lên: mô hình ước tính 60% khả năng chủ đề lọt nhóm 10% tăng tỷ trọng nhanh nhất.");
    const none = explainOpportunity(direction("rising_covered", { probability: undefined }), ctx, "vi", vi);
    expect(none[0]).toContain("Đã nhiều bài");
  });

  it("produces English text with English number formatting", () => {
    const lines = explainOpportunity(direction("rising_low_coverage"), ctx, "en", englishCoverageTranslate);
    expect(lines[0]).toContain("60% chance");
    expect(lines[0]).toContain("through 2028 (rank 3 of 40)");
    expect(lines[1]).toContain("475 of the topic's 59,342 papers (0.8%)");
    expect(lines[3]).toContain("only confirmed in the Gap Analysis step");
  });
});
