import { joinTopicNames } from "@trend/shared-types";
import type {
  PublicationTrend,
  TrendExplanationHistoryResponse,
  TrendExplanationResponse,
  TrendTopicCandidatesResponse,
  TopicRelationshipResponse,
  TrendCompareResponse,
  TrendEmergingResponse,
  TrendForecastExplanation,
  TrendForecastLanguage,
  TrendForecastResponse,
  TrendGranularity,
  TrendListScope,
  TrendPersonalScope,
  TrendPeriodWindow,
  TrendPeriodsOverview,
  TrendSizeBand,
  TrendVerdict,
  TrendsOverview,
  ProjectTrendSnapshot,
  TrendTopicFollow,
} from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";

export interface TrendsOverviewParams {
  /** "mine" = only the topics of the caller's academic profile. */
  scope?: TrendListScope;
  /** With scope "mine": only this field of the profile. */
  field?: string;
  yearFrom?: number;
  yearTo?: number;
  limit?: number;
  minPapers?: number;
  /** "slope" = Sen's slope, steepest rise first; "name" = A-Z. */
  sortBy?: "trend" | "total" | "slope" | "name";
  /** Only topics whose name, field or subfield contains this text (counts stay over all tested topics). */
  q?: string;
  /** Only topics with this verdict in `topics` (counts stay over all tested topics). */
  verdict?: TrendVerdict;
  /** First topic of the page, for paging with `limit`. */
  offset?: number;
  paperKinds?: string[];
  openAccessStatuses?: string[];
  providers?: string[];
  sources?: string[];
  languages?: string[];
  /** Only topics of these size groups (tertiles of total papers); empty = all. */
  sizeBands?: TrendSizeBand[];
  citationBands?: Array<"0-9" | "10-49" | "50-99" | "100-499" | "500-999" | "1000+">;
  subfields?: string[];
  topics?: string[];
  subfieldIds?: string[];
  topicIds?: string[];
}

export interface TrendPeriodsParams extends Omit<TrendsOverviewParams, "yearFrom" | "yearTo"> {
  granularity?: TrendGranularity;
  window?: TrendPeriodWindow;
  /** Complete periods of a rolling window (5–24). */
  periods?: number;
}

export interface TrendCompareParams extends Omit<TrendsOverviewParams, "limit" | "minPapers" | "sortBy" | "verdict" | "offset"> {
  topics: string[];
  yearFrom?: number;
  yearTo?: number;
}

export interface TrendEmergingParams {
  /** Signals returned, strongest rise first (the backend allows up to 30). */
  limit?: number;
  subfieldIds?: string[];
  topicIds?: string[];
}

export interface TrendForecastParams {
  lang: TrendForecastLanguage;
  limit?: number;
  scope?: TrendListScope;
  field?: string;
}

export interface TrendTopicCandidatesParams extends Omit<TrendsOverviewParams, "sortBy" | "verdict" | "offset"> {
  q: string;
  limit?: number;
  minPapers?: number;
}

export interface TrendRelationshipParams extends Omit<TrendsOverviewParams, "limit" | "minPapers" | "sortBy" | "verdict" | "offset"> {
  topic: string;
  /** Exact OpenAlex topic; without it the topic is resolved by name. */
  topicId?: string;
  yearFrom?: number;
  yearTo?: number;
  limit?: number;
}

export interface TrendExplainInput extends Omit<TrendsOverviewParams, "limit" | "sortBy" | "verdict" | "offset"> {
  topic?: string;
  /** Exact OpenAlex topic; without it the topic is resolved by name. */
  topicId?: string;
  yearFrom?: number;
  yearTo?: number;
  language?: "en" | "vi";
}

export interface ProjectTrendSnapshotInput {
  topic: string;
  openalexTopicId?: string;
  yearFrom?: number;
  yearTo?: number;
  note?: string;
}

export interface TrendExplainHistoryParams {
  topic?: string;
  limit?: number;
}

function serializeTrendParams(params: Record<string, unknown>): string {
  const searchParams = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      const cleaned = value.map(String).map((item) => item.trim()).filter(Boolean);
      if (cleaned.length > 0) searchParams.set(key, cleaned.join(","));
      continue;
    }
    const stringValue = String(value).trim();
    if (stringValue.length > 0) searchParams.set(key, stringValue);
  }

  return searchParams.toString();
}

export const trendsApi = {
  async overview(params?: TrendsOverviewParams): Promise<TrendsOverview> {
    const res = await api.get("/trends", {
      params,
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data;
  },
  async periods(params?: TrendPeriodsParams): Promise<TrendPeriodsOverview> {
    const res = await api.get("/trends/periods", {
      params,
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data;
  },
  async topic(topic: string, params?: { topicId?: string; yearFrom?: number; yearTo?: number } & Omit<TrendsOverviewParams, "limit" | "minPapers" | "sortBy">): Promise<PublicationTrend> {
    const res = await api.get(API_ROUTES.trends.topic(topic), {
      params,
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data;
  },
  /** The trend topics the caller's academic profile stands for. */
  async myFields(): Promise<TrendPersonalScope> {
    const res = await api.get(API_ROUTES.trends.myFields);
    return res.data.data;
  },
  async compare(params: TrendCompareParams): Promise<TrendCompareResponse> {
    const res = await api.get("/trends/compare", {
      params: { ...params, topics: joinTopicNames(params.topics) },
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data;
  },
  async emerging(params?: TrendEmergingParams): Promise<TrendEmergingResponse> {
    const res = await api.get(API_ROUTES.trends.emerging, {
      params,
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data;
  },
  /** Latest statistical forecast; null when no forecast run exists yet. */
  async getForecast(params: TrendForecastParams): Promise<TrendForecastResponse | null> {
    const res = await api.get(API_ROUTES.trends.forecast, {
      params: { limit: 50, ...params, includeFlagged: true },
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data ?? null;
  },
  /** Admin only: queue a new forecast run (takes several minutes). */
  async refreshForecast(): Promise<{ jobId: string; queued: boolean }> {
    const res = await api.post(API_ROUTES.trends.forecastRefresh);
    return res.data.data;
  },
  /** The AI explanation of one forecast topic, written now when the run has none; takes several seconds. */
  async explainForecast(input: { runId: string; topicId: string; lang: TrendForecastLanguage }): Promise<TrendForecastExplanation> {
    const res = await api.post(API_ROUTES.trends.forecastExplain, input);
    return res.data.data;
  },
  async topicCandidates(params: TrendTopicCandidatesParams): Promise<TrendTopicCandidatesResponse> {
    const res = await api.get("/trends/topic-candidates", {
      params,
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data;
  },
  async relationships(params: TrendRelationshipParams): Promise<TopicRelationshipResponse> {
    const res = await api.get("/trends/relationships", {
      params,
      paramsSerializer: { serialize: serializeTrendParams },
    });
    return res.data.data;
  },
  async explain(input: TrendExplainInput): Promise<TrendExplanationResponse> {
    const res = await api.post("/trends/explain", input);
    return res.data.data;
  },
  async explainHistory(params?: TrendExplainHistoryParams): Promise<TrendExplanationHistoryResponse> {
    const res = await api.get("/trends/explain/history", { params });
    return res.data.data;
  },
  async follows(): Promise<TrendTopicFollow[]> {
    const res = await api.get("/trends/follows");
    return res.data.data;
  },
  async followStatus(topic: string): Promise<{ following: boolean; follow?: TrendTopicFollow }> {
    const res = await api.get("/trends/follows/check", { params: { topic } });
    return res.data.data;
  },
  async follow(input: { topic: string; openalexTopicId?: string }): Promise<TrendTopicFollow> {
    const res = await api.post("/trends/follows", input);
    return res.data.data;
  },
  async unfollow(followId: string): Promise<void> {
    await api.delete(`/trends/follows/${encodeURIComponent(followId)}`);
  },
  async projectSnapshots(projectId: string): Promise<ProjectTrendSnapshot[]> {
    const res = await api.get(`/projects/${encodeURIComponent(projectId)}/trend-snapshots`);
    return res.data.data;
  },
  async addProjectSnapshot(projectId: string, input: ProjectTrendSnapshotInput): Promise<ProjectTrendSnapshot> {
    const res = await api.post(`/projects/${encodeURIComponent(projectId)}/trend-snapshots`, input);
    return res.data.data;
  },
  async removeProjectSnapshot(projectId: string, snapshotId: string): Promise<void> {
    await api.delete(`/projects/${encodeURIComponent(projectId)}/trend-snapshots/${encodeURIComponent(snapshotId)}`);
  },
};
