import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CommunityPostRun, CommunityPostSchedule, CommunityPostScheduleInput, CommunityPostTargets } from "@trend/shared-types";
import { API_ROUTES } from "@/constants";
import { api, API_BASE_URL } from "@/services/api-client";

export const communityPostsApi = {
  async targets(): Promise<CommunityPostTargets> { return (await api.get(API_ROUTES.admin.communityPosts.targets)).data.data; },
  async list(): Promise<CommunityPostSchedule[]> { return (await api.get(API_ROUTES.admin.communityPosts.root)).data.data; },
  async create(input: CommunityPostScheduleInput): Promise<CommunityPostSchedule> { return (await api.post(API_ROUTES.admin.communityPosts.root, input)).data.data; },
  async update(id: string, input: CommunityPostScheduleInput): Promise<CommunityPostSchedule> { return (await api.put(API_ROUTES.admin.communityPosts.schedule(id), input)).data.data; },
  async remove(id: string): Promise<void> { await api.delete(API_ROUTES.admin.communityPosts.schedule(id)); },
  async runs(id: string): Promise<CommunityPostRun[]> { return (await api.get(API_ROUTES.admin.communityPosts.runs(id))).data.data; },
  async runNow(id: string): Promise<CommunityPostRun> { return (await api.post(API_ROUTES.admin.communityPosts.run(id))).data.data; },
};

/** Image paths from the API are relative to the API origin; resolve them for <img>. */
export function communityPostImageSrc(path: string): string {
  if (/^https:\/\//.test(path)) return path;
  try {
    return new URL(path, new URL(API_BASE_URL, window.location.origin)).toString();
  } catch {
    return path;
  }
}

const keys = {
  all: ["admin", "community-posts"] as const,
  targets: ["admin", "community-posts", "targets"] as const,
  runs: (id: string) => ["admin", "community-posts", "runs", id] as const,
};

/** Schedules refresh every 15 s while a run is queued or being written, otherwise every minute. */
export function useCommunityPostSchedules() {
  return useQuery({
    queryKey: keys.all,
    queryFn: communityPostsApi.list,
    refetchInterval: (query) => (query.state.data?.some((item) => item.lastRun && ["QUEUED", "RUNNING"].includes(item.lastRun.status)) ? 15_000 : 60_000),
  });
}

export function useCommunityPostTargets(enabled = true) {
  return useQuery({ queryKey: keys.targets, queryFn: communityPostsApi.targets, enabled, staleTime: 5 * 60_000 });
}

export function useCommunityPostRuns(id: string | null) {
  return useQuery({
    queryKey: keys.runs(id ?? ""),
    queryFn: () => communityPostsApi.runs(id!),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data?.some((run) => ["QUEUED", "RUNNING"].includes(run.status)) ? 10_000 : false),
  });
}

export function useCommunityPostMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.all });
  return {
    save: useMutation({
      mutationFn: ({ id, input }: { id?: string; input: CommunityPostScheduleInput }) => (id ? communityPostsApi.update(id, input) : communityPostsApi.create(input)),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: communityPostsApi.remove, onSuccess: refresh }),
    toggle: useMutation({
      mutationFn: ({ schedule, enabled }: { schedule: CommunityPostSchedule; enabled: boolean }) => communityPostsApi.update(schedule.id, { ...scheduleToInput(schedule), enabled }),
      onSuccess: refresh,
    }),
    runNow: useMutation({ mutationFn: communityPostsApi.runNow, onSuccess: refresh }),
  };
}

export function scheduleToInput(schedule: CommunityPostSchedule): CommunityPostScheduleInput {
  return {
    name: schedule.name, categoryId: schedule.categoryId, researchCommunityId: schedule.researchCommunityId, times: schedule.times,
    daysOfWeek: schedule.daysOfWeek, timezone: schedule.timezone, topics: schedule.topics, useLumigap: schedule.useLumigap,
    rssFeeds: schedule.rssFeeds, generateImage: schedule.generateImage, imageModel: schedule.imageModel, language: schedule.language, instructions: schedule.instructions, enabled: schedule.enabled,
  };
}
