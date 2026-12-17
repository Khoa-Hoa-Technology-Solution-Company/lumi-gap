// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendsOverview } from "@trend/shared-types";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { TopicsTab } from "../components/topics-tab";

const mocks = vi.hoisted(() => ({ pages: vi.fn() }));
vi.mock("../hooks/use-trends", () => ({ useTrendsOverviewPages: mocks.pages }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const topic = (name: string, totalPapers: number, relativeChangePct: number) => ({
  topic: name, totalPapers, yearlyBreakdown: [], classification: { verdict: "rising", confidence: "high", reasons: [], relativeChangePct, senSlope: 1, senSlopeCi95: null },
});
const DATA = { topics: [topic("Fast small", 40, 30)], risingKeywords: [] } as unknown as TrendsOverview;

let root: Root;
let container: HTMLElement;
const setSortBy = vi.fn();

async function render(sortBy: "trend" | "total", data = DATA) {
  await act(async () => root.render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><I18nProvider>
      <TopicsTab
        data={data} barChartData={[]} keywordsData={[]} sortBy={sortBy} setSortBy={setSortBy} navigate={vi.fn()}
        getTopicTrendTarget={(name) => name} getRisingKeywordTarget={(name) => name}
        selectedTopics={[]} setSelectedTopics={vi.fn()} setActiveTab={vi.fn()} setFocusTopic={vi.fn()}
        verdictFilter="all" setVerdictFilter={vi.fn()} sizeBands={[]} setSizeBands={vi.fn()}
        overviewParams={{ yearFrom: 2011, yearTo: 2026, sortBy: "trend" }}
      />
    </I18nProvider></MemoryRouter>,
  ));
}
const table = () => container.querySelector("#trend-topic-table")!;
const header = (index: number) => table().querySelectorAll<HTMLElement>("thead th")[index]!;

beforeEach(async () => {
  await loadDictionary("en");
  window.localStorage.setItem("lumigap.uiLanguage", "en");
  setSortBy.mockReset();
  // Server order, deliberately not the verdict order: the table must not sort it again.
  mocks.pages.mockReset().mockReturnValue({ data: { pages: [{ topics: [topic("Slow large", 9000, 1), topic("Fast small", 40, 30)], matchedTopicCount: 2 }] } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.removeItem("lumigap.uiLanguage");
});

describe("topics tab sorting", () => {
  it("asks the server for the chosen order and keeps it", async () => {
    await render("total");
    expect(mocks.pages).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "total" }));
    const rows = [...table().querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
    expect(rows[0]).toContain("Slow large");
    expect(rows[1]).toContain("Fast small");
    expect(header(4).getAttribute("aria-sort")).toBe("descending");
  });

  it("follows a sort changed outside the table, such as in the filter popover", async () => {
    await render("trend");
    expect(mocks.pages).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "trend" }));
    await render("total");
    expect(mocks.pages).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "total" }));
    expect(header(2).getAttribute("aria-sort")).toBe("none");
  });

  it("the column headers change the page's sort", async () => {
    await render("trend");
    await act(async () => header(4).click());
    expect(setSortBy).toHaveBeenLastCalledWith("total");
    await act(async () => header(2).click());
    expect(setSortBy).toHaveBeenLastCalledWith("trend");
  });
});

it("shows the keywords of all Computer Science only for the whole IT scope", async () => {
  await render("trend");
  for (const text of ["Emerging Keywords", "Significant Rising Keyword", "Not Significant Keyword"]) expect(container.textContent).toContain(text);
  await render("trend", { ...DATA, listScope: "mine" });
  for (const text of ["Emerging Keywords", "Significant Rising Keyword", "Not Significant Keyword", "early keywords"]) expect(container.textContent).not.toContain(text);
  expect(table().querySelectorAll("tbody tr")).toHaveLength(2);
});
