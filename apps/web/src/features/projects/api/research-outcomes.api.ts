import type {
  PublicationAttemptItem,
  PublicationAttemptStatus,
  ResearchCompletionOutcome,
  ResearchCompletionReadiness,
  ResearchCompletionRecordView,
  ResearchOutputAccessLevel,
  ResearchOutputItem,
  ResearchOutputKind,
  ResearchOutputProvenance,
} from "@trend/shared-types";
import { api } from "@/services/api-client";

export const researchOutcomesApi = {
  async listOutputs(projectId: string, params?: { kind?: string; search?: string }): Promise<ResearchOutputItem[]> {
    const { data } = await api.get<{ data: ResearchOutputItem[] }>(
      `/projects/${encodeURIComponent(projectId)}/research-outputs`,
      { params },
    );
    return data.data;
  },

  async createOutput(
    projectId: string,
    payload: {
      title: string;
      kind: ResearchOutputKind;
      description?: string;
      provenance?: ResearchOutputProvenance;
      accessLevel?: ResearchOutputAccessLevel;
      license?: string;
      versionLabel?: string;
      externalUrl?: string;
      doi?: string;
      githubCommitSha?: string;
      githubReleaseTag?: string;
    },
  ): Promise<ResearchOutputItem> {
    const { data } = await api.post<{ data: ResearchOutputItem }>(
      `/projects/${encodeURIComponent(projectId)}/research-outputs`,
      payload,
    );
    return data.data;
  },

  async addOutputVersion(
    projectId: string,
    outputId: string,
    payload: {
      versionLabel: string;
      externalUrl?: string;
      doi?: string;
      githubCommitSha?: string;
      githubReleaseTag?: string;
      changeNote?: string;
    },
  ): Promise<ResearchOutputItem> {
    const { data } = await api.post<{ data: ResearchOutputItem }>(
      `/projects/${encodeURIComponent(projectId)}/research-outputs/${encodeURIComponent(outputId)}/versions`,
      payload,
    );
    return data.data;
  },

  async listAttempts(projectId: string): Promise<PublicationAttemptItem[]> {
    const { data } = await api.get<{ data: PublicationAttemptItem[] }>(
      `/projects/${encodeURIComponent(projectId)}/publication-attempts`,
    );
    return data.data;
  },

  async createAttempt(
    projectId: string,
    payload: {
      venueName: string;
      venueType?: "CONFERENCE" | "JOURNAL" | "PREPRINT" | "WORKSHOP" | "OTHER";
      submittedAt?: string;
      status?: PublicationAttemptStatus;
      externalUrl?: string;
      doi?: string;
      publishedTitle?: string;
      publishedAt?: string;
      publishedAuthors?: string[];
      verificationState?: "SELF_DECLARED" | "EXTERNAL_METADATA" | "VERIFIED";
      metadataSource?: "USER" | "CROSSREF" | "OPENALEX" | null;
    },
  ): Promise<PublicationAttemptItem> {
    const { data } = await api.post<{ data: PublicationAttemptItem }>(
      `/projects/${encodeURIComponent(projectId)}/publication-attempts`,
      payload,
    );
    return data.data;
  },

  async updateAttempt(
    projectId: string,
    attemptId: string,
    payload: {
      status?: PublicationAttemptStatus;
      doi?: string | null;
      externalUrl?: string | null;
      publisherFeedback?: string | null;
      publishedTitle?: string | null;
      publishedAt?: string | null;
      publishedAuthors?: string[];
      verificationState?: "SELF_DECLARED" | "EXTERNAL_METADATA" | "VERIFIED";
      metadataSource?: "USER" | "CROSSREF" | "OPENALEX" | null;
      note?: string;
    },
  ): Promise<PublicationAttemptItem> {
    const { data } = await api.patch<{ data: PublicationAttemptItem }>(
      `/projects/${encodeURIComponent(projectId)}/publication-attempts/${encodeURIComponent(attemptId)}`,
      payload,
    );
    return data.data;
  },

  async lookupDoi(projectId: string, doi: string): Promise<{
    doi: string;
    title: string | null;
    venue: string | null;
    url: string;
    publishedAt: string | null;
    authors: string[];
    metadataSource: "CROSSREF";
    verificationState: "EXTERNAL_METADATA";
  }> {
    const { data } = await api.post<{
      data: {
        doi: string;
        title: string | null;
        venue: string | null;
        url: string;
        publishedAt: string | null;
        authors: string[];
        metadataSource: "CROSSREF";
        verificationState: "EXTERNAL_METADATA";
      };
    }>(`/projects/${encodeURIComponent(projectId)}/publication-outcomes/lookup-doi`, { doi });
    return data.data;
  },

  async getCompletionReadiness(projectId: string): Promise<ResearchCompletionReadiness> {
    const { data } = await api.get<{ data: ResearchCompletionReadiness }>(
      `/projects/${encodeURIComponent(projectId)}/completion-readiness`,
    );
    return data.data;
  },

  async completeProject(
    projectId: string,
    payload: { outcome: ResearchCompletionOutcome; summary: string; archiveImmediately?: boolean },
  ): Promise<ResearchCompletionRecordView> {
    const { data } = await api.post<{ data: ResearchCompletionRecordView }>(
      `/projects/${encodeURIComponent(projectId)}/complete`,
      payload,
    );
    return data.data;
  },

  async reopenProject(projectId: string, reason: string) {
    const { data } = await api.post<{ data: { projectId: string; status: "ACTIVE"; reopenedAt: string; reason: string } }>(
      `/projects/${encodeURIComponent(projectId)}/reopen`,
      { reason },
    );
    return data.data;
  },
};
