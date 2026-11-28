import type { Conference, ConferenceDiscoveryStatus, ConferenceSource, ConferenceStatus, ConferenceUpsertRequest, ResponseMeta } from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";

export interface AdminConferenceQuery {
  q?: string;
  status?: ConferenceStatus;
  source?: ConferenceSource;
  unverifiedOnly?: boolean;
  page: number;
  pageSize: number;
}

export type ConferenceUpdateRequest = Partial<ConferenceUpsertRequest> & { markVerified?: boolean };

export const conferencesAdminApi = {
  async list(query: AdminConferenceQuery): Promise<{ items: Conference[]; meta: ResponseMeta }> {
    const params: Record<string, string | number | boolean> = { page: query.page, pageSize: query.pageSize };
    if (query.q) params.q = query.q;
    if (query.status) params.status = query.status;
    if (query.source) params.source = query.source;
    if (query.unverifiedOnly) params.unverifiedOnly = true;
    const res = await api.get(API_ROUTES.conferences.adminList, { params });
    return { items: res.data.data, meta: res.data.meta };
  },

  async create(body: ConferenceUpsertRequest): Promise<Conference> {
    return (await api.post(API_ROUTES.conferences.list, body)).data.data;
  },

  async update(id: string, body: ConferenceUpdateRequest): Promise<Conference> {
    return (await api.patch(API_ROUTES.conferences.detail(id), body)).data.data;
  },

  async archive(id: string): Promise<void> {
    await api.delete(API_ROUTES.conferences.detail(id));
  },

  async discoveryStatus(): Promise<ConferenceDiscoveryStatus> {
    return (await api.get(API_ROUTES.conferences.discovery)).data.data;
  },

  async runDiscovery(): Promise<{ queued: boolean }> {
    return (await api.post(API_ROUTES.conferences.runDiscovery)).data.data;
  },

  async importStarter(): Promise<{ created: number; skipped: number }> {
    return (await api.post(API_ROUTES.conferences.importStarter)).data.data;
  },
};
