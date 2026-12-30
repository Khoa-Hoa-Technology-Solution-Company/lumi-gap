import type { Request, Response } from "express";
import type { ProjectChatEvent } from "@trend/shared-types";
import { projectChatEventHub } from "./project-chat.events.js";
import { manuscriptEvents, type MemberRevokedEvent } from "../workspaces/manuscript-events.js";
import { projectChatService } from "./project-chat.service.js";
import { assertLiveRequestSession } from "../../common/middleware/auth.js";
import type { ClearProjectPaperChatQuery, ListProjectChatQuery } from "./dto/project-chat.schema.js";

export class ProjectChatController {
  async sendMessage(req: Request, res: Response) {
    const projectId = req.params.id as string;
    const userId = req.user!.sub;
    const { message, scope = "private", clientKey, paperId, selectedPassage } = req.body as {
      message: string;
      scope?: "private" | "team";
      clientKey?: string;
      paperId?: string;
      selectedPassage?: { quote: string; locator?: string; sourceScope?: "ABSTRACT" | "FULL_TEXT" | "UNSPECIFIED" };
    };
    const result = await projectChatService.sendMessage(projectId, userId, message, scope, clientKey, { paperId, selectedPassage });
    res.json({ success: true, data: result, meta: null });
  }

  async getSources(req: Request, res: Response) {
    const projectId = req.params.id as string;
    const userId = req.user!.sub;
    const sources = await projectChatService.getSourcesOverview(projectId, userId);
    res.json({ success: true, data: sources, meta: null });
  }

  async listHistory(req: Request, res: Response) {
    const projectId = req.params.id as string;
    const userId = req.user!.sub;
    const { limit, scope, beforeId, paperId } = req.query as unknown as ListProjectChatQuery;
    const messages = await projectChatService.listHistory(projectId, userId, limit, scope, beforeId, paperId);
    res.json({ success: true, data: { messages }, meta: { count: messages.length } });
  }

  async clearPaperHistory(req: Request, res: Response) {
    const projectId = req.params.id as string;
    const userId = req.user!.sub;
    const { paperId } = req.query as unknown as ClearProjectPaperChatQuery;
    const result = await projectChatService.clearPaperHistory(projectId, userId, paperId);
    res.json({ success: true, data: result, meta: null });
  }

  async setPinned(req: Request, res: Response) {
    const projectId = req.params.id as string;
    const messageId = req.params.messageId as string;
    const userId = req.user!.sub;
    const { pinned } = req.body as { pinned: boolean };
    const message = await projectChatService.setPinned(projectId, messageId, userId, pinned);
    res.json({ success: true, data: { message }, meta: null });
  }

  async streamEvents(req: Request, res: Response) {
    const projectId = req.params.id as string;
    const userId = req.user!.sub;
    const { scope = "team" } = req.query as unknown as { scope?: "private" | "team" };
    const canonicalProjectId = await projectChatService.assertCanOpenEvents(projectId, userId);

    req.socket.setTimeout(0);
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    writeSse(res, {
      type: "ready",
      projectId: canonicalProjectId,
      scope,
      occurredAt: new Date().toISOString(),
    });

    let closed = false;
    const onRevoked = (payload: MemberRevokedEvent) => {
      if (payload.projectId === canonicalProjectId && payload.userId === userId) cleanup();
    };
    const cleanup = () => {
      if (closed) return;
      closed = true; clearInterval(heartbeat); unsubscribe(); manuscriptEvents.off("member-revoked", onRevoked); res.end();
    };
    manuscriptEvents.on("member-revoked", onRevoked);
    const unsubscribe = projectChatEventHub.subscribe(canonicalProjectId, (event) => {
      if (event.scope !== scope) return;
      void assertLiveRequestSession(req).then(() => projectChatService.assertCanOpenEvents(projectId, userId)).then(() => { if (!closed) writeSse(res, event); }).catch(cleanup);
    });
    const heartbeat = setInterval(() => {
      void assertLiveRequestSession(req).then(() => projectChatService.assertCanOpenEvents(projectId, userId)).then(() => { if (!closed) res.write(`: heartbeat ${Date.now()}\n\n`); }).catch(cleanup);
    }, 25_000);
    req.on("close", cleanup);
  }
}

export const projectChatController = new ProjectChatController();

function writeSse(res: Response, event: ProjectChatEvent): void {
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}
