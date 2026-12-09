import { Router } from "express";
import { assertLiveRequestSession, requireAuth } from "../../common/middleware/auth.js";
import { notificationEventHub, type NotificationEvent } from "./notification-events.js";
import { validate } from "../../common/middleware/validate.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { notificationService } from "./notification.service.js";
import { ListNotificationsQuerySchema, RegisterDeviceTokenSchema, UnregisterDeviceTokenSchema, type ListNotificationsQuery } from "./dto/device-token.schema.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";

export const notificationRouter: Router = Router();

notificationRouter.post("/device-token", requireAuth, validate(RegisterDeviceTokenSchema), async (req, res, next) => {
  try {
    const token = await notificationService.registerDeviceToken(String(req.user!.sub), req.body);
    res.status(201).json({
      success: true,
      data: {
        id: publicDatabaseId(token),
        platform: token.platform,
        lastSeenAt: token.lastSeenAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

notificationRouter.delete("/device-token", requireAuth, validate(UnregisterDeviceTokenSchema), async (req, res, next) => {
  try {
    const disabled = await notificationService.unregisterDeviceToken(String(req.user!.sub), req.body.token);
    res.json({ success: true, data: { disabled } });
  } catch (error) {
    next(error);
  }
});

notificationRouter.get("/", requireAuth, validate(ListNotificationsQuerySchema, "query"), async (req, res, next) => {
  try {
    const userId = String(req.user!.sub);
    const role = String(req.user!.role);
    const { locale } = req.query as unknown as ListNotificationsQuery;
    const notifications = await notificationService.list(userId, role, locale);
    res.json({ success: true, data: notifications });
  } catch (error) {
    next(error);
  }
});

/**
 * Live stream of the caller's new notifications (Server-Sent Events). Each
 * event only says that a notification arrived (id, type, target); the client
 * then reloads its list, which applies all the usual visibility rules. The
 * session is rechecked on every event and heartbeat, so an expired token or a
 * signed-out session ends the stream and the client reconnects.
 */
notificationRouter.get("/events", requireAuth, async (req, res, next) => {
  let owner: { id: string } | null;
  try {
    owner = await notificationService.owner(String(req.user!.sub));
  } catch (error) {
    return next(error);
  }
  if (!owner) return next(AppError.unauthorized("Account is no longer active"));
  const role = String(req.user!.role);

  req.socket.setTimeout(0);
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  writeSse(res, "ready", { occurredAt: new Date().toISOString() });

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  };
  const unsubscribe = notificationEventHub.subscribe(owner.id, role === "admin" ? "admin" : null, (event: NotificationEvent) => {
    void assertLiveRequestSession(req)
      .then(() => { if (!closed) writeSse(res, "notification", { id: event.id, type: event.type, targetKind: event.targetKind, targetId: event.targetId }); })
      .catch(cleanup);
  });
  const heartbeat = setInterval(() => {
    void assertLiveRequestSession(req)
      .then(() => { if (!closed) res.write(`: heartbeat ${Date.now()}\n\n`); })
      .catch(cleanup);
  }, 25_000);
  req.on("close", cleanup);
});

function writeSse(res: import("express").Response, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

notificationRouter.patch("/:id/read", requireAuth, async (req, res, next) => {
  try {
    const userId = String(req.user!.sub);
    await notificationService.markAsRead(String(req.params.id), userId);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

notificationRouter.post("/read-all", requireAuth, async (req, res, next) => {
  try {
    const userId = String(req.user!.sub);
    const role = String(req.user!.role);
    await notificationService.markAllAsRead(userId, role);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});
