import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  FileText,
  FolderGit2,
  MessageSquare,
  RefreshCw,
  Server,
  ShieldAlert,
  UserCheck,
  Users,
} from "lucide-react";
import { isAdminSystemRole } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AdminErrorPanel,
  AdminStatusBadge,
  adminApi,
  useAdminOpsAlerts,
  useAdminStats,
} from "@/features/admin";
import { AdminAiOps } from "@/features/admin/components/admin-ai-ops";
import { useCurrentUser } from "@/features/auth";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { formatNumber } from "@/utils";

function fmtCount(value: number | null | undefined, isVi: boolean): string {
  if (value === null || value === undefined) return isVi ? "Không rõ" : "Unavailable";
  return formatNumber(value);
}

export function AdminHomePage() {
  const { language } = useI18n();
  const isVi = language === "vi";
  const lang = isVi ? "vi" : "en";
  const queryClient = useQueryClient();
  const { data: me } = useCurrentUser();
  const isAdmin = isAdminSystemRole(me?.user?.systemRole);
  const { data, isLoading, isError, isFetching, refetch } = useAdminStats(isAdmin, 60_000);
  const opsAlerts = useAdminOpsAlerts(lang, isAdmin);
  const [recheckingAlerts, setRecheckingAlerts] = useState(false);

  /** Bypasses the server's 30 s snapshot cache, so a problem that was just fixed disappears at once. */
  async function recheckAlerts() {
    setRecheckingAlerts(true);
    try {
      const fresh = await adminApi.getOpsAlerts(lang, true);
      queryClient.setQueryData(["admin", me?.user?.id ?? "anon", "ops-alerts", lang], fresh);
    } catch {
      void opsAlerts.refetch();
    } finally {
      setRecheckingAlerts(false);
    }
  }

  // A backend built before the current /admin/stats contract (e.g. a stale
  // Docker image) answers without these sections; say so instead of crashing.
  const staleBackend = Boolean(data) && !isCurrentAdminStats(data);
  const title = isVi ? "Trung tâm vận hành" : "Operations center";

  if ((isError && !data) || staleBackend) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        </header>
        <AdminErrorPanel
          title={isVi ? "Không thể tải thống kê tổng quan" : "Unable to load admin overview"}
          message={staleBackend
            ? (isVi
              ? "Backend đang chạy phiên bản cũ hơn giao diện, nên /admin/stats thiếu dữ liệu. Hãy build lại backend (docker compose up -d --build backend)."
              : "The backend is older than this web build, so /admin/stats is missing sections. Rebuild the backend (docker compose up -d --build backend).")
            : (isVi
              ? "Yêu cầu đến /admin/stats thất bại. Hệ thống không hiển thị số liệu giả định."
              : "The request to /admin/stats failed. No placeholder numbers are displayed.")}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      </div>
    );
  }

  const attentionItems = [
    { key: "verifications", label: isVi ? "Xác minh học thuật chờ duyệt" : "Pending verifications", count: data?.attention.pendingVerifications, to: "/admin/academic-verifications", icon: UserCheck },
    { key: "papers", label: isVi ? "Yêu cầu bài báo chờ duyệt" : "Pending paper requests", count: data?.attention.pendingPaperRequests, to: "/admin/papers", icon: FileText },
    { key: "reports", label: isVi ? "Báo cáo vi phạm đang mở" : "Open moderation reports", count: data?.attention.openModerationReports, to: "/admin/trust-safety?tab=reports&status=open", icon: ShieldAlert },
    { key: "appeals", label: isVi ? "Khiếu nại chưa giải quyết" : "Pending appeals", count: data?.attention.pendingAppeals, to: "/admin/trust-safety?tab=appeals", icon: MessageSquare },
    { key: "failedAi", label: isVi ? "Tác vụ AI thất bại" : "Failed AI runs", count: data?.attention.failedAiRuns, to: "/admin/ai-jobs?status=failed", icon: Cpu },
    { key: "staleAi", label: isVi ? "Tác vụ AI bị treo / quá hạn" : "Stale AI jobs", count: data?.attention.staleAiJobs, to: "/admin/pipeline", icon: Clock },
    { key: "failedQueueJobs", label: isVi ? "Job nền thất bại (hết lượt thử)" : "Failed background jobs", count: data?.attention.failedQueueJobs, to: "/admin/pipeline", icon: AlertTriangle },
    { key: "failedSync", label: isVi ? "Lượt đồng bộ OpenAlex lỗi" : "Failed OpenAlex sync runs", count: data?.attention.failedSyncRuns, to: "/admin/sync", icon: RefreshCw },
    { key: "workers", label: isVi ? "Worker mất nhịp / quá hạn" : "Stale or missing workers", count: data?.attention.unhealthyWorkers, to: "/admin/workers", icon: Server },
  ];
  // Only queues with work are listed; an unavailable count stays visible so a failed query never looks like zero.
  const openItems = attentionItems.filter((item) => item.count === null || (typeof item.count === "number" && item.count > 0));

  const kpis: Array<{ key: string; to?: string; icon: typeof Users; tone: string; label: string; value: string; sub: string }> = [
    {
      key: "users", to: "/admin/users", icon: Users, tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
      label: isVi ? "Người dùng" : "Users", value: fmtCount(data?.users.total, isVi),
      sub: data ? `${formatNumber(data.users.byStatus.ACTIVE)} ${isVi ? "đang hoạt động" : "active"}` : "",
    },
    {
      key: "projects", icon: FolderGit2, tone: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
      label: isVi ? "Dự án đang chạy" : "Active projects", value: fmtCount(data?.projects?.active, isVi),
      sub: data?.projects ? `${formatNumber(data.projects.total)} ${isVi ? "dự án" : "total"}` : "",
    },
    {
      key: "ai", to: "/admin/ai-jobs", icon: Cpu, tone: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
      label: isVi ? "Tác vụ AI" : "AI runs", value: fmtCount(data?.aiOperations?.totalAiRuns, isVi),
      sub: data?.aiOperations ? `${formatNumber(data.aiOperations.totalReports)} ${isVi ? "báo cáo" : "reports"} · ${formatNumber(data.aiOperations.totalResearchGaps)} ${isVi ? "khoảng trống" : "gaps"}` : "",
    },
    {
      key: "corpus", to: "/admin/papers", icon: Database, tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      label: isVi ? "Bài báo trong corpus" : "Papers in corpus", value: fmtCount(data?.corpus?.totalPapers, isVi),
      sub: data?.corpus ? `${formatNumber(data.corpus.analyzablePapers)} ${isVi ? "đủ điều kiện phân tích" : "analyzable"}` : "",
    },
  ];

  const deps = data?.systemHealth.dependencies;
  const checkedAt = data?.systemHealth.checkedAt
    ? new Date(data.systemHealth.checkedAt).toLocaleString(isVi ? "vi-VN" : "en-US")
    : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {isVi
              ? "Giám sát trực tiếp, cảnh báo sớm và trợ lý AI cho quản trị viên."
              : "Live monitoring, early warnings and an AI assistant for administrators."}
            {checkedAt ? ` · ${isVi ? "Cập nhật" : "Updated"}: ${checkedAt}` : ""}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => { void refetch(); void opsAlerts.refetch(); }}
          disabled={isFetching}
          className="gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} aria-hidden="true" />
          <span>{isVi ? "Làm mới" : "Refresh"}</span>
        </Button>
      </header>

      {/* Partial Failure Notice (honest reporting — never coerce failed queries into 0) */}
      {data?.unavailableSections && data.unavailableSections.length > 0 ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {isVi ? "Một số nguồn dữ liệu tạm thời không truy vấn được" : "Some telemetry sections could not be queried"}
            </p>
            <p className="mt-0.5 opacity-90">
              {isVi ? "Các mục bị ảnh hưởng được đánh dấu Không rõ thay vì hiển thị 0: " : "Affected sections are marked Unavailable instead of zero: "}
              <span className="font-mono">{data.unavailableSections.join(", ")}</span>
            </p>
          </div>
        </div>
      ) : null}

      <AdminAiOps
        alerts={opsAlerts.data}
        loading={opsAlerts.isLoading}
        error={opsAlerts.isError}
        refreshing={recheckingAlerts || opsAlerts.isFetching}
        onRefresh={() => void recheckAlerts()}
      />

      {/* Key metrics */}
      <section aria-label={isVi ? "Chỉ số chính" : "Key metrics"} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(({ key, to, icon: Icon, tone, label, value, sub }) => {
          const body = (
            <>
              <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}><Icon className="h-5 w-5" aria-hidden="true" /></span>
              <div className="min-w-0">
                <p className="truncate text-[11px] font-medium text-muted-foreground">{label}</p>
                <div className="text-xl font-bold tabular-nums text-foreground">{isLoading ? <Skeleton className="h-6 w-14" /> : value}</div>
                {sub ? <p className="truncate text-[11px] text-muted-foreground">{sub}</p> : null}
              </div>
            </>
          );
          const className = "flex items-center gap-3 rounded-xl border bg-[hsl(var(--content-bg))] p-3.5 shadow-glass";
          return to
            ? <Link key={key} to={to} className={cn(className, "transition-colors hover:bg-muted/30")}>{body}</Link>
            : <div key={key} className={className}>{body}</div>;
        })}
      </section>

      {/* Work queues that need an admin */}
      <section aria-labelledby="attention-heading" className="space-y-2.5">
        <h2 id="attention-heading" className="text-sm font-bold tracking-tight text-foreground">
          {isVi ? "Hàng đợi cần xử lý" : "Queues needing attention"}
        </h2>
        {isLoading ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}</div>
        ) : openItems.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {isVi ? "Không có hàng đợi nào cần xử lý." : "All queues are clear."}
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {openItems.map(({ key, label, count, to, icon: Icon }) => {
              const unavailable = count === null;
              return (
                <Link key={key} to={to} className={cn(
                  "group flex items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors hover:bg-muted/40",
                  unavailable ? "border-dashed bg-[hsl(var(--content-bg))]" : "border-amber-500/35 bg-amber-500/[0.04]",
                )}>
                  <Icon className={cn("h-4 w-4 shrink-0", unavailable ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400")} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{label}</span>
                  {unavailable ? (
                    <span className="text-[11px] font-semibold text-muted-foreground">{isVi ? "Không khả dụng" : "Unavailable"}</span>
                  ) : (
                    <span className="text-base font-bold tabular-nums text-amber-700 dark:text-amber-300">{formatNumber(count as number)}</span>
                  )}
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Operational Health */}
        <section aria-labelledby="health-heading" className="space-y-4 rounded-xl border bg-[hsl(var(--content-bg))] p-5 shadow-glass lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 id="health-heading" className="text-sm font-bold text-foreground">
                {isVi ? "Tình trạng hệ thống" : "System health"}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {data?.systemHealth ? <AdminStatusBadge status={data.systemHealth.overall} /> : null}
              <Link to="/admin/workers" className="text-xs font-semibold text-primary hover:underline">
                {isVi ? "Xem Workers" : "View Workers"}
              </Link>
            </div>
          </div>

          {isLoading || !deps ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-lg" />)}
            </div>
          ) : (
            <div className="grid gap-2.5 text-xs sm:grid-cols-2">
              <DependencyRow title="API" status={deps.api.status} detail={deps.api.detail ?? (isVi ? "Phản hồi bình thường" : "Responding")} />
              <DependencyRow
                title="PostgreSQL"
                status={deps.database.status}
                detail={deps.database.latencyMs !== null && deps.database.latencyMs !== undefined ? `${deps.database.latencyMs} ms` : (deps.database.detail ?? "—")}
              />
              <DependencyRow
                title="Redis / BullMQ"
                status={deps.redis.status}
                detail={deps.redis.status === "healthy" && deps.redis.latencyMs !== null && deps.redis.latencyMs !== undefined ? `${deps.redis.latencyMs} ms` : (deps.redis.detail ?? "—")}
              />
              <DependencyRow
                title={isVi ? "Đội ngũ Worker" : "Worker Fleet"}
                status={deps.workers.status}
                detail={deps.workers.detail ?? `${deps.workers.alive}/${deps.workers.expected} alive`}
              />
              <DependencyRow
                title={isVi ? "Kết nối AI sinh nội dung" : "AI Generation Provider"}
                status={deps.aiProvider.status}
                detail={deps.aiProvider.name ? `${deps.aiProvider.name} · ${deps.aiProvider.fastModel ?? "—"}` : (isVi ? "Chưa cấu hình" : "Not configured")}
              />
              <DependencyRow
                title={isVi ? "Kết nối Embedding" : "Embedding Provider"}
                status={deps.embeddingProvider.status}
                detail={deps.embeddingProvider.name
                  ? `${deps.embeddingProvider.name} · ${deps.embeddingProvider.model ?? "—"} (${deps.embeddingProvider.dimensions ?? "—"}d)`
                  : (isVi ? "Chưa cấu hình" : "Not configured")}
              />
            </div>
          )}
        </section>

        {/* Research Data Readiness */}
        <section aria-labelledby="corpus-heading" className="space-y-4 rounded-xl border bg-[hsl(var(--content-bg))] p-5 shadow-glass lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <h2 id="corpus-heading" className="text-sm font-bold text-foreground">
                {isVi ? "Độ sẵn sàng dữ liệu" : "Data readiness"}
              </h2>
            </div>
            <Link to="/admin/pipeline" className="text-xs font-semibold text-primary hover:underline">Pipeline</Link>
          </div>

          {isLoading ? (
            <Skeleton className="h-32 w-full rounded-lg" />
          ) : data?.corpus ? (
            <div className="space-y-4 text-xs">
              <CoverageBar
                label={isVi ? "Độ phủ embedding" : "Embedding coverage"}
                numerator={data.corpus.embeddedPapers}
                denominator={data.corpus.analyzablePapers}
                pct={data.corpus.embeddingCoveragePct}
              />
              <CoverageBar
                label={isVi ? "Độ phủ phân tích AI" : "AI analysis coverage"}
                numerator={data.corpus.aiAnalyzedPapers}
                denominator={data.corpus.analyzablePapers}
                pct={data.corpus.aiAnalysisCoveragePct}
              />
              {data.sync.latestRun ? (
                <Link to="/admin/sync" className="block space-y-1 rounded-lg border bg-muted/20 p-3 transition-colors hover:bg-muted/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{isVi ? "Đồng bộ OpenAlex gần nhất" : "Latest OpenAlex sync"}</span>
                    <AdminStatusBadge status={data.sync.latestRun.status} />
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {data.sync.latestRun.searchText || "—"} · +{formatNumber(data.sync.latestRun.totalInserted)} · {new Date(data.sync.latestRun.startedAt).toLocaleString(isVi ? "vi-VN" : "en-US")}
                  </p>
                </Link>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {isVi ? "Chưa có dữ liệu sẵn sàng từ pipeline." : "Pipeline corpus telemetry is currently unavailable."}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}


function DependencyRow({ title, status, detail }: { title: string; status: string; detail: string }) {
  return (
    <div className="flex items-start justify-between gap-2 rounded-lg border bg-muted/20 p-3">
      <div className="min-w-0 space-y-0.5">
        <p className="font-semibold text-foreground truncate">{title}</p>
        <p className="text-[11px] text-muted-foreground truncate" title={detail}>{detail}</p>
      </div>
      <AdminStatusBadge status={status} className="shrink-0" />
    </div>
  );
}

function CoverageBar({
  label,
  numerator,
  denominator,
  pct,
}: {
  label: string;
  numerator: number;
  denominator: number;
  pct: number;
}) {
  const safePct = Math.min(100, Math.max(0, pct));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground">{label}</span>
        <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
          {formatNumber(numerator)} / {formatNumber(denominator)} ({safePct}%)
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${safePct}%` }} />
      </div>
    </div>
  );
}

/** True when the payload has the sections this page renders (current /admin/stats contract). */
export function isCurrentAdminStats(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const stats = value as Record<string, unknown>;
  return ["attention", "corpus", "projects", "systemHealth", "aiOperations"].every((key) => stats[key] && typeof stats[key] === "object")
    && Array.isArray(stats.unavailableSections);
}
