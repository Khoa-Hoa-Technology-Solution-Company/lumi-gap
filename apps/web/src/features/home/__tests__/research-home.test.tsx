// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeOverview } from "@trend/shared-types";
import { ResearchEntry } from "@/pages/home";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mocks = vi.hoisted(() => ({ query: { data: undefined as HomeOverview | undefined, isLoading: false, isError: false, refetch: vi.fn() } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ tokens: { accessToken: "local-test" }, user: { fullName: "Test Researcher" } }) }));
vi.mock("@/features/home/hooks/use-home-overview", () => ({ useHomeOverview: () => mocks.query }));
vi.mock("@/features/home/hooks/use-home-featured-papers", () => ({
  useHomeFeaturedPapers: () => ({ ...mocks.query, data: mocks.query.data ? { papers: mocks.query.data.recentPapers } : undefined }),
}));
vi.mock("@/features/agent/components/home-agent-chat", () => ({ HomeAgentChat: () => <div data-testid="home-agent-chat" /> }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string, values?: Record<string, unknown>) => key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values?.[name] ?? "")) }) }));

let root: Root | undefined;
let container: HTMLDivElement;
function Location() { const location = useLocation(); return <output data-location>{location.pathname}{location.search}</output>; }
async function render(searchMode = true) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<MemoryRouter initialEntries={["/home"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><ResearchEntry /><Location /></MemoryRouter>));
  // The agent chat is the default entry; the search composer is one tab away.
  if (searchMode) await act(async () => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((tab) => tab.textContent === "Search papers")!.click());
}
async function fillQuery(value: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}
async function chooseMenu(triggerLabel: string, itemLabel: string) {
  const trigger = container.querySelector<HTMLButtonElement>(`button[aria-label="${triggerLabel}"]`)!;
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')).find((element) => element.textContent === itemLabel)!;
  expect(item).toBeDefined();
  await act(async () => item.click());
}
const overview: HomeOverview = {
  mode: "user", generatedAt: "2026-10-02T00:00:00Z",
  summary: { totalPapers: 12, totalSearches: 4, uniqueUsers: 2 }, recentPapers: [],
  trends: { yearFrom: 2025, yearTo: 2026, lastCompleteYear: 2025, totalPapersInWindow: 12, yearlyTotalPapers: [{ year: 2025, count: 7 }, { year: 2026, count: 5 }], citationTrend: [{ year: 2025, count: 7, totalCitations: 20, avgCitations: 20 / 7 }, { year: 2026, count: 5, totalCitations: 10, avgCitations: 2 }], topics: [], risingKeywords: [], computedAt: "2026-10-02T00:00:00Z" },
};
beforeEach(() => { mocks.query.data = overview; mocks.query.isLoading = false; mocks.query.isError = false; });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; container?.remove(); vi.clearAllMocks(); });

describe("Focused research home", () => {
  it("opens on the LumiGap Agent chat box and switches to paper search", async () => {
    await render(false);
    expect(container.querySelector('[data-testid="home-agent-chat"]')).not.toBeNull();
    expect(container.querySelector('input[type="search"]')).toBeNull();
    await act(async () => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find((tab) => tab.textContent === "Search papers")!.click());
    expect(container.querySelector('[data-testid="home-agent-chat"]')).toBeNull();
    expect(container.querySelector('input[type="search"]')).not.toBeNull();
  });
  it("submits a trimmed question with encoded reserved characters and preserves research routes", async () => {
    await render();
    await fillQuery(" LLM evaluation & evidence? ");
    await submit();
    expect(container.querySelector("[data-location]")?.textContent).toBe("/literature?q=LLM%20evaluation%20%26%20evidence%3F");
    for (const route of ["#home-research-heading", "/trends", "/reports"]) {
      expect(container.querySelector(`a[href="${route}"]`)).not.toBeNull();
    }
    expect(container.querySelector('nav[aria-label="Research shortcuts"]')).toBeNull();
    expect(container.querySelector('a[href="/settings/submit-paper"]')).toBeNull();
  });
  it("keeps source, keyword mode and publication filters in the literature search URL", async () => {
    await render();
    await fillQuery(" evaluation & models ");
    await chooseMenu("Research source: All sources", "OpenAlex");
    await chooseMenu("Search mode: Semantic", "Keyword");
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Filters"]')!.click());
    const select = container.querySelector("select")!;
    await act(async () => { select.value = "Last 2 years"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await submit();
    const year = new Date().getFullYear();
    expect(container.querySelector("[data-location]")?.textContent).toBe(`/literature?q=evaluation%20%26%20models&mode=keyword&provider=openalex&yearFrom=${year - 1}&yearTo=${year}&openAccess=true`);
  });
  it("retains filters when collapsed and resets them before browsing", async () => {
    await render();
    const filterButton = container.querySelector<HTMLButtonElement>('button[aria-label="Filters"]')!;
    await act(async () => filterButton.click());
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(filterButton.getAttribute("aria-label")).toBe("Filters, 1 active");
    await act(async () => filterButton.click());
    expect(container.querySelector("fieldset")).toBeNull();
    await act(async () => filterButton.click());
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);
    await act(async () => container.querySelector<HTMLButtonElement>(".research-composer-reset")!.click());
    await submit();
    expect(container.querySelector("[data-location]")?.textContent).toBe("/literature");
  });
  it("submits from the compact input without interrupting text composition", async () => {
    await render();
    await fillQuery("Climate adaptation");
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })));
    expect(container.querySelector("[data-location]")?.textContent).toBe("/home");
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(container.querySelector("[data-location]")?.textContent).toBe("/literature?q=Climate%20adaptation");
  });
  it("puts a suggested topic in the composer and focuses it", async () => {
    await render();
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Large Language Models")!.click());
    expect(container.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("Large Language Models");
    expect(document.activeElement).toBe(container.querySelector('input[type="search"]'));
  });
  it("keeps search available when library data fails and greets the signed-in researcher", async () => {
    mocks.query.data = undefined; mocks.query.isError = true;
    await render();
    expect(container.querySelector("h1")?.textContent).toBe("What are you researching today?");
    expect(container.textContent).toContain("Good to see you, Test Researcher");
    expect(container.querySelector('form[role="search"] input[type="search"]')).not.toBeNull();
    expect(container.querySelector("#home-featured-heading")).not.toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("The library is taking a moment.");
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Retry")!.click());
    expect(mocks.query.refetch).toHaveBeenCalledOnce();
  });
  it("shows compact workspace overview counts when signed in", async () => {
    mocks.query.data = { ...overview, workspace: { bookmarkCount: 3, reportCount: 2, projectCount: 1, recentSearches: [], latestReports: [], latestProjects: [] } };
    await render();
    const tiles = Array.from(container.querySelectorAll("dl > div")).map((tile) => tile.textContent);
    expect(tiles).toEqual(["12Papers in library", "3Saved papers", "2Reports", "1Projects"]);
  });
  it("passes selected paper types and opt-in AI reranking, and clears reranking in keyword mode", async () => {
    await render();
    await fillQuery("deep learning");
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Paper type"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    for (const label of ["Journal Article", "Preprint"]) {
      const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')).find((element) => element.textContent === label)!;
      await act(async () => item.click());
    }
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Paper type, 2 selected"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    const rerankButton = container.querySelector<HTMLButtonElement>('.research-composer-rerank')!;
    expect(rerankButton.getAttribute("aria-pressed")).toBe("false");
    await act(async () => rerankButton.click());
    await submit();
    expect(container.querySelector("[data-location]")?.textContent).toBe("/literature?q=deep%20learning&type=article&type=preprint&rerank=true");
    await chooseMenu("Search mode: Semantic", "Keyword");
    const keywordRerankButton = container.querySelector<HTMLButtonElement>(".research-composer-rerank")!;
    expect(keywordRerankButton.disabled).toBe(true);
    expect(keywordRerankButton.getAttribute("aria-pressed")).toBe("false");
    await submit();
    expect(container.querySelector("[data-location]")?.textContent).toBe("/literature?q=deep%20learning&mode=keyword&type=article&type=preprint");
  });
  it("shows a useful featured empty state, interactive reading lens, and preserves research tools", async () => {
    await render();
    expect(container.querySelector(".home-featured-empty")?.textContent).toContain("Your next read will appear as the library grows.");
    expect(container.querySelector(".home-featured-empty a")?.getAttribute("href")).toBe("/literature");
    expect(container.querySelector("#home-research-bridge")).not.toBeNull();
    expect(container.querySelector("#home-question-space")).not.toBeNull();
    const evidenceTab = Array.from(container.querySelectorAll<HTMLButtonElement>('#home-reading [role="group"] button')).find((btn) =>
      btn.textContent?.includes("Read the evidence"),
    );
    expect(evidenceTab).toBeDefined();
    await act(async () => evidenceTab!.click());
    expect(container.querySelector("#home-reading-note blockquote")?.textContent).toContain("datasets, methods");
    for (const route of ["/research-gaps", "/trends", "/papers/review", "/papers/format-check", "/reports", "/communities", "/forum"]) {
      expect(container.querySelector(`a[href="${route}"]`)).not.toBeNull();
    }
  });
  it("uses library data for both chart metrics and opens the selected publication year", async () => {
    await render();
    expect(container.querySelector(".home-chart-selection")?.textContent).toBe("5papers published in 2026");
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="2025: 7 papers"]')!.click());
    expect(container.querySelector(".home-chart-selection")?.textContent).toBe("7papers published in 2025");
    expect(container.querySelector(".home-chart-footer a")?.getAttribute("href")).toBe("/literature?yearFrom=2025&yearTo=2025");
    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Citations")!.click());
    expect(container.querySelector(".home-chart-selection")?.textContent).toBe("20citations to papers published in 2025");
  });
});
