// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Paper, TrendVerdict } from "@trend/shared-types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { PaperTopicTrendCard } from "../components/paper-detail/paper-topic-trend-card";

const hooks = vi.hoisted(() => ({ result: { data: undefined as unknown, isLoading: false } }));
vi.mock("@/features/trends/hooks/use-trends", () => ({ useTopicTrend: () => hooks.result }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const paper = { topics: [{ topicId: "t1", topicName: "Adaptive Learning", openalexTopicId: "T11902", isPrimary: true }] } as unknown as Paper;
const YEARS = Array.from({ length: 15 }, (_, index) => 2011 + index);

function setTrend(verdict: TrendVerdict, recentRelativeChangePct: number | null, years = YEARS) {
  hooks.result = {
    isLoading: false,
    data: {
      lastCompleteYear: 2025,
      yearlyBreakdown: [],
      statistics: {
        yearsUsed: years,
        shareSeries: years.map((year, index) => ({ year, count: 10, total: 1000, sharePct: 1 + index })),
        classification: { verdict, confidence: null, reasons: [], recentRelativeChangePct },
      },
    },
  };
}

function render(language: "en" | "vi" = "en"): string {
  window.localStorage.setItem("lumigap.uiLanguage", language);
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => {
    root.render(
      <I18nProvider>
        <MemoryRouter>
          <TooltipProvider><PaperTopicTrendCard paper={paper} /></TooltipProvider>
        </MemoryRouter>
      </I18nProvider>,
    );
  });
  const text = container.textContent ?? "";
  act(() => root.unmount());
  return text;
}

describe("PaperTopicTrendCard", () => {
  beforeAll(async () => {
    await Promise.all([loadDictionary("en"), loadDictionary("vi")]);
  });
  beforeEach(() => {
    hooks.result = { data: undefined, isLoading: false };
  });

  it("names the period and says a declining topic is growing again", () => {
    setTrend("declining", 9.0458);
    const text = render();
    expect(text).toContain("Declining");
    expect(text).toContain("Share of publications, 2011–2025 (15 years)");
    expect(text).toContain("Down over the whole period, but growing again in the last 5 years: +9.0% per year.");
  });

  it("says a rising topic is shrinking lately", () => {
    setTrend("rising", -4);
    expect(render()).toContain("Up over the whole period, but shrinking in the last 5 years: -4.0% per year.");
  });

  it.each([
    ["declining", 1.9],
    ["declining", -6],
    ["rising", 12],
    ["stable", 8],
  ] as const)("gives a plain recent figure when it does not contradict the verdict (%s, %s)", (verdict, recent) => {
    setTrend(verdict, recent);
    const text = render();
    expect(text).toContain("Last 5 years: ");
    expect(text).not.toContain("whole period");
  });

  it("says nothing about recent years without a figure or without a verdict", () => {
    setTrend("declining", null);
    expect(render()).not.toContain("5 years:");
    setTrend("insufficient", 20, [2023, 2024, 2025]);
    const text = render();
    expect(text).toContain("2023–2025 (3 years)");
    expect(text).not.toContain("5 years:");
  });

  it("keeps the no-verdict message when there are no statistics", () => {
    expect(render()).toContain("No trend verdict available for this topic.");
  });

  it("is translated", () => {
    setTrend("declining", 9.0458);
    const text = render("vi");
    expect(text).toContain("Thị phần công bố, 2011–2025 (15 năm)");
    expect(text).toContain("Giảm nếu tính cả giai đoạn, nhưng tăng trở lại trong 5 năm gần nhất: +9.0%/năm.");
  });
});
