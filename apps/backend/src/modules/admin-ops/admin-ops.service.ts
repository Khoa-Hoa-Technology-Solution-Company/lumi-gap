import type { AccountStatus, AdminOpsAlert, AdminOpsAlerts, AdminOpsSeverity, AdminOpsWindow, AdminStats, SystemRole } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { aiRunService } from "../ai-jobs/ai-run.service.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { EMBEDDING_BACKLOG_JOB, embeddingQueue, PAPER_ANALYSIS_BACKLOG_JOB, paperAnalysisQueue } from "../../infrastructure/queue.js";
import { queueBacklogNow } from "../../infrastructure/queue-maintenance.js";
import { readWorkerEvents, type WorkerEvent } from "../../infrastructure/worker-heartbeat.js";
import { adminService } from "../admin/admin.service.js";
import { redactSensitive } from "../agent/agent.memory.js";
import { STALE_SYNC_RUN_MS } from "../api-sync/stale-runs.js";
import { auditService } from "../audit/audit.service.js";
import { listPipelineFailedJobs, PIPELINE_QUEUE_NAMES, pipelineQueueOps, pipelineService, type PipelineQueueName, type PipelineStatus } from "../pipeline/pipeline.service.js";

export type OpsLang = "en" | "vi";
const DAY_MS = 24 * 60 * 60_000;
/** The dashboard polls every minute; the same snapshot serves every admin tab and agent call within this window. */
const SNAPSHOT_TTL_MS = 30_000;

type Signals = AdminOpsAlerts["signals"];
let cached: { at: number; stats: AdminStats; signals: Signals } | null = null;

/** Worker, queue and failed-job tools often run together in one agent turn; they share one pipeline read. */
const PIPELINE_TTL_MS = 15_000;
let cachedPipeline: { at: number; status: PipelineStatus } | null = null;
/** Same thresholds as the pipeline status: queued work is stuck after 30 min, running work after 5 min. */
const STUCK_QUEUED_MS = 30 * 60_000;
const STUCK_RUNNING_MS = 5 * 60_000;
/** AI runs can legitimately take longer than one report section, so they are listed after 30 minutes. */
const STUCK_AI_RUN_MS = 30 * 60_000;
const ACCOUNT_STATUSES: readonly AccountStatus[] = ["ACTIVE", "SUSPENDED", "DISABLED"];
const SYSTEM_ROLES: readonly SystemRole[] = ["USER", "ADMIN"];

const clip = (value: number | undefined, min: number, max: number, fallback: number) =>
  Math.min(max, Math.max(min, Math.round(value !== undefined && Number.isFinite(value) ? value : fallback)));
const cleanError = (message: string | null | undefined) => (message ? redactSensitive(message).slice(0, 300) : null);
const trimmed = (value: string | undefined, max: number) => value?.trim().slice(0, max) || undefined;

async function pipelineSnapshot(): Promise<PipelineStatus> {
  if (cachedPipeline && Date.now() - cachedPipeline.at < PIPELINE_TTL_MS) return cachedPipeline.status;
  const status = await pipelineService.getStatus();
  cachedPipeline = { at: Date.now(), status };
  return status;
}

/** Case-insensitive substring filter; "worker:embedding" and "embedding" both match the embedding worker. */
function matches(filter: string | undefined, ...values: string[]): boolean {
  const needle = filter?.trim().toLowerCase().replace(/^worker:/, "");
  return !needle || values.some((value) => value.toLowerCase().includes(needle));
}

/** Audit details are already redacted; keep them short so a page of entries fits in one tool result. */
function compactDetails(details: unknown): unknown {
  if (details == null) return null;
  const json = JSON.stringify(details);
  return json.length <= 400 ? details : `${json.slice(0, 400)}…`;
}

/** Test hook: forget cached snapshots. */
export function resetAdminOpsCache(): void {
  cached = null;
  cachedPipeline = null;
}

/**
 * The role in the access token can be up to 15 minutes old; admin operations re-read the account so a demoted or
 * locked admin cannot confirm an action proposed earlier.
 */
export async function assertActiveAdmin(userId: string): Promise<void> {
  const user = await getPrisma().user.findUnique({ where: { id: userId }, select: { systemRole: true, accountStatus: true } });
  if (!user || user.systemRole !== "ADMIN" || user.accountStatus !== "ACTIVE") throw AppError.forbidden("Only active platform administrators can run this action");
}

const BACKLOG_PIPELINES = {
  embedding: { queue: embeddingQueue, jobName: "manual-embedding", opts: EMBEDDING_BACKLOG_JOB },
  paper_analysis: { queue: paperAnalysisQueue, jobName: "manual-paper-analysis", opts: PAPER_ANALYSIS_BACKLOG_JOB },
} as const;
export type BacklogPipeline = keyof typeof BACKLOG_PIPELINES;

async function audit(actorId: string, action: string, queue: string, details: Record<string, unknown>) {
  await auditService.log(action, { userId: actorId, targetTableName: "bullmq_queues", targetRecordId: queue, details: { ...details, via: "agent" } });
}

/** Queue operations run by the admin agent after the admin confirms them. Each one re-checks the admin and is audited. */
export const adminOpsActions = {
  async retryFailedJobs(actorId: string, input: { queue: string; jobIds?: string[]; reason?: string }) {
    await assertActiveAdmin(actorId);
    const result = await pipelineQueueOps.retryFailed(input.queue, input.jobIds);
    await audit(actorId, "admin.queue.failed_jobs_retried", input.queue, { ...result, jobIds: input.jobIds ?? "newest", reason: input.reason });
    cachedPipeline = null;
    return result;
  },
  async pauseQueue(actorId: string, input: { queue: string; reason: string }) {
    await assertActiveAdmin(actorId);
    const result = await pipelineQueueOps.pause(input.queue);
    if (!result.alreadyPaused) await audit(actorId, "admin.queue.paused", input.queue, { reason: input.reason });
    cachedPipeline = null;
    return result;
  },
  async resumeQueue(actorId: string, input: { queue: string; reason?: string }) {
    await assertActiveAdmin(actorId);
    const result = await pipelineQueueOps.resume(input.queue);
    if (result.wasPaused) await audit(actorId, "admin.queue.resumed", input.queue, { reason: input.reason });
    cachedPipeline = null;
    return result;
  },
  async cleanFailedJobs(actorId: string, input: { queue: string; olderThanHours: number; reason?: string }) {
    await assertActiveAdmin(actorId);
    const result = await pipelineQueueOps.cleanFailed(input.queue, input.olderThanHours);
    await audit(actorId, "admin.queue.failed_jobs_cleaned", input.queue, { ...result, olderThanHours: input.olderThanHours, reason: input.reason });
    cachedPipeline = null;
    return result;
  },
  /** Starts a "work through the backlog" run now; deduplication keeps it to one waiting or running job. */
  async triggerBacklog(actorId: string, pipeline: BacklogPipeline) {
    await assertActiveAdmin(actorId);
    const target = BACKLOG_PIPELINES[pipeline];
    const result = await queueBacklogNow(target.queue, target.jobName, target.opts);
    await audit(actorId, "admin.queue.backlog_triggered", target.queue.name, { pipeline, ...result });
    cachedPipeline = null;
    return result;
  },
  // The services below audit the change themselves and enforce their own rules (attempt limit, no self-lock,
  // never the last active admin).
  async retryAiRun(actorId: string, runId: string) {
    await assertActiveAdmin(actorId);
    const run = await aiRunService.retryAiJob(runId, actorId, "admin");
    return { status: run.status };
  },
  async cancelAiRun(actorId: string, runId: string) {
    await assertActiveAdmin(actorId);
    const run = await aiRunService.cancelAiJob(runId, actorId, "admin");
    return { status: run.status };
  },
  async setAccountStatus(actorId: string, input: { userId: string; accountStatus: AccountStatus; reason: string }) {
    await assertActiveAdmin(actorId);
    const user = await adminService.updateStatus(actorId, input.userId, input.accountStatus, input.reason);
    return { userId: user.id, accountStatus: user.accountStatus };
  },
  async revokeSessions(actorId: string, input: { userId: string; reason: string }) {
    await assertActiveAdmin(actorId);
    return adminService.revokeSessions(actorId, input.userId, input.reason);
  },
  /** Name and email of a user for a confirmation card, so the admin sees who an action targets. */
  async describeUser(userId: string): Promise<string | null> {
    const parsed = parseDatabaseId(userId);
    if (!parsed) return null;
    const user = await getPrisma().user.findUnique({ where: parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }, select: { fullName: true, email: true } });
    return user ? `${user.fullName} <${user.email}>` : null;
  },
};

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

  /** Every expected worker with its heartbeat and the counts of the queue it consumes. `worker` filters by worker or queue name. */
  async workerStatus(worker?: string) {
    const status = await pipelineSnapshot();
    const queues = new Map(status.queues.map((queue) => [queue.name, queue]));
    const generatedAt = Date.parse(status.generatedAt);
    const selected = status.workers.heartbeats.filter((row) => matches(worker, row.workerName, row.queueName));
    // History is optional context: a Redis hiccup must not hide the live status.
    const history = await readWorkerEvents(selected.map((row) => row.workerName), 20).catch(() => ({} as Record<string, WorkerEvent[]>));
    const dayAgo = generatedAt - DAY_MS;
    const workers = selected.map((row) => {
      const queue = queues.get(row.queueName);
      const events = history[row.workerName] ?? [];
      const lastOf = (type: WorkerEvent["type"]) => events.find((event) => event.type === type)?.at ?? null;
      return {
        worker: row.workerName, queue: row.queueName, status: row.status,
        lastHeartbeatSecondsAgo: row.ageSeconds, lastSeenAt: row.lastSeenAt, startedAt: row.startedAt,
        uptimeMinutes: row.startedAt && row.status !== "missing" ? Math.max(0, Math.round((generatedAt - Date.parse(row.startedAt)) / 60_000)) : null,
        host: row.hostname ?? null, pid: row.pid ?? null,
        queueJobs: queue ? { waiting: queue.waiting, active: queue.active, delayed: queue.delayed, failed: queue.failed, paused: queue.paused, oldestWaitingSeconds: queue.oldestPendingJobAgeSeconds } : null,
        history: {
          startsLast24h: events.filter((event) => event.type === "started" && Date.parse(event.at) >= dayAgo).length,
          lostLast24h: events.filter((event) => event.type === "lost" && Date.parse(event.at) >= dayAgo).length,
          lastStartedAt: lastOf("started"), lastLostAt: lastOf("lost"), lastStoppedAt: lastOf("stopped"),
          recent: events.slice(0, 6).map((event) => ({ type: event.type, at: event.at, ...(event.detail ? { detail: event.detail.slice(0, 160) } : {}) })),
        },
      };
    });
    const consumed = new Set(status.workers.heartbeats.map((row) => row.queueName));
    return {
      generatedAt: status.generatedAt,
      redis: status.redis,
      summary: { expected: status.workers.expected, alive: status.workers.alive, stale: status.workers.stale, missing: status.workers.missing },
      statusMeaning: "alive = heartbeat within 2 minutes; stale = last heartbeat older than that (process hung, crashed or lost Redis); missing = no heartbeat at all (process not started or stopped cleanly).",
      historyMeaning: "History is kept 14 days: started = process (re)started, stopped = clean shutdown, lost = heartbeat disappeared without a shutdown (crash, hang or kill), back = heartbeat returned. Several starts or losses in 24h mean the worker is crash-looping.",
      workers,
      queuesWithoutExpectedWorker: status.queues.filter((queue) => !consumed.has(queue.name)).map((queue) => queue.name),
      ...(worker && workers.length === 0 ? { error: `No worker matches "${worker}". Workers: ${status.workers.heartbeats.map((row) => row.workerName).join(", ")}` } : {}),
    };
  },

  /** BullMQ queue counts, backlog flags and the pipeline's own recommendations. `queue` filters by queue name or label. */
  async queueStatus(queue?: string) {
    const status = await pipelineSnapshot();
    const queues = status.queues.filter((row) => matches(queue, row.name, row.label));
    return {
      generatedAt: status.generatedAt,
      redis: status.redis,
      queues: queues.map((row) => ({
        queue: row.name, label: row.label, waiting: row.waiting, active: row.active, delayed: row.delayed, failed: row.failed,
        completedRetained: row.completed, paused: row.paused, oldestWaitingSeconds: row.oldestPendingJobAgeSeconds,
        backlogged: row.isBacklogged, hasFailures: row.hasFailures,
      })),
      recommendations: status.recommendations,
      ...(queue && queues.length === 0 ? { error: `No queue matches "${queue}". Queues: ${status.queues.map((row) => row.name).join(", ")}` } : {}),
    };
  },

  /** Failed BullMQ jobs (metadata and redacted reason only), newest first. */
  async failedJobs(input: { queue?: string; limit?: number } = {}) {
    const queue = input.queue?.trim();
    if (queue && !PIPELINE_QUEUE_NAMES.includes(queue as PipelineQueueName)) return { error: `Unknown queue "${queue}". Queues: ${PIPELINE_QUEUE_NAMES.join(", ")}` };
    const jobs = await listPipelineFailedJobs({ queue: queue as PipelineQueueName | undefined, limit: clip(input.limit, 1, 30, 15) });
    return {
      jobs: jobs.map((job) => ({ ...job, failedReason: cleanError(job.failedReason) })),
      note: "isExhausted=true means BullMQ will not retry the job on its own. Failed jobs are kept for 7 days.",
    };
  },

  /** Reports, gap analyses, AI runs and sync runs that have been queued or running far longer than expected. */
  async stuckWork() {
    const prisma = getPrisma();
    const now = Date.now();
    const queuedBefore = new Date(now - STUCK_QUEUED_MS);
    const runningBefore = new Date(now - STUCK_RUNNING_MS);
    const take = 10;
    const select = { id: true, legacyMongoId: true, status: true, createdAt: true, updatedAt: true } as const;
    const [reports, gaps, aiRuns, syncRuns] = await Promise.all([
      prisma.report.findMany({ where: { OR: [{ status: "queued", updatedAt: { lt: queuedBefore } }, { status: "generating", updatedAt: { lt: runningBefore } }] }, orderBy: { updatedAt: "asc" }, take, select }),
      prisma.gapAnalysis.findMany({ where: { OR: [{ status: "queued", updatedAt: { lt: queuedBefore } }, { status: "analyzing", updatedAt: { lt: runningBefore } }] }, orderBy: { updatedAt: "asc" }, take, select }),
      prisma.aiRun.findMany({ where: { status: { in: ["queued", "running"] }, updatedAt: { lt: new Date(now - STUCK_AI_RUN_MS) } }, orderBy: { updatedAt: "asc" }, take, select: { ...select, jobType: true } }),
      prisma.apiSyncRun.findMany({ where: { runStatus: "running", startedAt: { lt: new Date(now - STALE_SYNC_RUN_MS) } }, orderBy: { startedAt: "asc" }, take, select: { id: true, legacyMongoId: true, searchText: true, startedAt: true } }),
    ]);
    const minutesSince = (date: Date) => Math.round((now - date.getTime()) / 60_000);
    const item = (row: { id: string; legacyMongoId: string | null; status: string; createdAt: Date; updatedAt: Date }) =>
      ({ id: publicDatabaseId(row), status: row.status, createdAt: row.createdAt.toISOString(), minutesSinceLastUpdate: minutesSince(row.updatedAt) });
    return {
      thresholdsMinutes: { queued: STUCK_QUEUED_MS / 60_000, running: STUCK_RUNNING_MS / 60_000, aiRun: STUCK_AI_RUN_MS / 60_000, syncRunning: STALE_SYNC_RUN_MS / 60_000 },
      reports: reports.map(item),
      gapAnalyses: gaps.map(item),
      aiRuns: aiRuns.map((row) => ({ ...item(row), jobType: row.jobType })),
      syncRuns: syncRuns.map((row) => ({ id: publicDatabaseId(row), searchText: row.searchText?.slice(0, 120) ?? null, startedAt: row.startedAt.toISOString(), minutesRunning: minutesSince(row.startedAt) })),
      note: `Each list shows at most ${take} items, oldest first. Stuck work usually means the worker of that queue is stale or missing.`,
    };
  },

  /** AI runs, reports and gap analyses with status, model, duration, cost and redacted errors (no user ids). */
  async aiOperations(input: { kind?: "all" | "ai_run" | "report" | "gap_analysis"; status?: string; search?: string; limit?: number } = {}) {
    const result = await adminService.listAiOperations({
      kind: input.kind ?? "all", status: trimmed(input.status, 32), search: trimmed(input.search, 120), page: 1, pageSize: clip(input.limit, 1, 25, 10),
    });
    return {
      summary: result.summary,
      total: result.meta.total,
      items: result.items.map((op) => ({
        kind: op.kind, id: op.id, type: op.operationType, status: op.status, model: op.modelVersion, attempts: op.attempts, maxAttempts: op.maxAttempts,
        durationMs: op.durationMs, costUsd: op.costUsd, creditCost: op.creditCost, errorCode: op.errorCode, error: cleanError(op.errorMessage), createdAt: op.createdAt,
      })),
    };
  },

  /** Audit log entries of the last `days` days, newest first, with the acting user's name and email. */
  async auditLogs(input: { search?: string; actionName?: string; targetTable?: string; days?: number; limit?: number } = {}) {
    const days = clip(input.days, 1, 90, 7);
    const result = await adminService.listAuditLogs({
      search: trimmed(input.search, 120), actionName: trimmed(input.actionName, 120), targetTableName: trimmed(input.targetTable, 80),
      from: new Date(Date.now() - days * DAY_MS).toISOString(), page: 1, pageSize: clip(input.limit, 1, 30, 15),
    });
    return {
      days,
      total: result.meta.total,
      entries: result.data.map((entry) => ({
        action: entry.actionName, table: entry.targetTableName, recordId: entry.targetRecordId, at: entry.createdAt,
        actor: entry.user ? { name: entry.user.fullName, email: entry.user.email } : null,
        details: compactDetails(entry.details),
      })),
      targetTables: result.meta.facets?.targetTables ?? [],
    };
  },

  /** Trust & safety and review backlogs: open content reports, appeals, verifications and paper requests, oldest first. */
  async moderationQueue() {
    const prisma = getPrisma();
    const openStatuses = ["open", "claimed", "under_review", "escalated"];
    const [byStatus, byReason, oldestReports, oldestAppeals, pendingAppeals, pendingPaperRequests, attention] = await Promise.all([
      prisma.contentReport.groupBy({ by: ["status"], where: { status: { in: openStatuses } }, _count: { _all: true } }),
      prisma.contentReport.groupBy({ by: ["reason"], where: { status: { in: openStatuses } }, _count: { _all: true } }),
      prisma.contentReport.findMany({ where: { status: { in: openStatuses } }, orderBy: { createdAt: "asc" }, take: 10, select: { id: true, legacyMongoId: true, reason: true, targetType: true, status: true, createdAt: true, escalatedAt: true } }),
      prisma.moderationAppeal.findMany({ where: { status: "SUBMITTED" }, orderBy: { submittedAt: "asc" }, take: 10, select: { id: true, submittedAt: true } }),
      prisma.moderationAppeal.count({ where: { status: "SUBMITTED" } }),
      prisma.paper.count({ where: { paperStatus: "pending" } }),
      // Verification requests use a shared filter inside the admin stats; reuse the cached snapshot instead of copying it.
      snapshot().then((value) => value.stats.attention).catch(() => null),
    ]);
    const hoursSince = (date: Date) => Math.round((Date.now() - date.getTime()) / 3_600_000);
    const tally = (rows: Array<{ _count: { _all: number } } & Record<string, unknown>>, key: string) =>
      Object.fromEntries(rows.map((row) => [String(row[key]), row._count._all]));
    return {
      openReports: { total: byStatus.reduce((sum, row) => sum + row._count._all, 0), byStatus: tally(byStatus, "status"), byReason: tally(byReason, "reason") },
      oldestOpenReports: oldestReports.map((row) => ({ id: publicDatabaseId(row), reason: row.reason, targetType: row.targetType, status: row.status, ageHours: hoursSince(row.createdAt), escalated: row.escalatedAt !== null })),
      appeals: { pending: pendingAppeals, oldest: oldestAppeals.map((row) => ({ id: row.id, ageHours: hoursSince(row.submittedAt) })) },
      pendingVerifications: attention?.pendingVerifications ?? null,
      pendingPaperRequests,
      pages: { reports: "/admin/trust-safety?tab=reports&status=open", appeals: "/admin/trust-safety?tab=appeals", verifications: "/admin/academic-verifications", paperRequests: "/admin/papers" },
    };
  },

  /** Admin user lookup by email, name or institution, and/or by account status or role. At most 10 users. */
  async findUsers(input: { search?: string; accountStatus?: string; role?: string; limit?: number } = {}) {
    const search = trimmed(input.search, 120);
    const accountStatus = ACCOUNT_STATUSES.find((value) => value === input.accountStatus?.trim().toUpperCase());
    const role = SYSTEM_ROLES.find((value) => value === input.role?.trim().toUpperCase());
    if (!search && !accountStatus && !role) return { error: `Give a search text (email, name or institution), an accountStatus (${ACCOUNT_STATUSES.join(", ")}) or a role (${SYSTEM_ROLES.join(", ")}).` };
    const result = await adminService.listUsers({ search, accountStatus, role, page: 1, pageSize: clip(input.limit, 1, 10, 5), sortBy: "createdAt", sortOrder: "desc" });
    return {
      total: result.meta.total,
      users: result.data.map((user) => ({
        id: user.id, name: user.fullName, email: user.email, role: user.role, accountStatus: user.accountStatus, statusReason: user.statusReason ?? null,
        academicRole: user.academicRole ?? null, verificationStatus: user.verificationStatus ?? null, institution: user.institution ?? null,
        emailVerified: Boolean(user.emailVerifiedAt), lastLoginAt: user.lastLoginAt ?? null, createdAt: user.createdAt,
      })),
    };
  },
};
