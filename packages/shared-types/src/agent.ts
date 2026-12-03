// LumiGap Agent: the in-app AI assistant (conversations, memory, rules, confirmed actions).
import type { AiConnectionProvider } from "./admin.js";

export type AgentMessageRole = "user" | "assistant";
export type AgentMemoryKind = "fact" | "preference" | "habit" | "goal";
export type AgentMemorySource = "auto" | "explicit";
export type AgentActionStatus = "PENDING" | "CONFIRMED" | "REJECTED" | "FAILED" | "EXPIRED";

/** A change the agent proposed; it runs only after the user confirms it. */
export interface AgentAction {
  id: string;
  toolName: string;
  summary: string;
  status: AgentActionStatus;
  expiresAt: string;
  /** Short, displayable outcome once resolved (never raw internal data). */
  resultMessage?: string | null;
  /** In-app path to open the created or changed item, when there is one. */
  resultPath?: string | null;
}

export interface AgentNavigationLink {
  path: string;
  label: string;
}

export interface AgentPaperRef {
  id: string;
  title: string;
  year?: number | null;
}

export interface AgentMessageMetadata {
  toolsUsed?: string[];
  actionIds?: string[];
  navigation?: AgentNavigationLink[];
  papers?: AgentPaperRef[];
  memoriesUsed?: number;
  error?: boolean;
}

export interface AgentMessage {
  id: string;
  conversationId: string;
  role: AgentMessageRole;
  content: string;
  metadata: AgentMessageMetadata | null;
  /** Actions proposed in this message, with their current status. */
  actions: AgentAction[];
  createdAt: string;
}

export interface AgentConversation {
  id: string;
  title: string;
  lastMessageAt: string;
  createdAt: string;
}

export interface AgentConversationDetail extends AgentConversation {
  messages: AgentMessage[];
}

export interface AgentSendMessageRequest {
  conversationId?: string;
  message: string;
  clientKey: string;
  /** The page the user is on, so the agent can help with it. */
  currentPath?: string;
}

export interface AgentSendMessageResponse {
  conversation: AgentConversation;
  userMessage: AgentMessage;
  assistantMessage: AgentMessage;
}

export interface AgentMemory {
  id: string;
  kind: AgentMemoryKind;
  content: string;
  source: AgentMemorySource;
  importance: number;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface AgentRule {
  id: string;
  content: string;
  isEnabled: boolean;
  createdAt: string;
}

/** How the agent talks: balanced assistant, a fellow researcher, or a senior expert with a broader view. */
export type AgentPersona = "assistant" | "peer" | "expert";
export const AGENT_PERSONAS: readonly AgentPersona[] = ["assistant", "peer", "expert"];

export interface AgentSettings {
  memoryEnabled: boolean;
  persona: AgentPersona;
  customInstructions: string | null;
  /** Most used agent tools and topics, learned from conversations. */
  habits: { tools: Record<string, number>; topics: Record<string, number> };
  rules: AgentRule[];
  memoryCount: number;
}

export interface AgentActionResolution {
  action: AgentAction;
  message: AgentMessage | null;
}

/** Admin view of an agent AI connection. The key is never returned. */
export interface AgentAiConnection {
  id: string;
  name: string;
  provider: AiConnectionProvider;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  isActive: boolean;
  updatedAt: string;
}

export interface AgentAiSettings {
  connections: AgentAiConnection[];
  activeConnectionId: string | null;
}
