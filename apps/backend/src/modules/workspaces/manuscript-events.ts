import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { Redis } from "ioredis";
import { redis } from "../../infrastructure/redis.js";
import { logger } from "../../infrastructure/logger.js";

export interface MemberRevokedEvent {
  projectId: string;
  userId: string;
}

const REVOCATION_CHANNEL = "lumigap:access:member-revoked";
const INSTANCE_ID = randomUUID();

export const manuscriptEvents = new EventEmitter();
manuscriptEvents.setMaxListeners(100);

let subscriber: Redis | null = null;

/**
 * Emit an immediate in-process access revocation event and fan out across Redis
 * when connected so multi-instance WebSocket/SSE servers disconnect revoked
 * collaborators without waiting for periodic re-authorization intervals.
 */
export function publishMemberRevoked(payload: MemberRevokedEvent): void {
  manuscriptEvents.emit("member-revoked", payload);
  if (redis.status === "ready") {
    void redis
      .publish(REVOCATION_CHANNEL, JSON.stringify({ ...payload, instanceId: INSTANCE_ID }))
      .catch(err => {
        logger.warn({ err, projectId: payload.projectId }, "Failed to publish cross-instance member-revoked event");
      });
  }
}

export function startRevocationSubscriber(): void {
  if (subscriber || redis.status !== "ready") return;
  try {
    const sub = redis.duplicate();
    subscriber = sub;
    sub.on("error", err => {
      logger.warn({ err }, "Revocation Redis subscriber error");
    });
    sub.on("message", (channel, raw) => {
      if (channel !== REVOCATION_CHANNEL) return;
      try {
        const parsed = JSON.parse(raw) as Partial<MemberRevokedEvent & { instanceId?: string }>;
        if (!parsed.projectId || !parsed.userId || parsed.instanceId === INSTANCE_ID) return;
        manuscriptEvents.emit("member-revoked", { projectId: parsed.projectId, userId: parsed.userId });
      } catch {
        /* ignore malformed pub/sub message */
      }
    });
    void sub.subscribe(REVOCATION_CHANNEL).catch(err => {
      logger.warn({ err }, "Failed to subscribe to member-revoked channel");
    });
  } catch (err) {
    logger.warn({ err }, "Could not initialize revocation Redis subscriber");
  }
}

export async function stopRevocationSubscriber(): Promise<void> {
  const sub = subscriber;
  subscriber = null;
  if (!sub) return;
  try {
    if (sub.status === "ready") await sub.quit();
    else sub.disconnect();
  } catch {
    sub.disconnect();
  }
}
