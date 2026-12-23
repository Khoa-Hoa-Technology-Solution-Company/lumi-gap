import type { MentorshipRequest } from "@trend/shared-types";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { mentorshipViewer } from "../utils/mentorship-viewer";

export function InvitationConversationShortcut({ item, onOpen }: { item: MentorshipRequest; onOpen: () => void }) {
  const { language } = useI18n(), actor = useAuthStore(state => state.user?.id);
  const viewer = mentorshipViewer(item, actor);
  if (viewer === "TEAM") return null;
  const latest = item.latestClarificationMessage, isVi = language === "vi";
  const count = item.clarificationCount ?? (latest ? 1 : 0);
  const viewerIsLecturer =
    (item.direction === "PROJECT_TO_LECTURER" && viewer === "RECIPIENT") ||
    (item.direction === "LECTURER_TO_PROJECT" && viewer === "SENDER");
  const needsReply = Boolean(
    item.status === "PENDING"
    && latest
    && (viewerIsLecturer ? latest.authorRole === "OWNER" : latest.authorRole === "LECTURER"),
  );
  return (
    <div
      className={`flex min-w-0 items-center justify-between gap-3 rounded-lg text-xs ${
        needsReply
          ? "border border-primary/25 bg-primary/[0.04] px-3 py-2"
          : latest
            ? "border border-border/60 bg-muted/20 px-3 py-2"
            : ""
      }`}
    >
      {latest ? (
        <div className="min-w-0 flex-1 space-y-0.5 text-muted-foreground">
          <div className="flex flex-wrap items-center gap-1.5">
            {needsReply && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10.5px] font-semibold leading-none text-primary-foreground">
                {isVi ? "Tin nhắn mới" : "New message"}
              </span>
            )}
            <p className="line-clamp-1 min-w-0 flex-1 break-words text-foreground/90">
              <strong className="font-medium">{latest.authorName}:</strong> {latest.body}
            </p>
          </div>
          <time className="block text-[11px] text-muted-foreground" dateTime={latest.createdAt}>
            {new Date(latest.createdAt).toLocaleString(isVi ? "vi-VN" : "en-US", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}
          </time>
        </div>
      ) : (
        <span className="text-muted-foreground">
          {isVi ? "Chưa có tin nhắn trao đổi trước khi quyết định." : "No conversation messages yet."}
        </span>
      )}
      <Button type="button" size="sm" variant={needsReply ? "default" : "ghost"} className="h-8 shrink-0 gap-1.5 text-xs" onClick={onOpen}>
        <MessageSquare size={14} aria-hidden="true" />
        <span>{isVi ? "Trao đổi" : "Conversation"}</span>
        {count > 0 && (
          <span
            className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10.5px] font-semibold tabular-nums ${
              needsReply ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
            }`}
          >
            {count}
          </span>
        )}
      </Button>
    </div>
  );
}
