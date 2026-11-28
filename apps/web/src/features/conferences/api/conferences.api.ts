import type {
  Conference,
  ConferenceListQuery,
  ConferenceRecommendationRequest,
  ConferenceRecommendationResponse,
  ConferenceStats,
  ResponseMeta,
} from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";

export type ConferenceFilterQuery = Omit<ConferenceListQuery, "sort" | "page" | "pageSize">;

/** Arrays go out as comma-separated values; empty values are dropped. */
function toParams(query: ConferenceListQuery | ConferenceFilterQuery): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    if (Array.isArray(value)) {
      if (value.length) params[key] = value.join(",");
    } else {
      params[key] = value as string | number | boolean;
    }
  }
  return params;
}

export const conferencesApi = {
  async list(query: ConferenceListQuery): Promise<{ items: Conference[]; meta: ResponseMeta }> {
    const res = await api.get(API_ROUTES.conferences.list, { params: toParams(query) });
    return { items: res.data.data, meta: res.data.meta };
  },

  async stats(query: ConferenceFilterQuery): Promise<ConferenceStats> {
    const res = await api.get(API_ROUTES.conferences.stats, { params: toParams(query) });
    return res.data.data;
  },

  async detail(id: string): Promise<Conference> {
    const res = await api.get(API_ROUTES.conferences.detail(id));
    return res.data.data;
  },

  async recommend(body: ConferenceRecommendationRequest): Promise<ConferenceRecommendationResponse> {
    const res = await api.post(API_ROUTES.conferences.recommendations, body);
    return res.data.data;
  },
};
