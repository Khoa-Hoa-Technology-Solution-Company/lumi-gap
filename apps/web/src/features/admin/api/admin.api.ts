import type {
  AdminAiOperationsQuery,
  AdminAiOperationsResponse,
  AdminApiProviderSettingItem,
  AdminAuditLogsQuery,
  AdminAuditLogsResponse,
  AdminInstitutionSettingItem,
  AdminOpsAlerts,
  AdminPlatformSettings,
  AdminStats,
  AdminWorkersFleetResponse,
  CorpusValidationRun,
  CorpusValidationRunState,
  SyncOptions,
  UpdateAdminApiProviderRequest,
  UpdateAdminInstitutionRequest,
} from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";

export interface TriggerSyncInput {
  searchText: string;
  yearFrom?: number;
  maxPages?: number;
}

export interface ApiSyncRun {
  _id: string;
  runStatus: "running" | "succeeded" | "failed" | "cancelled";
  searchText?: string;
  startedAt: string;
  finishedAt?: string;
  totalFetched: number;
  totalInserted: number;
  totalUpdated: number;
  totalDuplicates: number;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export type OpenAlexCampaignState =
  | "draft"
  | "preflight"
  | "planned"
  | "running"
  | "paused"
  | "completed"
  | "completed_with_shortfall"
  | "failed"
  | "cancelling"
  | "cancelled";

export interface OpenAlexCampaignProgress {
  plannedPartitions: number;
  completedPartitions: number;
  committedPages: number;
  acceptedWorks: number;
  uniqueWorks: number;
  rejectedWorks: number;
  conflictWorks: number;
}

export interface OpenAlexIngestCampaign {
  _id: string;
  campaignKey: string;
  campaignKind: "backfill" | "refresh" | "repair";
  state: OpenAlexCampaignState;
  targetUniqueWorks: number;
  progress: OpenAlexCampaignProgress;
  startedAt?: string;
  completedAt?: string;
  failureReason?: string;
  completionNote?: string;
  /** Planning snapshot; `tag` is set on campaigns planned from a catalogue tag. */
  manifest?: { tag?: { id?: string; name?: string } } | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpenAlexCampaignDetail {
  campaign: OpenAlexIngestCampaign;
  partitions: Array<{
    state: string;
    count: number;
    targetCount: number;
    acceptedCount: number;
  }>;
  attempts: Array<{ state: string; count: number }>;
}

export interface OpenAlexIngestPreflight {
  provider: "openalex";
  planningAsOf: string;
  eligibilityFilter: string;
  providerContract: {
    perPage: number;
    hasApiKey: boolean;
    hasMailto: boolean;
  };
  population: {
    total: number;
    domains: Array<{ openAlexId: string; name: string; count: number }>;
  };
  snapshotFingerprint: string;
}

export const adminApi = {
  async triggerSync(input: TriggerSyncInput) {
    const res = await api.post(API_ROUTES.admin.sync, input);
    return res.data.data as { jobId: string; status: string };
  },
  async getSyncOptions() {
    const res = await api.get(API_ROUTES.admin.syncOptions);
    return res.data.data as SyncOptions;
  },
  async listRuns() {
    const res = await api.get(API_ROUTES.admin.syncRuns);
    return res.data.data as ApiSyncRun[];
  },
  async getEmbedStatus() {
    const res = await api.get(API_ROUTES.admin.embedStatus);
    return res.data.data as {
      totalPapers: number;
      embeddedPapers: number;
      pendingPapers: number;
      /** A paper embedding run is going now. */
      isEmbeddingActive?: boolean;
      /** When the next waiting run (a retry or continuation) is due; "Run now" starts it at once. */
      nextRunAt?: string | null;
    };
  },
  async triggerEmbedding() {
    const res = await api.post(API_ROUTES.admin.triggerEmbed);
    return res.data.data as BacklogTriggerResult;
  },
  async listOpenAlexCampaigns() {
    const res = await api.get(API_ROUTES.admin.openAlexIngestCampaigns);
    return res.data.data as OpenAlexIngestCampaign[];
  },
  async getOpenAlexCampaign(id: string) {
    const res = await api.get(API_ROUTES.admin.openAlexIngestCampaign(id));
    return res.data.data as OpenAlexCampaignDetail;
  },
  async preflightOpenAlexIngest() {
    const res = await api.post(API_ROUTES.admin.openAlexIngestPreflight);
    return res.data.data as OpenAlexIngestPreflight;
  },
  async startOpenAlexCampaign(id: string) {
    const res = await api.post(API_ROUTES.admin.startOpenAlexIngestCampaign(id));
    return res.data.data as { campaignId: string; state: OpenAlexCampaignState; jobId: string; status: string };
  },
  async pauseOpenAlexCampaign(id: string) {
    const res = await api.post(API_ROUTES.admin.pauseOpenAlexIngestCampaign(id));
    return res.data.data as { campaignId: string; state: OpenAlexCampaignState };
  },
  async cancelOpenAlexCampaign(id: string) {
    const res = await api.post(API_ROUTES.admin.cancelOpenAlexIngestCampaign(id));
    return res.data.data as { campaignId: string; state: OpenAlexCampaignState };
  },
  async triggerCorpusValidation(campaignId: string, force?: boolean) {
    const res = await api.post(API_ROUTES.admin.triggerCorpusValidation(campaignId), { force: Boolean(force) });
    return res.data.data as {
      validationRunId: string;
      state: CorpusValidationRunState;
      reused: boolean;
      validatorVersion: string;
    };
  },
  async getLatestCorpusValidation(campaignId: string) {
    const res = await api.get(API_ROUTES.admin.latestCorpusValidation(campaignId));
    return (res.data.data ?? null) as CorpusValidationRun | null;
  },
  async getCorpusValidation(validationRunId: string) {
    const res = await api.get(API_ROUTES.admin.corpusValidationRun(validationRunId));
    return res.data.data as CorpusValidationRun;
  },
  async getStats(): Promise<AdminStats> {
    const res = await api.get(API_ROUTES.admin.stats);
    return res.data.data as AdminStats;
  },
  async getOpsAlerts(lang: "en" | "vi", refresh = false): Promise<AdminOpsAlerts> {
    const res = await api.get(API_ROUTES.admin.opsAlerts, { params: { lang, ...(refresh ? { refresh: "true" } : {}) } });
    return res.data.data as AdminOpsAlerts;
  },
  async getAuditLogs(params?: AdminAuditLogsQuery): Promise<AdminAuditLogsResponse> {
    const res = await api.get(API_ROUTES.admin.auditLogs, { params });
    return { data: res.data.data, meta: res.data.meta };
  },
  async getWorkers(): Promise<AdminWorkersFleetResponse> {
    const res = await api.get(API_ROUTES.admin.workers);
    return res.data.data as AdminWorkersFleetResponse;
  },
  async getAiOperations(params?: AdminAiOperationsQuery): Promise<AdminAiOperationsResponse> {
    const res = await api.get(API_ROUTES.admin.aiOperations, { params });
    return res.data.data as AdminAiOperationsResponse;
  },
  async getSettings(): Promise<AdminPlatformSettings> {
    const res = await api.get(API_ROUTES.admin.settings);
    return res.data.data as AdminPlatformSettings;
  },
  async updateInstitution(id: string, input: UpdateAdminInstitutionRequest): Promise<AdminInstitutionSettingItem> {
    const res = await api.patch(API_ROUTES.admin.settingInstitution(id), input);
    return res.data.data as AdminInstitutionSettingItem;
  },
  async updateApiProvider(id: string, input: UpdateAdminApiProviderRequest): Promise<AdminApiProviderSettingItem> {
    const res = await api.patch(API_ROUTES.admin.settingApiProvider(id), input);
    return res.data.data as AdminApiProviderSettingItem;
  },
};

/** What "run now" did: queued a new run, started one waiting for its delay, or found one already running. */
export interface BacklogTriggerResult {
  jobId: string;
  status: "queued" | "started" | "running";
}

/** Toast text for a "run now" result. */
export function backlogTriggerMessage(result: BacklogTriggerResult, what: { vi: string; en: string }, isVi: boolean): string {
  if (result.status === "running") return isVi ? `${what.vi} đang chạy (Job #${result.jobId}); không cần bấm lại.` : `${what.en} is already running (Job #${result.jobId}).`;
  if (result.status === "started") return isVi ? `Đã cho ${what.vi.toLowerCase()} đang chờ chạy ngay (Job #${result.jobId}).` : `Started the waiting ${what.en.toLowerCase()} now (Job #${result.jobId}).`;
  return isVi ? `Đã đưa ${what.vi.toLowerCase()} vào hàng đợi (Job #${result.jobId}).` : `${what.en} queued (Job #${result.jobId}).`;
}
