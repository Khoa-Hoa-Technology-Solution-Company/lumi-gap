import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { mentorAccessApi } from "../api/mentor-access.api";
import { useMentoredProjects } from "./use-mentored-projects";

export function projectAccessDenied(error: unknown) {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 403 || status === 404;
}

export function useMentorProjectEntry(projectId: string | undefined, enabled = true) {
  const actorId = useAuthStore(s => s.user?.id);
  return useQuery({
    queryKey: ["mentor-access", actorId, projectId, "workspace", 1],
    queryFn: () => mentorAccessApi.workspace(projectId!, 1),
    enabled: Boolean(actorId && projectId && enabled),
    staleTime: 15_000,
    retry: false,
    refetchInterval: query => enabled && !projectAccessDenied(query.state.error) ? 30_000 : false,
    refetchOnWindowFocus: query => !projectAccessDenied(query.state.error),
    refetchOnReconnect: query => !projectAccessDenied(query.state.error),
  });
}

// A shared project link is not evidence of a mentorship. Check the viewer's
// active relationships before requesting the restricted mentor workspace.
export function useProjectMentorFallback(projectId: string | undefined, enabled: boolean) {
  const directory = useMentoredProjects(enabled);
  const shouldCheck = enabled && Boolean(
    directory.data?.some(item => item.projectId === projectId || item.workspaceProjectId === projectId)
    // Keep direct mentor links usable if the directory is temporarily offline.
    || (directory.isError && !projectAccessDenied(directory.error)),
  );
  const entry = useMentorProjectEntry(projectId, shouldCheck);
  const workspace = shouldCheck && !entry.error ? entry.data : undefined;
  return {
    data: workspace?.policies.some(p => p.mentorId === workspace.viewerId && p.policy.effective)
      ? workspace : undefined,
    isLoading: enabled && (directory.isLoading || (shouldCheck && entry.isLoading)),
  };
}
