import { currentProjectMembership } from "../authorization/project-membership.js";
import type { Prisma } from "../../generated/prisma/client.js";

export async function canDeliverWorkspaceNotification(row: { type: string; userId: string | null; targetUuid: string | null; eventKey?: string | null; emailPayload?: Prisma.JsonValue }) {
  if (row.type === "MENTOR_GUIDANCE_UPDATED") {
    const payload = row.emailPayload;
    if (!row.userId || !row.targetUuid || !payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.accessId !== "string" || typeof payload.feedbackId !== "string") return false;
    try {
      const { mentorAccessService } = await import("./mentor-access.service.js");
      const thread = await mentorAccessService.feedback(row.targetUuid, row.userId, payload.accessId, 1, undefined, { threadId: payload.feedbackId });
      return thread.items.some(item => item.id === payload.feedbackId);
    } catch { return false; }
  }
  if (!row.type.startsWith("PROJECT_WORKSPACE_")) return true;
  if (!row.userId || !row.targetUuid) return false;
  // Legacy notices link to private team workspaces. MentorAccess feedback is
  // delivered through its separately authorized workspace, never these routes.
  return Boolean(await currentProjectMembership(row.targetUuid, row.userId));
}
