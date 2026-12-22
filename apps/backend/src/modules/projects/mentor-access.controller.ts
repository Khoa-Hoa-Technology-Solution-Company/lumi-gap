import type { Request, Response } from "express";
import { assertLiveRequestSession } from "../../common/middleware/auth.js";
import { manuscriptEvents, type MemberRevokedEvent } from "../workspaces/manuscript-events.js";
import { mentorAccessService as service } from "./mentor-access.service.js";
import { readMentorChatInbox } from "./mentor-chat-inbox.service.js";
import { mentorChatReferences } from "./mentor-chat-references.service.js";
import { mentorChatEventHub, type MentorChatStreamEvent } from "./mentor-chat.events.js";
import { mentorAccessPageSchema, mentorChatInboxSchema, mentorChatReferenceListSchema, mentorChatReferenceSchema, mentorFeedbackPageSchema, mentorResourceInboxSchema, progressMetricsQuerySchema } from "./dto/mentor-access.schema.js";
const project = (r: Request) => String(r.params.id), actor = (r: Request) => r.user!.sub, access = (r: Request) => String(r.params.accessId), item = (r: Request) => String(r.params.itemId);
const send = (r: Response, data: unknown, status = 200) => r.status(status).json({ success: true, data });
function writeSse(res: Response, event: MentorChatStreamEvent): void {
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}
export const mentorAccessController = {
  chatInbox: async (r: Request, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    return send(res, await readMentorChatInbox(actor(r), mentorChatInboxSchema.parse(r.query)));
  },
  streamChatEvents: async (r: Request, res: Response) => {
    const projectId = project(r);
    const userId = actor(r);
    const { canonicalProjectId, allowedMentorUserId } = await service.assertCanOpenChatEvents(projectId, userId);

    r.socket.setTimeout(0);
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    writeSse(res, {
      type: "ready",
      projectId,
      occurredAt: new Date().toISOString(),
    });

    let closed = false;
    const onRevoked = (payload: MemberRevokedEvent) => {
      if (payload.projectId === canonicalProjectId && payload.userId === userId) cleanup();
    };
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      manuscriptEvents.off("member-revoked", onRevoked);
      res.end();
    };
    manuscriptEvents.on("member-revoked", onRevoked);
    const unsubscribe = mentorChatEventHub.subscribe(canonicalProjectId, event => {
      if (allowedMentorUserId && event.mentorUserId && event.mentorUserId !== allowedMentorUserId) return;
      void assertLiveRequestSession(r)
        .then(() => service.assertCanOpenChatEvents(projectId, userId))
        .then(() => { if (!closed) writeSse(res, event); })
        .catch(cleanup);
    });
    const heartbeat = setInterval(() => {
      void assertLiveRequestSession(r)
        .then(() => service.assertCanOpenChatEvents(projectId, userId))
        .then(() => { if (!closed) res.write(`: heartbeat ${Date.now()}\n\n`); })
        .catch(cleanup);
    }, 25_000);
    r.on("close", cleanup);
  },
  markChatRead: async (r: Request, res: Response) => send(res, await service.markChatRead(project(r), actor(r), access(r), r.body.messageId)),
  chatReferences: async (r: Request, res: Response) => {
    const query = mentorChatReferenceListSchema.parse(r.query);
    return send(res, await mentorChatReferences.list(project(r), actor(r), access(r), query.kind, query.q, query.page));
  },
  chatReference: async (r: Request, res: Response) => {
    const ref = mentorChatReferenceSchema.parse(r.query);
    return send(res, await mentorChatReferences.resolve(project(r), actor(r), access(r), ref));
  },
  paperShares: async (r: Request, res: Response) => send(res, await service.paperShares(project(r), actor(r), String(r.params.paperId), mentorAccessPageSchema.parse(r.query).page)),
  inbox: async (r: Request, res: Response) => { const query = mentorResourceInboxSchema.parse(r.query); res.set("Cache-Control", "private, no-store"); return send(res, await service.inbox(actor(r), query.page, query)); },
  tasks: async (r: Request, res: Response) => send(res, await service.tasks(project(r), actor(r), mentorAccessPageSchema.parse(r.query).page)),
  progressMetrics: async (r: Request, res: Response) => send(res, await service.progressMetrics(project(r), actor(r), progressMetricsQuerySchema.parse(r.query))),
  workspace: async (r: Request, res: Response) => send(res, await service.workspace(project(r), actor(r), mentorAccessPageSchema.parse(r.query).page, mentorAccessPageSchema.parse(r.query).activeOnly === "true", mentorAccessPageSchema.parse(r.query).accessId)),
  catalog: async (r: Request, res: Response) => send(res, await service.catalog(project(r), actor(r), mentorAccessPageSchema.parse(r.query))),
  configure: async (r: Request, res: Response) => send(res, await service.configure(project(r), actor(r), access(r), r.body)),
  revoke: async (r: Request, res: Response) => send(res, await service.revoke(project(r), actor(r), access(r), r.body)),
  share: async (r: Request, res: Response) => send(res, await service.share(project(r), actor(r), access(r), r.body), 201),
  paperPdf: async (r: Request, res: Response) => { const file=await service.paperPdf(project(r),actor(r),access(r),item(r)); res.set({"Content-Type":"application/pdf","Content-Disposition":'inline; filename="shared-paper.pdf"',"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}); return res.send(Buffer.from(file.content)); },
  resource: async (r: Request, res: Response) => send(res, await service.resource(project(r), actor(r), access(r), item(r))),
  unshare: async (r: Request, res: Response) => send(res, await service.unshare(project(r), actor(r), access(r), item(r), r.body)),
  feedback: async (r: Request, res: Response) => { const query = mentorFeedbackPageSchema.parse(r.query); return send(res, await service.feedback(project(r), actor(r), access(r), query.page, query.shareId, query)); },
  comment: async (r: Request, res: Response) => send(res, await service.comment(project(r), actor(r), access(r), r.body), 201),
  handle: async (r: Request, res: Response) => send(res, await service.handle(project(r), actor(r), access(r), item(r), r.body)),
  assignTask: async (r: Request, res: Response) => send(res, await service.assignTask(project(r), actor(r), access(r), r.body), 201),
  withdrawTask: async (r: Request, res: Response) => send(res, await service.withdrawTask(project(r), actor(r), access(r), item(r), r.body)),
  acceptTaskProposal: async (r: Request, res: Response) => send(res, await service.acceptTaskProposal(project(r), actor(r), access(r), item(r), r.body), 201),
  reportTaskResult: async (r: Request, res: Response) => send(res, await service.reportTaskResult(project(r), actor(r), access(r), item(r), r.body), 201),
  reviewTaskResult: async (r: Request, res: Response) => send(res, await service.reviewTaskResult(project(r), actor(r), access(r), item(r), r.body)),
  history: async (r: Request, res: Response) => send(res, await service.history(project(r), actor(r), access(r), mentorAccessPageSchema.parse(r.query).page)),
  agreements: async (r: Request, res: Response) => send(res, await service.agreements(project(r), actor(r), access(r), mentorAccessPageSchema.parse(r.query).page)),
  propose: async (r: Request, res: Response) => send(res, await service.proposeAgreement(project(r), actor(r), access(r), r.body), 201),
  respond: async (r: Request, res: Response) => send(res, await service.respondAgreement(project(r), actor(r), access(r), item(r), r.body.status)),
};
