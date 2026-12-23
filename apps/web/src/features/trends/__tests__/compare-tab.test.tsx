// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendCompareResponse, TrendsOverview } from "@trend/shared-types";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { CompareTab } from "../components/compare-tab";

vi.mock("../hooks/use-trends", () => ({ useTrendTopicCandidates: () => ({ data: undefined }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no ResizeObserver; the chart container needs one.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const classification = (verdict: string, relativeChangePct: number) => ({ verdict, confidence: "high", reasons: [], relativeChangePct, senSlope: 1, senSlopeCi95: null });
const compared = (topic: string, extra = {}) => ({ topic, totalPapers: 500, yearlyBreakdown: [], citationTrend: [], ...extra });
/** The overview lists one topic only; none of the compared or recommended ones. */
const DATA = {
  topics: [{ topic: "Listed", totalPapers: 10, yearlyBreakdown: [], classification: classification("stable", 0) }],
  recommendedComparisons: [{
    topics: ["Rec A", "Rec B"], reason: "r",
    metrics: [
      { topic: "Rec A", totalPapers: 1234, relativeChangePct: 5, classification: classification("rising", 5) },
      { topic: "Rec B", totalPapers: 777, relativeChangePct: 4, classification: classification("rising", 4) },
    ],
  }],
} as unknown as TrendsOverview;

const Location = () => { const { pathname, search } = useLocation(); return <output data-testid="location">{pathname + search}</output>; };

let root: Root;
let container: HTMLElement;

async function render(selectedTopics: string[], response?: unknown) {
  await act(async () => root.render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><I18nProvider><TooltipProvider>
      <CompareTab
        data={DATA} selectedTopics={selectedTopics} setSelectedTopics={vi.fn()} yearFrom={2020} yearTo={2021} sortBy="total" setFocusTopic={vi.fn()}
        compareQuery={{ data: response as TrendCompareResponse | undefined, isLoading: false, isError: false, isFetching: false }}
      />
      <Location />
    </TooltipProvider></I18nProvider></MemoryRouter>,
  ));
}

beforeEach(async () => {
  await loadDictionary("en");
  window.localStorage.setItem("lumigap.uiLanguage", "en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.removeItem("lumigap.uiLanguage");
});

describe("compare tab verdicts", () => {
  it("shows the verdict of a compared topic the overview does not list", async () => {
    await render(["Topic Modeling", "Outside"], { topics: [compared("Topic Modeling", { classification: classification("rising", 17.8) }), compared("Outside")] });
    const rows = [...container.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
    expect(rows[0]).toContain("Rising");
    expect(rows[0]).toContain("+17.8% per year");
    expect(rows[0]).not.toContain("No verdict");
    expect(rows[1]).toContain("No verdict: this topic was not tested for a trend");
  });

  it("links a compared topic to its detail page, not to a report", async () => {
    await render(["Topic Modeling", "Outside"], { topics: [compared("Topic Modeling"), compared("Outside")] });
    expect(container.querySelector('[aria-label*="report" i]')).toBeNull();
    const details = container.querySelector<HTMLButtonElement>('[aria-label="Open topic page: Topic Modeling"]');
    await act(async () => details!.click());
    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe("/trends/Topic%20Modeling?yearFrom=2020&yearTo=2021");
  });

  it("shows papers and verdict of recommended topics the overview does not list", async () => {
    await render([]);
    expect(container.textContent).toContain("1,234 papers (Rising, +5.0% per year)");
    expect(container.textContent).not.toContain("No verdict");
  });
});
