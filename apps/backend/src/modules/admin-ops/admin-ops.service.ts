import type { AdminOpsAlert, AdminOpsAlerts, AdminOpsSeverity, AdminOpsWindow, AdminStats } from "@trend/shared-types";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { adminService } from "../admin/admin.service.js";
import { redactSensitive } from "../agent/agent.memory.js";

export type OpsLang = "en" | "vi";
const DAY_MS = 24 * 60 * 60_000;
/** The dashboard polls every minute; the same snapshot serves every admin tab and agent call within this window. */
const SNAPSHOT_TTL_MS = 30_000;

type Signals = AdminOpsAlerts["signals"];
let cached: { at: number; stats: AdminStats; signals: Signals } | null = null;

async function windowCount(count: (from: Date, to: Date) => Promise<number>, now: Date): Promise<AdminOpsWindow> {
  const [last24h, previous24h] = await Promise.all([
    count(new Date(now.getTime() - DAY_MS), now),
    count(new Date(now.getTime() - 2 * DAY_MS), new Date(now.getTime() - DAY_MS)),
  ]);
  return { last24h, previous24h };
}

async function collectSignals(now: Date): Promise<Signals> {
  const prisma = getPrisma();
  const between = (from: Date, to: Date) => ({ gte: from, lt: to });
  const [failedAiWork, signups, activeUsers, contentReports, failedAgentActions] = await Promise.all([
    windowCount(async (from, to) => {
      const [runs, reports, gaps] = await Promise.all([
        prisma.aiRun.count({ where: { status: "failed", createdAt: between(from, to) } }),
        prisma.report.count({ where: { status: "failed", createdAt: between(from, to) } }),
        prisma.gapAnalysis.count({ where: { status: "failed", createdAt: between(from, to) } }),
      ]);
      return runs + reports + gaps;
    }, now),
    windowCount((from, to) => prisma.user.count({ where: { createdAt: between(from, to) } }), now),
    windowCount((from, to) => prisma.user.count({ where: { lastLoginAt: between(from, to) } }), now),
    windowCount((from, to) => prisma.contentReport.count({ where: { createdAt: between(from, to) } }), now),
    windowCount((from, to) => prisma.agentAction.count({ where: { status: "FAILED", createdAt: between(from, to) } }), now),
  ]);
  return { failedAiWork, signups, activeUsers, contentReports, failedAgentActions };
}

async function snapshot(force = false) {
  if (!force && cached && Date.now() - cached.at < SNAPSHOT_TTL_MS) return cached;
  const now = new Date();
  const [stats, signals] = await Promise.all([adminService.stats(), collectSignals(now)]);
  cached = { at: Date.now(), stats, signals };
  return cached;
}

/** A clear jump: at least `min` events and `factor` times the previous window (or new activity from zero). */
const spike = (window: AdminOpsWindow, min: number, factor: number) => window.last24h >= min && window.last24h >= factor * Math.max(1, window.previous24h);

/** Deterministic early-warning rules. Exported for tests; every threshold lives here. */
export function evaluateAlerts(stats: AdminStats, signals: Signals, lang: OpsLang = "en"): AdminOpsAlert[] {
  const vi = lang === "vi";
  const alerts: AdminOpsAlert[] = [];
  const add = (id: string, severity: AdminOpsSeverity, title: [string, string], detail: [string, string], value?: number | null, link?: string) =>
    alerts.push({ id, severity, title: vi ? title[1] : title[0], detail: vi ? detail[1] : detail[0], value: value ?? null, link });
  const deps = stats.systemHealth?.dependencies;
  const attention = stats.attention;

  if (deps) {
    if (deps.database.status !== "healthy") add("database.unhealthy", "critical", ["Database is not healthy", "Cơ sở dữ liệu không ổn định"], [deps.database.detail ?? "PostgreSQL probe failed or is slow.", deps.database.detail ?? "Kiểm tra PostgreSQL thất bại hoặc phản hồi chậm."], deps.database.latencyMs ?? null, "/admin/workers");
    if (deps.redis.status !== "healthy") add("redis.unhealthy", "critical", ["Redis / job queue is not healthy", "Redis / hàng đợi tác vụ không ổn định"], ["Background jobs (embeddings, reports, AI) cannot be queued reliably.", "Tác vụ nền (embedding, báo cáo, AI) không thể xếp hàng ổn định."], null, "/admin/pipeline");
    if (deps.workers.status !== "healthy") {
      const none = deps.workers.alive === 0 && deps.workers.expected > 0;
      add("workers.unhealthy", none ? "critical" : "warning", [none ? "No workers are running" : "Some workers are stale or missing", none ? "Không có worker nào đang chạy" : "Một số worker mất nhịp hoặc không chạy"],
        [`${deps.workers.alive}/${deps.workers.expected} alive · ${deps.workers.stale} stale · ${deps.workers.missing} missing.`, `${deps.workers.alive}/${deps.workers.expected} đang chạy · ${deps.workers.stale} mất nhịp · ${deps.workers.missing} không có.`], deps.workers.expected - deps.workers.alive, "/admin/workers");
    }
    // A configured provider reports "unknown" (reachability is only tested on demand), which is not a problem.
    const providerDown = (status: string) => status === "not_configured" || status === "unavailable" || status === "degraded";
    if (providerDown(deps.aiProvider.status)) add("ai_provider.unhealthy", "critical", deps.aiProvider.status === "not_configured"
      ? ["No AI generation provider is configured", "Chưa cấu hình nhà cung cấp AI sinh nội dung"]
      : ["AI generation provider is unavailable", "Nhà cung cấp AI sinh nội dung không khả dụng"],
    [`${deps.aiProvider.name ?? "Not configured"}: reports, gap analysis and the agent will fail.`, `${deps.aiProvider.name ?? "Chưa cấu hình"}: báo cáo, phân tích khoảng trống và trợ lý sẽ lỗi.`], null, "/admin/settings");
    if (providerDown(deps.embeddingProvider.status)) add("embedding_provider.unhealthy", "warning", deps.embeddingProvider.status === "not_configured"
      ? ["No embedding provider is configured", "Chưa cấu hình nhà cung cấp embedding"]
      : ["Embedding provider is unavailable", "Nhà cung cấp embedding không khả dụng"], ["Semantic search and new paper embeddings are degraded.", "Tìm kiếm ngữ nghĩa và embedding bài mới bị ảnh hưởng."], null, "/admin/settings");
  }

  const failed = signals.failedAiWork;
  if (spike(failed, 5, 2)) add("ai_failures.spike", "critical", ["Spike in failed AI work", "Số tác vụ AI lỗi tăng đột biến"], [`${failed.last24h} failed AI runs, reports or gap analyses in 24h (previous 24h: ${failed.previous24h}).`, `${failed.last24h} tác vụ AI, báo cáo hoặc phân tích khoảng trống lỗi trong 24 giờ (24 giờ trước đó: ${failed.previous24h}).`], failed.last24h, "/admin/ai-jobs?status=failed");
  else if (failed.last24h > 0) add("ai_failures.recent", "warning", ["Failed AI work in the last 24h", "Có tác vụ AI lỗi trong 24 giờ qua"], [`${failed.last24h} failed (previous 24h: ${failed.previous24h}).`, `${failed.last24h} tác vụ lỗi (24 giờ trước đó: ${failed.previous24h}).`], failed.last24h, "/admin/ai-jobs?status=failed");

  if ((attention.failedQueueJobs ?? 0) > 0) add("queue.failed_jobs", (attention.failedQueueJobs ?? 0) >= 50 ? "critical" : "warning", ["Background jobs ran out of retries", "Job nền đã hết lượt thử lại"], [`${attention.failedQueueJobs} jobs failed permanently across queues.`, `${attention.failedQueueJobs} job thất bại vĩnh viễn trên các hàng đợi.`], attention.failedQueueJobs, "/admin/pipeline");
  if ((attention.staleAiJobs ?? 0) > 0) add("ai_jobs.stale", "warning", ["AI jobs look stuck", "Tác vụ AI có dấu hiệu bị treo"], [`${attention.staleAiJobs} jobs are running far longer than expected.`, `${attention.staleAiJobs} tác vụ chạy lâu hơn nhiều so với dự kiến.`], attention.staleAiJobs, "/admin/pipeline");
  if (stats.sync?.latestRun?.status === "failed") add("sync.latest_failed", "warning", ["Latest OpenAlex sync failed", "Lượt đồng bộ OpenAlex gần nhất bị lỗi"], [redactSensitive(stats.sync.latestRun.errorMessage ?? "No error message.").slice(0, 200), redactSensitive(stats.sync.latestRun.errorMessage ?? "Không có thông báo lỗi.").slice(0, 200)], null, "/admin/sync");

  if (spike(signals.contentReports, 5, 3)) add("moderation.spike", "warning", ["Surge in content reports", "Báo cáo vi phạm tăng mạnh"], [`${signals.contentReports.last24h} reports in 24h (previous 24h: ${signals.contentReports.previous24h}).`, `${signals.contentReports.last24h} báo cáo trong 24 giờ (24 giờ trước đó: ${signals.contentReports.previous24h}).`], signals.contentReports.last24h, "/admin/trust-safety?tab=reports&status=open");
  if ((attention.openModerationReports ?? 0) >= 10) add("moderation.backlog", "warning", ["Moderation backlog is growing", "Hàng đợi kiểm duyệt đang tồn đọng"], [`${attention.openModerationReports} open reports are waiting for review.`, `${attention.openModerationReports} báo cáo đang chờ xử lý.`], attention.openModerationReports, "/admin/trust-safety?tab=reports&status=open");
  if (spike(signals.signups, 20, 3)) add("signups.spike", "warning", ["Unusual spike in sign-ups", "Lượng đăng ký tăng bất thường"], [`${signals.signups.last24h} new accounts in 24h (previous 24h: ${signals.signups.previous24h}). Check for spam or bot sign-ups.`, `${signals.signups.last24h} tài khoản mới trong 24 giờ (24 giờ trước đó: ${signals.signups.previous24h}). Kiểm tra tài khoản rác hoặc bot.`], signals.signups.last24h, "/admin/users");
  if (signals.failedAgentActions.last24h >= 5) add("agent.failed_actions", "warning", ["Agent actions are failing", "Thao tác của trợ lý AI đang lỗi"], [`${signals.failedAgentActions.last24h} confirmed agent actions failed in 24h.`, `${signals.failedAgentActions.last24h} thao tác đã xác nhận của trợ lý lỗi trong 24 giờ.`], signals.failedAgentActions.last24h, "/admin/audit-logs");

  if ((attention.pendingVerifications ?? 0) >= 20) add("verifications.backlog", "info", ["Academic verifications are piling up", "Yêu cầu xác minh học thuật đang tồn đọng"], [`${attention.pendingVerifications} requests are waiting.`, `${attention.pendingVerifications} yêu cầu đang chờ duyệt.`], attention.pendingVerifications, "/admin/academic-verifications");
  if ((attention.pendingPaperRequests ?? 0) >= 20) add("paper_requests.backlog", "info", ["Paper requests are piling up", "Yêu cầu bài báo đang tồn đọng"], [`${attention.pendingPaperRequests} requests are waiting.`, `${attention.pendingPaperRequests} yêu cầu đang chờ duyệt.`], attention.pendingPaperRequests, "/admin/papers");
  if ((attention.pendingAppeals ?? 0) > 0) add("appeals.pending", "info", ["Appeals waiting for a decision", "Khiếu nại đang chờ quyết định"], [`${attention.pendingAppeals} appeals are open.`, `${attention.pendingAppeals} khiếu nại chưa giải quyết.`], attention.pendingAppeals, "/admin/trust-safety?tab=appeals");
  if (stats.corpus && stats.corpus.analyzablePapers > 0 && stats.corpus.embeddingCoveragePct < 80) add("corpus.embedding_coverage", "info", ["Low embedding coverage", "Độ phủ embedding thấp"], [`Only ${stats.corpus.embeddingCoveragePct}% of analyzable papers have embeddings; semantic search misses the rest.`, `Chỉ ${stats.corpus.embeddingCoveragePct}% bài đủ điều kiện có embedding; tìm kiếm ngữ nghĩa bỏ sót phần còn lại.`], stats.corpus.embeddingCoveragePct, "/admin/pipeline");
  if (stats.unavailableSections?.length) add("telemetry.incomplete", "warning", ["Some metrics could not be read", "Một số chỉ số không đọc được"], [`Unavailable: ${stats.unavailableSections.join(", ")}.`, `Không khả dụng: ${stats.unavailableSections.join(", ")}.`], stats.unavailableSections.length);

  const order: Record<AdminOpsSeverity, number> = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}

export const adminOpsService = {
  async alerts(lang: OpsLang = "en", force = false): Promise<AdminOpsAlerts> {
    const { stats, signals } = await snapshot(force);
    const alerts = evaluateAlerts(stats, signals, lang);
    const overall = alerts.some((alert) => alert.severity === "critical") ? "critical" : alerts.some((alert) => alert.severity === "warning") ? "warning" : "ok";
    return { generatedAt: new Date().toISOString(), overall, alerts, signals };
  },

  /** Compact platform overview for the admin agent (no personal data). */
  async overview() {
    const { stats, signals } = await snapshot();
    const deps = stats.systemHealth?.dependencies;
    return {
      generatedAt: stats.generatedAt,
      users: { total: stats.users.total, byStatus: stats.users.byStatus, byAcademicRole: stats.users.byAcademicRole, unverifiedEmail: stats.users.unverifiedEmail },
      activity24h: signals,
      projects: stats.projects, communities: stats.communities, papers: stats.papers, reports: stats.reports, gaps: stats.gaps,
      attention: stats.attention,
      aiOperations: stats.aiOperations,
      corpus: stats.corpus,
      health: deps ? {
        overall: stats.systemHealth.overall,
        database: deps.database.status, redis: deps.redis.status,
        workers: { status: deps.workers.status, alive: deps.workers.alive, expected: deps.workers.expected, stale: deps.workers.stale, missing: deps.workers.missing },
        aiProvider: { status: deps.aiProvider.status, name: deps.aiProvider.name, fastModel: deps.aiProvider.fastModel },
        embeddingProvider: { status: deps.embeddingProvider.status, name: deps.embeddingProvider.name },
      } : null,
      latestSync: stats.sync?.latestRun ? { status: stats.sync.latestRun.status, startedAt: stats.sync.latestRun.startedAt, inserted: stats.sync.latestRun.totalInserted } : null,
      unavailableSections: stats.unavailableSections,
    };
  },

  /** Most recent failed AI runs, reports and gap analyses, with redacted error messages. */
  async recentFailures(limit = 15) {
    const prisma = getPrisma();
    const take = Math.min(30, Math.max(1, limit));
    const [runs, reports, gaps] = await Promise.all([
      prisma.aiRun.findMany({ where: { status: "failed" }, orderBy: { createdAt: "desc" }, take, select: { id: true, jobType: true, errorCode: true, errorMessage: true, createdAt: true } }),
      prisma.report.findMany({ where: { status: "failed" }, orderBy: { createdAt: "desc" }, take, select: { id: true, errorMessage: true, createdAt: true } }),
      prisma.gapAnalysis.findMany({ where: { status: "failed" }, orderBy: { createdAt: "desc" }, take, select: { id: true, errorMessage: true, createdAt: true } }),
    ]);
    const clean = (message: string | null) => (message ? redactSensitive(message).slice(0, 300) : null);
    return [
      ...runs.map((row) => ({ kind: `ai_run:${row.jobType}`, id: row.id, error: clean([row.errorCode, row.errorMessage].filter(Boolean).join(": ")), at: row.createdAt })),
      ...reports.map((row) => ({ kind: "report", id: row.id, error: clean(row.errorMessage), at: row.createdAt })),
      ...gaps.map((row) => ({ kind: "gap_analysis", id: row.id, error: clean(row.errorMessage), at: row.createdAt })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, take).map((row) => ({ ...row, at: row.at.toISOString() }));
  },

  /** Daily new users, active users, AI work and failures for the last `days` days (UTC dates). */
  async activityTrend(days = 7) {
    const span = Math.min(30, Math.max(2, Math.round(days)));
    const since = new Date(Date.now() - span * DAY_MS);
    try {
      const rows = await getPrisma().$queryRaw<Array<{ day: Date; signups: bigint; active: bigint; ai_work: bigint; ai_failed: bigint; reports: bigint }>>`
        WITH days AS (SELECT generate_series(date_trunc('day', ${since}::timestamptz), date_trunc('day', now()), interval '1 day') AS day)
        SELECT d.day,
          (SELECT count(*) FROM users u WHERE u.created_at >= d.day AND u.created_at < d.day + interval '1 day') AS signups,
          (SELECT count(*) FROM users u WHERE u.last_login_at >= d.day AND u.last_login_at < d.day + interval '1 day') AS active,
          (SELECT count(*) FROM ai_runs r WHERE r.created_at >= d.day AND r.created_at < d.day + interval '1 day') AS ai_work,
          (SELECT count(*) FROM ai_runs r WHERE r.status = 'failed' AND r.created_at >= d.day AND r.created_at < d.day + interval '1 day') AS ai_failed,
          (SELECT count(*) FROM forum_content_reports c WHERE c.created_at >= d.day AND c.created_at < d.day + interval '1 day') AS reports
        FROM days d ORDER BY d.day`;
      return rows.map((row) => ({ day: row.day.toISOString().slice(0, 10), signups: Number(row.signups), activeUsers: Number(row.active), aiRuns: Number(row.ai_work), aiFailures: Number(row.ai_failed), contentReports: Number(row.reports) }));
    } catch (error) {
      logger.warn({ err: error }, "admin ops activity trend failed");
      return { error: "Activity trend is unavailable" };
    }
  },
};
