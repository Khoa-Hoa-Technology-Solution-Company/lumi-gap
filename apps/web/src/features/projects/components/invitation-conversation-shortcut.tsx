import type { MentorshipRequest } from "@trend/shared-types";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { mentorshipViewer } from "../utils/mentorship-viewer";

export function InvitationConversationShortcut({ item, onOpen }: { item: MentorshipRequest; onOpen: () => void }) {
  const { language } = useI18n(), actor = useAuthStore(state => state.user?.id);
  if (mentorshipViewer(item, actor) === "TEAM") return null;
  const latest = item.latestClarificationMessage, isVi = language === "vi";
  return <div className="flex min-w-0 items-center justify-between gap-3 text-xs">
    <div className="min-w-0 text-muted-foreground">{latest && <><p className="line-clamp-1 break-all">{latest.authorName}: {latest.body}</p><time dateTime={latest.createdAt}>{new Date(latest.createdAt).toLocaleString(isVi ? "vi-VN" : "en-US", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}</time></>}</div>
    <Button type="button" size="sm" variant="ghost" className="shrink-0 gap-1.5" onClick={onOpen}><MessageSquare size={15} aria-hidden="true" />{isVi ? "Trao đổi" : "Conversation"}</Button>
  </div>;
}
