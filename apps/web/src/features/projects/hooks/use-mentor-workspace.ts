import { useQuery } from "@tanstack/react-query";
import type { MentorWorkQuery, MentorWorkspaceData } from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { mentorWorkspaceApi } from "../api/mentor-workspace.api";

export function useMentorWorkspace(query: MentorWorkQuery, enabled = true) {
  const actor = useAuthStore(s => s.user?.id);
  const q = useDebouncedValue(query.q, 300);
  const projectSearch = useDebouncedValue(query.projectSearch, 300);
  const params = { ...query, q, projectSearch };
  const result = useQuery({
    queryKey: ["mentor-workspace", actor, params],
    queryFn: () => mentorWorkspaceApi.read(params),
    enabled: Boolean(actor && enabled),
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: false,
    // Keep prior rows smoothly across filter/search/page refetches ONLY within the same actor & project scope.
    // Never leak another user's or another project's data, and never retain data after an error.
    placeholderData: (previousData: MentorWorkspaceData | undefined, previousQuery) => {
      if (!previousData || !previousQuery || previousQuery.state.status === "error") return undefined;
      const prevKey = previousQuery.queryKey as [string, string | undefined, MentorWorkQuery | undefined];
      if (prevKey[1] !== actor) return undefined;
      if ((prevKey[2]?.projectId ?? undefined) !== (params.projectId ?? undefined)) return undefined;
      return previousData;
    },
  });
  const debouncing = query.q !== q || query.projectSearch !== projectSearch;
  return {
    ...result,
    isFetching: result.isFetching || debouncing,
  };
}
