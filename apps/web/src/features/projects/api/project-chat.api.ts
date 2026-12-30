import type {
  ClearProjectPaperChatResponse,
  PinProjectChatMessageResponse,
  ProjectChatEvent,
  ProjectChatHistoryResponse,
  ProjectChatMessage,
  ProjectChatScope,
  ProjectChatSourcesOverview,
  SendProjectChatMessageResponse,
} from "@trend/shared-types";
import { API_ROUTES } from "@/constants";
import { api } from "@/services/api-client";
import { openAuthenticatedSseStream, resolveProjectApiUrl } from "../utils/sse-stream";

interface StreamProjectChatEventsOptions {
  signal: AbortSignal;
  scope?: ProjectChatScope;
  onEvent: (event: ProjectChatEvent) => void;
  onOpen?: () => void;
}

export const projectChatApi = {
  async listHistory(
    projectId: string,
    limit = 50,
    scope: ProjectChatScope = "private",
    beforeId?: string,
    paperId?: string,
  ): Promise<ProjectChatMessage[]> {
    const res = await api.get<{
      success: boolean;
      data: ProjectChatHistoryResponse;
      meta: { count: number };
    }>(API_ROUTES.projects.chat.history(projectId), {
      params: { limit, scope, beforeId, ...(paperId ? { paperId } : {}) },
    });
    const messages = res.data?.data?.messages;
    if (!Array.isArray(messages)) throw new Error("Invalid project chat history response");
    return messages;
  },

  async clearPaperHistory(projectId: string, paperId: string): Promise<ClearProjectPaperChatResponse> {
    const res = await api.delete<{
      success: boolean;
      data: ClearProjectPaperChatResponse;
      meta: null;
    }>(API_ROUTES.projects.chat.history(projectId), { params: { paperId } });
    return res.data.data;
  },

  async getSources(projectId: string): Promise<ProjectChatSourcesOverview> {
    const res = await api.get<{
      success: boolean;
      data: ProjectChatSourcesOverview;
      meta: null;
    }>(API_ROUTES.projects.chat.sources(projectId));
    const sources = res.data?.data;
    if (!sources?.coverage) throw new Error("Invalid project chat sources response");
    return sources;
  },

  async sendMessage(
    projectId: string,
    message: string,
    scope: ProjectChatScope = "private",
    clientKey?: string,
    focus?: {
      paperId?: string;
      selectedPassage?: { quote: string; locator?: string; sourceScope?: "ABSTRACT" | "FULL_TEXT" | "UNSPECIFIED" };
    },
  ): Promise<SendProjectChatMessageResponse> {
    const res = await api.post<{
      success: boolean;
      data: SendProjectChatMessageResponse;
      meta: null;
    }>(API_ROUTES.projects.chat.send(projectId), {
      message,
      scope,
      ...(clientKey ? { clientKey } : {}),
      ...(focus?.paperId ? { paperId: focus.paperId } : {}),
      ...(focus?.selectedPassage ? { selectedPassage: focus.selectedPassage } : {}),
    });
    return res.data.data;
  },

  async pinMessage(projectId: string, messageId: string, pinned: boolean): Promise<ProjectChatMessage> {
    const res = await api.patch<{
      success: boolean;
      data: PinProjectChatMessageResponse;
      meta: null;
    }>(API_ROUTES.projects.chat.pin(projectId, messageId), { pinned });
    return res.data.data.message;
  },

  async streamEvents(projectId: string, options: StreamProjectChatEventsOptions): Promise<void> {
    const params = new URLSearchParams({ scope: options.scope ?? "team" });
    const response = await openAuthenticatedSseStream(
      `${resolveProjectApiUrl(API_ROUTES.projects.chat.events(projectId))}?${params}`,
      { signal: options.signal, label: "Project AI chat event stream" },
    );

    options.onOpen?.();
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        throw new Error("Project AI chat event stream closed");
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let frameEnd = buffer.indexOf("\n\n");
      while (frameEnd >= 0) {
        const frame = buffer.slice(0, frameEnd);
        buffer = buffer.slice(frameEnd + 2);
        const event = parseSseFrame(frame);
        if (event) options.onEvent(event);
        frameEnd = buffer.indexOf("\n\n");
      }
    }
  },
};

function parseSseFrame(frame: string): ProjectChatEvent | null {
  const dataLine = frame
    .split("\n")
    .find((line) => line.startsWith("data:"));
  if (!dataLine) return null;
  try {
    return JSON.parse(dataLine.slice("data:".length).trim()) as ProjectChatEvent;
  } catch {
    return null;
  }
}
