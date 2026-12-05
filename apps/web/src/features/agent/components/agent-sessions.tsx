import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  History,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  PanelRightOpen,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import type { AgentConversation } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { agentApi, agentKeys } from "../api/agent.api";

type TimeBucket = "Today" | "Yesterday" | "Last 7 days" | "Older";

const BUCKET_ORDER: readonly TimeBucket[] = ["Today", "Yesterday", "Last 7 days", "Older"];
const EMPTY_CONVERSATIONS: readonly AgentConversation[] = [];

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function bucketFor(isoDate: string, now: Date): TimeBucket {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "Older";
  const dayDiff = Math.floor((startOfLocalDay(now) - startOfLocalDay(date)) / 86_400_000);
  if (dayDiff <= 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff < 7) return "Last 7 days";
  return "Older";
}

function formatSessionTime(
  isoDate: string,
  language: string,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return t("Just now");
  if (diffMin < 60) return t("{{count}}m ago", { count: diffMin });
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return t("{{count}}h ago", { count: diffHours });
  return date.toLocaleDateString(language === "vi" ? "vi-VN" : "en-US", { month: "short", day: "numeric" });
}

function groupConversations(items: readonly AgentConversation[]): Array<{ bucket: TimeBucket; items: AgentConversation[] }> {
  const now = new Date();
  const map = new Map<TimeBucket, AgentConversation[]>();
  for (const item of items) {
    const bucket = bucketFor(item.lastMessageAt, now);
    const list = map.get(bucket);
    if (list) list.push(item);
    else map.set(bucket, [item]);
  }
  return BUCKET_ORDER.filter((bucket) => map.has(bucket)).map((bucket) => ({
    bucket,
    items: map.get(bucket)!,
  }));
}

function SessionRow({
  item,
  active,
  confirming,
  deleting,
  onSelect,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  item: AgentConversation;
  active: boolean;
  confirming: boolean;
  deleting: boolean;
  onSelect: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}) {
  const { t, language } = useI18n();
  const relativeTime = formatSessionTime(item.lastMessageAt, language, t);

  return (
    <div
      className={cn(
        "group relative flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors",
        active
          ? "bg-primary-soft/80 text-foreground"
          : "text-foreground-2 hover:bg-surface-3/70 hover:text-foreground",
      )}
    >
      {active && (
        <span
          className="absolute inset-y-1.5 left-0 w-[2.5px] rounded-full bg-primary"
          aria-hidden="true"
        />
      )}
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-start gap-2 rounded-md py-0.5 pl-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <MessageSquare
          className={cn(
            "mt-0.5 h-3.5 w-3.5 shrink-0",
            active ? "text-primary" : "text-muted-foreground/80",
          )}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-[13px] leading-snug",
              active ? "font-semibold text-foreground" : "font-medium text-foreground-2 group-hover:text-foreground",
            )}
            data-no-i18n
          >
            {item.title}
          </span>
          <span className="mt-0.5 block text-[11px] tabular-nums text-muted-foreground">{relativeTime}</span>
        </span>
      </button>

      {confirming ? (
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirmDelete}
            aria-label={t("Confirm delete")}
            title={t("Confirm delete")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-destructive/10 text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
          >
            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={onCancelDelete}
            aria-label={t("Cancel")}
            title={t("Cancel")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onRequestDelete}
          aria-label={t("Delete conversation")}
          title={t("Delete conversation")}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 opacity-100 transition hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * Full session manager pane used inside AgentLauncher (either as a docked left rail when expanded
 * or as a slide-over drawer when compact). Supports instant search, date grouping, safe 2-step delete,
 * and clearing all sessions.
 */
export function AgentSessionDrawer({
  activeId,
  enabled,
  onSelect,
  onNewChat,
  onClose,
  onNavigate,
  docked = false,
  className,
}: {
  activeId: string | null;
  enabled: boolean;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onClose?: () => void;
  onNavigate?: () => void;
  docked?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const conversations = useQuery({
    queryKey: agentKeys.conversations,
    queryFn: agentApi.conversations,
    enabled,
  });

  const deleteOne = useMutation({
    mutationFn: (id: string) => agentApi.deleteConversation(id),
    onSuccess: (_data, id) => {
      setConfirmDeleteId(null);
      if (id === activeId) onNewChat();
      void queryClient.invalidateQueries({ queryKey: agentKeys.conversations });
    },
  });

  const clearAll = useMutation({
    mutationFn: () => agentApi.clearConversations(),
    onSuccess: () => {
      setConfirmClearAll(false);
      onNewChat();
      void queryClient.invalidateQueries({ queryKey: agentKeys.conversations });
    },
  });

  const allItems = conversations.data ?? EMPTY_CONVERSATIONS;
  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return allItems;
    return allItems.filter((item) => item.title.toLowerCase().includes(trimmed));
  }, [allItems, query]);
  const groups = useMemo(() => groupConversations(filtered), [filtered]);

  return (
    <aside
      aria-label={t("Sessions")}
      className={cn(
        "flex h-full flex-col bg-surface-2/95 text-foreground",
        docked ? "w-[244px] shrink-0 border-r border-border" : "w-full",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <History className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate text-xs font-semibold tracking-tight text-foreground">{t("Sessions")}</span>
          {allItems.length > 0 && (
            <span className="rounded-full bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              {allItems.length}
            </span>
          )}
        </div>
        {onClose && !docked && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7 rounded-md text-muted-foreground hover:text-foreground"
            aria-label={t("Hide sessions")}
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="space-y-2 p-2.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onNewChat}
          className="h-8 w-full justify-start gap-2 rounded-lg border-border bg-card text-xs font-medium text-foreground shadow-glass hover:border-primary/40 hover:bg-primary-soft/50 hover:text-primary"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>{t("New conversation")}</span>
        </Button>

        {allItems.length > 3 && (
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Search sessions…")}
              aria-label={t("Search sessions…")}
              className="h-8 w-full rounded-lg border border-border bg-card pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/10"
            />
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {conversations.isLoading ? (
          <div className="space-y-2 px-1 py-1" aria-busy="true" aria-label={t("Loading…")}>
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-11 w-full rounded-lg" />
            ))}
          </div>
        ) : allItems.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            <p className="mt-3 text-xs font-medium text-foreground">{t("No conversations yet.")}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {t("Start a new conversation to see it listed here.")}
            </p>
          </div>
        ) : groups.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-muted-foreground">{t("No matching sessions.")}</p>
        ) : (
          <div className="space-y-3">
            {groups.map(({ bucket, items }) => (
              <div key={bucket}>
                <p className="mb-1 px-2 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t(bucket)}
                </p>
                <div className="space-y-0.5">
                  {items.map((item) => (
                    <SessionRow
                      key={item.id}
                      item={item}
                      active={item.id === activeId}
                      confirming={confirmDeleteId === item.id}
                      deleting={deleteOne.isPending && deleteOne.variables === item.id}
                      onSelect={() => onSelect(item.id)}
                      onRequestDelete={() => setConfirmDeleteId(item.id)}
                      onCancelDelete={() => setConfirmDeleteId(null)}
                      onConfirmDelete={() => deleteOne.mutate(item.id)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border px-2.5 py-2">
        <Link
          to="/settings/assistant"
          onClick={onNavigate}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-surface-3 hover:text-foreground"
        >
          <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("Rules & memory")}</span>
        </Link>

        {allItems.length > 0 && (
          confirmClearAll ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={clearAll.isPending}
                onClick={() => clearAll.mutate()}
                className="inline-flex h-7 items-center rounded-md bg-destructive px-2 text-[11px] font-medium text-destructive-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {clearAll.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : t("Delete all?")}
              </button>
              <button
                type="button"
                disabled={clearAll.isPending}
                onClick={() => setConfirmClearAll(false)}
                className="inline-flex h-7 items-center rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-surface-3 hover:text-foreground"
              >
                {t("Cancel")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>{t("Clear all")}</span>
            </button>
          )
        )}
      </div>
    </aside>
  );
}

/**
 * Compact session switcher popover for the Home chat bar so users can resume,
 * create, or delete recent conversations directly without leaving the Home hero.
 */
export function AgentSessionPopover({
  activeId,
  activeTitle,
  onSelect,
  onNewChat,
  onOpenPanel,
  side = "top",
  align = "start",
  className,
}: {
  activeId: string | null;
  activeTitle?: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onOpenPanel?: () => void;
  side?: "top" | "bottom";
  align?: "start" | "end";
  className?: string;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const conversations = useQuery({
    queryKey: agentKeys.conversations,
    queryFn: agentApi.conversations,
    enabled: open,
  });

  const deleteOne = useMutation({
    mutationFn: (id: string) => agentApi.deleteConversation(id),
    onSuccess: (_data, id) => {
      setConfirmDeleteId(null);
      if (id === activeId) onNewChat();
      void queryClient.invalidateQueries({ queryKey: agentKeys.conversations });
    },
  });

  const allItems = conversations.data ?? EMPTY_CONVERSATIONS;
  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const list = trimmed ? allItems.filter((item) => item.title.toLowerCase().includes(trimmed)) : allItems;
    return list.slice(0, 15);
  }, [allItems, query]);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery("");
          setConfirmDeleteId(null);
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t("Recent sessions")}
          className={cn(
            "inline-flex h-8 max-w-[200px] items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 text-xs font-medium text-foreground-2 transition-colors",
            "hover:border-border-strong hover:bg-surface-3/70 hover:text-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            "data-[state=open]:border-primary/40 data-[state=open]:bg-primary-soft/60 data-[state=open]:text-foreground",
            className,
          )}
        >
          <History className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate" data-no-i18n={activeTitle ? true : undefined}>
            {activeTitle ?? t("Sessions")}
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        side={side}
        sideOffset={8}
        className="w-[312px] border-border bg-popover p-0 shadow-float"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-xs font-semibold text-foreground">{t("Recent sessions")}</span>
          <button
            type="button"
            onClick={() => {
              onNewChat();
              setOpen(false);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary transition-colors hover:bg-primary-soft"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("New chat")}</span>
          </button>
        </div>

        {allItems.length > 4 && (
          <div className="border-b border-border px-2.5 py-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => event.stopPropagation()}
                placeholder={t("Search sessions…")}
                aria-label={t("Search sessions…")}
                className="h-7 w-full rounded-md border border-border bg-surface-2 pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:bg-card focus:outline-none"
              />
            </div>
          </div>
        )}

        <div className="max-h-[268px] overflow-y-auto p-1.5">
          {conversations.isLoading ? (
            <div className="space-y-1.5 p-1" aria-busy="true">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} className="h-10 w-full rounded-lg" />
              ))}
            </div>
          ) : allItems.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">{t("No conversations yet.")}</p>
          ) : filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">{t("No matching sessions.")}</p>
          ) : (
            <div className="space-y-0.5">
              {filtered.map((item) => (
                <SessionRow
                  key={item.id}
                  item={item}
                  active={item.id === activeId}
                  confirming={confirmDeleteId === item.id}
                  deleting={deleteOne.isPending && deleteOne.variables === item.id}
                  onSelect={() => {
                    onSelect(item.id);
                    setOpen(false);
                  }}
                  onRequestDelete={() => setConfirmDeleteId(item.id)}
                  onCancelDelete={() => setConfirmDeleteId(null)}
                  onConfirmDelete={() => deleteOne.mutate(item.id)}
                />
              ))}
            </div>
          )}
        </div>

        {onOpenPanel && (
          <>
            <DropdownMenuSeparator className="my-0" />
            <div className="p-1.5">
              <button
                type="button"
                onClick={() => {
                  onOpenPanel();
                  setOpen(false);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-3 hover:text-foreground"
              >
                <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("Open in side panel")}</span>
              </button>
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
