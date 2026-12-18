import type { AdminOpsAlert, AdminOpsSeverity } from "@trend/shared-types";
import { logger } from "../../infrastructure/logger.js";
import { redis } from "../../infrastructure/redis.js";
import { readWorkerEvents, recordWorkerEvent, type WorkerEventType } from "../../infrastructure/worker-heartbeat.js";
import { NOTIFICATION_LABELS, renderMessage, type NotificationLabelKey, type NotificationParamValue, type NotificationTextFields } from "../notifications/notification-messages.js";
import { notificationService } from "../notifications/notification.service.js";
import { pipelineService, type PipelineWorkerHeartbeat } from "../pipeline/pipeline.service.js";
import { adminOpsService } from "./admin-ops.service.js";

/**
 * Operations monitor, run by the notification worker. Each tick re-evaluates the deterministic early-warning rules
 * and tells admins only about changes: an alert that starts or escalates, and a critical alert that clears. It also
 * records "lost" / "back" events in the worker history when a heartbeat disappears or returns, so crashes (which
 * leave no "stopped" event) are visible later.
 */

type Severity = Extract<AdminOpsSeverity, "critical" | "warning">;
type WorkerState = PipelineWorkerHeartbeat["status"];
interface MonitorState { alerts: Record<string, Severity>; workers: Record<string, WorkerState> }

const STATE_KEY = "ops-monitor:state";
/** Long enough to survive worker restarts, so a restart does not re-announce every open alert. */
const STATE_TTL_SECONDS = 7 * 24 * 3600;
const HOUR_MS = 3_600_000;
/** An alert that flaps is announced at most once per window: critical hourly, warnings every 6 hours. */
const REPEAT_WINDOW_MS: Record<Severity, number> = { critical: HOUR_MS, warning: 6 * HOUR_MS };
const SEVERITY_RANK: Record<Severity, number> = { warning: 1, critical: 2 };

const isNotified = (alert: AdminOpsAlert): alert is AdminOpsAlert & { severity: Severity } => alert.severity === "critical" || alert.severity === "warning";

/** Alerts that are new or escalated since the previous tick, and critical alerts that are gone. Exported for tests. */
export function diffAlerts(previous: Record<string, Severity>, alerts: AdminOpsAlert[]) {
  const current = alerts.filter(isNotified);
  const next = Object.fromEntries(current.map((alert) => [alert.id, alert.severity])) as Record<string, Severity>;
  const raised = current.filter((alert) => !previous[alert.id] || SEVERITY_RANK[alert.severity] > SEVERITY_RANK[previous[alert.id]!]);
  const resolved = Object.entries(previous).filter(([id, severity]) => severity === "critical" && !next[id]).map(([id]) => id);
  return { raised, resolved, next };
}

/** Heartbeat transitions since the previous tick. Nothing is reported on the very first tick. Exported for tests. */
interface WorkerTransition { worker: string; type: WorkerEventType; detail: string }

export function diffWorkers(previous: Record<string, WorkerState> | undefined, heartbeats: PipelineWorkerHeartbeat[]) {
  const next = Object.fromEntries(heartbeats.map((row) => [row.workerName, row.status])) as Record<string, WorkerState>;
  if (!previous) return { events: [] as WorkerTransition[], next };
  const events = heartbeats.flatMap((row): WorkerTransition[] => {
    const before = previous[row.workerName];
    if (before === "alive" && row.status !== "alive") return [{ worker: row.workerName, type: "lost", detail: `heartbeat ${row.status}${row.lastSeenAt ? `, last seen ${row.lastSeenAt}` : ""}` }];
    if (before && before !== "alive" && row.status === "alive") return [{ worker: row.workerName, type: "back", detail: `heartbeat alive again (was ${before})` }];
    return [];
  });
  return { events, next };
}

function alertLabel(id: string): { label: NotificationLabelKey } {
  const key = `ops.alert.${id}`;
  return { label: (Object.prototype.hasOwnProperty.call(NOTIFICATION_LABELS, key) ? key : "ops.alert.other") as NotificationLabelKey };
}

/** Notification fields from a catalog key and params; the English rendering is stored as the fallback text. */
function text(key: "admin.ops_alert" | "admin.ops_resolved" | "admin.ops_digest", params: Record<string, NotificationParamValue>): NotificationTextFields {
  const english = renderMessage(key, params, "en");
  if (!english) throw new Error(`Notification "${key}" is missing a param`);
  return { messageKey: key, messageParams: params, ...english };
}

async function readState(): Promise<MonitorState | null> {
  try {
    const raw = await redis.get(STATE_KEY);
    return raw ? JSON.parse(raw) as MonitorState : null;
  } catch (err) {
    logger.warn({ err }, "ops monitor state unreadable; starting fresh");
    return null;
  }
}

async function notifyAdmins(fields: NotificationTextFields, type: string, eventKey: string) {
  // eventKey makes the write idempotent: a retried tick or a flapping alert within its window adds no second row.
  await notificationService.create({ role: "admin", type, eventKey, ...fields });
}

export async function runOpsMonitorTick(now = new Date()) {
  const [result, pipeline, state] = await Promise.all([adminOpsService.alerts("en", true), pipelineService.getStatus(), readState()]);
  const alerts = diffAlerts(state?.alerts ?? {}, result.alerts);
  const workers = diffWorkers(state?.workers, pipeline.workers.heartbeats);
  const bucket = (severity: Severity) => Math.floor(now.getTime() / REPEAT_WINDOW_MS[severity]);

  for (const alert of alerts.raised) {
    await notifyAdmins(
      text("admin.ops_alert", { severity: { label: `ops.severity.${alert.severity}` }, alert: alertLabel(alert.id), value: alert.value ?? "—" }),
      "ADMIN_OPS_ALERT", `OPS_ALERT:${alert.id}:${alert.severity}:${bucket(alert.severity)}`,
    );
  }
  for (const id of alerts.resolved) {
    await notifyAdmins(text("admin.ops_resolved", { alert: alertLabel(id) }), "ADMIN_OPS_RESOLVED", `OPS_RESOLVED:${id}:${Math.floor(now.getTime() / HOUR_MS)}`);
  }
  for (const event of workers.events) await recordWorkerEvent(event.worker, { type: event.type, detail: event.detail, at: now.toISOString() });

  const next: MonitorState = { alerts: alerts.next, workers: workers.next };
  await redis.set(STATE_KEY, JSON.stringify(next), "EX", STATE_TTL_SECONDS);
  return { overall: result.overall, raised: alerts.raised.map((alert) => alert.id), resolved: alerts.resolved, workerEvents: workers.events.length };
}

/** Number of "started" events in the last 24h per worker; the first start of a fresh deployment counts too. */
export function countRestarts(events: Record<string, Array<{ type: string; at: string }>>, now = new Date()): number {
  const since = now.getTime() - 24 * HOUR_MS;
  let count = 0;
  for (const list of Object.values(events)) count += list.filter((event) => event.type === "started" && Date.parse(event.at) >= since).length;
  return count;
}

/** One summary notification per day for every admin. */
export async function sendOpsDigest(now = new Date()) {
  const [result, pipeline] = await Promise.all([adminOpsService.alerts("en", true), pipelineService.getStatus()]);
  const events = await readWorkerEvents(pipeline.workers.heartbeats.map((row) => row.workerName), 50);
  const params = {
    status: { label: `ops.status.${result.overall}` as NotificationLabelKey },
    critical: result.alerts.filter((alert) => alert.severity === "critical").length,
    warning: result.alerts.filter((alert) => alert.severity === "warning").length,
    alive: pipeline.workers.alive, expected: pipeline.workers.expected,
    restarts: countRestarts(events, now),
    failed: result.signals.failedAiWork.last24h,
    signups: result.signals.signups.last24h,
  };
  await notifyAdmins(text("admin.ops_digest", params), "ADMIN_OPS_DIGEST", `OPS_DIGEST:${now.toISOString().slice(0, 10)}`);
  return params;
}
