import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.db }));
vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn() } }));

const mocks = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn() },
    notification: { create: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    $executeRaw: vi.fn(),
  },
}));

import {
  NOTIFICATION_CHANNEL,
  NotificationEventHub,
  announceNotification,
  notificationEventOf,
  parseNotificationEvent,
  type NotificationEvent,
} from "../notification-events.js";
import { notificationService } from "../notification.service.js";
import { notificationText } from "../notification-messages.js";

const userId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const projectId = "33333333-3333-4333-8333-333333333333";

const event = (over: Partial<NotificationEvent> = {}): NotificationEvent => ({
  id: "n1", userId, role: null, type: "MENTOR_CHAT_MESSAGE", targetKind: "project", targetId: projectId, ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.db.user.findUnique.mockResolvedValue({ id: userId, legacyMongoId: null });
});

describe("notification event hub", () => {
  it("delivers a row to its user only, and role-wide rows to that role", () => {
    const hub = new NotificationEventHub();
    const mine = vi.fn(), other = vi.fn(), admin = vi.fn();
    hub.subscribe(userId, null, mine);
    hub.subscribe(otherId, null, other);
    hub.subscribe(otherId, "admin", admin);
    hub.publish(event());
    expect(mine).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    expect(admin).not.toHaveBeenCalled();
    hub.publish(event({ userId: null, role: "admin" }));
    expect(admin).toHaveBeenCalledTimes(1);
    expect(mine).toHaveBeenCalledTimes(1);
  });

  it("delivers once to a listener that matches both its user and its role", () => {
    const hub = new NotificationEventHub();
    const admin = vi.fn();
    hub.subscribe(userId, "admin", admin);
    hub.publish(event({ role: "admin" }));
    expect(admin).toHaveBeenCalledTimes(1);
  });

  it("stops after unsubscribe and forgets empty keys", () => {
    const hub = new NotificationEventHub();
    const l = vi.fn();
    const off = hub.subscribe(userId, "admin", l);
    expect(hub.size).toBe(2);
    off();
    hub.publish(event());
    expect(l).not.toHaveBeenCalled();
    expect(hub.size).toBe(0);
  });

  it("one failing listener does not stop the others", () => {
    const hub = new NotificationEventHub();
    const ok = vi.fn();
    hub.subscribe(userId, null, () => { throw new Error("closed socket"); });
    hub.subscribe(userId, null, ok);
    hub.publish(event());
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("opens the database listener when the first stream subscribes", () => {
    const onFirst = vi.fn();
    new NotificationEventHub(onFirst).subscribe(userId, null, vi.fn());
    expect(onFirst).toHaveBeenCalled();
  });
});

describe("notification event payload", () => {
  it("carries ids and type only, never the text", () => {
    const e = notificationEventOf({ id: "n1", userId, type: "MENTOR_CHAT_MESSAGE", targetKind: "project", targetUuid: projectId });
    expect(e).toEqual(event());
    expect(JSON.stringify(e)).not.toMatch(/title|message/);
  });

  it("parses only well-formed payloads", () => {
    expect(parseNotificationEvent(JSON.stringify(event()))).toEqual(event());
    expect(parseNotificationEvent("not json")).toBeNull();
    expect(parseNotificationEvent(JSON.stringify({ type: "X" }))).toBeNull();
    expect(parseNotificationEvent(undefined)).toBeNull();
  });

  it("announces through pg_notify on the given client, and never throws", async () => {
    const db = { $executeRaw: vi.fn().mockResolvedValue(1) };
    await announceNotification(db as never, { id: "n1", userId, type: "T" });
    const [sql, channel, payload] = db.$executeRaw.mock.calls[0]!;
    expect((sql as TemplateStringsArray).join("?")).toContain("pg_notify");
    expect(channel).toBe(NOTIFICATION_CHANNEL);
    expect(JSON.parse(payload as string)).toMatchObject({ id: "n1", userId, type: "T" });
    db.$executeRaw.mockRejectedValueOnce(new Error("db down"));
    await expect(announceNotification(db as never, { id: "n2", userId, type: "T" })).resolves.toBeUndefined();
  });

  it("does not announce a row nobody can receive", async () => {
    const db = { $executeRaw: vi.fn() };
    await announceNotification(db as never, { id: "n1", userId: null, role: null, type: "T" });
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });
});

describe("creating a notification", () => {
  it("announces inside the caller's transaction, so it waits for the commit", async () => {
    const tx = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: userId, legacyMongoId: null }) },
      notification: { create: vi.fn().mockResolvedValue({ id: "n1", legacyMongoId: null, userId, type: "MENTOR_CHAT_MESSAGE" }) },
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    await notificationService.create({ userId, ...notificationText("reviews.request_accepted", { actor: "Dr. Lan" }), type: "MENTOR_CHAT_MESSAGE" }, tx as never);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(mocks.db.$executeRaw).not.toHaveBeenCalled();
  });
});
