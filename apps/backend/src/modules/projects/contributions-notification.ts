import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import type { WorkspaceContext } from "./workspace-access.js";

export async function contributionsNotify(
  context: WorkspaceContext,
  recipients: string[],
  event: string,
  entityId: string,
  version: number,
  allocation = false,
  evaluation = false,
  details?: { title?: string; actorName?: string },
) {
  const cleanTitle = details?.title?.trim();
  const actor = details?.actorName?.trim() || "Một thành viên";
  const subject = cleanTitle ? `"${cleanTitle}"` : "bản khai đóng góp";

  const text = allocation
    ? notificationText("projects.contribution_allocation_update")
    : event === "INSUFFICIENT_INFORMATION"
      ? notificationText("projects.contribution_insufficient_info", { actor, subject })
      : event === "NEEDS_CHANGES"
        ? notificationText("projects.contribution_needs_changes", { actor, subject })
        : event === "DISPUTE"
          ? notificationText("projects.contribution_disputed", { actor, subject })
          : event === "ACCEPT" || event === "ACKNOWLEDGE"
            ? notificationText("projects.contribution_accepted", { actor, subject })
            : event === "SUBMITTED"
              ? notificationText("projects.contribution_submitted", { actor, subject })
              : notificationText("projects.contribution_update");

  for (const userId of new Set(recipients)) {
    if (userId === context.actorId) continue;
    await notificationService.create(
      {
        userId,
        type: allocation ? "PROJECT_ALLOCATION_UPDATE" : "PROJECT_CONTRIBUTION_UPDATE",
        ...text,
        targetKind: "project",
        targetId: context.project.id,
        eventKey: `CONTRIBUTIONS:${event}:${entityId}:${version}:${userId}`,
        emailStatus: "PENDING",
        emailPayload: {
          projectId: context.project.id,
          entityId,
          allocation,
          event,
          version,
          ...(evaluation ? { evaluation: true } : {}),
        },
      },
      context.tx,
    );
  }
}
