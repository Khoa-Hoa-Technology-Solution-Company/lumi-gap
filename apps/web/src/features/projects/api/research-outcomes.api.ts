import type {
  Conference, PublicationAttemptItem, PublicationAttemptStatus, ResearchCompletionOutcome, ResearchCompletionReadiness,
  ResearchCompletionRecordView, ResearchOutputAccessLevel, ResearchOutputInternalRef, ResearchOutputItem,
  ResearchOutputKind, ResearchOutputLinkedRefs, ResearchOutputProvenance,
} from "@trend/shared-types";
import { api } from "@/services/api-client";

type SourceInput = {
  externalUrl?: string;
  doi?: string;
  internalRef?: ResearchOutputInternalRef;
  versionLabel: string;
  clientKey: string;
  linkedRefs?: ResearchOutputLinkedRefs;
};
export type OutputInput = SourceInput & {
  title: string;
  kind: ResearchOutputKind;
  description?: string;
  provenance: ResearchOutputProvenance;
  accessLevel: ResearchOutputAccessLevel;
  license?: string;
  contributorIds?: string[];
};
export type VersionInput = SourceInput & { changeNote?: string; expectedVersion: number };
type LabeledReference = { id: string; title: string };
export interface OutcomeReferences {
  members: { id: string; name: string; avatarUrl?: string | null; email?: string | null }[];
  manuscripts: { id: string; name: string }[];
  snapshots: { id: string; workspaceId: string; label: string }[];
  reports: { id: string; title: string | null; topic: string | null }[];
  evidence: { id: string; claim: string; version: number }[];
  tasks: LabeledReference[];
  milestones: LabeledReference[];
  contributions: LabeledReference[];
  questions: LabeledReference[];
  outputVersions: (LabeledReference & { outputId: string; versionLabel: string })[];
}
export type AttemptDetails = {
  status: PublicationAttemptStatus;
  snapshotId?: string;
  externalSubmissionId?: string | null;
  externalUrl?: string | null;
  publicationUrl?: string | null;
  revisionDeadline?: string | null;
  publisherFeedback?: string | null;
  doi?: string | null;
  acceptedAt?: string | null;
  publishedTitle?: string | null;
  publishedAt?: string | null;
  publishedAuthors?: string[];
  evidenceVersionIds?: string[];
  clientKey: string;
  occurredAt?: string;
  checkDoiMetadata?: boolean;
  correspondingAuthorId?: string | null;
};
export type AttemptInput = AttemptDetails & {
  manuscriptId: string;
  venueName: string;
  venueType: NonNullable<PublicationAttemptItem["venueType"]>;
  submittedAt: string;
};
export type AttemptUpdate = AttemptDetails & { expectedVersion?: number; correction?: boolean; note?: string };
const root = (id: string) => `/projects/${encodeURIComponent(id)}`;
async function get<T>(url: string, params?: object) { return (await api.get<{ data: T }>(url, { params })).data.data; }
async function post<T>(url: string, payload: object) { return (await api.post<{ data: T }>(url, payload)).data.data; }

function multipart(payload: object, file?: File) {
  if (!file) return payload;
  const data = new FormData();
  data.append("payload", JSON.stringify(payload));
  data.append("file", file);
  return data;
}

export const researchOutcomesApi = {
  references: (id: string) => get<OutcomeReferences>(`${root(id)}/outcome-references`),
  listOutputs: (id: string) => get<ResearchOutputItem[]>(`${root(id)}/research-outputs`),
  createOutput: (id: string, payload: OutputInput, file?: File) => post<ResearchOutputItem>(`${root(id)}/research-outputs`, multipart(payload, file)),
  addOutputVersion: (id: string, output: string, payload: VersionInput, file?: File) =>
    post<ResearchOutputItem>(`${root(id)}/research-outputs/${encodeURIComponent(output)}/versions`, multipart(payload, file)),
  async download(id: string, output: string, version: number) {
    return (await api.get<Blob>(`${root(id)}/research-outputs/${encodeURIComponent(output)}/download`, {
      params: { version }, responseType: "blob",
    })).data;
  },
  async updateOutput(id: string, outputId: string, payload: Partial<Pick<ResearchOutputItem, "title" | "description" | "accessLevel" | "provenance" | "license" | "contributorIds" | "linkedRefs" | "archived">> & { expectedUpdatedAt: string }) {
    return (await api.patch<{ data: ResearchOutputItem }>(`${root(id)}/research-outputs/${encodeURIComponent(outputId)}`, payload)).data.data;
  },
  async deleteOutput(id: string, outputId: string, expectedUpdatedAt: string) {
    return (await api.patch<{ data: ResearchOutputItem }>(`${root(id)}/research-outputs/${encodeURIComponent(outputId)}`, {
      archived: true,
      expectedUpdatedAt,
    })).data.data;
  },
  getPublicationTarget: (id: string) => get<Conference | null>(`${root(id)}/publication-target`),
  async setPublicationTarget(id: string, conferenceId: string | null) {
    return (await api.put<{ data: Conference | null }>(`${root(id)}/publication-target`, { conferenceId })).data.data;
  },
  listAttempts: (id: string) => get<PublicationAttemptItem[]>(`${root(id)}/publication-attempts`),
  createAttempt: (id: string, payload: AttemptInput) => post<PublicationAttemptItem>(`${root(id)}/publication-attempts`, payload),
  async updateAttempt(id: string, attemptId: string, payload: AttemptUpdate) {
    return (await api.patch<{ data: PublicationAttemptItem }>(`${root(id)}/publication-attempts/${encodeURIComponent(attemptId)}`, payload)).data.data;
  },
  async deleteAttempt(id: string, attemptId: string) {
    return (await api.delete<{ data: { id: string; deleted: boolean } }>(`${root(id)}/publication-attempts/${encodeURIComponent(attemptId)}`)).data.data;
  },
  lookupDoi: (id: string, doi: string) => post<{
    doi: string; title: string | null; venue: string | null; url: string; publishedAt: string | null; authors: string[];
    metadataSource: "CROSSREF"; verificationState: "EXTERNAL_METADATA";
  }>(`${root(id)}/publication-outcomes/lookup-doi`, { doi }),
  getCompletionReadiness: (id: string) => get<ResearchCompletionReadiness>(`${root(id)}/completion-readiness`),
  completeProject: (id: string, payload: {
    outcome?: ResearchCompletionOutcome; summary?: string; limitations?: string; expectedVersion?: number; clientKey: string;
  }) => post<ResearchCompletionRecordView>(`${root(id)}/complete`, payload),
  reopenProject: (id: string, reason = "") =>
    post<{ projectId: string; status: "ACTIVE"; reopenedAt: string; reason: string }>(`${root(id)}/reopen`, { reason }),
};
