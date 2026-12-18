import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import type { ConferenceListQuery, ConferenceRecommendationRequest } from "@trend/shared-types";
import { conferencesApi, type ConferenceFilterQuery } from "../api/conferences.api";

export function useConferences(query: ConferenceListQuery) {
  return useQuery({
    queryKey: ["conferences", "list", query],
    queryFn: () => conferencesApi.list(query),
    placeholderData: keepPreviousData,
  });
}

export function useConferenceStats(query: ConferenceFilterQuery) {
  return useQuery({
    queryKey: ["conferences", "stats", query],
    queryFn: () => conferencesApi.stats(query),
    placeholderData: keepPreviousData,
  });
}

/** On demand only: AI advice is never requested while browsing. */
export function useConferenceRecommendations() {
  return useMutation({
    mutationFn: (body: ConferenceRecommendationRequest) => conferencesApi.recommend(body),
  });
}
