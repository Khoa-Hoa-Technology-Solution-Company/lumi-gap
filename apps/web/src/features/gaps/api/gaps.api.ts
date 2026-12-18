import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants/api";
import type {
  AnalyzeGapRequest,
  GapAnalysisResult,
  ListGapsResponse,
  GapDirections,
  PreviewGapEvidenceRequest,
  PreviewGapEvidenceResponse,
  CreateGapCandidateRequest,
  GapCorpusEvidenceOption,
  LinkGapCorpusEvidenceRequest,
  RevisePersonalGapRequest,
  ResearchGapItem,
  GapCommunityDiscussionContext,
  ReviewForumCitationAsEvidenceRequest,
  GapStructuredEvidenceItem,
  CreateGapValidationRequest,
  GapValidationQueueItem,
  GapValidationRecord,
  GapEvidenceRecordView,
  ResponseMeta,
  EnrichGapCorpusResponse,
  EnrichGapCorpusStatus,
} from "@trend/shared-types";

export const gapsApi = {
  async previewEvidence(payload: PreviewGapEvidenceRequest): Promise<PreviewGapEvidenceResponse> {
    const res = await api.post(API_ROUTES.gaps.evidencePreview, payload);
    return res.data.data;
  },

  /** Queues ingestion of the topic's most relevant OpenAlex papers that the corpus is missing. */
  async enrichCorpus(topic: string): Promise<EnrichGapCorpusResponse> {
    const res = await api.post(API_ROUTES.gaps.enrichCorpus, { topic });
    return res.data.data;
  },

  async getCorpusEnrichmentStatus(jobId: string): Promise<EnrichGapCorpusStatus> {
    const res = await api.get(API_ROUTES.gaps.enrichCorpusStatus(jobId));
    return res.data.data;
  },

  async analyze(payload: AnalyzeGapRequest): Promise<{ analysisId: string }> {
    const res = await api.post(API_ROUTES.gaps.analyze, payload);
    return res.data.data;
  },

  async getAnalysisStatus(id: string): Promise<GapAnalysisResult> {
    const res = await api.get(API_ROUTES.gaps.analyzeStatus(id));
    return res.data.data;
  },

  /** Without projectId only personal (project-less) runs are returned. */
  async getActiveAnalysis(projectId?: string): Promise<GapAnalysisResult | null> {
    const res = await api.get(API_ROUTES.gaps.activeAnalysis, { params: projectId ? { projectId } : undefined });
    return res.data.data ?? null;
  },

  async retryAnalysis(id: string): Promise<{ analysisId: string }> {
    const res = await api.post(API_ROUTES.gaps.retryAnalysis(id));
    return res.data.data;
  },

  async list(params?: {
    analysisId?: string;
    assessmentStatus?: import("@trend/shared-types").GapAssessment;
    topic?: string;
    search?: string;
    minConfidence?: number;
    source?: "report" | "standalone";
    status?: "active" | "resolved" | "dismissed";
    sortBy?: "recommended" | "evidence" | "confidence" | "papers" | "newest" | "ai_only_last";
    page?: number;
    pageSize?: number;
    projectId?: string;
    origin?: "HUMAN" | "AI_ASSISTED";
    gapId?: string;
    corpusId?: string;
    imported?: boolean;
  }): Promise<ListGapsResponse> {
    const res = await api.get(API_ROUTES.gaps.list, { params });
    return { data: res.data.data, meta: res.data.meta };
  },

  async patchStatus(id: string, status: "active" | "resolved" | "dismissed"): Promise<void> {
    await api.patch(API_ROUTES.gaps.patch(id), { status });
  },

  async getDirections(gapId: string): Promise<GapDirections | null> {
    const res = await api.get(API_ROUTES.gaps.directions(gapId));
    return res.data.data ?? null;
  },

  async generateDirections(gapId: string, force: boolean): Promise<GapDirections> {
    const res = await api.post(API_ROUTES.gaps.directions(gapId), { force });
    return res.data.data;
  },
  /** Owner shares the gap with verified experts (status becomes UNDER_VALIDATION). */
  async requestValidation(gapId: string, expectedVersion: number): Promise<void> {
    await api.post(API_ROUTES.gaps.requestValidation(gapId), { expectedVersion });
  },
  async validations(gapId: string): Promise<GapValidationRecord[]> {
    const res = await api.get(API_ROUTES.gaps.validations(gapId));
    return res.data.data;
  },
  async evidence(gapId: string): Promise<GapEvidenceRecordView[]> {
    const res = await api.get(API_ROUTES.gaps.evidence(gapId));
    return res.data.data;
  },
  async evidenceOptions(gapId: string): Promise<GapCorpusEvidenceOption[]> {
    const res = await api.get(API_ROUTES.gaps.evidenceOptions(gapId));
    return res.data.data;
  },
  async linkCorpusEvidence(gapId: string, payload: LinkGapCorpusEvidenceRequest): Promise<void> {
    await api.post(API_ROUTES.gaps.evidence(gapId), payload);
  },
  async revisePersonal(gapId: string, payload: RevisePersonalGapRequest): Promise<void> {
    await api.patch(API_ROUTES.gaps.reviseCandidate(gapId), payload);
  },
  async addValidation(gapId: string, payload: CreateGapValidationRequest): Promise<void> {
    await api.post(API_ROUTES.gaps.validations(gapId), payload);
  },
  /** Gaps awaiting an expert decision; requires the GAP_VALIDATION capability. */
  async validationQueue(params: { page?: number; pageSize?: number }): Promise<{ data: GapValidationQueueItem[]; meta: ResponseMeta }> {
    const res = await api.get(API_ROUTES.gaps.validationQueue, { params });
    return { data: res.data.data, meta: res.data.meta };
  },
  async createCandidate(payload: CreateGapCandidateRequest): Promise<ResearchGapItem> {
    const res = await api.post("/gaps/candidates", payload);
    return res.data.data;
  },
  async communityDiscussions(gapId: string): Promise<GapCommunityDiscussionContext> {
    const res = await api.get(API_ROUTES.gaps.discussions(gapId));
    return res.data.data;
  },
  async reviewForumCitation(gapId: string, referenceId: string, payload: ReviewForumCitationAsEvidenceRequest) {
    const res = await api.post(API_ROUTES.gaps.reviewForumCitation(gapId, referenceId), payload);
    return res.data.data;
  },
  async forumCitationEvidenceOptions(gapId: string, referenceId: string, projectId?: string): Promise<{
    status: string;
    projectId?: string;
    corpusId?: string;
    paper: { id: string; title: string };
    projectPaper?: { id: string; screeningStatus: string };
    extractedEvidence: GapStructuredEvidenceItem[];
    message: string;
  }> {
    const res = await api.get(API_ROUTES.gaps.forumCitationEvidenceOptions(gapId, referenceId), { params: projectId ? { projectId } : undefined });
    return res.data.data;
  },
};
