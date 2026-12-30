import type {
  IProject,
  TrashedProjectItem,
  ProjectSoftDeleteResponse,
  CreateProjectRequest,
  UpdateProjectRequest,
  AddProjectMemberRequest,
  AddProjectPaperRequest,
  ProjectContributionProposal,
  ProposeProjectContributionRequest,
  ResolveProjectContributionRequest,
  IncomingProjectInvitation,
  ProjectInvitationContext,
  ProjectInvitationPreview,
  InviteProjectMemberRequest,
  ProjectActivity,
  ProjectTeamPage,
  UpdateProjectPaperRequest,
  MentorRelationship, MentorshipRequest, MentorshipCollection,
  RequestMentorRelationshipRequest,
  RespondMentorRelationshipRequest,
  CreateIntegrityCaseInput,
  IntegrityContainmentAction,
  ProjectAuditEventsPage,
  ProjectAuditEventsQuery,
  ProjectSecurityOverview,
  ResearchIntegrityCaseView,
  ProjectIntegrityOverview,
  VerifyCitationInput,
  DeclareExternalAiInput,
  UpdateMemberCreditInput,
  ConfirmCreditInput,
  UpdateAuthorshipInput,
  ConfirmAuthorshipInput,
} from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";

async function projectPages<T>(url: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const response = await api.get<{ data: T[]; meta?: { hasNext?: boolean } }>(url, { params: { page, pageSize: 100 } });
    items.push(...response.data.data);
    if (!response.data.meta?.hasNext) return items;
  }
}

export const projectsApi = {
  async list(): Promise<IProject[]> {
    return projectPages<IProject>(API_ROUTES.projects.list);
  },
  async listTrash(): Promise<TrashedProjectItem[]> {
    const res = await api.get(API_ROUTES.projects.trash);
    return res.data.data;
  },
  async detail(id: string, preview?: "public"): Promise<IProject> {
    const res = await api.get(API_ROUTES.projects.detail(id), { params: preview ? { preview } : undefined });
    return res.data.data;
  },
  async create(data: CreateProjectRequest): Promise<IProject> {
    const res = await api.post(API_ROUTES.projects.create, data);
    return res.data.data;
  },
  async setPublicParticipation(id: string, allowed: boolean): Promise<void> {
    await api.put(API_ROUTES.projects.detail(id) + "/public-participation", { allowed });
  },

  async update(id: string, data: UpdateProjectRequest): Promise<IProject> {
    const res = await api.put(API_ROUTES.projects.update(id), data);
    return res.data.data;
  },
  async delete(id: string): Promise<ProjectSoftDeleteResponse> {
    const res = await api.delete(API_ROUTES.projects.delete(id));
    return res.data.data;
  },
  async permanentDelete(id: string): Promise<void> {
    await api.delete(API_ROUTES.projects.permanentDelete(id));
  },
  async addPaper(id: string, data: AddProjectPaperRequest): Promise<IProject> {
    const res = await api.post(API_ROUTES.projects.addPaper(id), data);
    return res.data.data;
  },
  async removePaper(id: string, paperId: string): Promise<IProject> {
    const res = await api.delete(API_ROUTES.projects.removePaper(id, paperId));
    return res.data.data;
  },
  async updatePaper(id: string, paperId: string, data: UpdateProjectPaperRequest): Promise<void> {
    await api.patch(API_ROUTES.projects.updatePaper(id, paperId), data);
  },
  /** Legacy alias of inviteMember: sends an invitation the user must accept; nobody is added directly. */
  async addMember(id: string, data: AddProjectMemberRequest): Promise<void> {
    await api.post(API_ROUTES.projects.addMember(id), data);
  },
  async removeMember(id: string, memberId: string, reason?: string): Promise<IProject & { offboardingSummary?: { alreadyEnded?: boolean; unassignedTaskCount?: number; revokedScreeningCount?: number } }> {
    const res = await api.delete(API_ROUTES.projects.removeMember(id, memberId), { data: reason ? { reason } : undefined });
    return res.data.data;
  },
  async memberOffboardingImpact(id: string, memberId: string): Promise<{
    unfinishedTasks: number;
    activeScreeningAssignments: number;
    pendingContributionAcknowledgements: number;
    manuscriptAttributions: number;
    openDisputes: number;
  }> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/members/${encodeURIComponent(memberId)}/impact`);
    return res.data.data;
  },
  async leaveImpact(id: string): Promise<{
    unfinishedTasks: number;
    activeScreeningAssignments: number;
    pendingContributionAcknowledgements: number;
    manuscriptAttributions: number;
    openDisputes: number;
  }> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/leave/impact`);
    return res.data.data;
  },
  async memberHistory(id: string): Promise<{
    items: Array<{
      userId: string;
      fullName: string;
      email?: string;
      avatarUrl: string | null;
      status: "REMOVED" | "LEFT";
      joinedAt: string;
      endedAt: string;
      periods: Array<{ joinedAt: string; leftAt: string | null }>;
    }>;
  }> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/members/history`);
    return res.data.data;
  },
  async inviteMember(id: string, data: InviteProjectMemberRequest): Promise<void> {
    await api.post(API_ROUTES.projects.invitations.create(id), data);
  },
  async cancelInvitation(id: string, invitationId: string): Promise<void> {
    await api.post(API_ROUTES.projects.invitations.cancel(id, invitationId));
  },
  async resendInvitation(id: string, invitationId: string): Promise<void> {
    await api.post(`/projects/${encodeURIComponent(id)}/invitations/${encodeURIComponent(invitationId)}/resend`);
  },
  async team(id: string, page = 1, invitationPage = 1): Promise<ProjectTeamPage> {
    return (await api.get(`/projects/${encodeURIComponent(id)}/team`, { params: { page, invitationPage } })).data.data;
  },
  async restore(id: string): Promise<IProject> {
    return (await api.post(`/projects/${encodeURIComponent(id)}/restore`)).data.data;
  },
  async listMyInvitations(): Promise<IncomingProjectInvitation[]> {
    return projectPages<IncomingProjectInvitation>(API_ROUTES.projects.invitations.mine);
  },
  async getMyInvitationStatus(projectId: string): Promise<ProjectInvitationContext> {
    const res = await api.get(API_ROUTES.projects.invitations.status(projectId));
    return res.data.data;
  },
  async respondToInvitation(projectId: string, invitationId: string, decision: "accept" | "decline"): Promise<void> {
    await api.post(decision === "accept" ? API_ROUTES.projects.invitations.accept(projectId, invitationId) : API_ROUTES.projects.invitations.decline(projectId, invitationId));
  },
  async invitationPreview(token: string): Promise<ProjectInvitationPreview> {
    const res = await api.get(API_ROUTES.projects.invitations.preview(token));
    return res.data.data;
  },
  async respondToInvitationToken(token: string, decision: "accept" | "decline"): Promise<{ status: "ACCEPTED" | "DECLINED"; alreadyMember: boolean; projectId: string }> {
    const res = await api.post(decision === "accept" ? API_ROUTES.projects.invitations.acceptToken(token) : API_ROUTES.projects.invitations.declineToken(token));
    return res.data.data;
  },
  async archive(id: string): Promise<IProject> {
    const res = await api.post(API_ROUTES.projects.archive(id));
    return res.data.data;
  },
  async leave(id: string, reason?: string): Promise<{ left: boolean; offboardingSummary?: { alreadyEnded?: boolean; unassignedTaskCount?: number; revokedScreeningCount?: number } }> {
    const res = await api.post(API_ROUTES.projects.leave(id), reason ? { reason } : {});
    return res.data.data;
  },
  async transferOwnership(id: string, userId: string): Promise<IProject> {
    const res = await api.post(API_ROUTES.projects.transferOwnership(id), { userId });
    return res.data.data;
  },
  async activity(id: string): Promise<ProjectActivity[]> {
    const res = await api.get(API_ROUTES.projects.activity(id));
    return res.data.data;
  },
  async mentorships(id: string): Promise<MentorshipCollection> {
    const res = await api.get(API_ROUTES.projects.mentorships.list(id));
    return res.data.data;
  },
  async requestMentorship(id: string, data: RequestMentorRelationshipRequest): Promise<MentorshipRequest> {
    const res = await api.post(API_ROUTES.projects.mentorships.request(id), data);
    return res.data.data;
  },
  async acceptMentorship(id: string, relationshipId: string, data: RespondMentorRelationshipRequest = {}): Promise<MentorshipRequest> {
    const res = await api.post(API_ROUTES.projects.mentorships.accept(id, relationshipId), data);
    return res.data.data;
  },
  async declineMentorship(id: string, relationshipId: string, data: RespondMentorRelationshipRequest = {}): Promise<MentorshipRequest> {
    const res = await api.post(API_ROUTES.projects.mentorships.decline(id, relationshipId), data);
    return res.data.data;
  },
  async mentorshipEndImpact(id: string, relationshipId: string): Promise<{
    relationshipId: string;
    mentorUserId: string;
    pendingReviewRequests: number;
    unrespondedProgressReports: number;
    pendingTaskProposals: number;
    openAssignedTasks: number;
    activeSharesCount: number;
    permissionsToRevoke: string[];
  }> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/mentorships/${encodeURIComponent(relationshipId)}/impact`);
    return res.data.data;
  },
  async endMentorship(id: string, relationshipId: string, data: RespondMentorRelationshipRequest = {}): Promise<MentorRelationship & { offboardingSummary?: { alreadyEnded?: boolean; cancelledReviewRequestCount?: number; unassignedTaskCount?: number; revokedShareCount?: number; withdrawnAgreementCount?: number } }> {
    const res = await api.post(API_ROUTES.projects.mentorships.end(id, relationshipId), data);
    return res.data.data;
  },
  async contributions(id: string): Promise<ProjectContributionProposal[]> {
    const res = await api.get(`/projects/${id}/contributions`);
    return res.data.data;
  },
  async proposeContribution(id: string, data: ProposeProjectContributionRequest): Promise<ProjectContributionProposal> {
    const res = await api.post(`/projects/${id}/contributions/proposals`, data);
    return res.data.data;
  },
  async confirmContribution(id: string, proposalId: string, data: ResolveProjectContributionRequest = {}): Promise<ProjectContributionProposal> {
    const res = await api.post(`/projects/${id}/contributions/${proposalId}/confirm`, data);
    return res.data.data;
  },
  async securityOverview(id: string, options?: { limit?: number }): Promise<ProjectSecurityOverview> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/security`, {
      params: options?.limit !== undefined ? { limit: options.limit } : undefined,
    });
    return res.data.data;
  },
  async auditEvents(id: string, query: ProjectAuditEventsQuery = {}): Promise<ProjectAuditEventsPage> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/security/audit-events`, { params: query });
    return { items: res.data.data, meta: res.data.meta };
  },
  async integrityCases(id: string): Promise<ResearchIntegrityCaseView[]> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/integrity-cases`);
    return res.data.data;
  },
  async integrityCase(id: string, caseId: string): Promise<ResearchIntegrityCaseView> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/integrity-cases/${encodeURIComponent(caseId)}`);
    return res.data.data;
  },
  async createIntegrityCase(id: string, data: CreateIntegrityCaseInput): Promise<ResearchIntegrityCaseView> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/integrity-cases`, data);
    return res.data.data;
  },
  async respondIntegrityCase(id: string, caseId: string, note: string): Promise<ResearchIntegrityCaseView> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/integrity-cases/${encodeURIComponent(caseId)}/responses`, { note });
    return res.data.data;
  },
  async containLeakIncident(id: string, caseId: string, actions: IntegrityContainmentAction[], note?: string): Promise<ResearchIntegrityCaseView> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/integrity-cases/${encodeURIComponent(caseId)}/contain`, { actions, note });
    return res.data.data;
  },
  async escalateIntegrityCase(id: string, caseId: string, reason: string): Promise<ResearchIntegrityCaseView> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/integrity-cases/${encodeURIComponent(caseId)}/escalate`, { reason });
    return res.data.data;
  },
  async resolveIntegrityCase(id: string, caseId: string, resolutionSummary: string, resultingStatus: "RESOLVED" | "CLOSED" = "RESOLVED"): Promise<ResearchIntegrityCaseView> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/integrity-cases/${encodeURIComponent(caseId)}/resolve`, { resolutionSummary, resultingStatus });
    return res.data.data;
  },
  async rejectContribution(id: string, proposalId: string, data: ResolveProjectContributionRequest = {}): Promise<ProjectContributionProposal> {
    const res = await api.post(`/projects/${id}/contributions/${proposalId}/reject`, data);
    return res.data.data;
  },
  async integrityOverview(id: string): Promise<ProjectIntegrityOverview> {
    const res = await api.get(`/projects/${encodeURIComponent(id)}/scientific-integrity/overview`);
    return res.data.data;
  },
  async verifyCitation(id: string, data: VerifyCitationInput): Promise<any> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/scientific-integrity/citations/verify`, data);
    return res.data.data;
  },
  async declareExternalAi(id: string, data: DeclareExternalAiInput): Promise<any> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/scientific-integrity/ai-declarations`, data);
    return res.data.data;
  },
  async deleteExternalAi(id: string, declarationId: string): Promise<any> {
    const res = await api.delete(`/projects/${encodeURIComponent(id)}/scientific-integrity/ai-declarations/${encodeURIComponent(declarationId)}`);
    return res.data.data;
  },
  async updateMemberCredit(id: string, data: UpdateMemberCreditInput): Promise<any> {
    const res = await api.put(`/projects/${encodeURIComponent(id)}/scientific-integrity/credit`, data);
    return res.data.data;
  },
  async confirmCredit(id: string, data: ConfirmCreditInput): Promise<any> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/scientific-integrity/credit/confirm`, data);
    return res.data.data;
  },
  async updateAuthorship(id: string, data: UpdateAuthorshipInput): Promise<any> {
    const res = await api.put(`/projects/${encodeURIComponent(id)}/scientific-integrity/authorship`, data);
    return res.data.data;
  },
  async confirmAuthorship(id: string, data: ConfirmAuthorshipInput): Promise<any> {
    const res = await api.post(`/projects/${encodeURIComponent(id)}/scientific-integrity/authorship/confirm`, data);
    return res.data.data;
  },
};
