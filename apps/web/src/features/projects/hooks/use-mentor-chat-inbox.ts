import { useQuery } from "@tanstack/react-query";
import type { MentorChatInboxQuery } from "@trend/shared-types";
import { mentorWorkspaceApi } from "../api/mentor-workspace.api";

export const mentorChatInboxKey = ["mentor-chat-inbox"] as const;

export function useMentorChatInbox(actorId: string | undefined, filters: MentorChatInboxQuery = {}, enabled = true) {
  return useQuery({
    queryKey: [...mentorChatInboxKey, actorId, filters],
    queryFn: ({ signal }) => mentorWorkspaceApi.messages(filters, signal),
    enabled: Boolean(actorId) && enabled,
    staleTime: 5_000,
    gcTime: 0,
    refetchInterval: 10_000,
    retry: false,
  });
}
