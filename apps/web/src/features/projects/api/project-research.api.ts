import { api } from "@/services/api-client";
import type { ProjectGapDiscoveryOverview } from "@trend/shared-types";
import type { EvidenceWorkflowInput, PrivatePdfUploadResult, ResearchSynthesisWorkspace } from "@trend/shared-types";
import type { CreateLimitation, FeasibilityTargetKind, FeasibilityView, LiteratureMatrix, LiteratureMatrixQuery, MatrixCriterion, ProjectLimitation, ProjectLimitationList, PromoteLimitation, SaveFeasibility, SaveMatrixCriterion, SetLimitationStatus, UpdateLimitation, UpdateMatrixCriterion } from "@trend/shared-types";
import type { EvidenceContent, ExtractionSuggestion, GapAssessment, GapResearchView, ProjectEvidencePage, ProjectPaperNote, ProjectPaperNoteList, ProjectResearchLibrary, SaveProjectEvidence, ScreeningPhase, ProjectSynthesis, SaveSynthesis, ProjectResearchQuestion, ProjectPaperAnalysis, SynthesisRevision } from "@trend/shared-types";
const path = (id: string, suffix: string) => `/projects/${encodeURIComponent(id)}/research/${suffix}`;
async function get<T>(id: string, suffix: string, params?: Record<string, string | number | undefined>) { return (await api.get<{ data: T }>(path(id, suffix), { params })).data.data; }
async function write<T = unknown>(id: string, suffix: string, data: unknown, method = "post") { return (await api.request<{ data: T }>({ url: path(id, suffix), method, data })).data.data; }
export const researchApi = {
  importGap: (id: string, data: import("@trend/shared-types").ImportGapCandidateRequest) => write<import("@trend/shared-types").ImportGapCandidateResult>(id, "gaps/import", data),
  discovery: (id: string) => get<ProjectGapDiscoveryOverview>(id, "discovery"),
  paperAnalysis: (id: string, paperId: string) => get<ProjectPaperAnalysis>(id, `papers/${encodeURIComponent(paperId)}/analysis`),
  requestPaperAnalysis: (id: string, paperId: string) => write(id, `papers/${encodeURIComponent(paperId)}/analysis`, {}),
  paperNotes: (id: string, paperId: string) => get<ProjectPaperNoteList>(id, `papers/${encodeURIComponent(paperId)}/notes`),
  createPaperNote: (id: string, paperId: string, data: { content: string; quote?: string; locator?: string }) =>
    write<ProjectPaperNote>(id, `papers/${encodeURIComponent(paperId)}/notes`, data, "post"),
  updatePaperNote: (id: string, paperId: string, noteId: string, data: { content: string }) =>
    write<ProjectPaperNote>(id, `papers/${encodeURIComponent(paperId)}/notes/${encodeURIComponent(noteId)}`, data, "patch"),
  deletePaperNote: (id: string, paperId: string, noteId: string) =>
    write<{ deleted: true; id: string }>(id, `papers/${encodeURIComponent(paperId)}/notes/${encodeURIComponent(noteId)}`, {}, "delete"),
  synthesis: (id: string) => get<ProjectSynthesis | null>(id, "synthesis"),
  synthesisHistory: (id: string) => get<SynthesisRevision[]>(id, "synthesis/history"),
  saveSynthesis: (id: string, data: SaveSynthesis) => write(id, "synthesis", data, "put"),
  acceptSynthesis: (id: string, data: { expectedVersion: number; rationale: string }) => write(id, "synthesis/accept", data),
  generateSynthesis: (id: string, data: Pick<SaveSynthesis, "expectedVersion" | "evidence">) => write(id, "synthesis/generate", data),
  questions: (id: string) => get<ProjectResearchQuestion[]>(id, "questions"),
  suggestions: (id: string, paperId: string) => get<ExtractionSuggestion[]>(id, `papers/${paperId}/suggestions`),
  library: (id: string, params: Record<string, string | number | undefined>) => get<ProjectResearchLibrary>(id, "papers", params),
  import: (id: string, data: unknown) => write(id, "papers", data),
  organize: (id: string, paperId: string, data: unknown) => write(id, `papers/${paperId}`, data, "patch"),
  policy: (id: string, data: unknown) => write(id, "screening", data, "patch"),
  assign: (id: string, paperId: string, data: unknown) => write(id, `screening/${paperId}/assign`, data),
  vote: (id: string, paperId: string, data: unknown) => write(id, `screening/${paperId}/vote`, data, "put"),
  resolve: (id: string, paperId: string, data: unknown) => write(id, `screening/${paperId}/resolve`, data),
  screeningHistory: (id: string, paperId: string) => get<Array<{ id: string; version: number; createdAt: string; snapshot: Record<string, unknown> }>>(id, `screening/${paperId}/history`),
  upload: async (id: string, paperId: string, file: File, onProgress?: (percent: number) => void): Promise<PrivatePdfUploadResult> => {
    const form = new FormData();
    form.append("pdf", file);
    const res = await api.request<{ data: PrivatePdfUploadResult }>({
      url: path(id, `papers/${encodeURIComponent(paperId)}/pdf`),
      method: "post",
      data: form,
      ...(onProgress
        ? {
            onUploadProgress: event => {
              if (event.total && event.total > 0) {
                onProgress(Math.min(99, Math.round((event.loaded * 100) / event.total)));
              }
            },
          }
        : {}),
    });
    return res.data.data;
  },
  download: async (id: string, fileId: string) => (await api.get<Blob>(path(id, `files/${fileId}`), { responseType: "blob" })).data,
  evidence: (id: string, params: Record<string, string | number | undefined>) => get<ProjectEvidencePage>(id, "evidence", params),
  evidenceWorkspace: (id: string, params: Record<string, string | number | undefined>) => get<ResearchSynthesisWorkspace>(id, "evidence/workspace", params),
  createEvidence: (id: string, data: SaveProjectEvidence) => write(id, "evidence", data),
  editEvidence: (id: string, evidenceId: string, data: EvidenceContent & EvidenceWorkflowInput & { expectedVersion: number }) => write(id, `evidence/${evidenceId}`, data, "patch"),
  reviewEvidence: (id: string, evidenceId: string, data: { expectedVersion: number; state: "ACCEPTED" | "REJECTED"; rationale: string; sourceConfirmed?: boolean }) => write(id, `evidence/${evidenceId}/review`, data),
  evidenceHistory: (id: string, evidenceId: string) => get<Array<{ id: string; version: number; createdAt: string; snapshot: Record<string, unknown> }>>(id, `evidence/${evidenceId}/history`),
  guidance: (id: string, gapId: string, data: { note: string; expectedVersion: number; clientKey: string }) => write(id, `gaps/${gapId}/guidance`, data),
  gap: (id: string, gapId: string) => get<GapResearchView>(id, `gaps/${gapId}`),
  reviseGap: (id: string, gapId: string, data: unknown) => write(id, `gaps/${gapId}`, data, "patch"),
  assessGap: (id: string, gapId: string, data: { status: GapAssessment; rationale: string; expectedVersion: number; reviewedEvidence?: Array<{ id: string; version: number }> }) => write(id, `gaps/${gapId}/assessment`, data),
  linkEvidence: (id: string, gapId: string, data: unknown) => write(id, `gaps/${gapId}/evidence`, data),
  deriveQuestion: (id: string, gapId: string, data: unknown) => write(id, `gaps/${gapId}/questions`, data),
  // Literature matrix (step 3)
  matrix: (id: string, params: LiteratureMatrixQuery) => get<LiteratureMatrix>(id, "matrix", params as Record<string, string>),
  matrixCriteria: (id: string) => get<MatrixCriterion[]>(id, "matrix/criteria"),
  createCriterion: (id: string, data: SaveMatrixCriterion) => write<MatrixCriterion>(id, "matrix/criteria", data),
  updateCriterion: (id: string, criterionId: string, data: UpdateMatrixCriterion) => write<MatrixCriterion>(id, `matrix/criteria/${encodeURIComponent(criterionId)}`, data, "patch"),
  archiveCriterion: (id: string, criterionId: string, expectedVersion: number) => write(id, `matrix/criteria/${encodeURIComponent(criterionId)}/archive`, { expectedVersion }),
  reorderCriteria: (id: string, order: string[]) => write<MatrixCriterion[]>(id, "matrix/criteria/order", { order }, "put"),
  // Limitation identification (step 4)
  limitations: (id: string) => get<ProjectLimitationList>(id, "limitations"),
  createLimitation: (id: string, data: CreateLimitation) => write<ProjectLimitation>(id, "limitations", data),
  updateLimitation: (id: string, limitationId: string, data: UpdateLimitation) => write<ProjectLimitation>(id, `limitations/${encodeURIComponent(limitationId)}`, data, "patch"),
  limitationStatus: (id: string, limitationId: string, data: SetLimitationStatus) => write<ProjectLimitation>(id, `limitations/${encodeURIComponent(limitationId)}/status`, data),
  promoteLimitation: (id: string, limitationId: string, data: PromoteLimitation) => write<ProjectLimitation>(id, `limitations/${encodeURIComponent(limitationId)}/promote`, data),
  // Feasibility
  feasibility: (id: string, kind: FeasibilityTargetKind, targetId: string) => get<FeasibilityView>(id, `feasibility/${kind}/${encodeURIComponent(targetId)}`),
  saveFeasibility: (id: string, kind: FeasibilityTargetKind, targetId: string, data: SaveFeasibility) => write<FeasibilityView>(id, `feasibility/${kind}/${encodeURIComponent(targetId)}`, data, "put"),
};
export type { ScreeningPhase };
