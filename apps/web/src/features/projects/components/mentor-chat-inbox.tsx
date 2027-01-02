import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ExternalLink, Lock, MessagesSquare, Search, Users } from "lucide-react";
import { isAxiosError } from "axios";
import { Button } from "@/components/ui/button";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { mentorAccessApi } from "../api/mentor-access.api";
import { useMentorChatInbox } from "../hooks/use-mentor-chat-inbox";
import { discardMentorChatDraft, MentorMessageThread } from "./mentor-message-thread";
import { ChatHeader } from "./project-chat-primitives";
import "../mentor-chat-inbox.css";

const inboxUrl = "/mentor-workspace?view=messages";
const projectIdPattern = /^(?:[0-9a-f]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const accessIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function initials(title: string) {
  return title.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]?.toLocaleUpperCase()).join("");
}

export function MentorChatInbox({ actorId }: { actorId: string }) {
  const { t, language } = useI18n();
  const cache = useQueryClient();
  const [params] = useSearchParams();
  const projectId = params.get("projectId") ?? "";
  const accessId = params.get("mentorAccess") ?? "";
  const selected = Boolean(projectId || accessId);
  const hasProjectId = projectIdPattern.test(projectId);
  const hasAccessId = accessIdPattern.test(accessId);
  const validSelection = hasProjectId && (!accessId || hasAccessId);
  const [search, setSearch] = useState("");
  const [unread, setUnread] = useState(false);
  const q = useDebouncedValue(search.trim(), 250);
  const [pagination, setPagination] = useState({ page: 1, q, unread });
  const page = pagination.q === q && pagination.unread === unread ? pagination.page : 1;
  const list = useMentorChatInbox(actorId, { ...(page > 1 ? { page } : {}), ...(q ? { q } : {}), ...(unread ? { unread: "true" as const } : {}) });
  const detail = useMentorChatInbox(
    actorId,
    hasAccessId ? { projectId, accessId } : { projectId },
    validSelection,
  );
  const detailDenied = isAxiosError(detail.error) && [401, 403, 404].includes(detail.error.response?.status ?? 0);
  // Exact lookups accept both ID formats; when only projectId is provided, select the project's active mentor thread.
  const loadedConversation = hasAccessId
    ? detail.data?.items.find(item => item.accessId === accessId)
    : detail.data?.items[0];
  const unavailable = selected && (!validSelection || detailDenied || detail.isSuccess && !loadedConversation);
  const conversations = list.isError ? [] : list.data?.items ?? [];
  const cachedConversation = validSelection
    ? (hasAccessId
        ? conversations.find(item => item.accessId === accessId && item.projectId === projectId)
        : conversations.find(item => item.projectId === projectId))
    : undefined;
  const conversation = unavailable ? undefined : (loadedConversation ?? cachedConversation);
  const activeAccessId = conversation?.accessId;
  const listScroll = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const previousSelection = useRef(accessId);
  const locale = language === "vi" ? "vi-VN" : "en";
  const dateFormat = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const timeFormat = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const today = new Date().toDateString();

  useEffect(() => {
    if (unavailable && validSelection && hasAccessId) discardMentorChatDraft(cache, actorId, accessId);
  }, [unavailable, validSelection, hasAccessId, cache, actorId, accessId]);
  useEffect(() => {
    if (previousSelection.current && !accessId && searchInput.current?.getClientRects().length) searchInput.current.focus();
    previousSelection.current = accessId;
  }, [accessId]);
  useEffect(() => {
    if (activeAccessId && detailHeading.current?.getClientRects().length) {
      const backLink = detailHeading.current.closest("header")?.querySelector(".mentor-inbox-back");
      if (backLink?.getClientRects().length) detailHeading.current.focus({ preventScroll: true });
    }
  }, [activeAccessId]);
  useEffect(() => {
    if (listScroll.current) listScroll.current.scrollTop = 0;
  }, [page, q, unread]);

  return <div className="mentor-inbox-container">
    <div className="mentor-inbox" data-selected={selected}>
      <section className="mentor-inbox-list" aria-labelledby="mentor-inbox-heading">
        <header className="mentor-inbox-list-header">
          <h1 id="mentor-inbox-heading">{t("mentorWorkspace.messages")}</h1>
          <div className="mentor-inbox-search">
            <Search size={16} aria-hidden="true" />
            <Input ref={searchInput} type="search" value={search} maxLength={160} onChange={event => setSearch(event.target.value)}
              placeholder={t("mentorInbox.search")} aria-label={t("mentorInbox.search")} />
          </div>
          <div className="mentor-inbox-filters" role="group" aria-label={t("mentorInbox.filters")}>
            <Button type="button" variant={unread ? "ghost" : "secondary"} size="sm" aria-pressed={!unread} onClick={() => setUnread(false)}>{t("mentorInbox.all")}</Button>
            <Button type="button" variant={unread ? "secondary" : "ghost"} size="sm" aria-pressed={unread} onClick={() => setUnread(true)}>
              <span>{t("mentorInbox.unread")}</span>
              {(list.data?.totalUnread ?? 0) > 0 && (
                <span className="mentor-inbox-filter-count" aria-hidden="true">
                  {(list.data?.totalUnread ?? 0) > 99 ? "99+" : list.data?.totalUnread}
                </span>
              )}
            </Button>
          </div>
        </header>
        <div ref={listScroll} className="mentor-inbox-list-scroll">
          {list.isPending ? <div className="mentor-inbox-skeleton" role="status" aria-label={t("mentorInbox.loading")}>
            {[0, 1, 2, 3].map(row => <Skeleton key={row} className="h-12 w-full" />)}
          </div> : list.isError ? <div className="mentor-inbox-list-status" role="alert">
            <p>{t("mentorInbox.listError")}</p>
            <Button variant="outline" size="sm" onClick={() => void list.refetch()}>{t("mentorInbox.retry")}</Button>
          </div> : <>
            {conversations.length ? <ul>
              {conversations.map(item => {
                const isActive = activeAccessId ? activeAccessId === item.accessId : accessId === item.accessId;
                const message = item.latestMessage;
                const time = message ? new Date(message.createdAt) : undefined;
                const href = `/mentor-workspace?${new URLSearchParams({ view: "messages", projectId: item.projectId, mentorAccess: item.accessId })}`;
                return <li key={item.accessId}>
                  <Link to={href} preventScrollReset aria-current={isActive ? "page" : undefined} data-unread={item.unreadCount > 0} className="mentor-inbox-row">
                    <span className="mentor-inbox-avatar" aria-hidden="true">{initials(item.projectTitle)}</span>
                    <span className="mentor-inbox-row-content">
                      <span className="mentor-inbox-row-top">
                        <strong title={item.projectTitle}>{item.projectTitle}</strong>
                        {time && <time dateTime={message?.createdAt} title={time.toLocaleString(locale)}>{time.toDateString() === today ? timeFormat.format(time) : dateFormat.format(time)}</time>}
                      </span>
                      <span className="mentor-inbox-row-bottom">
                        <span>{message ? `${message.own ? `${t("mentorInbox.you")}: ` : ""}${message.preview}` : t("mentorInbox.noMessages")}</span>
                        {item.unreadCount > 0 && <small aria-label={`${item.unreadCount} ${t("mentorInbox.unread")}`}>{item.unreadCount > 99 ? "99+" : item.unreadCount}</small>}
                      </span>
                    </span>
                  </Link>
                </li>;
              })}
            </ul> : <p className="mentor-inbox-list-status">{t(q ? "mentorInbox.noMatches" : unread ? "mentorInbox.noUnread" : "mentorInbox.noConversations")}</p>}
            {(page > 1 || list.data?.hasNext) && <div className="mentor-inbox-pagination">
              <Button variant="ghost" size="icon" disabled={page === 1} onClick={() => setPagination({ page: page - 1, q, unread })} aria-label={t("mentorInbox.previous")}><ArrowLeft size={16} /></Button>
              <span>{t("mentorInbox.page")} {page}</span>
              <Button variant="ghost" size="icon" disabled={!list.data?.hasNext} onClick={() => setPagination({ page: page + 1, q, unread })} aria-label={t("mentorInbox.next")}><ArrowRight size={16} /></Button>
            </div>}
          </>}
        </div>
      </section>

      <section className="mentor-inbox-detail" aria-label={conversation?.projectTitle ?? t("mentorWorkspace.messages")}>
        {selected && (
          <ChatHeader
            className="mentor-inbox-detail-header"
            leading={
              <>
                <Button asChild variant="ghost" size="icon" className="mentor-inbox-back">
                  <Link to={inboxUrl} preventScrollReset aria-label={t("mentorInbox.back")}><ArrowLeft size={19} aria-hidden="true" /></Link>
                </Button>
                {conversation && <span className="mentor-inbox-avatar" aria-hidden="true">{initials(conversation.projectTitle)}</span>}
              </>
            }
            title={
              conversation ? (
                <h2 ref={detailHeading} tabIndex={-1} title={conversation.projectTitle}>{conversation.projectTitle}</h2>
              ) : (
                <h2>{t("mentorWorkspace.messages")}</h2>
              )
            }
            description={conversation && !conversation.canWrite ? (
              <span>{language !== "en" ? "Chế độ chỉ đọc" : "Read-only"}</span>
            ) : undefined}
            actions={conversation ? (
              <div className="mentor-inbox-detail-actions">
                <MentorInboxMembersButton actorId={actorId} projectId={conversation.projectId} accessId={conversation.accessId} />
                <Button asChild variant="outline" size="sm" className="mentor-inbox-open-project">
                  <Link to={`/mentor-workspace?${new URLSearchParams({ view: "project", projectId: conversation.projectId, returnTo: `/mentor-workspace?${params}` })}`} aria-label={t("mentorInbox.openProject")}>
                    <ExternalLink size={15} aria-hidden="true" /><span>{t("mentorInbox.openProject")}</span>
                  </Link>
                </Button>
              </div>
            ) : undefined}
          />
        )}
        {conversation ? (
          <MentorMessageThread key={`${actorId}:${conversation.accessId}`} actorId={actorId} projectId={conversation.projectId} accessId={conversation.accessId}
            effective canChat mentorView inInbox readOnly={!conversation.canWrite} />
        ) : <div className="mentor-inbox-detail-status">
          {selected && !unavailable && detail.isPending ? <div className="mentor-inbox-skeleton w-full" role="status" aria-label={t("mentorInbox.loading")}>
            <Skeleton className="h-12 w-3/4" /><Skeleton className="ml-auto h-12 w-2/3" />
          </div> : <>
            <MessagesSquare size={24} aria-hidden="true" />
            <p role={selected ? "status" : undefined}>{t(unavailable ? "mentorInbox.unavailable" : selected ? "mentorInbox.listError" : "mentorInbox.chooseConversation")}</p>
            {selected && !unavailable && detail.isError && <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>{t("mentorInbox.retry")}</Button>}
          </>}
        </div>}
      </section>
    </div>
  </div>;
}

const academicRoleLabels: Record<string, { vi: string; en: string }> = {
  STUDENT: { vi: "Sinh viên", en: "Student" },
  LECTURER: { vi: "Giảng viên", en: "Lecturer" },
  RESEARCHER: { vi: "Nhà nghiên cứu", en: "Researcher" },
  INDEPENDENT_RESEARCHER: { vi: "Nghiên cứu độc lập", en: "Independent researcher" },
};

function MentorInboxMembersButton({ actorId, projectId, accessId }: { actorId: string; projectId: string; accessId: string }) {
  const { language } = useI18n();
  const vi = language !== "en";
  const workspace = useQuery({
    queryKey: ["mentor-access", actorId, projectId, accessId, "inbox-members"],
    queryFn: () => mentorAccessApi.workspace(projectId, 1, false, accessId),
    retry: false,
    staleTime: 60_000,
  });
  const team = workspace.data?.basics?.team ?? [];
  const label = vi
    ? `Thành viên${team.length ? ` (${team.length})` : ""}`
    : `Members${team.length ? ` (${team.length})` : ""}`;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="mentor-inbox-members-btn" aria-label={label}>
          <Users size={15} aria-hidden="true" />
          <span>{label}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" closeLabel={vi ? "Đóng danh sách thành viên" : "Close member list"} data-no-i18n>
        <DialogTitle className="pr-8">
          {vi ? "Thành viên nhóm" : "Team members"}{team.length ? ` (${team.length})` : ""}
        </DialogTitle>
        <DialogDescription>
          {vi ? "Xem danh sách thành viên dự án và mở hồ sơ học thuật của từng người." : "View project members and open their academic profiles."}
        </DialogDescription>
        {workspace.isPending ? (
          <div className="space-y-3 py-2" role="status" aria-label={vi ? "Đang tải thành viên" : "Loading members"}>
            {[0, 1, 2].map(i => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : workspace.isError ? (
          <div className="space-y-2 py-2 text-sm text-muted-foreground" role="alert">
            <p>{vi ? "Chưa tải được danh sách thành viên." : "Couldn’t load team members."}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void workspace.refetch()}>
              {vi ? "Thử lại" : "Retry"}
            </Button>
          </div>
        ) : team.length ? (
          <ul className="max-h-[55dvh] divide-y overflow-y-auto">
            {team.map(person => {
              const accessible = person.profileAccessible !== false;
              const roleLabel = person.role === "OWNER" ? (vi ? "Chủ dự án" : "Project Owner") : (vi ? "Thành viên" : "Member");
              const acadRole = person.academicRole ? (academicRoleLabels[person.academicRole]?.[vi ? "vi" : "en"] ?? person.academicRole) : null;
              const meta = [roleLabel, acadRole, accessible ? person.institutionName : null].filter(Boolean).join(" · ");
              const profileHref = person.publicHandle
                ? `/u/${encodeURIComponent(person.publicHandle)}`
                : `/academics/${encodeURIComponent(person.id)}`;
              const avatar = (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-semibold" aria-hidden="true">
                  <AvatarImage src={person.avatarUrl} fallback={getUserInitials(person.name)} />
                </span>
              );
              const details = (
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium text-foreground">{person.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{meta}</p>
                  {accessible && person.headline && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{person.headline}</p>}
                  {!accessible && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Lock size={11} aria-hidden="true" />
                      <span>{vi ? "Hồ sơ học thuật giới hạn" : "Limited profile"}</span>
                    </p>
                  )}
                </div>
              );
              return (
                <li key={person.id}>
                  {accessible ? (
                    <Link
                      to={profileHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={vi ? `Mở hồ sơ ${person.name} (tab mới)` : `Open ${person.name}'s profile (new tab)`}
                      className="flex items-center gap-3 rounded-md px-2 py-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {avatar}
                      {details}
                      <ExternalLink size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 px-2 py-3 opacity-85">
                      {avatar}
                      {details}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-2 text-sm text-muted-foreground">
            {vi ? "Danh sách thành viên nhóm hiện chưa khả dụng." : "Team member list is currently unavailable."}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
