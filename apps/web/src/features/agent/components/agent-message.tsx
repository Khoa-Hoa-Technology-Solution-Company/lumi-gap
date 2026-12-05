import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Activity, ArrowUpRight, Ban, Bookmark, BookmarkMinus, Brain, Check, CheckCheck, Copy, FileText, FolderPen, FolderPlus,
  Loader2, LogOut, MessageSquareReply, MessagesSquare, Pause, Play, Radar, RotateCcw, Trash2, UserCog, UserPlus, Wrench, X, Zap, type LucideIcon,
} from "lucide-react";
import type { AgentAction, AgentMessage } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { agentApi, agentErrorMessage, agentKeys } from "../api/agent.api";
import { LumiCrocMascot, type LumiMascotVariant } from "./lumi-croc-mascot";
import { LumiOwlMascot, type LumiOwlMood } from "./lumi-owl-mascot";

/** Starter questions shown before the first message (English i18n keys). */
export const AGENT_SUGGESTIONS = [
  "What is trending in large language models?",
  "Find recent papers on federated learning",
  "Create a project on Vietnamese RAG and add 3 relevant papers",
  "Summarize my Library",
];

/** Starter prompts of the operations assistant, used on the admin dashboard and in the launcher on admin pages (English i18n keys). */
export const ADMIN_AGENT_SUGGESTIONS = [
  "Create today's operations report",
  "Explain the current alerts and what to fix first",
  "Which workers are down, since when, and have they restarted?",
  "Why are background jobs failing, and what should I retry?",
  "Is anything stuck in reports, gap analyses or AI runs?",
  "User and AI activity trend for the last 7 days",
  "Recent AI failures and how to fix them",
] as const;

/** Short, human labels for the tools the agent used (English i18n keys). */
const TOOL_LABELS: Record<string, string> = {
  search_papers: "Searched papers", get_trends: "Checked trends", count_papers: "Counted papers", get_paper: "Read a paper",
  list_my_bookmarks: "Read your Library", list_my_projects: "Read your projects", list_my_reports: "Read your reports",
  list_my_notifications: "Read notifications", open_page: "Prepared a link", remember: "Saved to memory",
  search_communities: "Searched communities", list_forum_categories: "Read forum categories", search_forum_posts: "Searched the forum",
  admin_platform_overview: "Platform overview", admin_early_warnings: "Early warnings", admin_recent_failures: "Recent failures",
  admin_activity_trend: "Activity trend",
  admin_worker_status: "Checked workers", admin_queue_status: "Checked job queues", admin_failed_jobs: "Read failed jobs",
  admin_stuck_work: "Looked for stuck work", admin_ai_operations: "Read AI operations", admin_audit_logs: "Read audit logs",
  admin_moderation_queue: "Read moderation backlog", admin_find_users: "Looked up accounts",
};

const ACTION_ICONS: Record<string, LucideIcon> = {
  add_bookmark: Bookmark, remove_bookmark: BookmarkMinus, mark_all_notifications_read: CheckCheck, create_report: FileText,
  add_paper_to_project: FolderPlus, create_project: FolderPlus, update_project: FolderPen, analyze_research_gaps: Radar,
  join_community: UserPlus, create_forum_post: MessagesSquare, comment_on_forum_post: MessageSquareReply,
  admin_retry_failed_jobs: RotateCcw, admin_pause_queue: Pause, admin_resume_queue: Play, admin_clean_failed_jobs: Trash2,
  admin_trigger_backlog: Zap, admin_retry_ai_run: RotateCcw, admin_cancel_ai_run: Ban, admin_set_account_status: UserCog,
  admin_revoke_sessions: LogOut,
};

const STATUS_STYLE: Record<AgentAction["status"], { label: string; badge: string; card: string }> = {
  PENDING: { label: "Waiting for your confirmation", badge: "bg-apricot-soft text-apricot", card: "border-primary/25 bg-card" },
  CONFIRMED: { label: "Done", badge: "bg-teal-soft text-teal", card: "border-teal/25 bg-card" },
  REJECTED: { label: "Cancelled", badge: "bg-surface-3 text-muted-foreground", card: "border-border opacity-80" },
  FAILED: { label: "Failed", badge: "bg-destructive/10 text-destructive", card: "border-destructive/30" },
  EXPIRED: { label: "Expired", badge: "bg-surface-3 text-muted-foreground", card: "border-border opacity-80" },
};

export function AgentAvatar({
  mascot = "owl",
  mood = "reading",
  staticOnly = false,
  className,
}: {
  mascot?: LumiMascotVariant;
  mood?: LumiOwlMood;
  staticOnly?: boolean;
  className?: string;
}) {
  const Mascot = mascot === "croc" ? LumiCrocMascot : LumiOwlMascot;
  return (
    <span
      className={cn(
        "relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2 p-0.5",
        className,
      )}
      aria-hidden="true"
    >
      <Mascot
        mood={mood}
        size="sm"
        staticOnly={staticOnly}
        className="h-full w-full"
      />
    </span>
  );
}

function ActionCard({ action, conversationId }: { action: AgentAction; conversationId: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const resolve = useMutation({
    mutationFn: (decision: "confirm" | "reject") => (decision === "confirm" ? agentApi.confirm(action.id) : agentApi.reject(action.id)),
    onSuccess: () => { setError(""); void queryClient.invalidateQueries({ queryKey: agentKeys.conversation(conversationId) }); },
    onError: (err) => setError(agentErrorMessage(err)),
  });
  const pending = action.status === "PENDING";
  const style = STATUS_STYLE[action.status];
  const Icon = ACTION_ICONS[action.toolName] ?? Wrench;
  return (
    <div className={cn("mt-3 overflow-hidden rounded-xl border shadow-glass", style.card)}>
      <div className="flex items-start gap-3 p-3">
        <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", pending ? "bg-primary-soft text-primary" : "bg-surface-3 text-muted-foreground")}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium leading-snug text-foreground" data-no-i18n>{action.summary}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <span className={cn("rounded-full px-2 py-0.5 font-medium", style.badge)}>{t(style.label)}</span>
            {action.resultMessage && <span className="text-muted-foreground" data-no-i18n>{action.resultMessage}</span>}
          </div>
          {error && <p role="alert" className="mt-1.5 text-xs text-destructive">{error}</p>}
        </div>
      </div>
      {(pending || (action.status === "CONFIRMED" && action.resultPath)) && (
        <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-surface-2/80 px-3 py-2">
          {pending && <>
            <Button size="sm" variant="ghost" className="h-7 rounded-md px-2.5 text-xs" disabled={resolve.isPending} onClick={() => resolve.mutate("reject")}>
              <X className="mr-1 h-3.5 w-3.5" />{t("Cancel")}
            </Button>
            <Button size="sm" className="h-7 rounded-md px-3 text-xs" disabled={resolve.isPending} onClick={() => resolve.mutate("confirm")}>
              {resolve.isPending && resolve.variables === "confirm" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}{t("Confirm")}
            </Button>
          </>}
          {action.status === "CONFIRMED" && action.resultPath && (
            <Button size="sm" variant="outline" className="h-7 rounded-md px-2.5 text-xs" onClick={() => navigate(action.resultPath!)}>
              {t("Open")}<ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={t("Copy answer")}
      title={t("Copy answer")}
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }); }}
      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {copied ? <Check className="h-3 w-3 text-teal" /> : <Copy className="h-3 w-3" />}
      <span>{t(copied ? "Copied" : "Copy")}</span>
    </button>
  );
}

const PROSE = cn(
  "break-words text-[0.875rem] leading-[1.6] text-foreground",
  "[&_p+p]:mt-2.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5",
  "[&_h1]:mb-1.5 [&_h1]:mt-3 [&_h1]:text-[0.95rem] [&_h1]:font-semibold [&_h2]:mb-1.5 [&_h2]:mt-3 [&_h2]:text-[0.9rem] [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:mt-2.5 [&_h3]:font-semibold",
  "[&_strong]:font-semibold [&_a]:font-medium [&_a]:text-primary [&_a]:underline-offset-2 hover:[&_a]:underline",
  "[&_code]:rounded [&_code]:bg-surface-3 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.78rem] [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-border [&_pre]:bg-surface-2 [&_pre]:p-3",
  "[&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_table]:text-[0.8rem] [&_th]:border-b [&_th]:bg-surface-2 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_td]:border-b [&_td]:px-2.5 [&_td]:py-1.5",
  "[&_blockquote]:border-l-2 [&_blockquote]:border-primary/40 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_hr]:my-3",
);

export function MessageBubble({
  message,
  onNavigate,
  mascot = "owl",
  speaking = false,
}: {
  message: AgentMessage;
  onNavigate: () => void;
  mascot?: LumiMascotVariant;
  speaking?: boolean;
}) {
  const { t } = useI18n();
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div
          className="max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-[0.875rem] leading-relaxed text-primary-foreground"
          data-no-i18n
        >
          {message.content}
        </div>
      </div>
    );
  }
  const metadata = message.metadata;
  const tools = (metadata?.toolsUsed ?? []).filter((name) => TOOL_LABELS[name]);
  return (
    <div className="group flex gap-2.5">
      <AgentAvatar
        mascot={mascot}
        mood={speaking ? "speaking" : "reading"}
        staticOnly={!speaking}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        {!!tools.length && (
          <div className="mb-1.5 flex flex-wrap items-center gap-1">
            <Activity className="h-3 w-3 text-teal" aria-hidden="true" />
            {tools.map((name) => (
              <span key={name} className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                {t(TOOL_LABELS[name]!)}
              </span>
            ))}
          </div>
        )}
        <div className={PROSE} data-no-i18n>
          <Markdown remarkPlugins={[remarkGfm]} components={{
            a: ({ href, children }) => href?.startsWith("/") ? <Link to={href} onClick={onNavigate}>{children}</Link> : <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
            table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
          }}>{message.content}</Markdown>
        </div>
        {!!metadata?.papers?.length && (
          <div className="mt-2.5 overflow-hidden rounded-xl border border-border bg-card">
            {metadata.papers.slice(0, 6).map((paper) => (
              <Link
                key={paper.id}
                to={`/papers/${paper.id}`}
                onClick={onNavigate}
                title={paper.title}
                className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs transition-colors last:border-b-0 hover:bg-surface-2"
                data-no-i18n
              >
                <FileText className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{paper.title}</span>
                {paper.year ? <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{paper.year}</span> : null}
                <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ))}
          </div>
        )}
        {!!metadata?.navigation?.length && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {metadata.navigation.map((link) => (
              <Link
                key={link.path}
                to={link.path}
                onClick={onNavigate}
                className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary-soft/60 px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft"
                data-no-i18n
              >
                {link.label}<ArrowUpRight className="h-3 w-3" />
              </Link>
            ))}
          </div>
        )}
        {message.actions.map((action) => <ActionCard key={action.id} action={action} conversationId={message.conversationId} />)}
        <div className="mt-1.5 flex items-center gap-2 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
          <CopyButton text={message.content} />
          {!!metadata?.memoriesUsed && (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Brain className="h-3 w-3 text-teal" aria-hidden="true" />
              {t("Personalized with your memory")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
