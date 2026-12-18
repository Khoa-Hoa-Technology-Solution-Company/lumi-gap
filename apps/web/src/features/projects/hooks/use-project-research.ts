import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useAuthStore } from "@/stores/auth-store";
export function useResearchResource<T>(id: string, key: readonly unknown[], load: () => Promise<T>, enabled = true, pollWhile?: (data: T | undefined) => boolean, pollInterval = 2500) {
  const actorId = useAuthStore(state => state.user?.id);
  // Another member may assign a review while the recipient is in a different tab.
  const liveScreening = key[0] === "screening-workspace-summary" || key[0] === "screening-automatic-tasks-page" || key[0] === "screening-queue";
  return useQuery({
    queryKey: ["project-research", actorId, id, ...key],
    queryFn: load,
    enabled: Boolean(actorId && id && enabled),
    refetchInterval: query => pollWhile?.(query.state.data) ? pollInterval : false,
    ...(liveScreening ? { staleTime: 0, refetchOnWindowFocus: true } : {}),
  });
}
/** True when the server rejected a write because the item changed since it was loaded. */
export const isVersionConflict = (error: unknown) => isAxiosError(error) && error.response?.status === 409;
export function useResearchCommand(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (run: () => Promise<unknown>) => run(), onError: async error => {
    // The cached copy is older than the server's; load the latest so the next save uses the current version.
    if (isVersionConflict(error)) await client.invalidateQueries({ queryKey: ["project-research"] });
  }, onSuccess: async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["project-research"] }),
      client.invalidateQueries({ queryKey: ["project", id] }),
      client.invalidateQueries({ queryKey: ["project-workspace"] }),
      client.invalidateQueries({ queryKey: ["mentor-access"] }),
      client.invalidateQueries({ queryKey: ["gaps"] }),
      client.invalidateQueries({ queryKey: ["credits"] }),
      client.invalidateQueries({ queryKey: ["manuscript-research-sources"] }),
      client.invalidateQueries({ queryKey: ["manuscript"] }),
      client.invalidateQueries({ queryKey: ["manuscript-integrity"] }),
    ]);
  } });
}
