import type { PlatformApiKey, PlatformApiKeyBulkDeleteResult, PlatformApiKeyImportResult, PlatformApiKeyProvider, PlatformApiKeyPurpose, PlatformApiKeyRefreshResult, PlatformApiKeySettings, PlatformApiKeyTestResult } from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants/api";

export interface ApiKeyDraft {
  provider: PlatformApiKeyProvider;
  label: string;
  apiKey: string;
  priority: number;
  purpose?: PlatformApiKeyPurpose;
  /** OPENAI_COMPATIBLE only. */
  baseUrl?: string;
  model?: string;
}

export interface ApiKeyChanges {
  label?: string;
  priority?: number;
  isEnabled?: boolean;
  purpose?: PlatformApiKeyPurpose;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

/** Admin management of the platform Gemini and OpenAlex key pool. */
export const apiKeysApi = {
  async list(): Promise<PlatformApiKeySettings> {
    return (await api.get(API_ROUTES.admin.apiKeys.root)).data.data;
  },
  async create(draft: ApiKeyDraft): Promise<PlatformApiKeyTestResult> {
    return (await api.post(API_ROUTES.admin.apiKeys.root, draft)).data.data;
  },
  async update(id: string, changes: ApiKeyChanges): Promise<PlatformApiKey> {
    return (await api.patch(API_ROUTES.admin.apiKeys.key(id), changes)).data.data;
  },
  async test(id: string): Promise<PlatformApiKeyTestResult> {
    return (await api.post(API_ROUTES.admin.apiKeys.test(id))).data.data;
  },
  /** Re-tests every enabled key of the provider (or all providers) and returns the updated pool. */
  async refresh(provider?: PlatformApiKeyProvider): Promise<PlatformApiKeyRefreshResult> {
    return (await api.post(API_ROUTES.admin.apiKeys.refresh, provider ? { provider } : {})).data.data;
  },
  /** Adds many keys at once (from a JSON file); they are not tested until "Refresh status". */
  async importMany(input: { provider: PlatformApiKeyProvider; purpose?: PlatformApiKeyPurpose; priority: number; keys: Array<{ label: string; apiKey: string }> }): Promise<PlatformApiKeyImportResult> {
    return (await api.post(API_ROUTES.admin.apiKeys.import, input)).data.data;
  },
  /** Deletes the selected keys at once. */
  async removeMany(ids: string[]): Promise<PlatformApiKeyBulkDeleteResult> {
    return (await api.post(API_ROUTES.admin.apiKeys.bulkDelete, { ids })).data.data;
  },
  async remove(id: string): Promise<void> {
    await api.delete(API_ROUTES.admin.apiKeys.key(id));
  },
};
