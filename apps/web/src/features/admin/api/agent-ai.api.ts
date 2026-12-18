import type { AgentAiConnection, AgentAiSettings, AiConnectionProvider } from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants/api";

export interface AgentAiDraft {
  connectionId?: string;
  name: string;
  provider: AiConnectionProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
}

const routes = API_ROUTES.admin.agentConnections;

/** Admin management of the AI connection used only by LumiGap Agent. */
export const agentAiApi = {
  async get(): Promise<AgentAiSettings> {
    return (await api.get(routes.root)).data.data;
  },
  async models(draft: AgentAiDraft): Promise<Array<{ id: string; name: string }>> {
    return (await api.post(routes.models, { connectionId: draft.connectionId, provider: draft.provider, baseUrl: draft.baseUrl, apiKey: draft.apiKey || undefined })).data.data;
  },
  async save(draft: AgentAiDraft): Promise<AgentAiConnection> {
    return (await api.post(routes.connections, { ...draft, apiKey: draft.apiKey || undefined })).data.data;
  },
  async activate(connectionId: string | null): Promise<void> {
    await api.put(routes.active, { connectionId });
  },
  async remove(id: string): Promise<void> {
    await api.delete(routes.connection(id));
  },
};
