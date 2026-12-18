import { joinTopicNames, type TrendListScope } from "@trend/shared-types";
import { DEFAULT_TREND_SORT, DEFAULT_TREND_YEAR_FROM, DEFAULT_TREND_YEAR_TO, type TrendSortKey } from "./trends.insights";

/** Default of the "Min papers" control; the URL omits it. */
export const DEFAULT_TREND_MIN_PAPERS = 2;

/** Tabs of the trends page; the first one is the default and is left out of the URL. */
export const TREND_TAB_IDS = ["forecast", "topics", "compare"] as const;
export type TrendTabId = (typeof TREND_TAB_IDS)[number];
export const DEFAULT_TREND_TAB: TrendTabId = "forecast";

/** A `?tab=` value resolved to a visible tab, plus what an old link asked for inside the forecast tab. */
export interface ParsedTrendTab {
  tab: TrendTabId;
  /** Old `dataset` / `scope` links: open the "Data & method" sheet. */
  openDataMethod: boolean;
  /** Old `emerging` links: expand the early-signals section and scroll to it. */
  openEarlySignals: boolean;
}

/**
 * `?tab=` -> a tab. Tabs that were merged away keep working: overview -> forecast, periods -> topics, ai -> topics
 * (the focus parameters stay), dataset / scope -> forecast with the Data & method sheet, emerging -> forecast with the
 * early signals expanded. Anything unknown opens the forecast.
 */
export function parseTrendTab(tab: string | null | undefined): ParsedTrendTab {
  const result = (next: TrendTabId, flags: Partial<Omit<ParsedTrendTab, "tab">> = {}): ParsedTrendTab => ({
    tab: next, openDataMethod: false, openEarlySignals: false, ...flags,
  });
  switch (tab) {
    case "topics": case "periods": case "ai": return result("topics");
    case "compare": return result("compare");
    case "dataset": case "scope": return result("forecast", { openDataMethod: true });
    case "emerging": return result("forecast", { openEarlySignals: true });
    default: return result("forecast");
  }
}

/** Everything the trends page keeps in its URL, so a reload or a shared link restores the same view. */
export interface TrendsPageUrlState {
  yearFrom: number;
  yearTo: number;
  sortBy: TrendSortKey;
  minPapers: number;
  activeTab: string;
  verdictFilter: string;
  /** Topic focused on the Topics tab (`?focus=`, also the old AI tab's parameter); empty when none is focused. */
  focusTopic: string;
  /** OpenAlex id of the focus topic (`?focusTopicId=`), kept only while that topic is focused. */
  focusTopicId?: string;
  domains: string[];
  fields: string[];
  subfields: string[];
  topicsFilter: string[];
  domainIds: string[];
  fieldIds: string[];
  subfieldIds: string[];
  topicIds: string[];
  paperKinds: string[];
  openAccessStatuses: string[];
  providers: string[];
  sources: string[];
  languages: string[];
  citationBands: string[];
  sizeBands: string[];
  selectedTopics: string[];
  /** `?scope=all`: the reader chose the whole IT scope. Absent = their own fields, when they are signed in. */
  scopeChoice?: TrendListScope;
  /** `?field=`: one field of the reader's profile; empty for all of them. */
  personalField?: string;
}

export function parseScopeChoice(raw: string | null | undefined): TrendListScope {
  return raw === "all" ? "all" : "mine";
}

const LIST_KEYS = [
  "domains", "fields", "subfields", "topicsFilter",
  "domainIds", "fieldIds", "subfieldIds", "topicIds",
  "paperKinds", "openAccessStatuses", "providers", "sources", "languages", "citationBands", "sizeBands",
] as const;

/** URL search params of the trends page; values equal to their defaults are left out. */
export function buildTrendsPageParams(state: TrendsPageUrlState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.scopeChoice === "all") params.set("scope", "all");
  else if (state.personalField) params.set("field", state.personalField);
  if (state.yearFrom !== DEFAULT_TREND_YEAR_FROM) params.set("yearFrom", String(state.yearFrom));
  if (state.yearTo !== DEFAULT_TREND_YEAR_TO) params.set("yearTo", String(state.yearTo));
  if (state.sortBy !== DEFAULT_TREND_SORT) params.set("sortBy", state.sortBy);
  if (state.minPapers !== DEFAULT_TREND_MIN_PAPERS) params.set("minPapers", String(state.minPapers));
  if (state.activeTab !== DEFAULT_TREND_TAB) params.set("tab", state.activeTab);
  if (state.activeTab === "topics" && state.verdictFilter !== "all") params.set("verdict", state.verdictFilter);
  const focus = state.focusTopic.trim();
  if (focus) params.set("focus", focus);
  const focusTopicId = state.focusTopicId?.trim();
  if (focus && focusTopicId) params.set("focusTopicId", focusTopicId);
  for (const key of LIST_KEYS) if (state[key].length > 0) params.set(key, state[key].join(","));
  if (state.selectedTopics.length > 0) params.set("compare", joinTopicNames(state.selectedTopics));
  return params;
}
