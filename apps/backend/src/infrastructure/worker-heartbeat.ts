import os from "node:os";
import type { PipelineQueueName } from "../modules/pipeline/pipeline.service.js";
import { redis } from "./redis.js";
import { logger } from "./logger.js";

const HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_TTL_SECONDS = 180;

const WORKER_KEYS = [
  "worker:report",
  "worker:gaps",
  "worker:embedding",
  "worker:paper-analysis",
  "worker:notifications",
  "worker:sync",
  "worker:openalex-ingest",
  "worker:corpus-validation",
  "worker:ai-jobs",
  "worker:community-summary",
  "worker:manuscript-compile",
  "worker:tagging",
  "worker:topic-backfill",
  "worker:trend-forecast",
] as const;

export type WorkerName = (typeof WORKER_KEYS)[number];

export interface WorkerHeartbeatRecord {
  workerName: WorkerName;
  queueName: PipelineQueueName;
  hostname: string;
  pid: number;
  startedAt: string;
  lastSeenAt: string;
}

export function startWorkerHeartbeat(input: {
  workerName: WorkerName;
  queueName: PipelineQueueName;
}): () => Promise<void> {
  const startedAt = new Date().toISOString();
  const write = async () => {
    const heartbeat: WorkerHeartbeatRecord = {
      workerName: input.workerName,
      queueName: input.queueName,
      hostname: os.hostname(),
      pid: process.pid,
      startedAt,
      lastSeenAt: new Date().toISOString(),
    };
    try {
      await redis.set(heartbeatKey(input.workerName), JSON.stringify(heartbeat), "EX", HEARTBEAT_TTL_SECONDS);
    } catch (err) {
      logger.warn({ err, workerName: input.workerName }, "worker heartbeat write failed");
    }
  };

  void write();
  void recordWorkerEvent(input.workerName, { type: "started", hostname: os.hostname(), pid: process.pid });
  const timer = setInterval(() => void write(), HEARTBEAT_INTERVAL_MS);

  return async () => {
    clearInterval(timer);
    try {
      await redis.del(heartbeatKey(input.workerName));
    } catch (err) {
      logger.warn({ err, workerName: input.workerName }, "worker heartbeat cleanup failed");
    }
    await recordWorkerEvent(input.workerName, { type: "stopped", hostname: os.hostname(), pid: process.pid });
  };
}

/**
 * Lifecycle history of each worker, newest first. "started" / "stopped" are written by the worker itself;
 * "lost" / "back" are written by the operations monitor when the heartbeat disappears or returns, so a crash
 * (no "stopped") is still visible. A restart is a "started" event.
 */
export type WorkerEventType = "started" | "stopped" | "lost" | "back";
export interface WorkerEvent {
  type: WorkerEventType;
  at: string;
  hostname?: string;
  pid?: number;
  detail?: string;
}

const WORKER_EVENTS_KEPT = 50;
const WORKER_EVENTS_TTL_SECONDS = 14 * 24 * 3600;

export async function recordWorkerEvent(workerName: string, event: Omit<WorkerEvent, "at"> & { at?: string }): Promise<void> {
  const key = eventsKey(workerName);
  try {
    await redis.multi()
      .lpush(key, JSON.stringify({ ...event, at: event.at ?? new Date().toISOString() }))
      .ltrim(key, 0, WORKER_EVENTS_KEPT - 1)
      .expire(key, WORKER_EVENTS_TTL_SECONDS)
      .exec();
  } catch (err) {
    logger.warn({ err, workerName }, "worker event write failed");
  }
}

/** The latest `limit` events of each named worker (missing or unreadable history gives an empty list). */
export async function readWorkerEvents(workerNames: readonly string[], limit = 20): Promise<Record<string, WorkerEvent[]>> {
  const pipeline = redis.pipeline();
  for (const name of workerNames) pipeline.lrange(eventsKey(name), 0, Math.max(0, limit - 1));
  const results = (await pipeline.exec()) ?? [];
  return Object.fromEntries(workerNames.map((name, index) => {
    const [error, values] = results[index] ?? [];
    const events = !error && Array.isArray(values) ? values.flatMap((value) => {
      try { return [JSON.parse(String(value)) as WorkerEvent]; } catch { return []; }
    }) : [];
    return [name, events];
  }));
}

function eventsKey(workerName: string): string {
  return `worker-events:${workerName}`;
}

export async function readWorkerHeartbeats(): Promise<WorkerHeartbeatRecord[]> {
  const values = await redis.mget(WORKER_KEYS.map(heartbeatKey));
  return values.flatMap((value) => {
    if (!value) return [];
    try {
      return [JSON.parse(value) as WorkerHeartbeatRecord];
    } catch {
      return [];
    }
  });
}

function heartbeatKey(workerName: WorkerName): string {
  return `worker-heartbeat:${workerName}`;
}
