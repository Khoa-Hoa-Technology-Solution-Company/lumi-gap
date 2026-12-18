import { parseTopicNames } from "@trend/shared-types";
import { describe, expect, it } from "vitest";
import { DEFAULT_TREND_SORT, DEFAULT_TREND_YEAR_FROM, DEFAULT_TREND_YEAR_TO } from "../trends.insights";
import { parseSizeBands } from "../../features/trends/cross-topic";
import { buildTrendsPageParams, DEFAULT_TREND_MIN_PAPERS, DEFAULT_TREND_TAB, parseTrendTab, TREND_TAB_IDS, type ParsedTrendTab, type TrendsPageUrlState } from "../trends.url";

const DEFAULTS: TrendsPageUrlState = {
  yearFrom: DEFAULT_TREND_YEAR_FROM,
  yearTo: DEFAULT_TREND_YEAR_TO,
  sortBy: DEFAULT_TREND_SORT,
  minPapers: DEFAULT_TREND_MIN_PAPERS,
  activeTab: "forecast",
  verdictFilter: "all",
  focusTopic: "",
  domains: [], fields: [], subfields: [], topicsFilter: [],
  domainIds: [], fieldIds: [], subfieldIds: [], topicIds: [],
  paperKinds: [], openAccessStatuses: [], providers: [], sources: [], languages: [], citationBands: [], sizeBands: [],
  selectedTopics: [],
};

const build = (state: Partial<TrendsPageUrlState>) => buildTrendsPageParams({ ...DEFAULTS, ...state }).toString();

describe("trends page URL", () => {
  it("is empty when every control is at its default", () => {
    expect(build({})).toBe("");
  });

  it("keeps the AI focus topic, so a reload or a shared link reopens the same explanation", () => {
    const params = buildTrendsPageParams({ ...DEFAULTS, activeTab: "topics", yearFrom: 2018, focusTopic: " Topic Modeling " });
    expect(params.get("tab")).toBe("topics");
    expect(params.get("focus")).toBe("Topic Modeling");
    expect(params.get("yearFrom")).toBe("2018");
  });

  it("keeps the focus topic's OpenAlex id only while that topic is focused", () => {
    expect(build({ activeTab: "topics", focusTopic: "Topic Modeling", focusTopicId: "T10028" })).toBe("tab=topics&focus=Topic+Modeling&focusTopicId=T10028");
    expect(build({ activeTab: "topics", focusTopic: "", focusTopicId: "T10028" })).toBe("tab=topics");
  });

  it("leaves out an empty focus topic", () => {
    expect(build({ activeTab: "topics", focusTopic: "  " })).toBe("tab=topics");
  });

  it("writes the verdict only on the topics tab", () => {
    expect(build({ activeTab: "topics", verdictFilter: "rising" })).toBe("tab=topics&verdict=rising");
    expect(build({ activeTab: "forecast", verdictFilter: "rising" })).toBe("");
    expect(build({ activeTab: "compare", verdictFilter: "rising" })).toBe("tab=compare");
  });

  it("joins list filters and compared topics with commas", () => {
    expect(build({ fieldIds: ["17", "22"], topicsFilter: ["NLP"], citationBands: ["100-499"], selectedTopics: ["A", "B"], minPapers: 5 })).toBe(
      "minPapers=5&topicsFilter=NLP&fieldIds=17%2C22&citationBands=100-499&compare=A%2CB",
    );
  });

  it("keeps a compared topic whose name contains commas as one topic", () => {
    const selectedTopics = ["FinTech, Crowdfunding, Digital Finance", "Topic Modeling"];
    expect(parseTopicNames(new URLSearchParams(build({ selectedTopics })).get("compare"))).toEqual(selectedTopics);
  });

  it("keeps the size groups in the URL and reads them back", () => {
    expect(build({ sizeBands: ["small", "large"] })).toBe("sizeBands=small%2Clarge");
    expect(parseSizeBands(new URLSearchParams(build({ sizeBands: ["small", "large"] })).get("sizeBands"))).toEqual(["small", "large"]);
  });
});

describe("trends page tabs", () => {
  const parsed = (tab: ParsedTrendTab["tab"], flags: Partial<Omit<ParsedTrendTab, "tab">> = {}): ParsedTrendTab => ({ tab, openDataMethod: false, openEarlySignals: false, ...flags });

  it("has three tabs and the forecast comes first", () => {
    expect([...TREND_TAB_IDS]).toEqual(["forecast", "topics", "compare"]);
    expect(DEFAULT_TREND_TAB).toBe("forecast");
  });

  it("round-trips every tab, leaving the forecast out of the URL", () => {
    for (const tab of TREND_TAB_IDS) {
      const params = buildTrendsPageParams({ ...DEFAULTS, activeTab: tab });
      expect(params.get("tab")).toBe(tab === "forecast" ? null : tab);
      expect(parseTrendTab(params.get("tab"))).toEqual(parsed(tab));
    }
  });

  it("never writes an old tab id", () => {
    for (const old of ["overview", "periods", "dataset", "scope", "emerging", "ai"]) {
      expect(build({ activeTab: parseTrendTab(old).tab })).not.toContain(`tab=${old}`);
    }
  });

  it("opens the forecast for a missing or unknown tab", () => {
    expect(parseTrendTab(null)).toEqual(parsed("forecast"));
    expect(parseTrendTab(undefined)).toEqual(parsed("forecast"));
    expect(parseTrendTab("nonsense")).toEqual(parsed("forecast"));
    expect(parseTrendTab("")).toEqual(parsed("forecast"));
  });

  it("maps the old tabs that were merged away", () => {
    expect(parseTrendTab("overview")).toEqual(parsed("forecast"));
    expect(parseTrendTab("periods")).toEqual(parsed("topics"));
    expect(parseTrendTab("ai")).toEqual(parsed("topics"));
    expect(parseTrendTab("dataset")).toEqual(parsed("forecast", { openDataMethod: true }));
    expect(parseTrendTab("scope")).toEqual(parsed("forecast", { openDataMethod: true }));
    expect(parseTrendTab("emerging")).toEqual(parsed("forecast", { openEarlySignals: true }));
  });

  it("keeps the focus parameters of an old ?tab=ai link on the topics tab", () => {
    const state = { ...DEFAULTS, activeTab: parseTrendTab("ai").tab, focusTopic: "Topic Modeling", focusTopicId: "T10028" };
    expect(buildTrendsPageParams(state).toString()).toBe("tab=topics&focus=Topic+Modeling&focusTopicId=T10028");
  });
});
