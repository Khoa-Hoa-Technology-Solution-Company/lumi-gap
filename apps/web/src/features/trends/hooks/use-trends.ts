import { useInfiniteQuery, useMutation, useQuery, useQueryClient, keepPreviousData, type QueryClient } from "@tanstack/react-query";
import type { TrendForecastLanguage, TrendForecastResponse, TrendForecastTopic, TrendListScope } from "@trend/shared-types";
import {
  trendsApi,
  type ProjectTrendSnapshotInput,
  type TrendExplainInput,
  type TrendExplainHistoryParams,
  type TrendPeriodsParams,
  type TrendCompareParams,
  type TrendEmergingParams,
  type TrendRelationshipParams,
  type TrendTopicCandidatesParams,
  type TrendsOverviewParams,
} from "../api/trends.api";

/** The trend topics of the signed-in user's academic profile. */
export function useTrendPersonalScope(enabled = true) {
  return useQuery({ queryKey: ["trendPersonalScope"], queryFn: () => trendsApi.myFields(), enabled });
}

/** Call after the academic profile changed: lists narrowed to "my fields" depend on it. */
export function invalidatePersonalTrends(queryClient: QueryClient) {
  for (const key of ["trendPersonalScope", "trendsOverview", "trendsOverviewPages", "trendForecast"]) void queryClient.invalidateQueries({ queryKey: [key] });
}

export function useTrendsOverview(params?: TrendsOverviewParams, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["trendsOverview", params],
    queryFn: () => trendsApi.overview(params),
    enabled: options?.enabled ?? true,
    placeholderData: keepPreviousData,
  });
}

/** Offset of the next page, or undefined when every matched topic is loaded. */
function nextTopicOffset<T extends { matchedTopicCount?: number; topics: unknown[] }>(last: T, pages: T[]): number | undefined {
  const loaded = pages.reduce((sum, page) => sum + page.topics.length, 0);
  return last.matchedTopicCount !== undefined && loaded < last.matchedTopicCount ? loaded : undefined;
}

/** Tested topics of the overview, one verdict (or all), loaded page by page. */
export function useTrendsOverviewPages(params: TrendsOverviewParams, options?: { enabled?: boolean }) {
  return useInfiniteQuery({
    queryKey: ["trendsOverviewPages", params],
    queryFn: ({ pageParam }) => trendsApi.overview({ ...params, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: nextTopicOffset,
    enabled: options?.enabled ?? true,
    placeholderData: keepPreviousData,
  });
}

/** Same as useTrendsOverviewPages for GET /trends/periods. */
export function useTrendPeriodsPages(params: TrendPeriodsParams, options?: { enabled?: boolean }) {
  return useInfiniteQuery({
    queryKey: ["trendPeriodsPages", params],
    queryFn: ({ pageParam }) => trendsApi.periods({ ...params, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: nextTopicOffset,
    enabled: options?.enabled ?? true,
    placeholderData: keepPreviousData,
  });
}

export function useTopicTrend(topic: string, params?: Parameters<typeof trendsApi.topic>[1]) {
  return useQuery({
    queryKey: ["topicTrend", topic, params],
    queryFn: () => trendsApi.topic(topic, params),
    enabled: !!topic,
  });
}

export function useTrendCompare(params: TrendCompareParams, enabled = true) {
  return useQuery({
    queryKey: ["trendCompare", params],
    queryFn: () => trendsApi.compare(params),
    enabled: enabled && params.topics.length >= 2,
    placeholderData: keepPreviousData,
  });
}

/** Emerging keyword signals; the first uncached call can take ~15 s, so fetch it only while its tab is open. */
export function useTrendEmerging(params: TrendEmergingParams, enabled = true) {
  return useQuery({
    queryKey: ["trendEmerging", params],
    queryFn: () => trendsApi.emerging(params),
    enabled,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}

/** Latest forecast run in the given language; null data means no run yet. */
export function useTrendForecast(lang: TrendForecastLanguage, scope: TrendListScope = "all", field = "") {
  return useQuery({
    queryKey: ["trendForecast", lang, scope, field],
    queryFn: () => trendsApi.getForecast({ lang, limit: 50, ...(scope === "mine" ? { scope, ...(field ? { field } : {}) } : {}) }),
    staleTime: 10 * 60 * 1000,
  });
}

/** Asks for the AI explanation of a forecast topic and puts it into every loaded forecast of that run. */
export function useExplainForecastTopic() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { runId: string; topicId: string; lang: TrendForecastLanguage }) => trendsApi.explainForecast(input),
    onSuccess: (explanation, { runId, topicId, lang }) => {
      const fill = (topic: TrendForecastTopic) => (topic.topicId === topicId ? { ...topic, explanation } : topic);
      queryClient.setQueriesData<TrendForecastResponse | null>({ queryKey: ["trendForecast", lang] }, (data) =>
        data?.runId === runId ? { ...data, topics: data.topics.map(fill), ...(data.highlights ? { highlights: data.highlights.map((item) => ({ ...item, topics: item.topics.map(fill) })) } : {}) } : data,
      );
    },
  });
}

/** Admin: queue a forecast run. The new result shows up only after the worker finishes, so nothing is invalidated here. */
export function useRefreshTrendForecast() {
  return useMutation({ mutationFn: () => trendsApi.refreshForecast() });
}

export function useTrendTopicCandidates(params: TrendTopicCandidatesParams, enabled = true) {
  return useQuery({
    queryKey: ["trendTopicCandidates", params],
    queryFn: () => trendsApi.topicCandidates(params),
    enabled: enabled && params.q.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useTrendRelationships(params: TrendRelationshipParams, enabled = true) {
  return useQuery({
    queryKey: ["trendRelationships", params],
    queryFn: () => trendsApi.relationships(params),
    enabled: enabled && params.topic.trim().length > 0,
  });
}

export function useExplainTrend() {
  return useMutation({
    mutationFn: (input: TrendExplainInput) => trendsApi.explain(input),
  });
}

export function useTrendExplainHistory(params?: TrendExplainHistoryParams, enabled = true) {
  return useQuery({
    queryKey: ["trendExplainHistory", params],
    queryFn: () => trendsApi.explainHistory(params),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useTrendFollows(enabled = true) {
  return useQuery({ queryKey: ["trendFollows"], queryFn: () => trendsApi.follows(), enabled });
}

export function useTrendFollowStatus(topic: string, enabled = true) {
  return useQuery({ queryKey: ["trendFollowStatus", topic.trim().toLowerCase()], queryFn: () => trendsApi.followStatus(topic), enabled: enabled && topic.trim().length > 0 });
}

/** Follow or unfollow a topic; refreshes the follow list and the status of that topic. */
export function useToggleTrendFollow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { topic: string; openalexTopicId?: string; followId?: string }) => {
      if (input.followId) await trendsApi.unfollow(input.followId);
      else await trendsApi.follow({ topic: input.topic, openalexTopicId: input.openalexTopicId });
    },
    onSuccess: (_data, input) => {
      void queryClient.invalidateQueries({ queryKey: ["trendFollows"] });
      void queryClient.invalidateQueries({ queryKey: ["trendFollowStatus", input.topic.trim().toLowerCase()] });
    },
  });
}

export function useProjectTrendSnapshots(projectId: string | undefined) {
  return useQuery({ queryKey: ["projectTrendSnapshots", projectId], queryFn: () => trendsApi.projectSnapshots(projectId!), enabled: Boolean(projectId) });
}

export function useAddProjectTrendSnapshot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, input }: { projectId: string; input: ProjectTrendSnapshotInput }) => trendsApi.addProjectSnapshot(projectId, input),
    onSuccess: (_data, { projectId }) => void queryClient.invalidateQueries({ queryKey: ["projectTrendSnapshots", projectId] }),
  });
}

export function useRemoveProjectTrendSnapshot(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (snapshotId: string) => trendsApi.removeProjectSnapshot(projectId, snapshotId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["projectTrendSnapshots", projectId] }),
  });
}
