import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { projectsApi } from "../api/projects.api";
import { isProjectDetailQuery, projectDetailKey } from "../utils/project-workspace-navigation";
import { useAuthStore } from "@/stores/auth-store";
import type {
  CreateProjectRequest,
  UpdateProjectRequest,
  AddProjectMemberRequest,
  AddProjectPaperRequest,
  ProposeProjectContributionRequest,
  ResolveProjectContributionRequest,
  InviteProjectMemberRequest,
  UpdateProjectPaperRequest,
  RequestMentorRelationshipRequest,
  RespondMentorRelationshipRequest,
  MentorRelationship, MentorshipRequest,
} from "@trend/shared-types";

function refreshProject(client: QueryClient, id: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["projects"] }),
    client.invalidateQueries({ predicate: query => query.queryKey[0] === "academic-profile" &&
      ["me", "public", "handle", "portfolio"].includes(String(query.queryKey[1])) }),
    client.invalidateQueries({ predicate: query => isProjectDetailQuery(query, id) }),
    client.invalidateQueries({ predicate: query => ["project-research", "project-workspace"].includes(String(query.queryKey[0])) && query.queryKey[2] === id }),
  ]);
}
function refreshProjectLiterature(client: QueryClient, id: string) {
  return Promise.all([
    refreshProject(client, id),
    client.invalidateQueries({ queryKey: ["project-chat-sources", id] }),
    client.invalidateQueries({ queryKey: ["gaps"] }),
  ]);
}

export function useTrashedProjects(options?: { enabled?: boolean }) {
  const actorId = useAuthStore(s => s.user?.id ?? "guest");
  return useQuery({
    queryKey: ["projects", "trash", actorId],
    queryFn: projectsApi.listTrash,
    enabled: options?.enabled ?? true,
  });
}

export function useProjects(options?: { enabled?: boolean }) {
  const actorId = useAuthStore(s => s.user?.id ?? "guest");
  return useQuery({
    queryKey: ["projects", actorId],
    queryFn: projectsApi.list,
    enabled: options?.enabled ?? true,
  });
}

export function useProject(id: string | undefined, preview?: "public") {
  const actorId = useAuthStore(s => s.user?.id ?? "guest");
  return useQuery({
    queryKey: projectDetailKey(actorId, id, preview),
    queryFn: () => projectsApi.detail(id!, preview),
    staleTime: 0,
    refetchOnMount: "always",
    gcTime: preview ? 0 : undefined,
    enabled: !!id,
    retry: (failureCount, error) => ![401, 403, 404].includes((error as { response?: { status?: number } })?.response?.status ?? 0) && failureCount < 2,
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  const actorId = useAuthStore(s => s.user?.id ?? "guest");
  return useMutation({
    mutationFn: (data: CreateProjectRequest) => projectsApi.create(data),
    onSuccess: (project) => {
      if (project?._id) {
        queryClient.setQueryData(["project", actorId, project._id], project);
        queryClient.setQueryData<import("@trend/shared-types").IProject[]>(["projects", actorId], (current) => {
          if (!current) return [project];
          if (current.some(item => item._id === project._id)) return current;
          return [project, ...current];
        });
      }
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      void queryClient.invalidateQueries({ queryKey: ["projects", "trash"] });
    },
  });
}

export function useSetPublicParticipation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, allowed }: { id: string; allowed: boolean }) => projectsApi.setPublicParticipation(id, allowed),
    onSuccess: (_, { id }) => refreshProject(client, id),
  });
}

export function useUpdateProject(id: string) {
  const queryClient = useQueryClient();
  const actorId = useAuthStore(s => s.user?.id ?? "guest");
  return useMutation({
    mutationFn: (data: UpdateProjectRequest) => projectsApi.update(id, data),
    onSuccess: (project) => {
      queryClient.setQueryData(["project", actorId, id], project);
      return refreshProject(queryClient, id);
    },
  });
}

export function useDeleteProject(id: string) {
  const queryClient = useQueryClient();
  const actorId = useAuthStore(s => s.user?.id ?? "guest");
  return useMutation({
    mutationFn: () => projectsApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["projects", "trash"] });
      queryClient.removeQueries({ queryKey: ["project", actorId, id] });
    },
  });
}

export function useAddPaperToProject(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: AddProjectPaperRequest) => projectsApi.addPaper(id, data),
    onSuccess: () => refreshProjectLiterature(queryClient, id),
  });
}

export function useRemovePaperFromProject(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (paperId: string) => projectsApi.removePaper(id, paperId),
    onSuccess: () => refreshProjectLiterature(queryClient, id),
  });
}

export function useAddMemberToProject(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: AddProjectMemberRequest) => projectsApi.addMember(id, data),
    onSuccess: () => {
      return refreshProject(queryClient, id);
    },
  });
}

export function useRemoveMemberFromProject(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: string | { memberId: string; reason?: string }) => {
      const memberId = typeof input === "string" ? input : input.memberId;
      const reason = typeof input === "string" ? undefined : input.reason;
      return projectsApi.removeMember(id, memberId, reason);
    },
    onSuccess: () => {
      return Promise.all([
        refreshProject(queryClient, id),
        queryClient.invalidateQueries({ queryKey: ["project", id, "members-history"] }),
        queryClient.invalidateQueries({ queryKey: ["workspace-tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["screening"] }),
        queryClient.invalidateQueries({ queryKey: ["contributions"] }),
        queryClient.invalidateQueries({ queryKey: ["manuscripts"] }),
        queryClient.invalidateQueries({ queryKey: ["project-team-chat"] }),
      ]);
    },
  });
}

export function useMemberOffboardingImpact(projectId: string, memberId: string | null) {
  return useQuery({
    queryKey: ["project", projectId, "member-impact", memberId],
    queryFn: () => projectsApi.memberOffboardingImpact(projectId, memberId!),
    enabled: Boolean(projectId && memberId),
    staleTime: 0,
    retry: false,
  });
}

export function useProjectLeaveImpact(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["project", projectId, "leave-impact"],
    queryFn: () => projectsApi.leaveImpact(projectId),
    enabled: Boolean(projectId && enabled),
    staleTime: 0,
    retry: false,
  });
}

export function useProjectMemberHistory(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["project", projectId, "members-history"],
    queryFn: () => projectsApi.memberHistory(projectId),
    enabled: Boolean(projectId && enabled),
    staleTime: 30_000,
    retry: false,
  });
}

export function useMentorOffboardingImpact(projectId: string, relationshipId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["project", projectId, "mentorship-impact", relationshipId],
    queryFn: () => projectsApi.mentorshipEndImpact(projectId, relationshipId!),
    enabled: Boolean(projectId && relationshipId && enabled),
    staleTime: 0,
    retry: false,
  });
}

export function useUpdateProjectPaper(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ paperId, data }: { paperId: string; data: UpdateProjectPaperRequest }) => projectsApi.updatePaper(id, paperId, data),
    onSuccess: () => refreshProjectLiterature(queryClient, id),
  });
}

export function useInviteProjectMember(id: string) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (data: InviteProjectMemberRequest) => projectsApi.inviteMember(id, data), onSuccess: () => refreshProject(queryClient, id) });
}

export function useCancelProjectInvitation(id: string) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (invitationId: string) => projectsApi.cancelInvitation(id, invitationId), onSuccess: () => refreshProject(queryClient, id) });
}

export function useResendProjectInvitation(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (invitationId: string) => projectsApi.resendInvitation(id, invitationId), onSuccess: () => refreshProject(client, id) });
}

export function useProjectTeam(id: string, page: number, invitationPage: number) {
  return useQuery({
    queryKey: ["project", id, "team", page, invitationPage],
    queryFn: () => projectsApi.team(id, page, invitationPage),
    enabled: Boolean(id),
    refetchOnWindowFocus: true,
    // Acceptance happens in another account's session. Refresh while waiting,
    // including when the current invitation page becomes empty after a response.
    refetchInterval: query => (query.state.data?.invitationMeta.total ?? 0) > 0 ? 10_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function usePermanentDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => projectsApi.permanentDelete(id),
    onSuccess: (_result, id) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["projects", "trash"] });
      queryClient.removeQueries({ predicate: query => isProjectDetailQuery(query, id) });
    },
  });
}

export function useRestoreProject(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (overrideId?: string) => projectsApi.restore(overrideId ?? id),
    onSuccess: (_project, overrideId) => Promise.all([
      refreshProject(client, overrideId ?? id),
      client.invalidateQueries({ queryKey: ["projects", "trash"] }),
    ]),
  });
}

export function useMyProjectInvitations() {
  return useQuery({ queryKey: ["project-invitations", "mine"], queryFn: projectsApi.listMyInvitations, refetchOnWindowFocus: true });
}

export function useMyProjectInvitationStatus(projectId?: string | null) {
  return useQuery({
    queryKey: ["project-invitations", "mine", "status", projectId],
    queryFn: () => projectsApi.getMyInvitationStatus(projectId!),
    enabled: Boolean(projectId),
    retry: false,
    refetchOnWindowFocus: true,
  });
}

export function useRespondToProjectInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, invitationId, decision }: { projectId: string; invitationId: string; decision: "accept" | "decline" }) => projectsApi.respondToInvitation(projectId, invitationId, decision),
    onSuccess: (_, { projectId }) => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["project-invitations", "mine"] }),
      refreshProject(queryClient, projectId),
    ]),
  });
}

export function useProjectInvitationPreview(token: string | undefined) {
  const viewerId = useAuthStore(state => state.user?.id);
  const sessionVersion = useAuthStore(state => state.sessionVersion);
  const email = useAuthStore(state => state.user?.email);
  const requiresReverification = useAuthStore(state => state.user?.requiresEmailReverification);
  return useQuery({
    queryKey: ["project-invitation-token", token, viewerId, sessionVersion, email, requiresReverification],
    queryFn: () => projectsApi.invitationPreview(token!),
    enabled: Boolean(token),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useRespondToProjectInvitationToken(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (decision: "accept" | "decline") => projectsApi.respondToInvitationToken(token, decision),
    onSuccess: ({ projectId }) => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["project-invitation-token", token] }),
      queryClient.invalidateQueries({ queryKey: ["project-invitations", "mine"] }),
      refreshProject(queryClient, projectId),
    ]),
  });
}

export function useArchiveProject(id: string) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: () => projectsApi.archive(id), onSuccess: () => refreshProject(queryClient, id) });
}

export function useLeaveProject(id: string) {
  const queryClient = useQueryClient();
  const actorId = useAuthStore(state => state.user?.id);
  return useMutation({
    mutationFn: (reason?: string) => projectsApi.leave(id, reason),
    onMutate: async () => {
      await Promise.all([
        queryClient.cancelQueries({ predicate: query => isProjectDetailQuery(query, id) }),
        ...(actorId ? [queryClient.cancelQueries({ queryKey: ["project", actorId, id] })] : []),
      ]);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["personal-contributions"] });
      // Defer removing departed-project queries until after the page navigates away
      // so still-mounted detail observers do not immediately refetch and trigger 403/404.
      window.setTimeout(() => {
        queryClient.removeQueries({ predicate: query => isProjectDetailQuery(query, id) });
        if (actorId) queryClient.removeQueries({ queryKey: ["project", actorId, id] });
      }, 0);
    },
  });
}

export function useTransferProjectOwnership(id: string) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (userId: string) => projectsApi.transferOwnership(id, userId), onSuccess: () => refreshProject(queryClient, id) });
}

export function useProjectActivity(id: string) {
  return useQuery({ queryKey: ["project", id, "activity"], queryFn: () => projectsApi.activity(id), enabled: Boolean(id) });
}

export function useProjectMentorships(id: string) {
  return useQuery({ queryKey: ["project", id, "mentorships"], queryFn: () => projectsApi.mentorships(id), enabled: Boolean(id) });
}

export function useRequestProjectMentorship(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: RequestMentorRelationshipRequest) => projectsApi.requestMentorship(id, data),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["project", id, "mentorships"] }),
        queryClient.invalidateQueries({ queryKey: ["mentor-access"] }),
        queryClient.invalidateQueries({ queryKey: ["mentor-workspace"] }),
        queryClient.invalidateQueries({ queryKey: ["academic-support"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["submissions"] }),
        queryClient.invalidateQueries({ queryKey: ["workspace-tasks"] }),
      ]),
  });
}

export function useRespondToProjectMentorship(id: string, action: "accept" | "decline" | "end") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ relationshipId, data = {} }: { relationshipId: string; data?: RespondMentorRelationshipRequest }): Promise<MentorshipRequest | MentorRelationship> => {
      if (action === "accept") return projectsApi.acceptMentorship(id, relationshipId, data);
      if (action === "decline") return projectsApi.declineMentorship(id, relationshipId, data);
      return projectsApi.endMentorship(id, relationshipId, data);
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["project", id, "mentorships"] }),
        queryClient.invalidateQueries({ queryKey: ["mentor-access"] }),
        queryClient.invalidateQueries({ queryKey: ["mentor-workspace"] }),
        queryClient.invalidateQueries({ queryKey: ["academic-support"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["submissions"] }),
        queryClient.invalidateQueries({ queryKey: ["workspace-tasks"] }),
      ]),
  });
}

export function useProjectContributions(id: string) {
  return useQuery({
    queryKey: ["project", id, "contributions"],
    queryFn: () => projectsApi.contributions(id),
    enabled: Boolean(id),
  });
}

export function useProposeProjectContribution(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ProposeProjectContributionRequest) => projectsApi.proposeContribution(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["project", id, "contributions"] }),
  });
}

export function useResolveProjectContribution(id: string, action: "confirm" | "reject") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ proposalId, data = {} }: { proposalId: string; data?: ResolveProjectContributionRequest }) => (
      action === "confirm"
        ? projectsApi.confirmContribution(id, proposalId, data)
        : projectsApi.rejectContribution(id, proposalId, data)
    ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["project", id, "contributions"] });
      queryClient.invalidateQueries({ queryKey: ["contributions"] });
    },
  });
}
