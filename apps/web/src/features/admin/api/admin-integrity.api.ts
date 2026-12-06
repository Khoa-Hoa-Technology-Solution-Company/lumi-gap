import type {
  AdminIntegrityCaseDossier,
  IntegrityConclusionType,
  ResearchIntegrityCaseView,
} from "@trend/shared-types";
import { api } from "@/services/api-client";

export interface AdminIntegrityCaseListResponse {
  items: ResearchIntegrityCaseView[];
  total: number;
  page: number;
  pageSize: number;
}

export const adminIntegrityApi = {
  async listCases(params?: {
    status?: string;
    kind?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<AdminIntegrityCaseListResponse> {
    const { data } = await api.get<{ data: AdminIntegrityCaseListResponse }>("/admin/integrity-cases", {
      params,
    });
    return data.data;
  },

  async getDossier(caseId: string): Promise<AdminIntegrityCaseDossier> {
    const { data } = await api.get<{ data: AdminIntegrityCaseDossier }>(
      `/admin/integrity-cases/${encodeURIComponent(caseId)}`,
    );
    return data.data;
  },

  async setHold(caseId: string, payload: { active: boolean; reason: string }): Promise<ResearchIntegrityCaseView> {
    const { data } = await api.post<{ data: ResearchIntegrityCaseView }>(
      `/admin/integrity-cases/${encodeURIComponent(caseId)}/hold`,
      payload,
    );
    return data.data;
  },

  async requestResponse(
    caseId: string,
    payload: { targetUserIds: string[]; note: string; deadlineAt?: string | null },
  ): Promise<ResearchIntegrityCaseView> {
    const { data } = await api.post<{ data: ResearchIntegrityCaseView }>(
      `/admin/integrity-cases/${encodeURIComponent(caseId)}/request-response`,
      payload,
    );
    return data.data;
  },

  async resolveWithSanctions(
    caseId: string,
    payload: {
      conclusion: IntegrityConclusionType;
      resolutionSummary: string;
      resultingStatus?: "RESOLVED" | "CLOSED";
      releaseHold?: boolean;
      sanctions?: Array<{
        userId: string;
        decisionType: IntegrityConclusionType;
        reason: string;
        expiresAt?: string | null;
      }>;
    },
  ): Promise<ResearchIntegrityCaseView> {
    const { data } = await api.post<{ data: ResearchIntegrityCaseView }>(
      `/admin/integrity-cases/${encodeURIComponent(caseId)}/resolve`,
      payload,
    );
    return data.data;
  },

  async decideAppeal(
    caseId: string,
    appealId: string,
    payload: { decision: "UPHELD" | "OVERTURNED" | "MODIFIED"; decisionNote: string; restoreAccount?: boolean },
  ): Promise<ResearchIntegrityCaseView> {
    const { data } = await api.post<{ data: ResearchIntegrityCaseView }>(
      `/admin/integrity-cases/${encodeURIComponent(caseId)}/appeals/${encodeURIComponent(appealId)}/decide`,
      payload,
    );
    return data.data;
  },
};
