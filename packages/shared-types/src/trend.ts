import type { ISODateString } from "./common.js";

/** One point of a yearly time series. */
export interface YearlyCount {
  year: number;
  count: number;
}

export interface TopItem {
  id: string;
  name: string;
  count: number;
}

export interface YearlyCitationMetric extends YearlyCount {
  /** Sum / mean of citation counts. Null when the data source cannot sum
   *  citations (OpenAlex aggregate queries only count works). */
  totalCitations: number | null;
  avgCitations: number | null;
  /** Works among the 10% most cited of their year, type and subfield
   *  (OpenAlex citation_normalized_percentile). Present for OpenAlex data. */
  topCitedCount?: number;
  /** topCitedCount / count · 100 — PP(top 10%), Waltman & Schreiber (2013). */
  ppTop10Pct?: number | null;
}

export interface TrendFacetBucket {
  id: string;
  name: string;
  count: number;
  /** OpenAlex entity id/key when available, e.g. https://openalex.org/T123 or T123.
   *  Kept optional so older name-based facets remain backward compatible. */
  openalexId?: string;
}

export interface TrendFacets {
  paperKinds: TrendFacetBucket[];
  openAccessStatuses: TrendFacetBucket[];
  providers: TrendFacetBucket[];
  topSources: TrendFacetBucket[];
  languages: TrendFacetBucket[];
  citationBands: TrendFacetBucket[];
  domains: TrendFacetBucket[];
  fields: TrendFacetBucket[];
  subfields: TrendFacetBucket[];
  topics: TrendFacetBucket[];
}

/** Layer of the IT scope a topic belongs to (spec §2): a layer 1–2 subfield, or a layer-3 application topic. */
export type TrendScopeLayer = "core" | "related" | "application";

export interface TrendTopicTaxonomy {
  openalexTopicId?: string;
  domainId?: string;
  domainName?: string;
  fieldId?: string;
  fieldName?: string;
  subfieldId?: string;
  subfieldName?: string;
  /** Set on topics of the IT scope. */
  scopeLayer?: TrendScopeLayer;
}

export interface TrendTaxonomyCoverage {
  totalPapers: number;
  papersWithAnyTopic: number;
  papersWithPrimaryTopic: number;
  papersWithFullHierarchy: number;
  anyTopicCoveragePct: number;
  primaryTopicCoveragePct: number;
  fullHierarchyCoveragePct: number;
}

export interface RecommendedTrendComparison {
  topics: string[];
  reason: string;
  sharedTaxonomy?: Pick<TrendTopicTaxonomy, "domainName" | "fieldName" | "subfieldName">;
  metrics: Array<{
    topic: string;
    totalPapers: number;
    /** Verdict-based ranking metric: TrendClassification.relativeChangePct. */
    relativeChangePct: number | null;
    classification: TrendClassification;
  }>;
}

/** Mann–Kendall test (Mann 1945; Kendall 1975) on the yearly share. */
export interface MannKendallTrend {
  n: number;
  s: number;
  variance: number;
  z: number;
  pValue: number;
  tau: number;
}

/** Trend verdict of a topic's yearly share of its field (Mann–Kendall). */
/** Citation-count bands used by the trend, search and report filters. */
export const TREND_CITATION_BANDS = ["0-9", "10-49", "50-99", "100-499", "500-999", "1000+"] as const;

export type TrendCitationBand = (typeof TREND_CITATION_BANDS)[number];

/**
 * rising: the share rises significantly and has not levelled off.
 * saturated: it rose significantly over the window but is flat near its peak in the recent years.
 * past_peak: it rose significantly over the window but has since fallen far below its peak.
 * declining: the share falls significantly. stable: no significant trend.
 * insufficient: a data gate failed.
 */
export type TrendVerdict = "rising" | "saturated" | "past_peak" | "declining" | "stable" | "insufficient";

/** Only set for rising / saturated / past_peak / declining. */
export type TrendConfidence = "high" | "medium";

export type TrendReasonCode =
  | "LOCAL_CORPUS"
  | "TOO_FEW_YEARS"
  | "TOO_FEW_PAPERS"
  | "SIGNIFICANT_INCREASE"
  | "SIGNIFICANT_DECREASE"
  | "PLATEAU_AFTER_INCREASE"
  | "DECLINE_AFTER_PEAK"
  | "NO_SIGNIFICANT_TREND";

/**
 * The single trend conclusion of a topic. Decided only by the Mann–Kendall
 * test on the yearly share s_t = n_t / N_t · 100 (N_t = papers of the same
 * OpenAlex field), complete years only. Magnitude: Sen's slope with its 95%
 * rank-based CI (Helsel et al. 2020, USGS TM 4-A3; Gilbert 1987). In the
 * overview list the p-values are adjusted with Benjamini–Hochberg (qValue).
 * Thresholds: trend.verdict.ts in the backend.
 */
export interface TrendClassification {
  verdict: TrendVerdict;
  /** Only for rising / saturated / past_peak / declining. */
  confidence: TrendConfidence | null;
  /** Number of complete years used (n). */
  yearsUsed: number;
  /** Topic papers in the years used. */
  totalPapers: number;
  mannKendall: { s: number; z: number; tau: number; pValue: number } | null;
  /** Benjamini–Hochberg q-value; only in the overview list. */
  qValue: number | null;
  /** Sen's slope of the share, percentage points per year. */
  senSlope: number | null;
  senSlopeCi95: [number, number] | null;
  /** senSlope / median(share) · 100, % per year (presentation only). */
  relativeChangePct: number | null;
  /** r_R: Sen's slope over the recent window / median(share of that window) · 100, % per year. */
  recentRelativeChangePct: number | null;
  /** median(share of the last 3 years) / max(share over the window), 0..1. */
  peakRatio: number | null;
  reasons: TrendReasonCode[];
}

/** One topic in the trends overview list (GET /trends). */
export interface TrendingTopic {
  topic: string;
  taxonomy?: TrendTopicTaxonomy;
  totalPapers: number;
  /** Gap years are filled with count 0; sorted by year ascending. */
  yearlyBreakdown: YearlyCount[];
  /** Trend verdict of the topic's share of its field over complete years. */
  classification: TrendClassification;
  /** Cross-topic labels (TrendCrossTopicAnalysis); absent when the overview has no cross-topic analysis. */
  crossTopic?: TrendTopicCrossLabels;
}

/** Size band of a topic: tertile of total papers in the window among the topics of the scope that have r. */
export type TrendSizeBand = "small" | "medium" | "large";

export const TREND_SIZE_BANDS = ["small", "medium", "large"] as const satisfies readonly TrendSizeBand[];

/**
 * Topic names as one comma-separated parameter (`/trends/compare?topics=`, `/trends?compare=`). Names can contain commas
 * ("FinTech, Crowdfunding, Digital Finance"), so a comma inside a name is written %2C, and % is written %25.
 */
export function joinTopicNames(names: readonly string[]): string {
  return names.map((name) => name.trim()).filter(Boolean).map((name) => name.replace(/%/g, "%25").replace(/,/g, "%2C")).join(",");
}

/** Reads a joinTopicNames value; a plain comma-separated list from an older link or client still works. */
export function parseTopicNames(value: string | null | undefined): string[] {
  return (value ?? "").split(",").map((name) => name.replace(/%(2C|25)/gi, (_, code: string) => (code === "25" ? "%" : ",")).trim()).filter(Boolean);
}

/** Where a topic stands among the topics of its size band. */
export interface TrendTopicCrossLabels {
  sizeBand: TrendSizeBand;
  /** r lies outside the Tukey fences of its size band; false when the topic has no r. */
  outlier: boolean;
  /** A rising topic above the upper fence, or a declining one below the lower fence, of its size band. */
  clear: boolean;
}

/** Tukey fences of r in one size band: [Q1 − 1.5·IQR, Q3 + 1.5·IQR] (Tukey 1977). */
export interface TrendTukeyFences {
  q1: number;
  q3: number;
  iqr: number;
  lower: number;
  upper: number;
}

/** One topic of the cross-topic population. */
export interface TrendCrossTopicPoint {
  topic: string;
  totalPapers: number;
  /** r: relative change of the share, % per year (classification.relativeChangePct). */
  r: number;
  verdict: TrendVerdict;
  sizeBand: TrendSizeBand;
  outlier: boolean;
  clear: boolean;
}

/**
 * Comparison of the topics with each other (spec 2026-11-14 §7.1). The
 * population is every topic of the scope that has r (verdict other than
 * insufficient), whatever the subfield, topic, minPapers or size filter of the
 * request, so the bands, fences and labels of a topic do not change with the
 * filters. Descriptive only: it never changes a verdict.
 */
export interface TrendCrossTopicAnalysis {
  /** Topics in the population. */
  population: number;
  /** Total papers in the window: small ≤ smallMax < medium ≤ mediumMax < large. */
  bandCutoffs: { smallMax: number; mediumMax: number };
  /** Descriptive statistics of r over the whole population and per size band. */
  rStats: { all: DescriptiveStats | null } & Record<TrendSizeBand, DescriptiveStats | null>;
  /** Tukey fences of r per size band; null for a band with fewer than 4 topics. */
  fences: Record<TrendSizeBand, TrendTukeyFences | null>;
  points: TrendCrossTopicPoint[];
}

export interface TrendShareYear {
  year: number;
  /** Papers of the topic. */
  count: number;
  /** Papers of the reference population (N_t). */
  total: number;
  /** count / total · 100. */
  sharePct: number;
}

/** PP(top 10%): share of the year's papers among the 10% most cited works of
 *  the same year, type and subfield (Waltman & Schreiber 2013). */
export interface TrendImpactYear {
  year: number;
  papers: number;
  /** Papers with OpenAlex citation_normalized_percentile.is_in_top_10_percent. */
  topPapers: number;
  /** topPapers / papers · 100. Null when the year has no papers. */
  ppTop10Pct: number | null;
}

/** One keyword compared between two periods with the log odds ratio of a
 *  2×2 table of papers (Woolf 1955; Haldane 1956). */
export interface TrendTermShift {
  term: string;
  /** Papers of period A / B that carry the keyword. */
  papersA: number;
  papersB: number;
  logOddsRatio: number;
  z: number;
  pValue: number;
  /** Benjamini–Hochberg q-value across all keywords tested for the topic. */
  qValue: number;
}

export interface TrendTermShiftAnalysis {
  periodA: { yearFrom: number; yearTo: number; papers: number };
  periodB: { yearFrom: number; yearTo: number; papers: number };
  /** Keywords tested: the most frequent ones of each period, merged. */
  termsTested: number;
  /** z > 0, sorted by z descending. */
  rising: TrendTermShift[];
  /** z < 0, sorted by z ascending. */
  falling: TrendTermShift[];
}

/** Descriptive statistics of a short series (backend trend.descriptive.ts). */
export interface DescriptiveStats {
  n: number;
  mean: number;
  median: number;
  q1: number;
  q3: number;
  /** Sample variance, divisor n − 1. Null when n < 2. */
  variance: number | null;
  standardDeviation: number | null;
  min: number;
  max: number;
  range: number;
  /** s / mean. Null when the mean is 0 or n < 2. */
  coefficientOfVariation: number | null;
  /** Adjusted Fisher–Pearson G1 (Joanes & Gill 1998). Null when n < 3 or the series is constant. */
  skewness: number | null;
  /** Excess kurtosis G2 (Joanes & Gill 1998), 0 for a normal distribution. Null when n < 4 or the series is constant. */
  kurtosis: number | null;
}

/** One used year of the exploratory analysis: the share, the Theil–Sen line and what is left over. */
export interface TrendEdaYear {
  year: number;
  sharePct: number;
  /** Value of the Theil–Sen line; null when no line could be fitted. */
  fitted: number | null;
  /** sharePct − fitted. */
  residual: number | null;
  /** (residual − median) / MAD; null when the MAD is 0 or there are fewer than 3 years. */
  outlierScore: number | null;
  /** |outlierScore| above the cut-off (2.5, Leys et al. 2013). */
  outlier: boolean;
}

/**
 * Exploratory data analysis of one topic (GET /trends/:topic), in the order the
 * page shows it: data check, descriptive statistics, trend line and residuals,
 * anomalous years. It describes the series; only `classification` concludes.
 */
export interface TopicEda {
  /** Years of the window that were left out of every statistic, and why. */
  excludedYears: Array<{ year: number; reason: "incomplete" | "no_population" }>;
  /** Used years in which the topic has no paper. */
  zeroCountYears: number[];
  /** Of the yearly share s_t, in %. */
  share: DescriptiveStats | null;
  /** Of the yearly paper count n_t. */
  papers: DescriptiveStats | null;
  /** Theil–Sen line of the share: fitted = intercept + slope · year. */
  trendLine: { slope: number; intercept: number } | null;
  years: TrendEdaYear[];
  /** MAD of the residuals (scaled by 1.4826); null with fewer than 3 years. */
  residualMad: number | null;
  /** Years whose residual is an outlier. They are a caution, never a verdict. */
  outlierYears: number[];
  /** The recent window R the plateau check looks at; null when no year is used. */
  recentWindow: { yearFrom: number; yearTo: number } | null;
}

/** Where the counts come from: the whole OpenAlex population (aggregate
 *  queries) or the local corpus when OpenAlex is unavailable. */
export type TrendDataSource = "openalex" | "local";

/** Statistical evidence for one topic (GET /trends/:topic). Every value comes
 *  from a formula with a published source; see the web methodology panel. */
export interface TopicTrendStatistics {
  source: TrendDataSource;
  significanceLevel: number;
  /** Topic papers in the years used. */
  totalPapers: number;
  /** Complete years the tests use. */
  yearsUsed: number[];
  /** Population used as N_t: every paper of the IT scope ("scope", with its
   *  version), papers of the same OpenAlex field for a topic outside the scope
   *  or in the local corpus, or the whole corpus when the topic has no field. */
  baseline: { level: "scope" | "field" | "corpus"; label: string; scopeVersion?: string };
  shareSeries: TrendShareYear[];
  mannKendall: MannKendallTrend | null;
  /** Sen's slope of the share, percentage points per year. */
  senSlopePctPoints: number | null;
  /** Verdict of the share trend; p-value only (one hypothesis, qValue null). */
  classification: TrendClassification;
  /** Exploratory analysis the verdict is read against. */
  eda: TopicEda;
  impact: TrendImpactYear[];
  termShift: TrendTermShiftAnalysis | null;
}

/** A keyword whose share of the scope's papers rose between the earlier and the later half of the window. */
export interface RisingKeyword {
  keyword: string;
  totalPapers: number;
  yearlyBreakdown: YearlyCount[];
  /** 2×2 log odds ratio test of the keyword between the two halves (Woolf 1955;
   *  Haldane 1956), BH-adjusted across the keywords tested. The list is ordered
   *  by its z, strongest rise first. */
  shift: TrendTermShift & {
    periodA: { yearFrom: number; yearTo: number };
    periodB: { yearFrom: number; yearTo: number };
  };
}

/** A keyword that is new and growing fast inside the scope (GET /trends/emerging). */
export interface EmergingKeyword {
  keyword: string;
  /** Papers carrying the keyword in the earlier years E and the recent years R. */
  earlierPapers: number;
  recentPapers: number;
  /** recentPapers / (earlierPapers + recentPapers), 0..1. */
  noveltyShare: number;
  /** 2×2 log odds ratio test of R against E, BH-adjusted across `termsTested` keywords. */
  shift: TrendTermShift;
  /** Papers per year over the window, plus the current year when it is still running. */
  yearlyBreakdown: YearlyCount[];
}

/**
 * Emerging keyword signals of the scope (spec 2026-11-14 §7.3): at least
 * `criteria.minRecentPapers` papers in R, at least `criteria.noveltyShare` of the
 * window's papers in R, and a significant rise of R against E. An early signal
 * on keywords, separate from the topic verdicts; not a forecast.
 */
export interface TrendEmergingResponse {
  dataSource?: TrendDataSource;
  scopeVersion?: string;
  scopeNotice?: TrendScopeNotice;
  /** Earlier years E and recent years R, both complete; papers = scope papers of the period. */
  earlierPeriod: { yearFrom: number; yearTo: number; papers: number };
  recentPeriod: { yearFrom: number; yearTo: number; papers: number };
  lastCompleteYear: number;
  criteria: { minRecentPapers: number; noveltyShare: number; significanceLevel: number };
  /** Keywords tested (the most frequent keywords of E and of R). */
  termsTested: number;
  /** Signals meeting every criterion, before `limit`. */
  matchedCount: number;
  /** Largest log odds ratio (size of the rise) first, at most `limit`. Always empty for the local corpus (OpenAlex keywords only). */
  keywords: EmergingKeyword[];
  computedAt: string;
}

/** Data Scope filters that could not be applied to the data source, e.g. the
 *  local "provider" facet or a source name without an OpenAlex id. */
export interface TrendScopeNotice {
  ignoredFilters: Array<{ filter: string; values: string[]; reason: string }>;
}

/** Response shape of GET /api/v1/trends. */
/** Whose topics a trends list shows: every topic of the IT scope, or those of the caller's academic profile. */
export type TrendListScope = "all" | "mine";

export interface TrendPersonalGroup {
  /** The profile entry, as the user wrote it. */
  name: string;
  topicIds: string[];
}

/** GET /trends/my-fields: the trend topics the caller's academic profile stands for. */
export interface TrendPersonalScope {
  /** Only "matched" narrows a list. too_few: the profile has fewer matching IT topics than the minimum;
   *  no_profile: no research area yet; unavailable: the scope topics could not be loaded. All of these show the whole scope. */
  status: "matched" | "too_few" | "no_profile" | "anonymous" | "unavailable";
  /** Profile entries the topics come from, as the user wrote them. */
  fields: string[];
  /** The topics of each entry of `fields`, in the same order; a topic can belong to several. Empty unless matched. */
  groups: TrendPersonalGroup[];
  /** Profile entries with no topic in the IT scope. */
  unmatched: string[];
  /** OpenAlex ids of the topics; empty unless matched. */
  topicIds: string[];
}

export interface TrendsOverview {
  /** Set when the request asked for scope=mine: "all" means the profile could not narrow the list. Only the topics
   *  and what is derived from them are narrowed; totals, facets and keywords stay those of the whole scope. */
  listScope?: TrendListScope;
  /** Where every count of this response comes from. */
  dataSource?: TrendDataSource;
  /** Version of the IT scope the topics were tested in (backend trend.scope.ts);
   *  absent for the local corpus. Verdicts of two versions are not comparable. */
  scopeVersion?: string;
  scopeNotice?: TrendScopeNotice;
  yearFrom: number;
  yearTo: number;
  /** Metrics only use years <= this. Entries in any yearlyBreakdown with
   *  year > lastCompleteYear are the still-accumulating YTD year — style and
   *  label them differently on charts (`yc.year > lastCompleteYear`). */
  lastCompleteYear: number;
  totalPapersInWindow: number;
  /** Distinct topic names available in the current active corpus window after
   *  Data Scope filters are applied. This is NOT limited by the overview `limit`. */
  uniqueTopicsInScope: number;
  /** Topics listed in this request, before `topics` is paged. OpenAlex: every
   *  topic of the IT scope is tested; these are the ones with at least
   *  minPapers papers in the window, inside the subfield or topic filter when
   *  there is one. Local corpus: every topic with at least minPapers. Does not
   *  depend on limit/offset. */
  testedTopicCount: number;
  /** Tested topics of the requested `verdict` (all of them without one) and
   *  text query `q`; `topics` is the page [offset, offset + limit) of these. */
  matchedTopicCount?: number;
  /** First rising topic in trend order (largest relative change, % per year)
   *  among all tested topics, whatever the page, verdict or `q`; null when none rises. */
  fastestRising?: { topic: string; relativeChangePct: number } | null;
  /** Always null for the yearly overview since every topic of the scope is
   *  tested; GET /trends/periods sets it (largest topics of every subfield of the scope). */
  candidateStrata?: TrendCandidateStrata | null;
  /** Verdicts of all tested topics, not only of the `topics` returned. */
  verdictCounts: Record<TrendVerdict, number>;
  yearlyTotalPapers: YearlyCount[];
  citationTrend: YearlyCitationMetric[];
  facets: TrendFacets;
  taxonomyCoverage: TrendTaxonomyCoverage;
  recommendedComparisons: RecommendedTrendComparison[];
  topics: TrendingTopic[];
  risingKeywords: RisingKeyword[];
  /** Topics compared with each other; null when there are too few topics with r (e.g. the local corpus). */
  crossTopic?: TrendCrossTopicAnalysis | null;
  computedAt: string;
}

/** Candidates taken from every field (or every subfield of a one-field scope)
 *  so the smaller fields are tested too, not only the 200 largest topics. */
export interface TrendCandidateStrata {
  level: "field" | "subfield";
  /** Fields or subfields of the scope that were queried. */
  strata: number;
  /** Largest topics taken from each of them. */
  perStratum: number;
}

/** Period length of GET /trends/periods. */
export type TrendGranularity = "month" | "quarter";

/** "rolling": the last N complete periods; "year-to-date": the complete
 *  periods of the current calendar year. */
export type TrendPeriodWindow = "rolling" | "year-to-date";

export interface TrendPeriod {
  /** "2026-09" (month) or "2026-Q3" (quarter). */
  key: string;
  /** Inclusive publication dates, YYYY-MM-DD. */
  from: string;
  to: string;
  /** False for the period still running: shown, never tested. */
  complete: boolean;
}

export interface PeriodCount {
  period: string;
  count: number;
}

/** One topic of GET /trends/periods. Its classification is the same test as
 *  the yearly one on monthly or quarterly shares: `yearsUsed` counts complete
 *  periods, Sen's slope is in percentage points per period, and the reason
 *  TOO_FEW_YEARS means fewer than 5 complete periods. */
export interface TrendingPeriodTopic {
  topic: string;
  taxonomy?: TrendTopicTaxonomy;
  /** Papers over every period of the window, the running one included. */
  totalPapers: number;
  periodBreakdown: PeriodCount[];
  classification: TrendClassification;
}

/** Response shape of GET /api/v1/trends/periods (trends by month or quarter). */
export interface TrendPeriodsOverview {
  dataSource?: TrendDataSource;
  /** Version of the IT scope whose total is the denominator; absent for the local corpus. */
  scopeVersion?: string;
  scopeNotice?: TrendScopeNotice;
  granularity: TrendGranularity;
  window: TrendPeriodWindow;
  /** Oldest first; the last one is the running period (complete = false). */
  periods: TrendPeriod[];
  periodTotalPapers: PeriodCount[];
  totalPapersInWindow: number;
  testedTopicCount: number;
  /** Same as TrendsOverview.matchedTopicCount. */
  matchedTopicCount?: number;
  candidateStrata: TrendCandidateStrata | null;
  verdictCounts: Record<TrendVerdict, number>;
  topics: TrendingPeriodTopic[];
  computedAt: string;
}

export interface TopicComparisonItem {
  topic: string;
  taxonomy?: TrendTopicTaxonomy;
  totalPapers: number;
  yearlyBreakdown: YearlyCount[];
  citationTrend: YearlyCitationMetric[];
  /** The verdict the overview gives this topic; absent when the topic is outside the tested scope or could not be tested. */
  classification?: TrendClassification;
}

export interface TrendCompareResponse {
  dataSource?: TrendDataSource;
  yearFrom: number;
  yearTo: number;
  lastCompleteYear: number;
  topics: TopicComparisonItem[];
  computedAt: string;
}

/** Search candidates are not tested, so they carry no classification. */
export interface TrendTopicCandidate extends Omit<TrendingTopic, "classification"> {
  matchedBy: "topic" | "taxonomy";
}

export interface TrendTopicCandidatesResponse {
  dataSource?: TrendDataSource;
  query: string;
  yearFrom: number;
  yearTo: number;
  lastCompleteYear: number;
  totalCandidates: number;
  topics: TrendTopicCandidate[];
  computedAt: string;
}

export interface TopicRelationshipNode {
  id: string;
  label: string;
  count: number;
}

export interface TopicRelationshipEdge {
  source: string;
  target: string;
  count: number;
}

export interface TopicRelationshipResponse {
  dataSource?: TrendDataSource;
  topic: string;
  yearFrom: number;
  yearTo: number;
  nodes: TopicRelationshipNode[];
  edges: TopicRelationshipEdge[];
  computedAt: string;
}

export type TrendMetricTraceSource =
  | "yearlyTotalPapers"
  | "citationTrend"
  | "topicMetrics"
  | "risingKeywords"
  | "facets"
  | "relationships";

export interface TrendMetricTrace {
  source: TrendMetricTraceSource;
  label: string;
  value: string;
  explanation: string;
}

export interface TrendEvidenceSignal {
  text: string;
  sources: TrendMetricTraceSource[];
}

/** A possible cause of the trend, phrased as a hypothesis and tied to papers the AI was shown. */
export interface TrendPossibleDriver {
  text: string;
  paperIds: string[];
  papers?: Array<{ id: string; title: string; publicationYear?: number }>;
}

export interface TrendExplanationResponse {
  topic: string | null;
  language: "en" | "vi";
  summary: string;
  whyItMatters: string[];
  evidenceSignals: TrendEvidenceSignal[];
  cautions: string[];
  suggestedActions: string[];
  /** Absent on explanations saved before drivers existed. */
  possibleDrivers?: TrendPossibleDriver[];
  metricTrace: TrendMetricTrace[];
  generatedAt: string;
}

export interface TrendExplanationHistoryItem extends TrendExplanationResponse {
  id: string;
  yearFrom: number;
  yearTo: number;
  scopeHash: string;
  scopeLabel: string;
  createdAt: string;
}

export interface TrendExplanationHistoryResponse {
  items: TrendExplanationHistoryItem[];
}

/** Response shape of GET /api/v1/trends/:topic — deep dive into one topic. */
export interface PublicationTrend {
  dataSource?: TrendDataSource;
  topic: string;
  taxonomy?: TrendTopicTaxonomy;
  totalPapers: number;
  yearlyBreakdown: YearlyCount[];
  citationTrend: YearlyCitationMetric[];
  facets: TrendFacets;
  /** Same semantics as TrendsOverview.lastCompleteYear. */
  lastCompleteYear: number;
  topJournals: TopItem[];
  topAuthors: TopItem[];
  topKeywords: TopItem[];
  statistics?: TopicTrendStatistics;
  /** Most-cited papers of the topic in the local corpus and window (openable in the app); absent when none. */
  topPapers?: Array<{ id: string; title: string; publicationYear: number; citationCount: number }>;
  computedAt: string;
}

/** A trend topic the user follows (GET /trends/follows). */
export interface TrendTopicFollow {
  id: string;
  topic: string;
  openalexTopicId?: string;
  note?: string;
  /** Verdict at the last check (default 10-year window); absent until it could be computed. */
  lastVerdict?: TrendVerdict;
  lastDataSource?: TrendDataSource;
  lastCheckedAt?: ISODateString;
  /** False when the topic is outside the IT scope: its verdict is then measured against its own field.
   *  Absent when the scope could not be looked up, and on the response of a single follow check. */
  inScope?: boolean;
  createdAt: ISODateString;
}

/** Trend evidence frozen into a project (GET /projects/:id/trend-snapshots). */
export interface ProjectTrendSnapshot {
  id: string;
  projectId: string;
  createdById: string;
  topic: string;
  openalexTopicId?: string;
  yearFrom: number;
  yearTo: number;
  verdict: TrendVerdict;
  dataSource: TrendDataSource;
  totalPapers: number;
  classification: TrendClassification;
  baseline?: { level: "scope" | "field" | "corpus"; label: string; scopeVersion?: string };
  note?: string;
  createdAt: ISODateString;
}

// ── Statistical trend forecast (GET /trends/forecast) ──────────────────────────────────────────────────────────────

/** Bands of the calibrated probability: ≥ 70% likely, ≥ 40% possible, otherwise unlikely. */
export type TrendForecastOutlook = "likely" | "possible" | "unlikely";

export type TrendForecastLanguage = "vi" | "en";

export const TREND_FORECAST_SIGNAL_KEYS = [
  "firstHalfShareChangePct",
  "lastYearShareChangePct",
  "longTrendPctPerYear",
  "neighborShareChangePct",
  "secondaryAttentionChangePct",
  "acceleration",
  "papersLastYear",
] as const;

export type TrendForecastSignalKey = (typeof TREND_FORECAST_SIGNAL_KEYS)[number];

/** Display values of the model inputs. Percentages are changes of the topic's share of IT papers. */
export interface TrendForecastSignals {
  /** Jan–Jun of the decision year vs Jan–Jun of the year before. */
  firstHalfShareChangePct: number;
  /** Last complete year vs the year before. */
  lastYearShareChangePct: number;
  /** Yearly slope over the last five years as a % of the typical share (a relative pace, not compounding growth). */
  longTrendPctPerYear: number;
  /** Same first-half change for the other topics of its subfield. */
  neighborShareChangePct: number;
  /** Works that mention the topic as a secondary topic, first half vs the year before. */
  secondaryAttentionChangePct: number;
  acceleration: "faster" | "slower" | "same";
  /** Volume only: a control, never evidence of a trend. */
  papersLastYear: number;
  /** The three inputs that moved this topic's probability most. */
  strongest: Array<{ signal: TrendForecastSignalKey; pushes: "up" | "down" }>;
}

export interface TrendForecastExplanation {
  language: TrendForecastLanguage;
  summary: string;
  reasons: Array<{ text: string; signals: TrendForecastSignalKey[] }>;
  possibleDrivers: Array<{ text: string; paperIds: string[] }>;
  suggestions: string[];
  cautions: string[];
}

export interface TrendForecastTopic {
  rank: number;
  topicId: string;
  topicName: string;
  subfieldName: string | null;
  /** Calibrated probability, 0–1: of past topics given this value, about that share grew among the fastest. */
  probability: number;
  /** Model probability before calibration; the ranking follows it. */
  rawProbability: number;
  outlook: TrendForecastOutlook;
  signals: TrendForecastSignals;
  /** A sudden jump (likely re-classification) was detected: shown apart, not forecast. */
  flagged: boolean;
  /** Explanation in the requested language, null when none was written for this topic. */
  explanation: TrendForecastExplanation | null;
}

/** How well the same method did on past years (walk-forward backtest). */
export interface TrendForecastTrackRecord {
  years: number;
  k: number;
  /** Mean share of the top-k that really grew among the fastest, 0–1. */
  precisionAtK: number;
  /** What a random pick of k topics gets, 0–1. */
  baseRate: number;
  auc: number;
  eceRaw: number | null;
  eceCalibrated: number | null;
}

/** One subfield of the IT scope across every eligible topic of the run. */
export interface TrendForecastSubfieldStat {
  subfieldName: string;
  topics: number;
  likely: number;
  possible: number;
  /** Sum of calibrated probabilities: about how many of its topics may grow among the fastest. */
  expectedFastGrowers: number;
  /** expectedFastGrowers / (topics × labelTop): above 1, growth is more concentrated here than on average. */
  lift: number;
  /** Fewer than 8 eligible topics: too small to call it a hotspot. */
  small: boolean;
  topTopics: Array<{ topicId: string; topicName: string; probability: number }>;
}

/** AI synthesis of the whole forecast (field level), grounded in the run's statistics. */
export interface TrendForecastFieldSummary {
  language: TrendForecastLanguage;
  headline: string;
  summary: string;
  themes: Array<{ title: string; text: string; topicIds: string[] }>;
  subfieldOutlook: Array<{ subfieldName: string; text: string }>;
  suggestions: string[];
  cautions: string[];
}

export type TrendForecastResearchKind = "field-validation" | "reproducibility" | "transfer";

export type TrendForecastResearchSignal =
  | "firstHalfShareChangePct"
  | "lastYearShareChangePct"
  | "neighborShareChangePct"
  | "secondaryAttentionChangePct";

/**
 * Estimated literature coverage of one lens inside a topic: works whose primary topic it is, over the last complete
 * years, and how many of them match the lens keywords in title or abstract (OpenAlex, whole database). A keyword
 * estimate, never evidence of a gap.
 */
export interface LensCoverage {
  kind: TrendForecastResearchKind;
  yearFrom: number;
  yearTo: number;
  topicPapers: number;
  lensPapers: number;
  /** lensPapers / topicPapers, 0–1; null when the topic has no papers in the window. */
  coverage: number | null;
  /** The OpenAlex title_and_abstract search the lens papers were counted with. */
  searchTerms: string[];
  /**
   * How many of the topic's papers name this kind of study in the title, up to the forecast's decision year. Zero means
   * the kind may not suit the topic. Missing on figures counted before this was added.
   */
  sameKind?: { papers: number; yearFrom: number; yearTo: number; searchTerms: string[] };
  computedAt: ISODateString;
}

/**
 * Where a direction stands on the two axes: forecast momentum (outlook likely/possible) and coverage relative to the
 * median of the same lens across the run's directions. "Where to look first", never a gap verdict.
 */
export type OpportunityLabel =
  | "rising_low_coverage"
  /** Rising with little coverage, and no paper names this kind of study in its title: the kind may not suit the topic. */
  | "no_study_of_kind"
  | "rising_covered"
  /** Rising and has a figure, but fewer than 5 directions of this lens have one, so there is nothing to compare with. */
  | "coverage_not_comparable"
  | "unclear_momentum"
  | "coverage_unknown";

/** A question to investigate using literature, selected using contrasts in the forecast signals. */
export interface TrendForecastResearchDirection {
  topicId: string;
  topicName: string;
  subfieldName: string;
  kind: TrendForecastResearchKind;
  signals: Array<{ signal: TrendForecastResearchSignal; changePct: number }>;
  researchQuestion: string;
  scope: string;
  evidenceToSeek: string;
  searchQuery: string;
  /** Calibrated forecast probability of the topic (context for the momentum axis). */
  probability?: number;
  outlook?: TrendForecastOutlook;
  /** Literature coverage of this lens in the topic; null until computed. */
  coverage?: LensCoverage | null;
  opportunity?: OpportunityLabel;
  /** Median coverage of this lens across the run's directions that have one; null when none. */
  lensMedianCoverage?: number | null;
}

/** The strongest forecasts of one field of the caller's profile. */
export interface TrendForecastHighlight {
  field: string;
  /** Best scope-wide rank first; empty when the run has no topic of the field. */
  topics: TrendForecastTopic[];
}

export interface TrendForecastResponse {
  /** Set when listScope is "mine": the strongest topics of each profile field, so that no field hides the others. */
  highlights?: TrendForecastHighlight[];
  /** Names of the topics fieldSummary refers to, by id: they need not be in `topics`. */
  summaryTopicNames?: Record<string, string>;
  /** Same as TrendsOverview.listScope. Narrows topics and researchDirections; ranks, subfields and fieldSummary stay scope-wide. */
  listScope?: TrendListScope;
  runId: string;
  scopeVersion: string;
  decisionYear: number;
  horizon: number;
  /** Last day of the first-half data behind the features. */
  dataCutoff: ISODateString;
  /** The question each probability answers, in the requested language. */
  question: string;
  /** Share of topics that count as "among the fastest" (the label), 0–1. */
  labelTop: number;
  trackRecord: TrendForecastTrackRecord;
  /** Every subfield, by lift (small ones last). */
  subfields: TrendForecastSubfieldStat[];
  /** Field-level synthesis in the requested language; null when none was written. */
  fieldSummary: TrendForecastFieldSummary | null;
  /** Starting questions selected independently of forecast probability and publication volume. */
  researchDirections: TrendForecastResearchDirection[];
  topics: TrendForecastTopic[];
  generatedAt: ISODateString;
}
