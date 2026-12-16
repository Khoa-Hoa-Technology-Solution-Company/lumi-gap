// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTopicNames } from "@trend/shared-types";
import { getTopicActionTargets } from "@/features/trends/trend-navigation";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { TrendsPage } from "../trends";

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  emergingMounted: vi.fn(),
}));

const OVERVIEW = {
  topics: [{ topic: "Graph learning", totalPapers: 10, yearlyBreakdown: [], classification: { verdict: "rising", senSlope: 1, relativeChangePct: 5 } }],
  risingKeywords: [],
  yearlyTotalPapers: [],
};

vi.mock("@/features/trends/hooks/use-trends", () => ({
  useTrendsOverview: mocks.overview,
  useTrendCompare: () => ({}),
  useTrendRelationships: () => ({}),
  useExplainTrend: () => ({}),
  useTrendExplainHistory: () => ({}),
}));

vi.mock("@/features/trends/components/forecast-tab", () => ({
  ForecastTab: (props: { onViewEvidence: (topic: string, id: string) => void; onToggleCompare: (topic: string) => void; compareTopics: string[] }) => (
    <div>
      <button type="button" onClick={() => props.onViewEvidence("Graph learning", "T10012")}>evidence</button>
      {["A", "B", "C", "D"].map((name) => <button key={name} type="button" onClick={() => props.onToggleCompare(name)}>toggle {name}</button>)}
      <output data-testid="picked">{props.compareTopics.join(",")}</output>
    </div>
  ),
}));

vi.mock("@/features/trends/components/emerging-tab", () => ({
  EmergingTab: () => { mocks.emergingMounted(); return <div>Emerging keywords content</div>; },
}));

vi.mock("@/features/trends/components/dataset-tab", () => ({
  DatasetTab: () => <div>Dataset scope content</div>,
}));

vi.mock("@/features/trends/components/topics-tab", () => ({
  TopicsTab: (props: { focusPanel?: React.ReactNode; setFocusTopic: (topic: string) => void; setActiveTab: (tab: "compare") => void }) => (
    <div>
      <button type="button" onClick={() => props.setFocusTopic("Graph learning")}>explain row</button>
      <button type="button" onClick={() => props.setActiveTab("compare")}>compare row</button>
      {props.focusPanel}
    </div>
  ),
}));

vi.mock("@/features/trends/components/ai-tab", () => ({
  AITab: (props: { activeFocusTopic: string; activeFocusTopicId?: string }) => <div>AI explanation for {props.activeFocusTopic} [{props.activeFocusTopicId ?? "no id"}]</div>,
}));

vi.mock("@/features/trends/components/compare-tab", () => ({
  CompareTab: (props: { selectedTopics: string[]; onOpenDataMethod?: () => void }) => (
    <div>
      <output data-testid="compare-topics">{props.selectedTopics.join(",")}</output>
      <button type="button" onClick={props.onOpenDataMethod}>go to data scope</button>
    </div>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  const location = useLocation();
  return <output data-testid="search">{location.search}</output>;
}

let root: Root;
let container: HTMLElement;

async function open(entry: string) {
  await loadDictionary("en");
  window.localStorage.setItem("lumigap.uiLanguage", "en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(
    <MemoryRouter initialEntries={[entry]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <I18nProvider><TrendsPage /><Probe /></I18nProvider>
    </MemoryRouter>,
  ));
}

const search = () => container.querySelector('[data-testid="search"]')?.textContent ?? "";
const params = () => new URLSearchParams(search());
const button = (label: string) => {
  const found = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((el) => el.textContent?.trim() === label || el.getAttribute("aria-label") === label);
  if (!found) throw new Error(`No button "${label}"`);
  return found;
};
const click = (label: string) => act(async () => { button(label).click(); });
const panel = () => container.querySelector('[role="tabpanel"]')?.textContent ?? "";

beforeEach(() => {
  mocks.overview.mockReset();
  mocks.overview.mockReturnValue({ data: OVERVIEW, isLoading: false, isFetching: false, isError: false, isPlaceholderData: false });
  mocks.emergingMounted.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.removeItem("lumigap.uiLanguage");
});

describe("trends page journey", () => {
  it("lands on the forecast without a tab in the URL", async () => {
    await open("/trends");
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe("trends-tab-forecast");
    expect(search()).toBe("");
    expect(panel()).toContain("toggle A");
    expect(mocks.overview).toHaveBeenLastCalledWith(expect.any(Object), { enabled: false });
  });

  it("View evidence opens the Topics tab focused on that topic, with its OpenAlex id", async () => {
    await open("/trends");
    await click("evidence");
    expect(params().get("tab")).toBe("topics");
    expect(params().get("focus")).toBe("Graph learning");
    expect(params().get("focusTopicId")).toBe("T10012");
    expect(panel()).toContain("AI explanation for Graph learning [T10012]");
    expect(container.querySelector('[data-testid="topic-focus-panel"]')?.textContent).toContain("Focused topic");
  });

  it("Add to compare keeps at most 3 distinct topics and the bar opens the Compare tab with them", async () => {
    await open("/trends");
    expect(container.querySelector('[data-testid="forecast-compare-bar"]')).toBeNull();
    await click("toggle A");
    await click("toggle B");
    await click("toggle B");
    await click("toggle B");
    await click("toggle C");
    await click("toggle D");
    expect(container.querySelector('[data-testid="picked"]')?.textContent).toBe("A,B,C");
    expect(params().get("compare")).toBe("A,B,C");
    await click("Compare 3 topics");
    expect(params().get("tab")).toBe("compare");
    expect(container.querySelector('[data-testid="compare-topics"]')?.textContent).toBe("A,B,C");
  });

  it("mounts the early signals only once the section is expanded", async () => {
    await open("/trends");
    expect(container.textContent).toContain("Early signals (keywords)");
    expect(container.textContent).toContain("These are early keyword signals, not a forecast.");
    expect(mocks.emergingMounted).not.toHaveBeenCalled();
    await click("Early signals (keywords)These are early keyword signals, not a forecast.");
    expect(mocks.emergingMounted).toHaveBeenCalled();
    expect(container.textContent).toContain("Emerging keywords content");
  });

  it("opens Data & method in a sheet and loads the overview for it", async () => {
    await open("/trends");
    expect(document.body.textContent).not.toContain("Dataset scope content");
    await click("Data & method");
    expect(document.body.textContent).toContain("Dataset scope content");
    expect(mocks.overview).toHaveBeenLastCalledWith(expect.any(Object), { enabled: true });
  });

  it("the Compare tab's Go to Data Scope opens the sheet", async () => {
    await open("/trends?tab=compare");
    await click("go to data scope");
    expect(document.body.textContent).toContain("Dataset scope content");
  });

  it("keeps the old links working", async () => {
    await open("/trends?tab=dataset");
    expect(document.body.textContent).toContain("Dataset scope content");
    expect(params().get("tab")).toBeNull();
  });

  it("opens the early signals for the old emerging link", async () => {
    await open("/trends?tab=emerging");
    expect(params().get("tab")).toBeNull();
    expect(container.textContent).toContain("Emerging keywords content");
  });

  it("opens the Topics tab on the focus topic for the old AI link", async () => {
    await open("/trends?tab=ai&focus=Graph%20learning&focusTopicId=T10012");
    expect(params().get("tab")).toBe("topics");
    expect(panel()).toContain("AI explanation for Graph learning [T10012]");
  });

  it("maps old overview and periods links, and shows a focus only when one is set", async () => {
    await open("/trends?tab=periods");
    expect(params().get("tab")).toBe("topics");
    expect(container.querySelector('[data-testid="topic-focus-panel"]')).toBeNull();
    await click("explain row");
    expect(container.querySelector('[data-testid="topic-focus-panel"]')).not.toBeNull();
    expect(params().get("focus")).toBe("Graph learning");
    expect(params().get("focusTopicId")).toBeNull();
    await click("Clear focus");
    expect(container.querySelector('[data-testid="topic-focus-panel"]')).toBeNull();
    expect(params().get("focus")).toBeNull();
  });

  it("opens a topic whose name contains commas as one compared topic, and keeps it in the URL", async () => {
    const name = "FinTech, Crowdfunding, Digital Finance";
    await open(getTopicActionTargets(name).compare);
    expect(container.querySelector('[data-testid="compare-topics"]')?.textContent).toBe(name);
    expect(parseTopicNames(params().get("compare"))).toEqual([name]);
  });

  it("applies the chosen sort to the Compare candidates but keeps the Topics cards in verdict order", async () => {
    await open("/trends?tab=topics&sortBy=total");
    expect(mocks.overview).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "trend" }), expect.any(Object));
    await click("compare row");
    expect(mocks.overview).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: "total" }), expect.any(Object));
  });

  it("the Topics tab compare action still opens Compare", async () => {
    await open("/trends?tab=topics");
    await click("compare row");
    expect(params().get("tab")).toBe("compare");
  });
});
