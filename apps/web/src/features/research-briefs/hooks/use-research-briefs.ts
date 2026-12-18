import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateProjectFromBriefRequest, CreateResearchBriefRequest, UpdateResearchBriefRequest } from "@trend/shared-types";
import { researchBriefsApi, type ResearchBriefListParams } from "../api/research-briefs.api";

export const researchBriefKeys = {
  all: ["researchBriefs"] as const,
  list: (params: ResearchBriefListParams) => ["researchBriefs", "list", params] as const,
  detail: (id: string) => ["researchBriefs", "detail", id] as const,
};

export function useResearchBriefs(params: ResearchBriefListParams) {
  return useQuery({
    queryKey: researchBriefKeys.list(params),
    queryFn: () => researchBriefsApi.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useResearchBrief(id: string | undefined) {
  return useQuery({
    queryKey: researchBriefKeys.detail(id ?? ""),
    queryFn: () => researchBriefsApi.get(id!),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.questionsStatus;
      return status === "queued" || status === "running" ? 3000 : false;
    },
    // Question generation takes a few seconds; keep polling when the user switches tabs so the result is there on return.
    refetchIntervalInBackground: true,
  });
}

export function useGenerateBriefQuestions(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => researchBriefsApi.generateQuestions(id),
    onSuccess: (data) => {
      queryClient.setQueryData(researchBriefKeys.detail(id), data.brief);
    },
  });
}

export function useCreateResearchBrief() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateResearchBriefRequest) => researchBriefsApi.create(body),
    onSuccess: (brief) => {
      queryClient.setQueryData(researchBriefKeys.detail(brief.id), brief);
      void queryClient.invalidateQueries({ queryKey: [...researchBriefKeys.all, "list"] });
    },
  });
}

export function useUpdateResearchBrief(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateResearchBriefRequest) => researchBriefsApi.update(id, body),
    onSuccess: (brief) => {
      queryClient.setQueryData(researchBriefKeys.detail(id), brief);
      void queryClient.invalidateQueries({ queryKey: [...researchBriefKeys.all, "list"] });
    },
  });
}

export function useComputeBriefCoverage(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => researchBriefsApi.computeCoverage(id),
    onSuccess: (data) => {
      queryClient.setQueryData(researchBriefKeys.detail(id), data.brief);
    },
  });
}

export function useCreateProjectFromBrief(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProjectFromBriefRequest) => researchBriefsApi.createProject(id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: researchBriefKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}
