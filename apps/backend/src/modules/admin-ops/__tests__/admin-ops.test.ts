import { describe, expect, it, vi } from "vitest";
import type { AdminStats } from "@trend/shared-types";

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({}) }));
vi.mock("../../admin/admin.service.js", () => ({ adminService: { stats: vi.fn() } }));
// The alert rules are pure; keep the queue, audit and AI-run imports from opening Redis connections.
vi.mock("../../../infrastructure/queue.js", () => ({ embeddingQueue: {}, paperAnalysisQueue: {}, EMBEDDING_BACKLOG_JOB: {}, PAPER_ANALYSIS_BACKLOG_JOB: {} }));
vi.mock("../../../infrastructure/queue-maintenance.js", () => ({ queueBacklogNow: vi.fn() }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: vi.fn() } }));
vi.mock("../../../infrastructure/worker-heartbeat.js", () => ({ readWorkerEvents: vi.fn() }));
vi.mock("../../ai-jobs/ai-run.service.js", () => ({ aiRunService: {} }));
vi.mock("../../pipeline/pipeline.service.js", () => ({ pipelineService: {}, pipelineQueueOps: {}, listPipelineFailedJobs: vi.fn(), PIPELINE_QUEUE_NAMES: [] }));
vi.mock("../../agent/agent.memory.js", () => ({ redactSensitive: (text: string) => text.replace(/sk-\w+/g, "[redacted key]") }));

const { evaluateAlerts } = await import("../admin-ops.service.js");

const healthy = { status: "healthy" as const, detail: null, latencyMs: 3 };
function stats(overrides: Partial<AdminStats> = {}): AdminStats {
  return {
    generatedAt: "2026-12-04T00:00:00Z", unavailableSections: [],
    users: { total: 10, byRole: {} as never, byStatus: {} as never, byAcademicRole: {} as never, unverifiedEmail: 0 },
    projects: null, mentorships: null, papers: 0, reports: 0, gaps: 0, activeProjects: 0, pendingVerifications: 0, aiJobs: 0, communities: 0,
    attention: { pendingVerifications: 0, pendingPaperRequests: 0, openModerationReports: 0, pendingAppeals: 0, failedAiRuns: 0, staleAiJobs: 0, failedSyncRuns: 0, unhealthyWorkers: 0, failedQueueJobs: 0 },
    corpus: { totalPapers: 100, activePapers: 100, analyzablePapers: 100, embeddedPapers: 95, aiAnalyzedPapers: 90, embeddingCoveragePct: 95, aiAnalysisCoveragePct: 90 },
    aiOperations: null,
    systemHealth: {
      overall: "healthy", checkedAt: "2026-12-04T00:00:00Z", db: "healthy", redis: "healthy", workers: "active", api: "healthy", timestamp: "2026-12-04T00:00:00Z",
      dependencies: {
        api: healthy, database: healthy, redis: healthy,
        workers: { ...healthy, expected: 8, alive: 8, stale: 0, missing: 0 },
        aiProvider: { ...healthy, source: "platform_connection", name: "vilao", fastModel: "m", deepModel: "m" },
        embeddingProvider: { ...healthy, source: "environment_default", name: "gemini", model: "e", dimensions: 768 },
      },
    },
    recentActivity: [], sync: { totalRuns: 0, failedRuns: 0, totalFetched: 0, totalInserted: 0, totalUpdated: 0, totalDuplicates: 0, latestRun: null },
    ...overrides,
  } as AdminStats;
}
const quiet = { failedAiWork: { last24h: 0, previous24h: 0 }, signups: { last24h: 2, previous24h: 2 }, activeUsers: { last24h: 5, previous24h: 5 }, contentReports: { last24h: 0, previous24h: 0 }, failedAgentActions: { last24h: 0, previous24h: 0 } };

describe("admin early-warning rules", () => {
  it("reports nothing for a healthy, quiet platform", () => {
    expect(evaluateAlerts(stats(), quiet)).toEqual([]);
  });

  it("flags dead workers and an unavailable AI provider as critical, sorted first", () => {
    const base = stats();
    const deps = base.systemHealth.dependencies;
    const alerts = evaluateAlerts(stats({
      attention: { ...base.attention, pendingAppeals: 1 },
      systemHealth: { ...base.systemHealth, dependencies: { ...deps, workers: { ...deps.workers, status: "unavailable", alive: 0 }, aiProvider: { ...deps.aiProvider, status: "unavailable" } } },
    }), quiet);
    expect(alerts.map((alert) => [alert.id, alert.severity])).toEqual([["workers.unhealthy", "critical"], ["ai_provider.unhealthy", "critical"], ["appeals.pending", "info"]]);
  });

  it("does not alert on configured providers whose reachability is unknown, only on missing ones", () => {
    const base = stats();
    const deps = base.systemHealth.dependencies;
    const withProviders = (ai: string, embedding: string) => stats({
      systemHealth: { ...base.systemHealth, dependencies: { ...deps, aiProvider: { ...deps.aiProvider, status: ai }, embeddingProvider: { ...deps.embeddingProvider, status: embedding } } },
    } as Partial<AdminStats>);
    expect(evaluateAlerts(withProviders("unknown", "unknown"), quiet)).toEqual([]);
    expect(evaluateAlerts(withProviders("not_configured", "unknown"), quiet)).toEqual([
      expect.objectContaining({ id: "ai_provider.unhealthy", severity: "critical", title: "No AI generation provider is configured" }),
    ]);
  });

  it("separates a spike in failed AI work from a few failures", () => {
    expect(evaluateAlerts(stats(), { ...quiet, failedAiWork: { last24h: 12, previous24h: 2 } })[0]).toMatchObject({ id: "ai_failures.spike", severity: "critical", value: 12 });
    expect(evaluateAlerts(stats(), { ...quiet, failedAiWork: { last24h: 2, previous24h: 3 } })[0]).toMatchObject({ id: "ai_failures.recent", severity: "warning" });
  });

  it("warns about sign-up and moderation surges, and localizes the text", () => {
    const alerts = evaluateAlerts(stats(), { ...quiet, signups: { last24h: 60, previous24h: 4 }, contentReports: { last24h: 9, previous24h: 1 } }, "vi");
    expect(alerts.map((alert) => alert.id).sort()).toEqual(["moderation.spike", "signups.spike"]);
    expect(alerts.find((alert) => alert.id === "signups.spike")?.title).toBe("Lượng đăng ký tăng bất thường");
  });

  it("redacts secrets from the failed sync message", () => {
    const alerts = evaluateAlerts(stats({ sync: { totalRuns: 1, failedRuns: 1, totalFetched: 0, totalInserted: 0, totalUpdated: 0, totalDuplicates: 0, latestRun: { id: "s1", status: "failed", startedAt: "2026-12-04T00:00:00Z", totalFetched: 0, totalInserted: 0, totalUpdated: 0, totalDuplicates: 0, errorMessage: "401 with key sk-abcdef" } } }), quiet);
    expect(alerts[0]).toMatchObject({ id: "sync.latest_failed" });
    expect(alerts[0]!.detail).not.toContain("sk-abcdef");
  });
});
