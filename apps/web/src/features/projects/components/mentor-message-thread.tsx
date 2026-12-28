import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useIsMutating, useMutation, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { MessageSquare, Reply, X } from "lucide-react";
import { isAxiosError } from "axios";
import type { MentorAccessPage, MentorAccessWorkspace, MentorFeedback, ProjectChatReference } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { mentorAccessApi } from "../api/mentor-access.api";
import { useChatScroll } from "../hooks/use-chat-scroll";
import { mentorChatInboxKey } from "../hooks/use-mentor-chat-inbox";
import { isNonRetryableSseError, nextSseReconnectDelay } from "../utils/sse-stream";
import { ChatScrollToBottomButton, isWithinChatGroup, ProjectChatComposer, ProjectChatDateDivider, ProjectChatMessage } from "./project-chat-primitives";
import { ChatReferenceCard, ChatReferencePicker, ChatShareMenu } from "./research-chat-tools";
import { useUnsavedWorkspace } from "./workspace-common";
import "../project-chat.css";
import "../mentor-message-thread.css";

type ChatDraft = {
  body: string;
  reply: Pick<MentorFeedback, "id" | "authorName" | "body"> | null;
  reference: ProjectChatReference | null;
  attempt?: { body: string; replyToId: string | null; reference: ProjectChatReference | null; clientKey: string };
  failed?: boolean;
};
const emptyDraft: ChatDraft = { body: "", reply: null, reference: null };
const draftsByCache = new WeakMap<QueryClient, Map<string, ChatDraft>>();
function getDrafts(cache: QueryClient) {
  const saved = draftsByCache.get(cache);
  if (saved) return saved;
  const drafts = new Map<string, ChatDraft>();
  draftsByCache.set(cache, drafts);
  return drafts;
}
export function discardMentorChatDraft(cache: QueryClient, actorId: string, accessId: string) {
  draftsByCache.get(cache)?.delete(`${actorId}:${accessId}`);
}

export function MentorMessageThread({ projectId, actorId, accessId, mentorView, canChat, effective, readOnly, inInbox = false, latestWorkspaceMessageId, unreadCount = 0 }: {
  projectId: string; actorId: string; accessId: string; mentorView: boolean; canChat: boolean; effective: boolean; readOnly: boolean;
  inInbox?: boolean; latestWorkspaceMessageId?: string | null; unreadCount?: number;
}) {
  const { language } = useI18n();
  const currentUser = useAuthStore(s => s.user);
  const vi = language !== "en";
  const locale = vi ? "vi-VN" : "en";
  const cache = useQueryClient();
  const drafts = getDrafts(cache);
  const draftKey = `${actorId}:${accessId}`;
  const sendKey = ["mentor-chat-send", actorId, accessId] as const;
  const [{ body: draft, reply, reference, failed }, setComposer] = useState(() => drafts.get(draftKey) ?? emptyDraft);
  const [picker, setPicker] = useState<ProjectChatReference["kind"]>();
  const saveComposer = (next: ChatDraft) => {
    drafts.delete(draftKey);
    if (next.body || next.reply || next.reference) drafts.set(draftKey, next);
    if (drafts.size > 50) drafts.delete(drafts.keys().next().value!);
    setComposer(next);
  };
  const setDraft = (body: string) => saveComposer({ body, reply, reference });
  const setReply = (message: MentorFeedback | null) => saveComposer({
    body: draft,
    reply: message ? { id: message.id, authorName: message.authorName, body: message.body } : null,
    reference,
  });
  const setReference = (nextRef: ProjectChatReference | null) => saveComposer({ body: draft, reply, reference: nextRef });
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const olderAnchor = useRef<{ height: number; top: number }>();
  const historyKey = ["mentor-access", actorId, projectId, accessId, "messages"] as const;
  const [sseLive, setSseLive] = useState(false);
  const query = useInfiniteQuery({
    queryKey: historyKey,
    queryFn: ({ pageParam, signal }) => mentorAccessApi.feedback(projectId, accessId, pageParam, undefined, { section: "messages" }, signal),
    initialPageParam: 1,
    getNextPageParam: page => page.hasNext ? page.page + 1 : undefined,
    enabled: !mentorView || effective && canChat,
    retry: false,
    staleTime: 5_000,
    gcTime: 5 * 60_000,
    refetchInterval: q => (q.state.status !== "error" && effective && canChat ? (sseLive ? 6000 : 3000) : false),
    refetchIntervalInBackground: false,
  });
  const denied = mentorView && (!effective || !canChat) || isAxiosError(query.error) && [401, 403, 404].includes(query.error.response?.status ?? 0);
  useEffect(() => {
    if (denied) {
      discardMentorChatDraft(cache, actorId, accessId);
      setComposer(emptyDraft);
      void cache.invalidateQueries({ queryKey: mentorChatInboxKey });
    }
  }, [actorId, accessId, cache, denied]);

  const isWorkspaceQuery = (q: { queryKey: readonly unknown[] }) =>
    q.queryKey[0] === "mentor-access" && q.queryKey[3] === "workspace";

  // Real-time SSE stream for instant incoming mentor/team messages & unread sync.
  useEffect(() => {
    if (denied || !effective || !canChat || typeof mentorAccessApi.streamChatEvents !== "function") return;
    const controller = new AbortController();
    let reconnectTimer: number | undefined;
    let cancelled = false;
    let attempts = 0;
    let pendingOnVisible = false;

    let openedOnce = false;
    const connect = () => {
      if (cancelled || query.isError) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        pendingOnVisible = true;
        return;
      }
      pendingOnVisible = false;
      void mentorAccessApi.streamChatEvents(projectId, {
        signal: controller.signal,
        onOpen: () => {
          attempts = 0;
          setSseLive(true);
        },
        onEvent: event => {
          if (event.type === "ready") {
            attempts = 0;
            setSseLive(true);
            // Catch up any messages sent while SSE was reconnecting (e.g. after token refresh).
            if (openedOnce) {
              void cache.invalidateQueries({ queryKey: historyKey });
              void cache.invalidateQueries({ predicate: isWorkspaceQuery });
            }
            openedOnce = true;
            return;
          }
          if (event.type === "message.created") {
            void cache.invalidateQueries({ predicate: isWorkspaceQuery });
            void cache.invalidateQueries({ queryKey: mentorChatInboxKey });
            if (!event.accessId || event.accessId === accessId) {
              void cache.invalidateQueries({ queryKey: historyKey });
            }
          } else if (event.type === "read.updated") {
            void cache.invalidateQueries({ predicate: isWorkspaceQuery });
            void cache.invalidateQueries({ queryKey: mentorChatInboxKey });
          }
        },
      }).catch(error => {
        if (cancelled || controller.signal.aborted) return;
        setSseLive(false);
        if (isNonRetryableSseError(error)) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          pendingOnVisible = true;
          return;
        }
        reconnectTimer = window.setTimeout(connect, nextSseReconnectDelay(attempts++, 2000));
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !cancelled) {
        void cache.invalidateQueries({ queryKey: historyKey });
        void cache.invalidateQueries({ predicate: isWorkspaceQuery });
        if (pendingOnVisible) {
          if (reconnectTimer) window.clearTimeout(reconnectTimer);
          connect();
        }
      }
    };
    const onFocus = () => {
      if (!cancelled) {
        void cache.invalidateQueries({ queryKey: historyKey });
        void cache.invalidateQueries({ predicate: isWorkspaceQuery });
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", onFocus);
    }
    connect();
    return () => {
      cancelled = true;
      setSseLive(false);
      controller.abort();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", onFocus);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessId, cache, canChat, denied, effective, projectId, query.isError]);

  const messages = useMemo(() => {
    if (denied) return [];
    const items = query.data?.pages.flatMap(page => page.items) ?? [];
    return [...new Map(items.map(item => [item.id, item])).values()].reverse().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [query.data, denied]);
  const latest = messages.at(-1)?.id;
  const { containerRef, atBottom, hasNewMessages, onScroll, jumpToLatest } = useChatScroll(latest);
  const latestMessageRef = useRef<HTMLDivElement>(null);
  const lastRead = useRef<string>();
  const marking = useRef(new Set<string>());
  // If workspace already reports a newer latest message than our loaded feed, catch up immediately.
  useEffect(() => {
    if (denied || !effective || !canChat || !latestWorkspaceMessageId || query.isFetching) return;
    if (!messages.some(m => m.id === latestWorkspaceMessageId)) {
      void cache.invalidateQueries({ queryKey: historyKey });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestWorkspaceMessageId, messages, denied, effective, canChat, query.isFetching, cache]);

  useEffect(() => {
    if (denied || !effective || !canChat || !atBottom || !latest || latest.startsWith("optimistic:") || typeof mentorAccessApi.markChatRead !== "function") return;
    const mark = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const needsMark = lastRead.current !== latest || unreadCount > 0;
      if (!needsMark || marking.current.has(latest)) return;
      marking.current.add(latest);
      // Clear badge optimistically in 0ms across sidebar, channel tab, and mentor switcher.
      cache.setQueriesData<MentorAccessWorkspace>({ predicate: isWorkspaceQuery }, current => {
        if (!current?.policies?.length) return current;
        const targetPolicy = current.policies.find(p => p.policy.id === accessId);
        const targetMentorId = targetPolicy?.mentorId;
        let changed = false;
        const policies = current.policies.map(p => {
          const matches = p.policy.id === accessId || (targetMentorId && p.mentorId === targetMentorId);
          if (matches && (p.unreadCount ?? 0) > 0) {
            changed = true;
            return { ...p, unreadCount: 0 };
          }
          return p;
        });
        return changed ? { ...current, policies } : current;
      });
      void mentorAccessApi.markChatRead(projectId, accessId, latest).then(() => {
        lastRead.current = latest;
        return Promise.all([
          cache.invalidateQueries({ queryKey: mentorChatInboxKey }),
          cache.invalidateQueries({ predicate: isWorkspaceQuery }),
        ]);
      }).catch(() => {}).finally(() => marking.current.delete(latest));
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    window.addEventListener("focus", mark);
    return () => {
      document.removeEventListener("visibilitychange", mark);
      window.removeEventListener("focus", mark);
    };
  }, [accessId, actorId, projectId, latest, unreadCount, atBottom, denied, effective, canChat, cache, query.dataUpdatedAt]);
  useLayoutEffect(() => {
    if (query.isFetchingNextPage || !olderAnchor.current || !containerRef.current) return;
    const anchor = olderAnchor.current;
    containerRef.current.scrollTop = anchor.top + containerRef.current.scrollHeight - anchor.height;
    olderAnchor.current = undefined;
  }, [query.isFetchingNextPage, messages, containerRef]);
  const send = useMutation({
    mutationKey: sendKey,
    mutationFn: ({ body, replyToId, reference: ref, clientKey }: NonNullable<ChatDraft["attempt"]>) =>
      mentorAccessApi.comment(projectId, accessId, { shareId: null, replyToId, kind: "MESSAGE", body, creditRoles: [], clientKey, ...(ref ? { reference: ref } : {}) }),
    onMutate: async (variables) => {
      await cache.cancelQueries({ queryKey: historyKey });
      const previousHistory = cache.getQueryData<InfiniteData<MentorAccessPage<MentorFeedback>>>(historyKey);
      const optimisticId = `optimistic:${variables.clientKey}`;
      const optimisticItem: MentorFeedback = {
        id: optimisticId,
        authorId: actorId,
        authorName: currentUser?.fullName ?? (vi ? "Bạn" : "You"),
        authorAvatarUrl: currentUser?.avatarUrl ?? undefined,
        mentor: mentorView,
        shareId: null,
        replyToId: variables.replyToId,
        kind: "MESSAGE",
        body: variables.body,
        chatReference: variables.reference ?? undefined,
        creditRoles: [],
        status: "PENDING",
        version: 1,
        handledById: null,
        handledAt: null,
        response: "",
        createdAt: new Date().toISOString(),
      };
      if (previousHistory?.pages.length) {
        cache.setQueryData<InfiniteData<MentorAccessPage<MentorFeedback>>>(historyKey, old => {
          if (!old?.pages.length) return old;
          const [first, ...rest] = old.pages;
          return {
            ...old,
            pages: [{ ...first!, items: [optimisticItem, ...first!.items], total: first!.total + 1 }, ...rest],
          };
        });
      }
      return { previousHistory, optimisticId };
    },
    onSuccess: (created, variables, context) => {
      if (drafts.get(draftKey)?.attempt === variables) saveComposer(emptyDraft);
      const createdObj = created && typeof created === "object" ? created as Partial<MentorFeedback> : undefined;
      if (context?.optimisticId && createdObj?.id) {
        cache.setQueryData<InfiniteData<MentorAccessPage<MentorFeedback>>>(historyKey, old => {
          if (!old?.pages.length) return old;
          return {
            ...old,
            pages: old.pages.map(page => ({
              ...page,
              items: page.items.map(item =>
                item.id === context.optimisticId
                  ? {
                      ...item,
                      ...createdObj,
                      id: createdObj.id!,
                      createdAt: createdObj.createdAt ?? item.createdAt,
                      body: createdObj.body ?? item.body,
                    }
                  : item,
              ),
            })),
          };
        });
      }
      void cache.invalidateQueries({ queryKey: historyKey });
      void cache.invalidateQueries({ queryKey: mentorChatInboxKey });
      void cache.invalidateQueries({ predicate: isWorkspaceQuery });
      if (variables.reference?.kind === "PAPER") {
        void cache.invalidateQueries({ queryKey: ["mentor-access", actorId, projectId] });
        void cache.invalidateQueries({ queryKey: ["mentor-chat-references", projectId, accessId] });
      }
    },
    onError: (error, variables, context) => {
      const saved = drafts.get(draftKey);
      if (saved?.attempt === variables) saveComposer({ ...saved, failed: true });
      if (context?.previousHistory) {
        cache.setQueryData(historyKey, context.previousHistory);
      }
      if (!isAxiosError(error) || ![401, 403, 404, 409].includes(error.response?.status ?? 0)) return;
      void cache.invalidateQueries({ queryKey: historyKey });
      void cache.invalidateQueries({ queryKey: mentorChatInboxKey });
    },
  });
  const pending = useIsMutating({ mutationKey: sendKey, exact: true }) > 0;
  const sending = useRef(false);
  // Inbox navigation keeps both the durable server request and the draft
  // scoped to that conversation, even if its composer unmounts during send.
  useUnsavedWorkspace(!inInbox && (pending || Boolean(draft || reference)));
  useEffect(() => {
    if (!pending) setComposer(drafts.get(draftKey) ?? emptyDraft);
  }, [pending, drafts, draftKey]);
  const canWrite = !readOnly && !denied && canChat;
  const starters = !vi ? [] : mentorView ? [
    { label: "Hỏi tiến độ", body: "Nhóm cập nhật giúp mình tiến độ và những vướng mắc hiện tại nhé." },
    { label: "Góp ý phương pháp", body: "Mình muốn trao đổi với nhóm về phương pháp nghiên cứu." },
    { label: "Hẹn trao đổi", body: "Nhóm đề xuất giúp mình thời gian phù hợp để cùng trao đổi nhé." },
  ] : [
    { label: "Cập nhật tiến độ", body: "Thưa thầy/cô, nhóm xin cập nhật tiến độ nghiên cứu: " },
    { label: "Xin góp ý", body: "Thưa thầy/cô, nhóm cần góp ý về phương pháp nghiên cứu: " },
    { label: "Hẹn trao đổi", body: "Thưa thầy/cô, nhóm muốn hẹn một buổi trao đổi. Thầy/cô có thể sắp xếp thời gian nào ạ?" },
  ];
  const focusMessage = (messageId: string) => {
    const element = [...(containerRef.current?.querySelectorAll<HTMLDivElement>("[data-message-id]") ?? [])]
      .find(node => node.dataset.messageId === messageId);
    if (!element) return;
    element.scrollIntoView?.({ block: "center" });
    element.focus({ preventScroll: true });
    setHighlightedId(messageId);
  };
  const cancelReply = () => { setReply(null); inputRef.current?.focus(); };
  const submit = async () => {
    const body = draft.trim();
    if (!canWrite || pending || sending.current || query.isLoading || query.isError || (!reference && body.length < 1) || body.length > 5000) return;
    const replyToId = reply?.id ?? null;
    const previous = drafts.get(draftKey)?.attempt;
    const sameRef = previous?.reference?.kind === reference?.kind && previous?.reference?.id === reference?.id;
    const attempt = previous?.body === body && previous.replyToId === replyToId && sameRef
      ? previous : { body, replyToId, reference, clientKey: crypto.randomUUID() };
    sending.current = true;
    saveComposer({ body: draft, reply, reference, attempt });
    jumpToLatest();
    try {
      await send.mutateAsync(attempt);
      setPicker(undefined);
      jumpToLatest();
    } catch {
      // The draft and its idempotency key are retained for retry.
    } finally {
      sending.current = false;
      inputRef.current?.focus({ preventScroll: true });
    }
  };
  return <section className="mentor-message-chat project-chat-surface" aria-label={vi ? "Tin nhắn với cố vấn" : "Mentoring conversation"}>
    <div className="project-chat-body">
      <div className="project-chat-feed-region">
        <div className="project-chat-feed" ref={containerRef} onScroll={onScroll} role="log" aria-label={vi ? "Lịch sử tin nhắn" : "Message history"} aria-live="polite" aria-relevant="additions">
          <div className="project-chat-stream">
          {query.hasNextPage && !denied && <Button type="button" variant="ghost" size="sm" disabled={query.isFetchingNextPage} onClick={() => {
            const element = containerRef.current;
            if (element) olderAnchor.current = { height: element.scrollHeight, top: element.scrollTop };
            void query.fetchNextPage();
          }}>{query.isFetchingNextPage ? (vi ? "Đang tải…" : "Loading…") : (vi ? "Xem tin nhắn trước" : "Load older messages")}</Button>}
          {query.isLoading ? <div role="status" aria-label={vi ? "Đang tải tin nhắn" : "Loading messages"} className="space-y-4 py-5"><Skeleton className="h-12 w-3/4" /><Skeleton className="ml-auto h-12 w-2/3" /></div> :
            !query.isError && !denied && !messages.length ? (
              <div className="project-chat-empty">
                <span className="mentor-chat-empty-badge" aria-hidden="true">
                  <MessageSquare size={22} />
                </span>
                <h4>{vi ? "Bắt đầu trò chuyện" : "Start the conversation"}</h4>
                <p>
                  {mentorView
                    ? (vi ? "Nhắn tin trực tiếp cho nhóm nghiên cứu." : "Send a message to the research team.")
                    : (vi ? "Nhắn tin cho cố vấn và các thành viên trong nhóm." : "Send a message to the mentor and your team.")}
                </p>
                {canWrite && !draft && <div className="mentor-chat-starters" role="group" aria-label="Gợi ý mở đầu cuộc trò chuyện">
                  {starters.map(starter => <button key={starter.label} type="button" disabled={pending} onClick={() => {
                    setDraft(starter.body); inputRef.current?.focus();
                  }}>{starter.label}</button>)}
                </div>}
              </div>
            ) : messages.map((item, index) => {
              const own = item.authorId === actorId;
              const date = new Date(item.createdAt);
              const previous = messages[index - 1];
              const parent = item.replyToId ? messages.find(message => message.id === item.replyToId) : null;
              const newDay = !previous || date.toDateString() !== new Date(previous.createdAt).toDateString();
              const grouped = Boolean(
                !newDay && previous && previous.authorId === item.authorId
                && isWithinChatGroup(previous.createdAt, item.createdAt)
                && !item.replyToId && !previous.replyToId && !item.chatReference && !previous.chatReference
                && !item.response && !previous.response,
              );
              return <div key={item.id} ref={item.id === latest ? latestMessageRef : undefined} data-message-id={item.id} data-highlight={highlightedId === item.id} tabIndex={-1}
                onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHighlightedId(null); }}>
                {newDay && <ProjectChatDateDivider dateTime={item.createdAt} label={date.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })} />}
                <ProjectChatMessage
                  own={own}
                  grouped={grouped}
                  avatarUrl={item.authorAvatarUrl}
                  author={item.authorName}
                  roleBadge={item.mentor ? (vi ? "Cố vấn" : "Mentor") : undefined}
                  createdAt={item.createdAt}
                  locale={locale}
                  content={item.bodyOmitted ? "" : item.body}
                  actions={canWrite ? (
                    <button
                      type="button"
                      aria-label={vi ? `Trả lời ${item.authorName}` : `Reply to ${item.authorName}`}
                      title={vi ? "Trả lời" : "Reply"}
                      onClick={() => { setReply(item); inputRef.current?.focus(); }}
                    >
                      <Reply size={14} aria-hidden="true" />
                      <span className="project-chat-action-label">{vi ? "Trả lời" : "Reply"}</span>
                    </button>
                  ) : undefined}
                >
                  {parent ? <button type="button" className="mentor-message-reply-context" data-own={own}
                    aria-label={vi ? `Xem tin nhắn gốc của ${parent.authorName}` : `View original message from ${parent.authorName}`} onClick={() => focusMessage(parent.id)}>
                    <Reply size={13} aria-hidden="true" /><span><strong>{parent.authorName}:</strong> {parent.body}</span>
                  </button> : item.replyToId && <div className="mentor-message-reply-context" data-own={own}><Reply size={13} aria-hidden="true" /><span>{vi ? "Trả lời tin nhắn trước" : "Reply to an earlier message"}</span></div>}
                  {item.chatReference && <ChatReferenceCard projectId={projectId} mentorAccessId={accessId} reference={item.chatReference} />}
                </ProjectChatMessage>
                {item.response && <ProjectChatMessage own={item.handledById === actorId} avatarUrl={item.handledByAvatarUrl} author={item.handledByName ?? (vi ? "Nhóm dự án" : "Project team")} createdAt={item.handledAt ?? item.createdAt} locale={locale} content={item.response} />}
              </div>;
            })}
          </div>
        </div>
        <ChatScrollToBottomButton
          visible={!atBottom && !denied}
          hasNewMessages={hasNewMessages}
          label={hasNewMessages ? (vi ? "Tin nhắn mới" : "New messages") : (vi ? "Về tin nhắn mới nhất" : "Jump to latest")}
          onClick={jumpToLatest}
        />
      </div>
      {(query.isError || denied) && <div role="alert" className="project-chat-error"><span>{denied ? (vi ? "Bạn không còn quyền xem cuộc trò chuyện này." : "You no longer have access to this conversation.") : (vi ? "Chưa tải được tin nhắn. Nội dung đang soạn vẫn được giữ." : "Messages couldn’t load. Your draft is still available.")}</span>{!denied && <Button type="button" variant="ghost" size="sm" onClick={() => void query.refetch()}>{vi ? "Thử lại" : "Retry"}</Button>}</div>}
      {failed && !denied && <p role="alert" className="project-chat-error">{vi ? "Chưa gửi được. Hãy thử gửi lại." : "Message couldn’t be sent. Try sending it again."}</p>}
      {canWrite ? <div className="mentor-collab-composer" onKeyDown={event => {
        if (event.key === "Escape" && !pending && !event.nativeEvent.isComposing) {
          if (picker) { event.preventDefault(); setPicker(undefined); inputRef.current?.focus(); }
          else if (reply) { event.preventDefault(); cancelReply(); }
        }
      }}>
        <ProjectChatComposer
          hasAttachment={Boolean(reference)}
          leading={<ChatShareMenu disabled={pending || query.isLoading || query.isError} onChoose={kind => setPicker(kind)} />}
          preview={picker || reply || reference ? <>
            {picker && <ChatReferencePicker key={picker} projectId={projectId} mentorAccessId={accessId} kind={picker} onSelect={ref => { setReference(ref); setPicker(undefined); inputRef.current?.focus({ preventScroll: true }); }} onClose={() => { setPicker(undefined); inputRef.current?.focus({ preventScroll: true }); }} />}
            {reply && <div className="mentor-message-reply"><div><strong>{vi ? "Trả lời" : "Replying to"} {reply.authorName}</strong><p>{reply.body}</p></div><Button type="button" variant="ghost" size="icon" aria-label={vi ? "Hủy trả lời" : "Cancel reply"} disabled={pending} onClick={cancelReply}><X size={16} aria-hidden="true" /></Button></div>}
            {reference && <div className="research-chat-compose-preview"><ChatReferenceCard projectId={projectId} mentorAccessId={accessId} reference={reference} /><Button type="button" variant="ghost" size="icon" aria-label={vi ? "Bỏ tài liệu đính kèm" : "Remove attached reference"} onClick={() => { setReference(null); inputRef.current?.focus({ preventScroll: true }); }}><X size={15} /></Button></div>}
          </> : undefined}
          value={draft} onChange={setDraft} onSend={() => void submit()} pending={pending} disabled={query.isLoading || query.isError} textareaRef={inputRef} minLength={1} maxLength={5000}
          label={vi ? "Tin nhắn với cố vấn và nhóm" : "Message for the mentor and team"}
          placeholder={mentorView ? (vi ? "Nhắn tin cho nhóm…" : "Message the team…") : (vi ? "Nhắn tin cho cố vấn và nhóm…" : "Message the mentor and team…")}
          sendLabel={vi ? "Gửi" : "Send"}
        />
      </div> : !denied && <p role="status" className="mentor-message-readonly">{vi ? "Cuộc trò chuyện đang ở chế độ chỉ đọc." : "This conversation is read-only."}</p>}
    </div>
  </section>;
}
