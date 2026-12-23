import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ProjectTeamChatMessage } from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";
import { projectTeamChatApi } from "../api/project-team-chat.api";
import { mentorAccessApi } from "../api/mentor-access.api";

export function useProjectTeamChatUnread(projectId?: string, enabled = true) {
  const currentUser = useAuthStore((s) => s.user);
  const userId = currentUser?.id;

  const queryKey = useMemo(
    () => ["project-team-chat-unread", projectId, userId] as const,
    [projectId, userId]
  );

  const query = useQuery({
    queryKey,
    queryFn: () => (projectId ? projectTeamChatApi.listMessages(projectId, { limit: 50 }) : Promise.resolve([])),
    enabled: Boolean(enabled && projectId && userId),
    staleTime: 10000,
    refetchInterval: q => (q.state.status === "error" ? false : 15000),
    refetchIntervalInBackground: false,
  });

  const messages = useMemo(() => query.data ?? [], [query.data]);

  const unreadCount = useMemo(() => {
    if (!userId || !messages.length) return 0;
    return messages.filter(
      (m: ProjectTeamChatMessage) =>
        !m.isDeleted &&
        m.sender?.id !== userId &&
        !m.readBy?.some((r) => r.id === userId)
    ).length;
  }, [messages, userId]);

  return {
    unreadCount,
    hasUnread: unreadCount > 0,
    isLoading: query.isLoading,
  };
}

export function useProjectMentorChatUnread(projectId?: string, enabled = true) {
  const userId = useAuthStore((s) => s.user?.id);

  const query = useQuery({
    queryKey: ["mentor-access", userId, projectId, "workspace", 1, null] as const,
    queryFn: () => mentorAccessApi.workspace(projectId!, 1, false, undefined),
    enabled: Boolean(enabled && projectId && userId),
    retry: false,
    staleTime: 10000,
    refetchInterval: q => (q.state.status === "error" ? false : 15000),
    refetchIntervalInBackground: false,
  });

  const unreadCount = useMemo(() => {
    const policies = query.data?.policies;
    if (!policies?.length) return 0;
    const seenMentors = new Set<string>();
    let total = 0;
    // Prefer active policies first so re-invited sessions don't double-count.
    const sorted = [...policies].sort((a, b) => Number(b.policy.effective) - Number(a.policy.effective));
    for (const entry of sorted) {
      if (seenMentors.has(entry.mentorId)) continue;
      seenMentors.add(entry.mentorId);
      if (entry.policy.effective && entry.policy.permissions.includes("MENTOR_CHAT")) {
        total += entry.unreadCount ?? 0;
      }
    }
    return total;
  }, [query.data?.policies]);

  return {
    unreadCount,
    hasUnread: unreadCount > 0,
    isLoading: query.isLoading,
  };
}

export function useProjectChatUnread(projectId?: string, enabled = true) {
  const team = useProjectTeamChatUnread(projectId, enabled);
  const mentor = useProjectMentorChatUnread(projectId, enabled);
  const totalUnreadCount = team.unreadCount + mentor.unreadCount;

  return {
    teamUnreadCount: team.unreadCount,
    mentorUnreadCount: mentor.unreadCount,
    totalUnreadCount,
    hasTeamUnread: team.hasUnread,
    hasMentorUnread: mentor.hasUnread,
    hasUnread: totalUnreadCount > 0,
    isLoading: team.isLoading || mentor.isLoading,
  };
}
