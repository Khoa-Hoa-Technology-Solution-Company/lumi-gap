import type {
  ActivityResult,
  AllocationDraftInput,
  AllocationPeriodInput,
  AllocationPeriodView,
  AllocationRevisionView,
  ContributionArtifactLink,
  ContributionFilterPerson,
  ContributionInput,
  ContributionPage,
  ContributionStatement,
  CreateIntegrityCaseInput,
  GlobalPersonalContributionsView,
  PersonalContributionHistoryExport,
  ProjectAdvisorContributionSummary,
  ResearchContributionResult,
  ResearchIntegrityCaseView,
  WorkContribution,
} from "@trend/shared-types";
import { api as apiClient } from "@/services/api-client";
const path = (id: string, resource: string) => `/projects/${encodeURIComponent(id)}/contributions/${resource}`;
async function get<T>(id: string, resource: string, params?: Record<string, unknown>) { return (await apiClient.get<{ data: T }>(path(id, resource), { params })).data.data; }
async function getContributionPage<T extends ResearchContributionResult | ContributionPage>(id: string, resource: "research" | "work", params: Record<string, unknown>) {
  const page = await get<T>(id, resource, params);
  if (!Array.isArray(page?.items)) throw new Error("Invalid project contribution page");
  return page;
}
async function write<T>(id: string, resource: string, data: unknown, edit = false) { return (await apiClient[edit ? "patch" : "post"]<{ data: T }>(path(id, resource), data)).data.data; }
export const contributionsApi = {
  research: (id: string, query: Record<string, unknown>) => getContributionPage<ResearchContributionResult>(id, "research", query),
  researchPeople: (id: string) => get<ContributionFilterPerson[]>(id, "research-people"),
  statement: (id: string, scopeKey: string) => get<ContributionStatement>(id, "manuscript-statement", { scopeKey }),
  artifact: (id: string, link: ContributionArtifactLink) => get<{ href?: string; title?: string; content?: string }>(id, "research-artifact", { ...link }),
  overview: (id: string) => get<import("@trend/shared-types").ContributionOverview>(id, "overview"),
  summary: (id: string) => get<import("@trend/shared-types").ContributionSummary>(id, "summary"),
  people: (id: string) => get<import("@trend/shared-types").ContributionPeople>(id, "work-people"),
  activity: (id: string, query: Record<string, unknown>) => get<ActivityResult>(id, "activity", query),
  work: (id: string, query: Record<string, unknown>) => getContributionPage<ContributionPage>(id, "work", query),
  detail: (id: string, recordId: string) => get<WorkContribution>(id, `work/${recordId}`),
  save: (id: string, data: ContributionInput & { clientKey?: string; expectedVersion?: number; correctionReason?: string }, recordId?: string) => write<WorkContribution>(id, recordId ? `work/${recordId}` : "work", data, Boolean(recordId)),
  submit: (id: string, recordId: string, expectedVersion: number) => write<WorkContribution>(id, `work/${recordId}/submit`, { expectedVersion }),
  review: (id: string, recordId: string, data: { expectedVersion: number; decision: string; note: string }) => write<WorkContribution>(id, `work/${recordId}/reviews`, data),
  periods: (id: string) => get<AllocationPeriodView[]>(id, "periods"),
  period: (id: string, periodId: string) => get<AllocationPeriodView>(id, `periods/${periodId}`),
  createPeriod: (id: string, data: AllocationPeriodInput) => write<AllocationPeriodView>(id, "periods", data),
  history: (id: string, periodId: string) => get<AllocationRevisionView[]>(id, `periods/${periodId}/history`),
  draft: (id: string, periodId: string, data: AllocationDraftInput) => write<AllocationRevisionView>(id, `periods/${periodId}/revisions`, data),
  edit: (id: string, revisionId: string, data: Omit<AllocationDraftInput, "clientKey"> & { expectedVersion: number }) => write<AllocationRevisionView>(id, `revisions/${revisionId}`, data, true),
  submitDraft: (id: string, revisionId: string, expectedVersion: number) => write<AllocationRevisionView>(id, `revisions/${revisionId}/submit`, { expectedVersion }),
  revision: (id: string, revisionId: string) => get<AllocationRevisionView>(id, `revisions/${revisionId}`),
  decide: (id: string, revisionId: string, decision: "APPROVE" | "DISPUTE", explanation = "") => write<AllocationRevisionView>(id, `revisions/${revisionId}/decisions`, { decision, explanation }),
  challenge: (id: string, periodId: string, revisionId: string, explanation: string) => write<AllocationRevisionView>(id, `periods/${periodId}/challenges`, { revisionId, explanation }),
  export: (id: string, revisionId: string) => get<AllocationRevisionView>(id, `revisions/${revisionId}/export`),
  myHistory: (id: string) => get<PersonalContributionHistoryExport>(id, "my-history"),
  exportMyHistory: (id: string) => get<PersonalContributionHistoryExport>(id, "my-history/export"),
  myGlobal: async (params?: Record<string, unknown>) => (await apiClient.get<{ data: GlobalPersonalContributionsView }>("/projects/my-contributions", { params })).data.data,
  exportMyGlobal: async (params?: Record<string, unknown>) => (await apiClient.get<{ data: GlobalPersonalContributionsView }>("/projects/my-contributions/export", { params })).data.data,
  createIntegrityCase: async (projectId: string, input: CreateIntegrityCaseInput) =>
    (await apiClient.post<{ data: ResearchIntegrityCaseView }>(`/projects/${encodeURIComponent(projectId)}/integrity-cases`, input)).data.data,
  respondIntegrityCase: async (projectId: string, caseId: string, note: string) =>
    (await apiClient.post<{ data: ResearchIntegrityCaseView }>(`/projects/${encodeURIComponent(projectId)}/integrity-cases/${encodeURIComponent(caseId)}/responses`, { note })).data.data,
  appealIntegrityCase: async (projectId: string, caseId: string, payload: { reason: string; newEvidence?: string }) =>
    (await apiClient.post<{ data: ResearchIntegrityCaseView }>(`/projects/${encodeURIComponent(projectId)}/integrity-cases/${encodeURIComponent(caseId)}/appeal`, payload)).data.data,
  advisorContributions: (id: string) => get<ProjectAdvisorContributionSummary[]>(id, "advisor-contributions"),
};
