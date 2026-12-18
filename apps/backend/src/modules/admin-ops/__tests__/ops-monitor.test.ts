import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminOpsAlert } from "@trend/shared-types";

const redisStore = vi.hoisted(() => new Map<string, string>());
const redis = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
  set: vi.fn(async (key: string, value: string) => { redisStore.set(key, value); return "OK"; }),
}));
const notify = vi.hoisted(() => vi.fn());
const alerts = vi.hoisted(() => vi.fn());
const pipeline = vi.hoisted(() => ({ getStatus: vi.fn() }));
const events = vi.hoisted(() => ({ record: vi.fn(), read: vi.fn() }));

vi.mock("../../../infrastructure/redis.js", () => ({ redis }));
vi.mock("../../../infrastructure/worker-heartbeat.js", () => ({ recordWorkerEvent: events.record, readWorkerEvents: events.read }));
vi.mock("../../notifications/notification.service.js", () => ({ notificationService: { create: notify } }));
vi.mock("../../pipeline/pipeline.service.js", () => ({ pipelineService: pipeline }));
vi.mock("../admin-ops.service.js", () => ({ adminOpsService: { alerts } }));

const { countRestarts, diffAlerts, diffWorkers, runOpsMonitorTick, sendOpsDigest } = await import("../ops-monitor.service.js");
const { renderNotification } = await import("../../notifications/notification-messages.js");

const alert = (id: string, severity: AdminOpsAlert["severity"], value: number | null = 3): AdminOpsAlert => ({ id, severity, title: id, detail: "", value });
const heartbeat = (workerName: string, status: "alive" | "stale" | "missing") => ({ workerName, queueName: "embedding" as const, status, ageSeconds: null, lastSeenAt: null, startedAt: null });
const signals = { failedAiWork: { last24h: 4, previous24h: 0 }, signups: { last24h: 7, previous24h: 2 }, activeUsers: { last24h: 0, previous24h: 0 }, contentReports: { last24h: 0, previous24h: 0 }, failedAgentActions: { last24h: 0, previous24h: 0 } };
const NOW = new Date("2026-12-05T10:00:00Z");

beforeEach(() => {
  redisStore.clear();
  vi.clearAllMocks();
  pipeline.getStatus.mockResolvedValue({ workers: { alive: 1, expected: 2, heartbeats: [heartbeat("worker:embedding", "alive"), heartbeat("worker:report", "missing")] } });
});

describe("operations monitor rules", () => {
  it("announces new and escalated alerts and cleared critical ones, never info alerts", () => {
    const result = diffAlerts({ "ai_failures.recent": "warning", "redis.unhealthy": "critical", "queue.failed_jobs": "warning" }, [
      alert("ai_failures.recent", "critical"), alert("workers.unhealthy", "warning"), alert("queue.failed_jobs", "warning"), alert("appeals.pending", "info"),
    ]);
    expect(result.raised.map((item) => item.id)).toEqual(["ai_failures.recent", "workers.unhealthy"]);
    expect(result.resolved).toEqual(["redis.unhealthy"]);
    expect(result.next).toEqual({ "ai_failures.recent": "critical", "workers.unhealthy": "warning", "queue.failed_jobs": "warning" });
  });

  it("does not announce a downgrade or a cleared warning", () => {
    const result = diffAlerts({ "ai_failures.spike": "critical", "signups.spike": "warning" }, [alert("ai_failures.spike", "warning")]);
    expect(result.raised).toEqual([]);
    expect(result.resolved).toEqual([]);
  });

  it("records lost and back transitions, and nothing on the first tick", () => {
    expect(diffWorkers(undefined, [heartbeat("worker:report", "missing")]).events).toEqual([]);
    const { events: changes } = diffWorkers({ "worker:report": "alive", "worker:gaps": "stale", "worker:sync": "alive" }, [
      heartbeat("worker:report", "missing"), heartbeat("worker:gaps", "alive"), heartbeat("worker:sync", "alive"),
    ]);
    expect(changes.map((change) => [change.worker, change.type])).toEqual([["worker:report", "lost"], ["worker:gaps", "back"]]);
  });

  it("counts worker starts of the last 24 hours", () => {
    expect(countRestarts({
      "worker:a": [{ type: "started", at: "2026-12-05T09:00:00Z" }, { type: "lost", at: "2026-12-05T08:59:00Z" }, { type: "started", at: "2026-12-03T09:00:00Z" }],
      "worker:b": [{ type: "started", at: "2026-12-04T11:00:00Z" }],
    }, NOW)).toBe(2);
  });
});

describe("operations monitor tick", () => {
  it("notifies admins once per change with a localized, idempotent notification", async () => {
    alerts.mockResolvedValue({ overall: "critical", alerts: [alert("workers.unhealthy", "critical", 1)], signals });
    await expect(runOpsMonitorTick(NOW)).resolves.toMatchObject({ raised: ["workers.unhealthy"], resolved: [] });
    expect(notify).toHaveBeenCalledOnce();
    const row = notify.mock.calls[0]![0];
    expect(row).toMatchObject({ role: "admin", type: "ADMIN_OPS_ALERT", eventKey: `OPS_ALERT:workers.unhealthy:critical:${Math.floor(NOW.getTime() / 3_600_000)}` });
    expect(renderNotification(row, "en").title).toBe("Critical alert: workers are down or stale");
    expect(renderNotification(row, "vi").title).toBe("Nghiêm trọng: worker ngừng chạy hoặc mất nhịp");

    // Same state on the next tick: nothing new to say.
    notify.mockClear();
    await runOpsMonitorTick(new Date(NOW.getTime() + 300_000));
    expect(notify).not.toHaveBeenCalled();

    // The alert clears: admins hear that it is resolved.
    alerts.mockResolvedValue({ overall: "ok", alerts: [], signals });
    await expect(runOpsMonitorTick(new Date(NOW.getTime() + 600_000))).resolves.toMatchObject({ resolved: ["workers.unhealthy"] });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: "ADMIN_OPS_RESOLVED", messageKey: "admin.ops_resolved" }));
  });

  it("writes worker lost events found between ticks", async () => {
    alerts.mockResolvedValue({ overall: "ok", alerts: [], signals });
    await runOpsMonitorTick(NOW);
    pipeline.getStatus.mockResolvedValue({ workers: { alive: 0, expected: 2, heartbeats: [heartbeat("worker:embedding", "stale"), heartbeat("worker:report", "missing")] } });
    await runOpsMonitorTick(new Date(NOW.getTime() + 300_000));
    expect(events.record).toHaveBeenCalledWith("worker:embedding", expect.objectContaining({ type: "lost" }));
    expect(events.record).toHaveBeenCalledOnce();
  });

  it("sends one digest per day with the 24h numbers", async () => {
    alerts.mockResolvedValue({ overall: "warning", alerts: [alert("ai_failures.recent", "warning"), alert("appeals.pending", "info")], signals });
    events.read.mockResolvedValue({ "worker:embedding": [{ type: "started", at: "2026-12-05T06:00:00Z" }], "worker:report": [] });
    await expect(sendOpsDigest(NOW)).resolves.toMatchObject({ critical: 0, warning: 1, alive: 1, expected: 2, restarts: 1, failed: 4, signups: 7 });
    const row = notify.mock.calls[0]![0];
    expect(row.eventKey).toBe("OPS_DIGEST:2026-12-05");
    expect(renderNotification(row, "vi").title).toBe("Báo cáo vận hành hằng ngày: có cảnh báo");
  });
});
