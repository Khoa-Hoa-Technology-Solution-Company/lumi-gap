import type {
  AgentPersona,
  AgentActionResolution, AgentConversation, AgentConversationDetail, AgentMemory, AgentMemoryKind, AgentRule,
  AgentSendMessageRequest, AgentSendMessageResponse, AgentSettings,
} from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants/api";

const routes = API_ROUTES.agent;

/** The signed-in user's LumiGap Agent: conversations, confirmed actions, rules and memory. */
export const agentApi = {
  async conversations(): Promise<AgentConversation[]> {
    return (await api.get(routes.conversations, { params: { limit: 50 } })).data.data;
  },
  async conversation(id: string): Promise<AgentConversationDetail> {
    return (await api.get(routes.conversation(id))).data.data;
  },
  async deleteConversation(id: string): Promise<void> {
    await api.delete(routes.conversation(id));
  },
  async clearConversations(): Promise<void> {
    await api.delete(routes.conversations);
  },
  async send(body: AgentSendMessageRequest): Promise<AgentSendMessageResponse> {
    // Several model and tool calls can run for one message.
    return (await api.post(routes.messages, body, { timeout: 180_000 })).data.data;
  },
  async confirm(actionId: string): Promise<AgentActionResolution> {
    return (await api.post(routes.confirmAction(actionId))).data.data;
  },
  async reject(actionId: string): Promise<AgentActionResolution> {
    return (await api.post(routes.rejectAction(actionId))).data.data;
  },
  async settings(): Promise<AgentSettings> {
    return (await api.get(routes.settings)).data.data;
  },
  async updateSettings(body: { memoryEnabled?: boolean; persona?: AgentPersona; customInstructions?: string | null }): Promise<AgentSettings> {
    return (await api.patch(routes.settings, body)).data.data;
  },
  async resetHabits(): Promise<void> {
    await api.delete(routes.habits);
  },
  async createRule(content: string): Promise<AgentRule> {
    return (await api.post(routes.rules, { content })).data.data;
  },
  async updateRule(id: string, body: { content?: string; isEnabled?: boolean }): Promise<AgentRule> {
    return (await api.patch(routes.rule(id), body)).data.data;
  },
  async deleteRule(id: string): Promise<void> {
    await api.delete(routes.rule(id));
  },
  async memories(): Promise<AgentMemory[]> {
    return (await api.get(routes.memories)).data.data;
  },
  async createMemory(body: { kind: AgentMemoryKind; content: string }): Promise<AgentMemory> {
    return (await api.post(routes.memories, body)).data.data;
  },
  async deleteMemory(id: string): Promise<void> {
    await api.delete(routes.memory(id));
  },
  async clearMemories(): Promise<void> {
    await api.delete(routes.memories);
  },
};

export const agentKeys = {
  conversations: ["agent", "conversations"] as const,
  conversation: (id: string) => ["agent", "conversation", id] as const,
  settings: ["agent", "settings"] as const,
  memories: ["agent", "memories"] as const,
};

export function agentErrorMessage(error: unknown): string {
  return (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? "Could not complete this request. Please try again.";
}
