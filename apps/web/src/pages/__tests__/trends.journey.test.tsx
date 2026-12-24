// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTopicNames } from "@trend/shared-types";
import { getTopicActionTargets } from "@/features/trends/trend-navigation";
import { I18nProvider } from "@/i18n";
import { loadDictionary } from "@/i18n/locales";
import { useAuthStore } from "@/stores/auth-store";
import { TrendsPage } from "../trends";

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  personal: vi.fn(),
  forecastScope: vi.fn(),
  emergingMounted: vi.fn(),
}));

const OVERVIEW = {
  topics: [{ topic: "Graph learning", totalPapers: 10, yearlyBreakdown: [], classification: { verdict: "rising", senSlope: 1, relativeChangePct: 5 } }],
  risingKeywords: [],
  yearlyTotalPapers: [],
};

const FACETS = {
  paperKinds: [], providers: [], topSources: [], domains: [], fields: [], subfields: [], topics: [],
  openAccessStatuses: [{ id: "gold", name: "gold", count: 20 }],
  languages: [{ id: "en", name: "en", count: 30 }],
  citationBands: [{ id: "0-9", name: "0-9", count: 40 }],
};

vi.mock("@/features/trends/hooks/use-trends", () => ({
  useTrendsOverview: mocks.overview,
  useTrendPersonalScope: mocks.personal,
  useTrendCompare: () => ({}),
  useTrendRelationships: () => ({}),
  useExplainTrend: () => ({}),
  useTrendExplainHistory: () => ({}),
}));

vi.mock("@/features/trends/components/forecast-tab", () => ({
  ForecastTab: (props: { scope?: string; onViewEvidence: (topic: string, id: string) => void; onToggleCompare: (topic: string) => void; compareTopics: string[] }) => (
    <div>
      {mocks.forecastScope(props.scope)}
      <button type="button" onClick={() => props.onViewEvidence("Graph learning", "T10012")}>evidence</button>
      {["A", "B", "C", "D"].map((name) => <button key={name} type="button" onClick={() => props.onToggleCompare(name)}>toggle {name}</button>)}
      <output data-testid="picked">{props.compareTopics.join(",")}</output>
    </div>
  ),
}));

vi.mock("@/features/trends/components/emerging-tab", () => ({
  EmergingTab: () => { mocks.emergingMounted(); return <div>Emerging keywords content</div>; },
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
  CompareTab: (props: { selectedTopics: string[] }) => (
    <div>
      <output data-testid="compare-topics">{props.selectedTopics.join(",")}</output>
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
  mocks.forecastScope.mockReset().mockReturnValue(null);
  mocks.personal.mockReset().mockReturnValue({ data: undefined });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useAuthStore.setState({ user: null });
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

  it("filters by publication facets from the Advanced section, and shows them in the URL and as a chip", async () => {
    mocks.overview.mockReturnValue({ data: { ...OVERVIEW, totalPapersInWindow: 1234, facets: FACETS }, isLoading: false, isFetching: false, isError: false, isPlaceholderData: false });
    await open("/trends?tab=topics");
    expect(container.textContent).toContain("1,234 papers");
    expect(container.textContent).not.toContain("Data & method");
    await click("Add filter");
    expect(container.textContent).not.toContain("Open Access");
    await click("Advanced");
    expect(container.querySelectorAll('[role="group"]')).toHaveLength(3);
    await click("gold20");
    await click("English30");
    await click("0-940");
    expect(params().get("openAccessStatuses")).toBe("gold");
    expect(params().get("languages")).toBe("en");
    expect(params().get("citationBands")).toBe("0-9");
    expect(mocks.overview).toHaveBeenLastCalledWith(expect.objectContaining({ openAccessStatuses: ["gold"], languages: ["en"], citationBands: ["0-9"] }), { enabled: true });
    expect(button("gold20").getAttribute("aria-pressed")).toBe("true");
    expect(button("Advanced (3)").getAttribute("aria-expanded")).toBe("true");
    await click("gold20");
    expect(params().get("openAccessStatuses")).toBeNull();
  });

  it("says the filters are being applied instead of showing the previous paper count", async () => {
    mocks.overview.mockReturnValue({ data: { ...OVERVIEW, totalPapersInWindow: 1234 }, isLoading: false, isFetching: true, isError: false, isPlaceholderData: true });
    await open("/trends?tab=topics&openAccessStatuses=gold");
    expect(container.textContent).toContain("Applying scope filters...");
    expect(container.textContent).not.toContain("1,234 papers");
  });

  it("cautions about a filtered scope with few papers, and only then", async () => {
    const small = { ...OVERVIEW, totalPapersInWindow: 499 };
    mocks.overview.mockReturnValue({ data: small, isLoading: false, isFetching: false, isError: false, isPlaceholderData: false });
    await open("/trends?tab=topics&languages=vi");
    expect(container.textContent).toContain("This scope is narrow.");
    await click("Clear all");
    expect(container.textContent).not.toContain("This scope is narrow.");
  });

  it("offers a report on the Topics tab but not on the comparison", async () => {
    await open("/trends?tab=topics");
    expect(container.textContent).toContain("Generate AI Report");
    await click("compare row");
    expect(params().get("tab")).toBe("compare");
    expect(container.textContent).not.toContain("Generate AI Report");
  });

  it("keeps the old links working", async () => {
    await open("/trends?tab=dataset&openAccessStatuses=gold");
    expect(params().get("tab")).toBe("topics");
    expect(params().get("openAccessStatuses")).toBe("gold");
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

describe("trends for the reader's own fields", () => {
  const MATCHED = { status: "matched", fields: ["Cybersecurity", "Code Review"], unmatched: ["Chemistry"], topicIds: ["T10400"], groups: [{ name: "Cybersecurity", topicIds: ["T10400"] }, { name: "Code Review", topicIds: ["T10260"] }] };
  const signIn = () => useAuthStore.setState({ user: { id: "u1", role: "user" } as never });
  const bar = () => container.querySelector<HTMLElement>('[data-testid="trends-scope-bar"]');
  const radio = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="radio"]')).find((el) => el.textContent === label)!;
  const requestedScope = () => mocks.overview.mock.lastCall?.[0]?.scope;

  it("starts signed-in readers on their fields, names them, and keeps the URL clean", async () => {
    signIn();
    mocks.personal.mockReturnValue({ data: MATCHED });
    await open("/trends");
    expect(radio("My fields").getAttribute("aria-checked")).toBe("true");
    expect(bar()!.textContent).toContain("Cybersecurity, Code Review");
    expect(bar()!.textContent).toContain("Chemistry");
    expect(bar()!.querySelector("a")!.getAttribute("href")).toBe("/profile");
    expect(mocks.forecastScope).toHaveBeenLastCalledWith("mine");
    expect(requestedScope()).toBe("mine");
    expect(search()).toBe("");
  });

  it("switches to all of IT and keeps that choice in the URL", async () => {
    signIn();
    mocks.personal.mockReturnValue({ data: MATCHED });
    await open("/trends?tab=topics");
    await act(async () => { radio("All IT").click(); });
    expect(requestedScope()).toBeUndefined();
    expect(params().get("scope")).toBe("all");
    await act(async () => { radio("My fields").click(); });
    expect(requestedScope()).toBe("mine");
    expect(params().has("scope")).toBe(false);
  });

  it("narrows every tab to one field, keeps it in the URL, and drops a field that left the profile", async () => {
    signIn();
    mocks.personal.mockReturnValue({ data: MATCHED });
    await open("/trends?tab=topics");
    const chip = (label: string) => Array.from(bar()!.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")).find((el) => el.textContent === label)!;
    expect(chip("All my fields").getAttribute("aria-pressed")).toBe("true");
    await act(async () => { chip("Code Review").click(); });
    expect(mocks.overview.mock.lastCall?.[0]).toMatchObject({ scope: "mine", field: "Code Review" });
    expect(params().get("field")).toBe("Code Review");
    await act(async () => { radio("All IT").click(); });
    expect(params().has("field")).toBe(false);
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    await open("/trends?tab=topics&field=Chemistry");
    expect(mocks.overview.mock.lastCall?.[0].field).toBeUndefined();
    expect(params().has("field")).toBe(false);
  });

  it("names in the header the topic that heads the trend order, as the top card does", async () => {
    const rising = (topic: string, relativeChangePct: number, senSlope: number) => ({ topic, totalPapers: 10, yearlyBreakdown: [], classification: { verdict: "rising", senSlope, relativeChangePct } });
    const answer = (extra: object) => mocks.overview.mockReturnValue({ data: { ...OVERVIEW, topics: [rising("Large and slow", 8, 0.3), rising("Small and fast", 63.5, 0.01)], ...extra }, isLoading: false, isFetching: false, isError: false, isPlaceholderData: false });
    answer({});
    await open("/trends?tab=topics");
    expect(container.textContent).toContain("Small and fast grows fastest: its share rises by 63.5% a year.");
    await act(async () => { root.unmount(); });
    root = createRoot(container);
    answer({ fastestRising: { topic: "Beyond the page", relativeChangePct: 90 } });
    await open("/trends?tab=topics");
    expect(container.textContent).toContain("Beyond the page grows fastest: its share rises by 90.0% a year.");
  });

  it("follows the filter of a link instead of the profile, until the reader picks their fields", async () => {
    signIn();
    mocks.personal.mockReturnValue({ data: MATCHED });
    await open("/trends?tab=topics&subfieldIds=1702");
    expect(radio("All IT").getAttribute("aria-checked")).toBe("true");
    expect(requestedScope()).toBeUndefined();
    await act(async () => { radio("My fields").click(); });
    expect(requestedScope()).toBe("mine");
    expect(params().has("subfieldIds")).toBe(false);
  });

  it("says why all of IT is shown when the profile has no IT topics", async () => {
    signIn();
    mocks.personal.mockReturnValue({ data: { status: "too_few", fields: [], unmatched: ["Chemistry"], topicIds: [] } });
    await open("/trends");
    expect(radio("All IT").getAttribute("aria-checked")).toBe("true");
    expect(radio("My fields").disabled).toBe(true);
    expect(bar()!.textContent).toContain("Trends covers IT only");
  });

  it("shows no switch to anonymous readers and asks for the whole scope", async () => {
    await open("/trends");
    expect(bar()).toBeNull();
    expect(mocks.personal).toHaveBeenLastCalledWith(false);
    expect(mocks.forecastScope).toHaveBeenLastCalledWith("all");
    expect(requestedScope()).toBeUndefined();
  });
});
