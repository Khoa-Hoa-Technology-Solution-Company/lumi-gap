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
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const lastRequest = useRef<{ message: string; clientKey: string; conversationId?: string } | null>(null);
  const speakingTimerRef = useRef<number | null>(null);

  const clearSpeaking = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    setSpeakingMessageId(null);
  }, []);

  useEffect(() => clearSpeaking, [clearSpeaking]);
  useEffect(() => writeAgentStorage(storageKey, conversationId), [storageKey, conversationId]);

  const selectConversationId = useCallback((id: string | null) => {
    clearSpeaking();
    setConversationId(id);
  }, [clearSpeaking]);

  const conversation = useQuery({
    queryKey: agentKeys.conversation(conversationId ?? "none"),
    queryFn: () => agentApi.conversation(conversationId!),
    enabled: enabled && !!conversationId,
    staleTime: 5_000,
    retry: false,
  });
  // A conversation deleted elsewhere starts fresh instead of showing an error.
  useEffect(() => { if (conversation.isError) selectConversationId(null); }, [conversation.isError, selectConversationId]);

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
      clearSpeaking();
      const durationMs = Math.min(9000, Math.max(3600, result.assistantMessage.content.length * 24));
      setSpeakingMessageId(result.assistantMessage.id);
      speakingTimerRef.current = window.setTimeout(() => {
        speakingTimerRef.current = null;
        setSpeakingMessageId(null);
      }, durationMs);
      void queryClient.invalidateQueries({ queryKey: agentKeys.conversations });
    },
    onError: (err) => {
      clearSpeaking();
      setError(agentErrorMessage(err));
    },
  });

  const submit = useCallback((text: string, retry = false) => {
    const message = text.trim();
    if (!message || send.isPending) return false;
    clearSpeaking();
    setError("");
    const request = retry && lastRequest.current ? lastRequest.current : { message, clientKey: crypto.randomUUID(), conversationId: conversationId ?? undefined };
    lastRequest.current = request;
    setPendingText(request.message);
    send.mutate({ ...request, currentPath: `${location.pathname}${location.search}`.slice(0, 300) });
    return true;
  }, [clearSpeaking, conversationId, location.pathname, location.search, send]);

  const retry = useCallback(() => { if (lastRequest.current) submit(lastRequest.current.message, true); }, [submit]);
  const reset = useCallback(() => { clearSpeaking(); setConversationId(null); setError(""); setPendingText(null); lastRequest.current = null; }, [clearSpeaking]);

  return {
    conversationId, setConversationId: selectConversationId, conversation, title: conversation.data?.title,
    messages: conversationId ? conversation.data?.messages ?? [] : [],
    loading: !!conversationId && conversation.isLoading,
    pendingText, error, canRetry: !!lastRequest.current, sending: send.isPending,
    speakingMessageId, speaking: speakingMessageId !== null,
    submit, retry, reset,
  };
}
