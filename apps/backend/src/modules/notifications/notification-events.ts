import pg from "pg";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import type { Prisma } from "../../generated/prisma/client.js";

/**
 * Live notification events.
 *
 * Notifications are written by the API process and by workers, sometimes
 * inside a transaction. They are announced with PostgreSQL `pg_notify`: the
 * database delivers it only when the writing transaction commits (and drops it
 * on rollback), from any process, so a client never hears about a row it then
 * cannot read. The API process keeps one `LISTEN` connection and fans the
 * events out to the open streams of that user.
 *
 * The event carries no text: only what a client needs to know that it should
 * reload (and which project a mentoring message belongs to).
 */
export const NOTIFICATION_CHANNEL = "lumigap_notifications";

export interface NotificationEvent {
  id: string;
  userId: string | null;
  role: string | null;
  type: string;
  targetKind: string | null;
  targetId: string | null;
}

type Row = {
  id: string;
  legacyMongoId?: string | null;
  userId: string | null;
  role?: string | null;
  type: string;
  targetKind?: string | null;
  targetUuid?: string | null;
  targetLegacyMongoId?: string | null;
};

export function notificationEventOf(row: Row): NotificationEvent {
  return {
    id: row.legacyMongoId ?? row.id,
    userId: row.userId,
    role: row.role ?? null,
    type: row.type,
    targetKind: row.targetKind ?? null,
    targetId: row.targetLegacyMongoId ?? row.targetUuid ?? null,
  };
}

type Db = Pick<Prisma.TransactionClient, "$executeRaw">;

/**
 * Announces a notification row. Inside a transaction the announcement waits
 * for the commit. Never throws: a missed live event only delays the client
 * until its next reload.
 */
export async function announceNotification(db: Db, row: Row): Promise<void> {
  if (!row.userId && !row.role) return;
  if (typeof db.$executeRaw !== "function") return;
  try {
    await db.$executeRaw`SELECT pg_notify(${NOTIFICATION_CHANNEL}, ${JSON.stringify(notificationEventOf(row))})`;
  } catch (err) {
    logger.warn({ err }, "notification announcement failed");
  }
}

type Listener = (event: NotificationEvent) => void;

/** Keys a stream listens on: its user, and its role for role-wide rows. */
const userKey = (id: string) => `user:${id}`;
const roleKey = (role: string) => `role:${role}`;

export class NotificationEventHub {
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(private readonly onFirst: () => void = () => {}) {}

  get size(): number {
    let n = 0;
    for (const set of this.listeners.values()) n += set.size;
    return n;
  }

  /** Listens for one user's rows, and role-wide rows of [role] when given. */
  subscribe(userId: string, role: string | null, listener: Listener): () => void {
    const keys = [userKey(userId), ...(role ? [roleKey(role)] : [])];
    for (const key of keys) {
      const set = this.listeners.get(key) ?? new Set<Listener>();
      set.add(listener);
      this.listeners.set(key, set);
    }
    this.onFirst();
    return () => {
      for (const key of keys) {
        const set = this.listeners.get(key);
        if (!set) continue;
        set.delete(listener);
        if (set.size === 0) this.listeners.delete(key);
      }
    };
  }

  publish(event: NotificationEvent): void {
    const targets = new Set<Listener>();
    if (event.userId) for (const l of this.listeners.get(userKey(event.userId)) ?? []) targets.add(l);
    if (event.role) for (const l of this.listeners.get(roleKey(event.role)) ?? []) targets.add(l);
    for (const listener of targets) {
      try {
        listener(event);
      } catch (err) {
        logger.warn({ err }, "notification listener failed");
      }
    }
  }
}

export function parseNotificationEvent(payload: string | undefined): NotificationEvent | null {
  if (!payload) return null;
  try {
    const v = JSON.parse(payload) as Partial<NotificationEvent>;
    if (typeof v.id !== "string" || typeof v.type !== "string") return null;
    return {
      id: v.id,
      userId: typeof v.userId === "string" ? v.userId : null,
      role: typeof v.role === "string" ? v.role : null,
      type: v.type,
      targetKind: typeof v.targetKind === "string" ? v.targetKind : null,
      targetId: typeof v.targetId === "string" ? v.targetId : null,
    };
  } catch {
    return null;
  }
}

/**
 * One `LISTEN` connection for the process, opened when the first stream
 * subscribes and reopened with backoff after a failure.
 */
class NotificationListenerConnection {
  private client: pg.Client | null = null;
  private connecting = false;
  private retry = 0;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private readonly hub: () => NotificationEventHub) {}

  ensure(): void {
    if (this.client || this.connecting || this.stopped || !env.DATABASE_URL) return;
    this.connecting = true;
    const client = new pg.Client({ connectionString: env.DATABASE_URL });
    const fail = (err: unknown) => {
      if (this.client === client) this.client = null;
      this.connecting = false;
      client.removeAllListeners();
      void client.end().catch(() => undefined);
      if (this.stopped) return;
      const delay = Math.min(30_000, 1_000 * 2 ** this.retry++);
      logger.warn({ err, delay }, "notification listener disconnected; retrying");
      this.timer = setTimeout(() => { this.timer = null; this.ensure(); }, delay);
      this.timer.unref?.();
    };
    client.on("error", fail);
    client.on("end", () => fail(new Error("connection ended")));
    client.on("notification", msg => {
      if (msg.channel !== NOTIFICATION_CHANNEL) return;
      const event = parseNotificationEvent(msg.payload);
      if (event) this.hub().publish(event);
    });
    client.connect()
      .then(() => client.query(`LISTEN ${NOTIFICATION_CHANNEL}`))
      .then(() => {
        this.client = client;
        this.connecting = false;
        this.retry = 0;
      })
      .catch(fail);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    const client = this.client;
    this.client = null;
    if (client) {
      client.removeAllListeners();
      await client.end().catch(() => undefined);
    }
  }
}

const connection = new NotificationListenerConnection(() => notificationEventHub);
export const notificationEventHub = new NotificationEventHub(() => connection.ensure());
export const stopNotificationListener = () => connection.stop();
