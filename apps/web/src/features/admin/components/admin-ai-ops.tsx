import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertOctagon, AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronRight, Info, MessageSquarePlus, PanelLeft, RefreshCw, Sparkles,
} from "lucide-react";
import type { AdminOpsAlert, AdminOpsAlerts, AdminOpsSeverity, AdminOpsWindow } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/utils/cn";
import { formatNumber } from "@/utils";
import { useI18n } from "@/i18n";
import { useAgentChat } from "@/features/agent/hooks/use-agent-chat";
import { AgentAvatar } from "@/features/agent/components/agent-message";
import { AgentComposer, AgentThread, AgentWelcome, type AgentComposerHandle } from "@/features/agent/components/agent-conversation";
import { AgentPersonaPicker } from "@/features/agent/components/agent-persona-picker";
import { AgentSessionDrawer } from "@/features/agent/components/agent-sessions";

const ADMIN_CONVERSATION_KEY = "lumigap.agent.adminConversation";

/** Starter prompts of the operations assistant (English i18n keys). */
export const ADMIN_AGENT_SUGGESTIONS = [
  "Create today's operations report",
  "Explain the current alerts and what to fix first",
  "User and AI activity trend for the last 7 days",
  "Recent AI failures and how to fix them",
] as const;

const SEVERITY: Record<AdminOpsSeverity, { icon: typeof Info; row: string; icon_: string; chip: string; vi: string; en: string }> = {
  critical: {
    icon: AlertOctagon, row: "border-rose-500/30 bg-rose-500/[0.04]", icon_: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
    chip: "bg-rose-500/10 text-rose-700 dark:text-rose-300", vi: "Nghiêm trọng", en: "Critical",
  },
  warning: {
    icon: AlertTriangle, row: "border-amber-500/30 bg-amber-500/[0.04]", icon_: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    chip: "bg-amber-500/10 text-amber-800 dark:text-amber-300", vi: "Cảnh báo", en: "Warning",
  },
  info: {
    icon: Info, row: "border-border bg-muted/20", icon_: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
    chip: "bg-blue-500/10 text-blue-700 dark:text-blue-300", vi: "Thông tin", en: "Info",
  },
};

const OVERALL = {
  ok: { vi: "Hệ thống ổn định", en: "All systems normal", tone: "from-emerald-500/15 to-emerald-500/0 text-emerald-700 dark:text-emerald-300", icon: CheckCircle2 },
  warning: { vi: "Cần theo dõi", en: "Needs attention", tone: "from-amber-500/15 to-amber-500/0 text-amber-800 dark:text-amber-300", icon: AlertTriangle },
  critical: { vi: "Có sự cố nghiêm trọng", en: "Critical issues", tone: "from-rose-500/15 to-rose-500/0 text-rose-700 dark:text-rose-300", icon: AlertOctagon },
} as const;

function SignalTile({ label, window, badWhenUp }: { label: string; window: AdminOpsWindow; badWhenUp: boolean }) {
  const delta = window.last24h - window.previous24h;
  const up = delta > 0;
  const tone = delta === 0 ? "text-muted-foreground" : up === badWhenUp ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400";
  const Arrow = up ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="min-w-0 rounded-lg border bg-background/60 px-3 py-2">
      <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <span className="text-base font-bold tabular-nums text-foreground">{formatNumber(window.last24h)}</span>
        {delta !== 0 && <span className={cn("flex items-center text-[11px] font-medium tabular-nums", tone)}><Arrow className="h-3 w-3" />{formatNumber(Math.abs(delta))}</span>}
      </div>
    </div>
  );
}

function AlertRow({ alert, isVi, onAsk }: { alert: AdminOpsAlert; isVi: boolean; onAsk: (alert: AdminOpsAlert) => void }) {
  const style = SEVERITY[alert.severity];
  const Icon = style.icon;
  return (
    <li className={cn("flex items-start gap-3 rounded-xl border p-3", style.row)}>
      <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", style.icon_)}><Icon className="h-4 w-4" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-sm font-semibold text-foreground" data-no-i18n>{alert.title}</p>
          <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", style.chip)}>{isVi ? style.vi : style.en}</span>
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground" data-no-i18n>{alert.detail}</p>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          <button type="button" onClick={() => onAsk(alert)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <Sparkles className="h-3 w-3" aria-hidden="true" />{isVi ? "Hỏi AI cách xử lý" : "Ask AI what to do"}
          </button>
          {alert.link && (
            <Link to={alert.link} className="inline-flex items-center gap-0.5 font-medium text-muted-foreground hover:text-foreground">
              {isVi ? "Mở trang" : "Open page"}<ChevronRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Admin AI operations: rule-based early warnings from live telemetry, next to an operations assistant that can read the
 * same data (admin-only agent tools) to write reports and explain alerts.
 */
export function AdminAiOps({ alerts, loading, error, refreshing, onRefresh }: {
  alerts: AdminOpsAlerts | undefined;
  loading: boolean;
  error: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const chat = useAgentChat(ADMIN_CONVERSATION_KEY);
  const { reset, setConversationId } = chat;
  const composerRef = useRef<AgentComposerHandle>(null);
  const [showSessions, setShowSessions] = useState(false);
  const overall = alerts ? OVERALL[alerts.overall] : null;
  const OverallIcon = overall?.icon ?? Sparkles;
  const counts = alerts?.alerts.reduce<Record<AdminOpsSeverity, number>>((acc, item) => ({ ...acc, [item.severity]: acc[item.severity] + 1 }), { critical: 0, warning: 0, info: 0 });

  const startNewChat = useCallback(() => {
    reset();
    setShowSessions(false);
    composerRef.current?.focus();
  }, [reset]);

  function askAbout(alert: AdminOpsAlert) {
    setShowSessions(false);
    chat.submit(isVi
      ? `Giải thích cảnh báo "${alert.title}" (${alert.detail}): nguyên nhân có thể là gì, mức độ khẩn cấp và các bước xử lý cụ thể.`
      : `Explain the alert "${alert.title}" (${alert.detail}): the likely cause, how urgent it is and the concrete steps to fix it.`);
  }

  return (
    <section aria-labelledby="ai-ops-heading" className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Early warnings */}
      <div className="flex min-h-[420px] flex-col overflow-hidden rounded-2xl border bg-[hsl(var(--content-bg))] shadow-glass xl:col-span-7">
        <div className={cn("flex items-center gap-3 border-b bg-gradient-to-r px-4 py-3", overall?.tone ?? "from-muted/40 to-transparent")}>
          <OverallIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 id="ai-ops-heading" className="text-sm font-bold text-foreground">{isVi ? "Giám sát & cảnh báo sớm" : "Monitoring & early warnings"}</h2>
            <p className="truncate text-[11px] text-muted-foreground">
              {overall ? (isVi ? overall.vi : overall.en) : (isVi ? "Đang đánh giá…" : "Evaluating…")}
              {alerts ? ` · ${isVi ? "Cập nhật" : "Updated"} ${new Date(alerts.generatedAt).toLocaleTimeString(isVi ? "vi-VN" : "en-US")}` : ""}
            </p>
          </div>
          {counts && (counts.critical + counts.warning) > 0 && (
            <div className="hidden items-center gap-1.5 text-[11px] font-semibold sm:flex">
              {counts.critical > 0 && <span className={cn("rounded-full px-2 py-0.5", SEVERITY.critical.chip)}>{counts.critical} {isVi ? "nghiêm trọng" : "critical"}</span>}
              {counts.warning > 0 && <span className={cn("rounded-full px-2 py-0.5", SEVERITY.warning.chip)}>{counts.warning} {isVi ? "cảnh báo" : "warning"}</span>}
            </div>
          )}
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={onRefresh} disabled={refreshing}
            aria-label={isVi ? "Đánh giá lại cảnh báo" : "Re-check alerts"} title={isVi ? "Đánh giá lại cảnh báo" : "Re-check alerts"}>
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
          </Button>
        </div>

        {alerts && (
          <div className="grid grid-cols-2 gap-2 border-b px-4 py-3 sm:grid-cols-5">
            <SignalTile label={isVi ? "Lỗi AI (24h)" : "AI failures (24h)"} window={alerts.signals.failedAiWork} badWhenUp />
            <SignalTile label={isVi ? "Đăng ký mới" : "New sign-ups"} window={alerts.signals.signups} badWhenUp={false} />
            <SignalTile label={isVi ? "Người dùng hoạt động" : "Active users"} window={alerts.signals.activeUsers} badWhenUp={false} />
            <SignalTile label={isVi ? "Báo cáo vi phạm" : "Content reports"} window={alerts.signals.contentReports} badWhenUp />
            <SignalTile label={isVi ? "Agent thao tác lỗi" : "Agent action errors"} window={alerts.signals.failedAgentActions} badWhenUp />
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="space-y-2.5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}</div>
          ) : error && !alerts ? (
            <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-700 dark:text-rose-300">
              {isVi ? "Không tải được cảnh báo sớm. Thử làm mới hoặc kiểm tra backend." : "Could not load early warnings. Refresh or check the backend."}
            </p>
          ) : alerts && alerts.alerts.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-6 w-6" /></span>
              <p className="text-sm font-semibold text-foreground">{isVi ? "Không có cảnh báo nào" : "No active alerts"}</p>
              <p className="max-w-xs text-xs text-muted-foreground">{isVi ? "Cơ sở dữ liệu, hàng đợi, worker và nhà cung cấp AI đều hoạt động bình thường." : "Database, queues, workers and AI providers all look healthy."}</p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {alerts?.alerts.map((alert) => <AlertRow key={alert.id} alert={alert} isVi={isVi} onAsk={askAbout} />)}
            </ul>
          )}
        </div>
      </div>

      {/* Operations assistant */}
      <div className="flex h-[580px] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-glass xl:col-span-5">
        <header className="flex shrink-0 items-center gap-1.5 border-b border-border bg-card px-2.5 py-2">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-pressed={showSessions}
            aria-label={t(showSessions ? "Hide sessions" : "Show sessions")}
            title={t(showSessions ? "Hide sessions" : "Show sessions")}
            onClick={() => setShowSessions((value) => !value)}
            className={cn(
              "h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-surface-3 hover:text-foreground",
              showSessions && "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary",
            )}
          >
            <PanelLeft className="h-4 w-4" />
          </Button>

          <button
            type="button"
            onClick={() => setShowSessions((value) => !value)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <AgentAvatar
              mascot="croc"
              mood={chat.sending ? "thinking" : chat.speaking ? "speaking" : chat.error ? "sad" : "idle"}
              className="h-8 w-8"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[13px] font-semibold leading-tight text-foreground">{t("Operations assistant")}</h2>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden="true" />
              </div>
              <p className="truncate text-[11px] leading-tight text-muted-foreground" data-no-i18n>
                {chat.title ?? (isVi ? "Báo cáo, phân tích và cảnh báo bằng AI" : "AI reports, analysis and alerts")}
              </p>
            </div>
          </button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-surface-3 hover:text-foreground"
            aria-label={t("New conversation")}
            title={t("New conversation")}
            onClick={startNewChat}
          >
            <MessageSquarePlus className="h-4 w-4" />
          </Button>
        </header>

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {showSessions && (
            <div className="absolute inset-0 z-20 flex">
              <div className="h-full w-[min(288px,86%)] border-r border-border bg-surface-2 shadow-float">
                <AgentSessionDrawer
                  activeId={chat.conversationId}
                  enabled={showSessions}
                  onSelect={(id) => {
                    setConversationId(id);
                    setShowSessions(false);
                  }}
                  onNewChat={startNewChat}
                  onClose={() => setShowSessions(false)}
                />
              </div>
              <button
                type="button"
                aria-label={t("Hide sessions")}
                onClick={() => setShowSessions(false)}
                className="flex-1 bg-foreground/15 backdrop-blur-[1px] transition-opacity"
              />
            </div>
          )}

          <div className="flex min-w-0 flex-1 flex-col bg-card">
            <AgentThread
              chat={chat}
              assistantKind="admin"
              className="flex-1"
              empty={(
                <AgentWelcome
                  chat={chat}
                  mascot="croc"
                  compact
                  title={t("Operations assistant")}
                  description={t("Ask for a health report, an explanation of an alert or a usage trend. I read live platform data and never change settings.")}
                  suggestions={ADMIN_AGENT_SUGGESTIONS}
                />
              )}
            />
            <div className="border-t border-border bg-card">
              <AgentComposer
                ref={composerRef}
                chat={chat}
                embedded
                maxHeight={120}
                placeholder={t("Ask about platform health, alerts or usage…")}
                toolbarLeft={<AgentPersonaPicker variant="dropdown" side="top" align="start" mascot="croc" />}
                toolbarRight={(
                  <span className="hidden text-[11px] text-muted-foreground/80 sm:inline">
                    {t("Enter to send")}
                  </span>
                )}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
