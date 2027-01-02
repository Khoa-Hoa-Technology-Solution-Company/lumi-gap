import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ProjectTeamChatMessage } from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";
import { projectTeamChatApi } from "../api/project-team-chat.api";
import { mentorAccessApi } from "../api/mentor-access.api";

const SUPPORT_SEEN_EVENT = "lumigap:support-attention-seen";

function supportSeenStorageKey(userId: string, projectId: string) {
  return `lumigap:support-attention-seen:${userId}:${projectId}`;
}

function readSeenSupportSignature(userId?: string, projectId?: string): string {
  if (!userId || !projectId || typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(supportSeenStorageKey(userId, projectId)) ?? "";
  } catch {
    return "";
  }
}

export function writeSeenSupportSignature(userId: string, projectId: string, signature: string) {
  if (!userId || !projectId || !signature || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(supportSeenStorageKey(userId, projectId), signature);
    window.dispatchEvent(new CustomEvent(SUPPORT_SEEN_EVENT, { detail: { userId, projectId, signature } }));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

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
  const [seenSignature, setSeenSignature] = useState(() => readSeenSupportSignature(userId, projectId));

  useEffect(() => {
    setSeenSignature(readSeenSupportSignature(userId, projectId));
    if (!userId || !projectId || typeof window === "undefined") return;
    const onSeen = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; projectId?: string; signature?: string }>).detail;
      if (detail?.userId === userId && detail?.projectId === projectId) {
        setSeenSignature(detail.signature ?? "");
      }
    };
    window.addEventListener(SUPPORT_SEEN_EVENT, onSeen);
    return () => window.removeEventListener(SUPPORT_SEEN_EVENT, onSeen);
  }, [userId, projectId]);

  const query = useQuery({
    queryKey: ["mentor-access", userId, projectId, "workspace", 1, null] as const,
    queryFn: () => mentorAccessApi.workspace(projectId!, 1, false, undefined),
    enabled: Boolean(enabled && projectId && userId),
    retry: false,
    staleTime: 10000,
    refetchInterval: q => (q.state.status === "error" ? false : 15000),
    refetchIntervalInBackground: false,
  });

  const { unreadCount, pendingWorkCount, pendingWorkSignature } = useMemo(() => {
    const policies = query.data?.policies;
    if (!policies?.length) return { unreadCount: 0, pendingWorkCount: 0, pendingWorkSignature: "" };
    const seenMentors = new Set<string>();
    let totalUnread = 0;
    let totalPendingWork = 0;
    const sigParts: string[] = [];
    // Prefer active policies first so re-invited sessions don't double-count.
    const sorted = [...policies].sort((a, b) => Number(b.policy.effective) - Number(a.policy.effective));
    for (const entry of sorted) {
      if (seenMentors.has(entry.mentorId)) continue;
      seenMentors.add(entry.mentorId);
      if (entry.policy.effective) {
        if (entry.policy.permissions.includes("MENTOR_CHAT")) {
          totalUnread += entry.unreadCount ?? 0;
        }
        const count = entry.pendingWorkCount ?? 0;
        totalPendingWork += count;
        if (count > 0) {
          sigParts.push(`${entry.mentorId}:${entry.pendingWorkSignature || String(count)}`);
        }
      }
    }
    sigParts.sort();
    return {
      unreadCount: totalUnread,
      pendingWorkCount: totalPendingWork,
      pendingWorkSignature: sigParts.join("|"),
    };
  }, [query.data?.policies]);

  const markPendingWorkSeen = useCallback(() => {
    if (!userId || !projectId || !pendingWorkSignature) return;
    writeSeenSupportSignature(userId, projectId, pendingWorkSignature);
    setSeenSignature(pendingWorkSignature);
  }, [userId, projectId, pendingWorkSignature]);

  const unseenPendingWorkCount =
    pendingWorkCount > 0 && pendingWorkSignature !== seenSignature ? pendingWorkCount : 0;

  return {
    unreadCount,
    pendingWorkCount: unseenPendingWorkCount,
    rawPendingWorkCount: pendingWorkCount,
    pendingWorkSignature,
    markPendingWorkSeen,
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
    supportAttentionCount: mentor.pendingWorkCount,
    rawSupportAttentionCount: mentor.rawPendingWorkCount,
    markSupportAttentionSeen: mentor.markPendingWorkSeen,
    totalUnreadCount,
    hasTeamUnread: team.hasUnread,
    hasMentorUnread: mentor.hasUnread,
    hasUnread: totalUnreadCount > 0,
    isLoading: team.isLoading || mentor.isLoading,
  };
}
