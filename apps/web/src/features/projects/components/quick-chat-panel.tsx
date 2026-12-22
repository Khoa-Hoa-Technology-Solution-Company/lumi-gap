import { useId } from "react";
import { useNavigate } from "react-router-dom";
import { GraduationCap, Maximize2, MessagesSquare, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useQuickChatStore, type QuickChatChannel } from "../stores/quick-chat-store";
import { useProjectChatUnread } from "../hooks/use-project-team-chat-unread";
import { ProjectTeamChatPanel } from "./project-team-chat-panel";
import { MentorAccessWorkspace } from "./mentor-access-workspace";
import { canLeaveWorkspace } from "./workspace-common";
import "../project-chat.css";
import "../quick-chat.css";

export function QuickChatTrigger({ projectId }: { projectId: string }) {
  const { t, language } = useI18n();
  const isOpen = useQuickChatStore((s) => s.isOpen && s.activeProjectId === projectId);
  const toggleChat = useQuickChatStore((s) => s.toggleChat);
  const { totalUnreadCount: unreadCount, hasUnread } = useProjectChatUnread(projectId);

  const label = language !== "en" ? "Trò chuyện" : t("Chat");
  const unreadLabel = hasUnread
    ? t("{{count}} tin nhắn chưa đọc", { count: unreadCount > 99 ? "99+" : unreadCount })
    : undefined;

  return (
    <button
      type="button"
      className="quick-chat-trigger-btn"
      data-no-i18n
      aria-expanded={isOpen}
      aria-label={unreadLabel ? `${label} (${unreadLabel})` : label}
      title={unreadLabel ? `${label} · ${unreadLabel}` : label}
      onClick={() => toggleChat(projectId)}
    >
      <MessagesSquare className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span>{label}</span>
      {hasUnread && (
        <span className="quick-chat-unread-badge" aria-hidden="true">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </button>
  );
}

export function QuickChatPanel({
  projectId,
  ownerId,
  readOnly = false,
}: {
  projectId: string;
  ownerId?: string;
  readOnly?: boolean;
}) {
  const navigate = useNavigate();
  const { t, language } = useI18n();
  const tabId = useId();
  const activeChannel = useQuickChatStore((s) => s.activeChannel);
  const setChannel = useQuickChatStore((s) => s.setChannel);
  const closeChat = useQuickChatStore((s) => s.closeChat);
  const pendingReference = useQuickChatStore((s) => s.pendingReference);
  const clearPendingReference = useQuickChatStore((s) => s.clearPendingReference);
  const { teamUnreadCount, mentorUnreadCount } = useProjectChatUnread(projectId);

  const vi = language !== "en";
  const channels: readonly { id: QuickChatChannel; label: string; icon: typeof Users }[] = [
    { id: "team", label: vi ? "Nhóm" : "Team", icon: Users },
    { id: "mentors", label: vi ? "Cố vấn" : "Mentor", icon: GraduationCap },
  ];

  const handleExpandFullScreen = async () => {
    if (!(await canLeaveWorkspace())) return;
    const channelParam = activeChannel === "mentors" ? "mentors" : "team-chat";
    closeChat();
    navigate(`/projects/${encodeURIComponent(projectId)}?tab=chat&channel=${channelParam}`);
  };

  return (
    <aside
      className="project-quick-chat-dock"
      data-channel={activeChannel}
      role="complementary"
      data-no-i18n
      aria-label={vi ? "Trò chuyện nhanh" : t("Quick Chat")}
    >
      <div className="quick-chat-channel-bar">
        <div
          className="quick-chat-channel-tabs"
          role="tablist"
          aria-label={vi ? "Kênh trò chuyện" : "Chat channels"}
        >
          {channels.map((channel, index) => {
            const Icon = channel.icon;
            const selected = activeChannel === channel.id;
            const channelUnread = channel.id === "team" ? teamUnreadCount : mentorUnreadCount;
            const showUnread = channelUnread > 0 && !selected;
            return (
              <button
                key={channel.id}
                id={`${tabId}-${channel.id}`}
                type="button"
                role="tab"
                data-channel={channel.id}
                aria-selected={selected}
                aria-controls={`${tabId}-panel`}
                tabIndex={selected ? 0 : -1}
                className="quick-chat-channel-tab"
                onClick={() => setChannel(channel.id)}
                onKeyDown={(event) => {
                  const nextIndex =
                    event.key === "ArrowRight"
                      ? (index + 1) % channels.length
                      : event.key === "ArrowLeft"
                        ? (index + channels.length - 1) % channels.length
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? channels.length - 1
                            : null;
                  if (nextIndex === null) return;
                  event.preventDefault();
                  const nextChannel = channels[nextIndex]!.id;
                  setChannel(nextChannel);
                  document.getElementById(`${tabId}-${nextChannel}`)?.focus();
                }}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{channel.label}</span>
                {showUnread && (
                  <span className="quick-chat-tab-unread" aria-hidden="true">
                    {channelUnread > 99 ? "99+" : channelUnread}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="quick-chat-channel-actions">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            onClick={handleExpandFullScreen}
            title={vi ? "Mở toàn màn hình" : "Open full view"}
            aria-label={vi ? "Mở toàn màn hình" : "Open full view"}
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            onClick={closeChat}
            title={vi ? "Đóng" : "Close"}
            aria-label={vi ? "Đóng" : "Close"}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div
        id={`${tabId}-panel`}
        role="tabpanel"
        aria-labelledby={`${tabId}-${activeChannel}`}
        className="quick-chat-dock-body"
      >
        {activeChannel === "team" ? (
          <ProjectTeamChatPanel
            projectId={projectId}
            ownerId={ownerId}
            compact
            readOnly={readOnly}
            initialReference={pendingReference ?? undefined}
            onReferenceConsumed={clearPendingReference}
          />
        ) : (
          <div className="quick-chat-mentor-pane">
            <div className="quick-chat-mentor-scope" role="note">
              <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {vi
                  ? "Trao đổi riêng với cố vấn · Tách biệt với chat nội bộ nhóm"
                  : "Mentor conversation · Separate from internal team chat"}
              </span>
            </div>
            <div className="project-mentor-channel quick-chat-mentor-channel">
              <MentorAccessWorkspace projectId={projectId} mode="conversation" embedded />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
