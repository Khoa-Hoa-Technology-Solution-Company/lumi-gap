import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import type { MentorshipConversationPage, MentorshipRequest } from "@trend/shared-types";
import { Loader2, LockKeyhole, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { personInitials } from "./mentorship-dossier-helpers";

type Props = { item: MentorshipRequest; active?: boolean; onLatestRequest?: (id: string) => void; prefill?: string; prefillNonce?: number };
export function MentorshipConversation(props: Props) {
  const actorId = useAuthStore(state => state.user?.id);
  return <Conversation key={`${actorId}:${props.item.projectId}:${props.item.id}`} {...props} actorId={actorId} />;
}

function Conversation({ item, active = true, onLatestRequest, actorId, prefill, prefillNonce }: Props & { actorId?: string }) {
  const { language, t } = useI18n(), isVi = language === "vi";
  const principal = item.viewer === "SENDER" || item.viewer === "RECIPIENT";
  const storageKey = `lumigap-invitation-conversation:${actorId}:${item.projectId}:${item.id}`;
  const [initial] = useState(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      return { body: typeof stored?.body === "string" ? stored.body.slice(0, 2000) : "", key: typeof stored?.key === "string" && /^[a-f0-9-]{36}$/i.test(stored.key) ? stored.key : crypto.randomUUID(), attemptedBody: typeof stored?.attemptedBody === "string" ? stored.attemptedBody : undefined };
    } catch { return { body: "", key: crypto.randomUUID(), attemptedBody: undefined }; }
  });
  const [body, setBody] = useState<string>(initial.body), [clock, setClock] = useState(Date.now);
  const appliedPrefill = useRef<number>();
  useEffect(() => {
    if (prefill && prefillNonce !== appliedPrefill.current) { appliedPrefill.current = prefillNonce; setBody(current => current || prefill.slice(0, 2000)); }
  }, [prefill, prefillNonce]);
  const attempt = useRef({ key: initial.key, body: initial.attemptedBody });
  const cache = useQueryClient(), timeline = useRef<HTMLDivElement>(null), textarea = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true), openAtLatest = useRef(true), sending = useRef(false), composing = useRef(false);
  const olderPosition = useRef<{ height: number; top: number }>();
  const key = ["academic-support", actorId, "request-messages", item.projectId, item.id, "pages"];
  const query = useInfiniteQuery({ queryKey: key, initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => academicSupportApi.messagePage(item.projectId, item.id, pageParam),
    getNextPageParam: page => page.nextCursor ?? undefined, enabled: Boolean(actorId && principal && active), retry: false,
    refetchInterval: active && item.status === "PENDING" ? 5000 : false, refetchOnWindowFocus: active,
  });
  const denied = query.isError && [401, 403, 404].includes((query.error as { response?: { status?: number } })?.response?.status ?? 0);
  const messages = denied ? [] : [...new Map((query.data?.pages.slice().reverse().flatMap(page => page.items) ?? []).map(message => [message.id, message])).values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const canSend = principal && !denied && item.status === "PENDING" && Boolean(item.actions.clarify) && (!item.expiresAt || new Date(item.expiresAt).getTime() > clock);
  useEffect(() => {
    if (!item.expiresAt) return;
    const remaining = new Date(item.expiresAt).getTime() - Date.now();
    if (remaining <= 0) { setClock(Date.now()); return; }
    const timer = window.setTimeout(() => setClock(Date.now()), Math.min(remaining + 5, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [item.expiresAt]);
  useEffect(() => {
    if (!principal || useAuthStore.getState().user?.id !== actorId) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify({ body, key: attempt.current.key, attemptedBody: attempt.current.body })); } catch { /* In-memory draft remains usable. */ }
  }, [body, storageKey, actorId, principal]);
  useEffect(() => {
    if (!prefillNonce || !prefill) return;
    setBody(prefill);
    requestAnimationFrame(() => {
      textarea.current?.focus();
    });
  }, [prefillNonce, prefill]);
  useLayoutEffect(() => {
    if (textarea.current) { textarea.current.style.height = "auto"; textarea.current.style.height = `${Math.min(176, Math.max(44, textarea.current.scrollHeight))}px`; }
  }, [body, active]);
  useLayoutEffect(() => { if (active) openAtLatest.current = true; }, [active]);
  useLayoutEffect(() => {
    const element = timeline.current;
    if (!active || !element || !query.data) return;
    if (olderPosition.current) {
      element.scrollTop = olderPosition.current.top + element.scrollHeight - olderPosition.current.height; olderPosition.current = undefined;
    } else if (openAtLatest.current || atBottom.current) { element.scrollTop = element.scrollHeight; openAtLatest.current = false; atBottom.current = true; }
  }, [active, query.data, messages.length]);
  const send = useMutation({ mutationFn: async () => {
    if (useAuthStore.getState().user?.id !== actorId) throw new Error("Your account changed. Reopen the invitation.");
    const value = body.trim();
    if (attempt.current.body !== undefined && attempt.current.body !== value) attempt.current.key = crypto.randomUUID();
    attempt.current.body = value;
    try { sessionStorage.setItem(storageKey, JSON.stringify({ body, key: attempt.current.key, attemptedBody: value })); } catch { /* Retry key is retained in memory. */ }
    return academicSupportApi.sendMessage(item.projectId, item.id, { body: value, clientKey: attempt.current.key });
  }, onSuccess: message => {
    if (useAuthStore.getState().user?.id !== actorId) return;
    cache.setQueryData<InfiniteData<MentorshipConversationPage>>(key, data => data ? { ...data, pages: data.pages.map((page, index) => index === 0 ? { ...page, items: [...page.items.filter(msg => msg.id !== message.id), message] } : page) } : data);
    atBottom.current = true; openAtLatest.current = true;
    attempt.current = { key: crypto.randomUUID(), body: undefined }; setBody("");
    try { sessionStorage.removeItem(storageKey); } catch { /* Optional local recovery. */ }
    void cache.invalidateQueries({ queryKey: ["academic-support"] });
    void cache.invalidateQueries({ queryKey: ["mentor-workspace"] });
    void cache.invalidateQueries({ queryKey: ["notifications"] });
  } });
  const submit = async () => {
    if (!canSend || sending.current || !body.trim() || body.trim().length > 2000) return;
    sending.current = true;
    try { await send.mutateAsync(); } catch { /* Preserve text and key for an explicit retry. */ } finally { sending.current = false; }
  };
  if (!principal) return null;
  const locale = isVi ? "vi-VN" : "en-US";
  const ownAuthorLabel = isVi ? "Bạn" : t("You");
  return <section className="miv-conversation" aria-label={isVi ? "Trao đổi về lời mời" : "Invitation conversation"}>
    <header className="miv-conversation-heading">
      <h3>{isVi ? "Trao đổi về lời mời" : "Invitation conversation"}</h3>
      <p><LockKeyhole size={13} aria-hidden="true" />{isVi ? "Chỉ chủ dự án và giảng viên liên quan có thể xem." : "Only the project owner and this lecturer can view this conversation."}</p>
    </header>
    <div ref={timeline} className="miv-message-timeline" role="log" aria-live="polite" aria-label={isVi ? "Tin nhắn trao đổi" : "Conversation messages"} onScroll={() => { const el = timeline.current!; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
      {query.isPending && <p role="status">{isVi ? "Đang tải trao đổi…" : "Loading conversation…"}</p>}
      {query.isError && <div role="alert" className="miv-conversation-error"><p>{t(mentorshipError(query.error))}</p><Button size="sm" variant="outline" onClick={() => void query.refetch()}>{isVi ? "Thử lại" : "Retry"}</Button></div>}
      {query.hasNextPage && !denied && <Button size="sm" variant="ghost" disabled={query.isFetchingNextPage} onClick={() => { if (timeline.current) olderPosition.current = { height: timeline.current.scrollHeight, top: timeline.current.scrollTop }; void query.fetchNextPage().then(result => { if (result.isError) olderPosition.current = undefined; }); }}>{isVi ? "Tải tin nhắn cũ hơn" : "Load earlier messages"}</Button>}
      {!query.isPending && !query.isError && !messages.length && <div className="miv-conversation-empty"><p>{isVi ? "Chưa có trao đổi" : "No messages yet"}</p><span>{isVi ? "Bạn có thể hỏi thêm về mục tiêu, phương pháp hoặc cách làm việc trước khi quyết định." : "Discuss research goals, methods or working arrangements before making a decision."}</span></div>}
      {messages.map((message, index) => {
        const previous = messages[index - 1], day = new Date(message.createdAt).toLocaleDateString(locale);
        const newDay = !previous || new Date(previous.createdAt).toLocaleDateString(locale) !== day;
        const grouped = !newDay && previous?.authorId === message.authorId && new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < 5 * 60_000;
        const own = message.authorId === actorId;
        return <div key={message.id}>
          {newDay && <p className="miv-message-day">{day}</p>}
          <div className="miv-message" data-own={own} data-grouped={grouped}>
            {!own && <span className="miv-message-avatar" aria-hidden="true">{!grouped && <AvatarImage src={message.authorAvatarUrl} fallback={personInitials(message.authorName)} />}</span>}
            <div className="miv-message-content">
              {!grouped && <p className="miv-message-author">{own ? ownAuthorLabel : message.authorName}</p>}
              <p className="miv-message-bubble">{message.body}</p>
              <time dateTime={message.createdAt} className="miv-message-time">{new Date(message.createdAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}{message.requestId !== item.id ? ` · ${isVi ? "Phiên bản khác" : "Other revision"}` : ""}</time>
            </div>
          </div>
        </div>;
      })}
    </div>
    {canSend ? <form className="miv-message-composer" onSubmit={event => { event.preventDefault(); void submit(); }}>
      {send.isError && <p role="alert" className="text-sm text-destructive">{t(mentorshipError(send.error))}</p>}
      <div><textarea ref={textarea} data-testid="clarification-textarea" rows={1} maxLength={2000} aria-label={isVi ? "Nội dung trao đổi" : "Message"} placeholder={isVi ? "Nhập nội dung trao đổi…" : "Type a message…"} value={body} disabled={send.isPending} onChange={event => setBody(event.target.value)} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composing.current) { event.preventDefault(); void submit(); } }} />
        <Button type="submit" disabled={!body.trim() || send.isPending} aria-label={isVi ? "Gửi trao đổi" : "Send message"}>{send.isPending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}<span>{isVi ? "Gửi" : "Send"}</span></Button></div>
      <p>{isVi ? "Enter để gửi · Shift+Enter để xuống dòng" : "Enter to send · Shift+Enter for a new line"}</p>
    </form> : <div className="miv-conversation-ended"><p>{isVi ? "Cuộc trao đổi đã kết thúc" : "This conversation has ended"}</p>
      {query.data?.pages[0]?.latestRequestId && query.data.pages[0].latestRequestId !== item.id && onLatestRequest && <Button size="sm" variant="outline" onClick={() => onLatestRequest(query.data!.pages[0]!.latestRequestId)}>{isVi ? "Mở phiên bản lời mời mới nhất" : "Open the latest invitation revision"}</Button>}
      {item.status === "ACCEPTED" && item.actions.openProject && item.accessPolicy?.effective && item.accessPolicy.permissions.includes("MENTOR_CHAT") && <Link className="text-sm text-primary underline" to={actorId === item.mentorUser._id ? `/mentor-workspace?view=project&projectId=${encodeURIComponent(item.projectId)}&tab=chat&channel=mentors` : `/projects/${encodeURIComponent(item.projectId)}?tab=chat&channel=mentors`}>{isVi ? "Mở kênh hướng dẫn" : "Open mentoring channel"}</Link>}
    </div>}
  </section>;
}
