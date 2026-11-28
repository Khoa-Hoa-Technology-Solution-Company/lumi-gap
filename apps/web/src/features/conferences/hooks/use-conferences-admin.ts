import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConferenceUpsertRequest } from "@trend/shared-types";
import { conferencesAdminApi, type AdminConferenceQuery, type ConferenceUpdateRequest } from "../api/conferences-admin.api";

export function useAdminConferences(query: AdminConferenceQuery) {
  return useQuery({
    queryKey: ["conferences", "admin", query],
    queryFn: () => conferencesAdminApi.list(query),
    placeholderData: keepPreviousData,
  });
}

/** Any change refreshes both the admin table and the public list/stats. */
function useInvalidateConferences() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["conferences"] });
}

export function useCreateConference() {
  const invalidate = useInvalidateConferences();
  return useMutation({ mutationFn: (body: ConferenceUpsertRequest) => conferencesAdminApi.create(body), onSuccess: invalidate });
}

export function useUpdateConference() {
  const invalidate = useInvalidateConferences();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ConferenceUpdateRequest }) => conferencesAdminApi.update(id, body),
    onSuccess: invalidate,
  });
}

export function useArchiveConference() {
  const invalidate = useInvalidateConferences();
  return useMutation({ mutationFn: (id: string) => conferencesAdminApi.archive(id), onSuccess: invalidate });
}

/** Polls while a run is queued so the panel shows the result without a reload. */
export function useConferenceDiscoveryStatus() {
  return useQuery({
    queryKey: ["conferences", "discovery"],
    queryFn: () => conferencesAdminApi.discoveryStatus(),
    refetchInterval: (query) => (query.state.data?.queued ? 4000 : false),
  });
}

export function useRunConferenceDiscovery() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => conferencesAdminApi.runDiscovery(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["conferences", "discovery"] }),
  });
}

export function useImportStarterConferences() {
  const invalidate = useInvalidateConferences();
  return useMutation({ mutationFn: () => conferencesAdminApi.importStarter(), onSuccess: invalidate });
}
