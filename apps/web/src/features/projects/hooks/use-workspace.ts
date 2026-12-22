import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { workspaceApi } from "../api/workspace.api";
import { isProjectDetailQuery } from "../utils/project-workspace-navigation";

export function useWorkspaceResource<T>(id: string, section: string, queryFn: () => Promise<T>, parameters: unknown = null, enabled = true) {
  const userId = useAuthStore(state => state.user?.id);
  return useQuery({
    queryKey: ["project-workspace", userId, id, section, parameters],
    queryFn,
    enabled: Boolean(id && userId && enabled),
    staleTime: 60_000,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === userId &&
      previousQuery?.queryKey[2] === id &&
      previousQuery?.queryKey[3] === section
        ? previousData
        : undefined,
    retry: 1,
  });
}
export function useWorkspaceOverview(id: string, enabled = true) {
  return useWorkspaceResource(id, "overview", () => workspaceApi.overview(id), null, enabled);
}
export function useWorkspaceCommand<T = void, R = unknown>(id: string, command: (input: T) => Promise<R>) {
  const userId = useAuthStore(state => state.user?.id);
  const client = useQueryClient();
  return useMutation({ mutationFn: command, onSuccess: async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["mentor-workspace"] }),
      client.invalidateQueries({ queryKey: ["project-workspace", userId, id] }),
      client.invalidateQueries({ queryKey: ["project-research", userId, id] }),
      client.invalidateQueries({ predicate: query => isProjectDetailQuery(query, id) }),
      client.invalidateQueries({ queryKey: ["projects"] }),
      client.invalidateQueries({ queryKey: ["my-global-contributions"] }),
      client.invalidateQueries({ queryKey: ["my-contribution-history", id] }),
      client.invalidateQueries({ queryKey: ["notifications"] }),
    ]);
  } });
}
