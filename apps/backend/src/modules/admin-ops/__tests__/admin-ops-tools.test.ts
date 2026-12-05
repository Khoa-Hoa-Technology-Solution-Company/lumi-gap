import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  report: { findMany: vi.fn() }, gapAnalysis: { findMany: vi.fn() }, aiRun: { findMany: vi.fn() }, apiSyncRun: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
}));
const pipeline = vi.hoisted(() => ({ getStatus: vi.fn() }));
const queueOps = vi.hoisted(() => ({ retryFailed: vi.fn(), pause: vi.fn(), resume: vi.fn(), cleanFailed: vi.fn() }));
const auditLog = vi.hoisted(() => vi.fn());
const aiRuns = vi.hoisted(() => ({ retryAiJob: vi.fn(), cancelAiJob: vi.fn() }));
const backlog = vi.hoisted(() => vi.fn());
const listFailed = vi.hoisted(() => vi.fn());
const admin = vi.hoisted(() => ({ stats: vi.fn(), listUsers: vi.fn(), listAuditLogs: vi.fn(), listAiOperations: vi.fn() }));

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prisma }));
vi.mock("../../admin/admin.service.js", () => ({ adminService: admin }));
vi.mock("../../agent/agent.memory.js", () => ({ redactSensitive: (text: string) => text.replace(/sk-\w+/g, "[redacted key]") }));
vi.mock("../../api-sync/stale-runs.js", () => ({ STALE_SYNC_RUN_MS: 2 * 60 * 60_000 }));
vi.mock("../../pipeline/pipeline.service.js", () => ({
  pipelineService: pipeline, listPipelineFailedJobs: listFailed, PIPELINE_QUEUE_NAMES: ["embedding", "report", "community-posts"], pipelineQueueOps: queueOps,
}));
vi.mock("../../../infrastructure/queue.js", () => ({
  embeddingQueue: { name: "embedding" }, paperAnalysisQueue: { name: "paper-analysis" }, EMBEDDING_BACKLOG_JOB: { deduplication: { id: "embedding-backlog" } }, PAPER_ANALYSIS_BACKLOG_JOB: {},
}));
vi.mock("../../../infrastructure/queue-maintenance.js", () => ({ queueBacklogNow: backlog }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: auditLog } }));
const workerEvents = vi.hoisted(() => vi.fn());
vi.mock("../../../infrastructure/worker-heartbeat.js", () => ({ readWorkerEvents: workerEvents }));
vi.mock("../../ai-jobs/ai-run.service.js", () => ({ aiRunService: aiRuns }));

const { adminOpsActions, adminOpsService, resetAdminOpsCache } = await import("../admin-ops.service.js");

const queue = (name: string, overrides: Record<string, unknown> = {}) => ({
  name, label: name, waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: 0, oldestPendingJobAgeSeconds: null, isBacklogged: false, hasFailures: false, ...overrides,
});
const status = {
  generatedAt: "2026-12-05T10:00:00.000Z",
  redis: { ok: true, error: null },
  queues: [queue("embedding", { waiting: 120, isBacklogged: true }), queue("report"), queue("community-posts")],
  workers: {
    expected: 2, alive: 1, stale: 0, missing: 1,
    heartbeats: [
      { workerName: "worker:report", queueName: "report", status: "alive", ageSeconds: 10, lastSeenAt: "2026-12-05T09:59:50.000Z", startedAt: "2026-12-05T09:57:00.000Z", hostname: "h1", pid: 42 },
      { workerName: "worker:embedding", queueName: "embedding", status: "missing", ageSeconds: null, lastSeenAt: null, startedAt: null },
    ],
  },
  recommendations: [{ severity: "critical", title: "Worker heartbeat missing or stale", description: "1/2" }],
};

beforeEach(() => {
  resetAdminOpsCache();
  vi.clearAllMocks();
  pipeline.getStatus.mockResolvedValue(status);
  workerEvents.mockResolvedValue({});
});

describe("admin operations tools", () => {
  it("reports each worker with its queue, uptime and queues nobody consumes", async () => {
    const result = await adminOpsService.workerStatus();
    expect(result.summary).toEqual({ expected: 2, alive: 1, stale: 0, missing: 1 });
    expect(result.workers).toEqual([
      expect.objectContaining({ worker: "worker:report", status: "alive", uptimeMinutes: 3, host: "h1", pid: 42, queueJobs: expect.objectContaining({ waiting: 0 }) }),
      expect.objectContaining({ worker: "worker:embedding", status: "missing", uptimeMinutes: null, queueJobs: expect.objectContaining({ waiting: 120 }) }),
    ]);
    expect(result.queuesWithoutExpectedWorker).toEqual(["community-posts"]);
  });

  it("adds each worker's restart and crash history, and still answers when the history is unreadable", async () => {
    workerEvents.mockResolvedValue({
      "worker:report": [
        { type: "started", at: "2026-12-05T09:57:00.000Z" }, { type: "lost", at: "2026-12-05T09:50:00.000Z", detail: "heartbeat stale" },
        { type: "started", at: "2026-12-05T08:00:00.000Z" }, { type: "started", at: "2026-12-01T08:00:00.000Z" },
      ],
    });
    const result = await adminOpsService.workerStatus("report");
    expect(result.workers[0]!.history).toMatchObject({ startsLast24h: 2, lostLast24h: 1, lastStartedAt: "2026-12-05T09:57:00.000Z", lastLostAt: "2026-12-05T09:50:00.000Z", lastStoppedAt: null });
    resetAdminOpsCache();
    workerEvents.mockRejectedValue(new Error("redis down"));
    expect((await adminOpsService.workerStatus("report")).workers[0]!.history.recent).toEqual([]);
  });

  it("filters workers by name and explains an unknown filter", async () => {
    expect((await adminOpsService.workerStatus("worker:embedding")).workers.map((row) => row.worker)).toEqual(["worker:embedding"]);
    expect(await adminOpsService.workerStatus("nope")).toHaveProperty("error");
  });

  it("shares one pipeline read between worker and queue tools", async () => {
    await adminOpsService.workerStatus();
    const queues = await adminOpsService.queueStatus("embed");
    expect(queues.queues).toEqual([expect.objectContaining({ queue: "embedding", waiting: 120, backlogged: true })]);
    expect(pipeline.getStatus).toHaveBeenCalledTimes(1);
  });

  it("lists failed jobs of a known queue with redacted reasons and rejects unknown queues", async () => {
    listFailed.mockResolvedValue([{ queue: "report", jobId: "7", name: "generate", failedReason: "401 key sk-abc123 rejected", attemptsMade: 5, maxAttempts: 5, isExhausted: true }]);
    const result = await adminOpsService.failedJobs({ queue: "report", limit: 99 });
    expect(listFailed).toHaveBeenCalledWith({ queue: "report", limit: 30 });
    expect(result).toMatchObject({ jobs: [{ jobId: "7", failedReason: "401 key [redacted key] rejected", isExhausted: true }] });
    expect(await adminOpsService.failedJobs({ queue: "evil" })).toHaveProperty("error");
  });

  it("lists stuck work oldest first with minutes since the last update", async () => {
    const old = new Date(Date.now() - 45 * 60_000);
    prisma.report.findMany.mockResolvedValue([{ id: "r1", legacyMongoId: null, status: "queued", createdAt: old, updatedAt: old }]);
    prisma.gapAnalysis.findMany.mockResolvedValue([]);
    prisma.aiRun.findMany.mockResolvedValue([{ id: "a1", legacyMongoId: "legacy-a1", status: "running", jobType: "review", createdAt: old, updatedAt: old }]);
    prisma.apiSyncRun.findMany.mockResolvedValue([]);
    const result = await adminOpsService.stuckWork();
    expect(result.reports).toEqual([expect.objectContaining({ id: "r1", minutesSinceLastUpdate: 45 })]);
    expect(result.aiRuns).toEqual([expect.objectContaining({ id: "legacy-a1", jobType: "review" })]);
  });

  it("requires a search or filter before listing users and caps the page", async () => {
    expect(await adminOpsService.findUsers({})).toHaveProperty("error");
    expect(admin.listUsers).not.toHaveBeenCalled();
    admin.listUsers.mockResolvedValue({ data: [{ id: "u1", fullName: "An", email: "an@example.edu", role: "USER", accountStatus: "SUSPENDED", emailVerifiedAt: "2026-01-01", createdAt: "2026-01-01" }], meta: { total: 1 } });
    const result = await adminOpsService.findUsers({ accountStatus: "suspended", role: "superuser", limit: 50 });
    expect(admin.listUsers).toHaveBeenCalledWith(expect.objectContaining({ accountStatus: "SUSPENDED", role: undefined, pageSize: 10 }));
    expect(result).toMatchObject({ total: 1, users: [{ id: "u1", accountStatus: "SUSPENDED", emailVerified: true }] });
  });

  it("reads audit logs from the requested window", async () => {
    admin.listAuditLogs.mockResolvedValue({ data: [], meta: { total: 0, facets: { targetTables: ["users"] } } });
    const before = Date.now();
    const result = await adminOpsService.auditLogs({ actionName: "user.status", days: 3 });
    const from = Date.parse(admin.listAuditLogs.mock.calls[0]![0].from);
    expect(before - from).toBeGreaterThanOrEqual(3 * 24 * 60 * 60_000 - 1000);
    expect(result).toMatchObject({ days: 3, targetTables: ["users"] });
  });
});

describe("admin operations actions", () => {
  const ADMIN = "11111111-1111-4111-8111-111111111111";
  const activeAdmin = () => prisma.user.findUnique.mockResolvedValue({ systemRole: "ADMIN", accountStatus: "ACTIVE" });

  it("refuses demoted or locked admins before touching a queue", async () => {
    prisma.user.findUnique.mockResolvedValue({ systemRole: "USER", accountStatus: "ACTIVE" });
    await expect(adminOpsActions.pauseQueue(ADMIN, { queue: "embedding", reason: "quota" })).rejects.toThrow("Only active platform administrators");
    prisma.user.findUnique.mockResolvedValue({ systemRole: "ADMIN", accountStatus: "SUSPENDED" });
    await expect(adminOpsActions.retryFailedJobs(ADMIN, { queue: "embedding" })).rejects.toThrow("Only active platform administrators");
    expect(queueOps.pause).not.toHaveBeenCalled();
    expect(queueOps.retryFailed).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it("audits queue changes as agent actions, and skips the audit when nothing changed", async () => {
    activeAdmin();
    queueOps.pause.mockResolvedValue({ paused: true, alreadyPaused: false });
    await adminOpsActions.pauseQueue(ADMIN, { queue: "embedding", reason: "Gemini quota exhausted" });
    expect(auditLog).toHaveBeenCalledWith("admin.queue.paused", { userId: ADMIN, targetTableName: "bullmq_queues", targetRecordId: "embedding", details: { reason: "Gemini quota exhausted", via: "agent" } });
    auditLog.mockClear();
    queueOps.resume.mockResolvedValue({ paused: false, wasPaused: false });
    await adminOpsActions.resumeQueue(ADMIN, { queue: "embedding" });
    expect(auditLog).not.toHaveBeenCalled();
  });

  it("starts a deduplicated backlog run and records it", async () => {
    activeAdmin();
    backlog.mockResolvedValue({ jobId: "embedding-backlog", status: "queued" });
    await expect(adminOpsActions.triggerBacklog(ADMIN, "embedding")).resolves.toEqual({ jobId: "embedding-backlog", status: "queued" });
    expect(backlog).toHaveBeenCalledWith({ name: "embedding" }, "manual-embedding", { deduplication: { id: "embedding-backlog" } });
    expect(auditLog).toHaveBeenCalledWith("admin.queue.backlog_triggered", expect.objectContaining({ targetRecordId: "embedding" }));
  });

  it("retries AI runs through the AI run service as an admin", async () => {
    activeAdmin();
    aiRuns.retryAiJob.mockResolvedValue({ status: "queued" });
    await expect(adminOpsActions.retryAiRun(ADMIN, "run-1")).resolves.toEqual({ status: "queued" });
    expect(aiRuns.retryAiJob).toHaveBeenCalledWith("run-1", ADMIN, "admin");
  });
});
