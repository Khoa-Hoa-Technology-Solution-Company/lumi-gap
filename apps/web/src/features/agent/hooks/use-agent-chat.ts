import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentConversationDetail } from "@trend/shared-types";
import { agentApi, agentErrorMessage, agentKeys } from "../api/agent.api";

export function readAgentStorage(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
export function writeAgentStorage(key: string, value: string | null) {
  try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch { /* storage disabled */ }
}

/** Event that opens the floating agent panel on a conversation (the home chat box hands off with it). */
export const AGENT_OPEN_EVENT = "lumigap:agent-open";
export function openAgentPanel(conversationId: string | null) {
  window.dispatchEvent(new CustomEvent<{ conversationId: string | null }>(AGENT_OPEN_EVENT, { detail: { conversationId } }));
}

/**
 * One agent conversation: loads it, sends messages (idempotent retry with the same clientKey) and remembers the
 * current conversation under `storageKey`, so the floating panel and the home box each keep their own thread.
 */
export function useAgentChat(storageKey: string, enabled = true) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const [conversationId, setConversationId] = useState<string | null>(() => readAgentStorage(storageKey));
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const lastRequest = useRef<{ message: string; clientKey: string; conversationId?: string } | null>(null);

  useEffect(() => writeAgentStorage(storageKey, conversationId), [storageKey, conversationId]);

  const conversation = useQuery({
    queryKey: agentKeys.conversation(conversationId ?? "none"),
    queryFn: () => agentApi.conversation(conversationId!),
    enabled: enabled && !!conversationId,
    retry: false,
  });
  // A conversation deleted elsewhere starts fresh instead of showing an error.
  useEffect(() => { if (conversation.isError) setConversationId(null); }, [conversation.isError]);

  const send = useMutation({
    mutationFn: agentApi.send,
    onSuccess: (result) => {
      lastRequest.current = null;
      setPendingText(null);
      queryClient.setQueryData<AgentConversationDetail>(agentKeys.conversation(result.conversation.id), (old) => ({
        ...result.conversation,
        messages: [...(old?.messages ?? []).filter((message) => message.id !== result.userMessage.id && message.id !== result.assistantMessage.id), result.userMessage, result.assistantMessage],
      }));
      setConversationId(result.conversation.id);
      void queryClient.invalidateQueries({ queryKey: agentKeys.conversations });
    },
    onError: (err) => setError(agentErrorMessage(err)),
  });

  const submit = useCallback((text: string, retry = false) => {
    const message = text.trim();
    if (!message || send.isPending) return false;
    setError("");
    const request = retry && lastRequest.current ? lastRequest.current : { message, clientKey: crypto.randomUUID(), conversationId: conversationId ?? undefined };
    lastRequest.current = request;
    setPendingText(request.message);
    send.mutate({ ...request, currentPath: `${location.pathname}${location.search}`.slice(0, 300) });
    return true;
  }, [conversationId, location.pathname, location.search, send]);

  const retry = useCallback(() => { if (lastRequest.current) submit(lastRequest.current.message, true); }, [submit]);
  const reset = useCallback(() => { setConversationId(null); setError(""); setPendingText(null); lastRequest.current = null; }, []);

  return {
    conversationId, setConversationId, conversation, title: conversation.data?.title,
    messages: conversationId ? conversation.data?.messages ?? [] : [],
    loading: !!conversationId && conversation.isLoading,
    pendingText, error, canRetry: !!lastRequest.current, sending: send.isPending,
    submit, retry, reset,
  };
}
