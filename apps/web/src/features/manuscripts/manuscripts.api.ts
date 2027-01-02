import type { CreateManuscript, ManuscriptSummary, ManuscriptDetail, ManuscriptContext, ManuscriptSnapshot, ManuscriptComment } from "@trend/shared-types";
import { api } from "@/services/api-client";
import type { ManuscriptAttributionDraft, ManuscriptAttributionDraftView } from "@trend/shared-types";
import type { AuthorSourceFile, AuthorSourcePatch } from "@trend/shared-types";
import type { ManuscriptCompilation, ManuscriptCompilationState, ManuscriptEngine, CreateManuscriptSnapshot } from "@trend/shared-types";
import type { ManuscriptAiInput, ManuscriptAiRun, ManuscriptSyncQuery, ManuscriptSyncLocation } from "@trend/shared-types";
const root = (project: string, id?: string) => `/projects/${encodeURIComponent(project)}/manuscripts${id ? `/${encodeURIComponent(id)}` : ""}`;
export const manuscriptsApi = {
  attributionDraft: async (project: string, id: string) =>
    (await api.get<{ data: ManuscriptAttributionDraftView }>(root(project, id) + "/attribution-draft")).data.data,
  saveAttributionDraft: async (project: string, id: string, expectedRevision: number, draft: ManuscriptAttributionDraft | null) =>
    (await api.put<{ data: ManuscriptAttributionDraftView }>(root(project, id) + "/attribution-draft", {
      expectedRevision,
      draft: draft && {
        ...draft,
        publicationPolicy: { ...draft.publicationPolicy, guidanceUrl: draft.publicationPolicy.guidanceUrl?.trim() || undefined },
        acknowledgements: draft.acknowledgements.map(({ userId, name, affiliation, contributionSummary, permissionNote, creditRoles }) =>
          ({ userId, name, affiliation, contributionSummary, permissionNote, creditRoles })),
      },
    })).data.data,
  authorLayoutSources: async (project: string, id: string) =>
    (await api.get<{ data: { version: number; main?: string; files: AuthorSourceFile[] } }>(root(project, id) + "/author-layout")).data.data,
  applyAuthorLayout: async (project: string, id: string, version: number, patches: AuthorSourcePatch[]) =>
    (await api.post<{ data: { updatedFiles: number } }>(root(project, id) + "/author-layout", { version, patches })).data.data,
  contributions: async (project: string, id: string, params?: { memberId?: string; fileId?: string }) => (await api.get<{ data: import("@trend/shared-types").ManuscriptContributionsSummary }>(`${root(project, id)}/contributions`, { params })).data.data,
  writingReports: async (project: string, id: string, page = 1) => (await api.get<{ data: { items: import("@trend/shared-types").ManuscriptWritingReport[]; page: number; total: number; hasNext: boolean } }>(`${root(project, id)}/writing-reports`, { params: { page } })).data.data,
  requestWritingReport: async (project: string, id: string, snapshotId: string) => (await api.post<{ data: import("@trend/shared-types").ManuscriptWritingReport }>(`${root(project, id)}/writing-reports`, { snapshotId })).data.data,
  writingReport: async (project: string, id: string, reportId: string) => (await api.get<{ data: import("@trend/shared-types").ManuscriptWritingReport }>(`${root(project, id)}/writing-reports/${encodeURIComponent(reportId)}`)).data.data,
  writingContribution: async (project: string, id: string, reportId: string, input?: import("@trend/shared-types").ManuscriptContributionDraftInput) => (await api.post<{ data: import("@trend/shared-types").WorkContribution }>(`${root(project, id)}/writing-reports/${encodeURIComponent(reportId)}/contribution`, input ?? {})).data.data,
  convertPdf: async (project: string, file: File, title: string, clientKey: string, options?: { mode: "layout" | "structured"; ai: boolean }) => { const form = new FormData(); form.append("pdf", file); form.append("title", title); form.append("clientKey", clientKey); if (options) { form.append("mode", options.mode); form.append("ai", String(options.ai)); } return (await api.post<{ data: import("@trend/shared-types").ManuscriptPdfImport }>(`${root(project)}/pdf-imports`, form)).data.data; },
  pdfImport: async (project: string, id: string) => (await api.get<{ data: import("@trend/shared-types").ManuscriptPdfImport }>(`${root(project)}/pdf-imports/${id}`)).data.data,
  pdfImportPreview: async (project: string, id: string) => (await api.get<Blob>(`${root(project)}/pdf-imports/${id}/pdf`, { responseType: "blob" })).data,
  acceptPdfImport: async (project: string, id: string) => (await api.post<{ data: ManuscriptSummary }>(`${root(project)}/pdf-imports/${id}/accept`, {})).data.data,
  remote: async (project: string, id: string) => (await api.get<{ data: { repository: string; branch: string; head: string; baseline: Array<{ path: string; sha: string }>; revision: number; isPrivate?: boolean | null; scopeConflict?: boolean } | null }>(root(project, id) + "/remote")).data.data,
  remoteHistory: async (project: string, id: string) => (await api.get<{ data: import("@trend/shared-types").ManuscriptRemoteHistoryEntry[] }>(root(project, id) + "/remote-history")).data.data,
  fileWritingAttribution: async (project: string, id: string, fileId: string, sequence: number) => (await api.get<{ data: import("@trend/shared-types").ManuscriptWritingAttribution }>(
    root(project, id) + `/files/${encodeURIComponent(fileId)}/writing-attribution`, { params: { sequence } },
  )).data.data,
  bindRemote: async (project: string, id: string, input: { repository: string; branch: string; head: string; baseline: Array<{ path: string; sha: string }>; isPrivate?: boolean; direction?: "LINK" | "PULL" | "PUSH"; expectedRevision: number; expectedVersion: number }) => (await api.put(root(project, id) + "/remote", input)).data.data,
  unbindRemote: async (project: string, id: string, expectedRevision: number) => (await api.delete<{ data: { unlinked: boolean } }>(root(project, id) + "/remote", { data: { expectedRevision } })).data.data,
  createRepository: async (input: import("@trend/shared-types").CreateGithubRepoInput, userId?: string) => (await api.post<{ data: import("@trend/shared-types").CreatedGithubRepo }>("/integrations/github/create-repository", input, userId ? { expectedUserId: userId } : undefined)).data.data,
  syncSource: async (project: string, id: string, bundle: { files: Array<{ path: string; content: string }> }, mainFile: string, expectedVersion: number, clientKey: string, remote?: { head: string; revision: number }) => {
    const form = new FormData();
    form.append("bundle", new Blob([JSON.stringify(bundle)], { type: "application/json" }), "source.json");
    form.append("mainFile", mainFile);
    form.append("expectedVersion", String(expectedVersion));
    form.append("clientKey", clientKey);
    if (remote) {
      form.append("remoteHead", remote.head);
      form.append("bindingRevision", String(remote.revision));
    }
    return (await api.post<{ data: { version: number } }>(root(project, id) + "/sync-source", form)).data.data;
  },
  compilerSettings: async (project: string, id: string, input: { engine: ManuscriptEngine; texLiveVersion: import("@trend/shared-types").ManuscriptTexLive; expectedRevision: number }) => (await api.patch<{ data: NonNullable<ManuscriptDetail["compilerSettings"]> }>(root(project, id) + "/compiler-settings", input)).data.data,
  sourceBundle: async (project: string, id: string, snapshot: string) => (await api.get<{ data: { files: Array<{ path: string; content: string }> } }>(`${root(project, id)}/snapshots/${snapshot}/source-bundle`)).data.data,
  syncPreview: async (project: string, id: string) => (await api.get<{ data: { files: Array<{ path: string; content: string }>; sourceVersion: number; mainFile: string } }>(`${root(project, id)}/sync-preview`)).data.data,
  importBundle: async (project: string, bundle: { files: Array<{ path: string; content: string }> }, title: string, mainFile: string, clientKey: string, github?: { repository: string; branch: string; head: string }) => {
    const form = new FormData();
    form.append("bundle", new Blob([JSON.stringify(bundle)], { type: "application/json" }), "source.json");
    form.append("title", title);
    form.append("mainFile", mainFile);
    form.append("clientKey", clientKey);
    if (github) {
      form.append("repository", github.repository);
      form.append("branch", github.branch);
      form.append("head", github.head);
    }
    return (await api.post<{ data: ManuscriptSummary & { ignoredFiles: string[] } }>(`${root(project)}/import-bundle`, form)).data.data;
  },
  syncTex: async (project: string, id: string, compilation: string, input: ManuscriptSyncQuery) => (await api.post<{ data: ManuscriptSyncLocation[] }>(`${root(project, id)}/compilations/${compilation}/synctex`, input)).data.data,
  importZip: async (project: string, file: File, title: string, mainFile: string, clientKey: string) => { const form = new FormData(); form.append("archive", file); form.append("title", title); form.append("mainFile", mainFile); form.append("clientKey", clientKey); return (await api.post<{ data: ManuscriptSummary & { ignoredFiles: string[] } }>(`${root(project)}/import`, form)).data.data; },
  search: async (project: string, id: string, q: string, caseSensitive: boolean, signal?: AbortSignal) => (await api.get<{ data: { matches: Array<{ fileId: string; path: string; line: number; text: string }>; truncated: boolean } }>(`${root(project, id)}/search`, { params: { q, caseSensitive }, signal })).data.data,
  uploadSource: async (project: string, id: string, file: File, path: string, clientKey: string) => { const form = new FormData(); form.append("source", file); form.append("path", path); form.append("clientKey", clientKey); return (await api.post(`${root(project, id)}/files/upload`, form)).data.data; },
  assist: async (project: string, id: string, input: ManuscriptAiInput) => (await api.post<{ data: ManuscriptAiRun }>(`${root(project, id)}/ai`, input)).data.data,
  aiRun: async (project: string, id: string, run: string) => (await api.get<{ data: ManuscriptAiRun }>(`${root(project, id)}/ai/${encodeURIComponent(run)}`)).data.data,
  cancelAi: async (project: string, id: string, run: string) => { await api.delete(`${root(project, id)}/ai/${encodeURIComponent(run)}`); },
  compile: async (project: string, id: string, snapshotId: string, engine: ManuscriptEngine, texLiveVersion: import("@trend/shared-types").ManuscriptTexLive = "2022") => (await api.post<{ data: ManuscriptCompilation }>(`${root(project, id)}/snapshots/${snapshotId}/compile`, { engine, texLiveVersion }, { timeout: 30000 })).data.data,
  compilations: async (project: string, id: string, snapshotId?: string, compilationId?: string) => (await api.get<{ data: ManuscriptCompilationState }>(`${root(project, id)}/compilations`, { params: { snapshotId, compilationId }, timeout: 20000 })).data.data,
  pdf: async (project: string, id: string, compilationId: string) => (await api.get<Blob>(`${root(project, id)}/compilations/${compilationId}/pdf`, { responseType: "blob", timeout: 30000 })).data,
  downloadPdf: async (project: string, id: string, compilationId: string) => {
    const response = await api.get<Blob>(`${root(project, id)}/compilations/${compilationId}/pdf`, {
      params: { download: "1" },
      responseType: "blob",
      timeout: 30000,
    });
    const statusHeader = response.headers["x-lumigap-authorship-status"];
    const shaHeader = response.headers["x-lumigap-pdf-sha256"];
    return {
      blob: response.data,
      status: typeof statusHeader === "string" ? statusHeader : null,
      sha256: typeof shaHeader === "string" ? shaHeader : null,
    };
  },
  verifyPdfHash: async (sha256: string) => (await api.get<{ data: import("@trend/shared-types").ManuscriptPdfVerificationResult }>("/manuscripts/verify-pdf", { params: { sha256 } })).data.data,
  list: async (project: string) => (await api.get<{ data: ManuscriptSummary[] }>(root(project))).data.data,
  listDeleted: async (project: string) => (await api.get<{ data: ManuscriptSummary[] }>(`${root(project)}/trash`)).data.data,
  remove: async (project: string, id: string, expectedVersion: number, reason?: string) => (await api.delete<{ data: { id: string } }>(root(project, id), { data: reason ? { expectedVersion, reason } : { expectedVersion } })).data.data,
  archive: async (project: string, id: string, expectedVersion: number, reason?: string) => (await api.post<{ data: ManuscriptSummary }>(`${root(project, id)}/archive`, reason ? { expectedVersion, reason } : { expectedVersion })).data.data,
  unarchive: async (project: string, id: string, expectedVersion: number, reason?: string) => (await api.post<{ data: ManuscriptSummary }>(`${root(project, id)}/unarchive`, reason ? { expectedVersion, reason } : { expectedVersion })).data.data,
  restoreDeleted: async (project: string, id: string, expectedVersion: number, reason?: string) => (await api.post<{ data: ManuscriptSummary }>(`${root(project, id)}/restore-trash`, reason ? { expectedVersion, reason } : { expectedVersion })).data.data,
  purgeDeleted: async (project: string, id: string, expectedVersion: number, reason?: string) => (await api.delete<{ data: { id: string } }>(`${root(project, id)}/trash`, { data: reason ? { expectedVersion, reason } : { expectedVersion } })).data.data,
  create: async (project: string, input: CreateManuscript) => (await api.post<{ data: ManuscriptSummary }>(root(project), input)).data.data,
  detail: async (project: string, id: string) => (await api.get<{ data: ManuscriptDetail }>(root(project, id), { timeout: 20000 })).data.data,
  context: async (project: string, id: string) => (await api.get<{ data: ManuscriptContext }>(`${root(project, id)}/context`)).data.data,
  researchSources: async (project: string, id: string, params?: { q?: string; status?: "VERIFIED" | "ALL"; questionId?: string; theme?: string; page?: number; pageSize?: number }) =>
    (await api.get<{ data: import("@trend/shared-types").ManuscriptResearchSourcesResponse }>(`${root(project, id)}/research-sources`, { params })).data.data,
  adoptEvidence: async (project: string, id: string, input: { evidenceId: string; expectedVersion: number; fileId?: string; sequence?: number; citationKey?: string }) =>
    (await api.post<{ data: { recorded: boolean; evidenceId: string; version: number } }>(`${root(project, id)}/research-sources/adopt`, input)).data.data,
  insertCitation: async (
    project: string,
    id: string,
    paperId: string,
    options?: boolean | Omit<import("@trend/shared-types").InsertManuscriptCitationInput, "paperId">,
  ) => {
    const normalized: Omit<import("@trend/shared-types").InsertManuscriptCitationInput, "paperId"> =
      typeof options === "boolean" ? { requireIncluded: options } : (options ?? {});
    return (
      await api.post<{ data: { key: string } }>(`${root(project, id)}/citations`, {
        paperId,
        ...(normalized.requireIncluded ? { requireIncluded: true } : {}),
        ...(normalized.citationPurpose ? { citationPurpose: normalized.citationPurpose } : {}),
        ...(normalized.exceptionReason ? { exceptionReason: normalized.exceptionReason } : {}),
      })
    ).data.data;
  },
  snapshots: async (project: string, id: string) => (await api.get<{ data: ManuscriptSnapshot[] }>(`${root(project, id)}/snapshots`)).data.data,
  snapshot: async (project: string, id: string, input: CreateManuscriptSnapshot) => (await api.post<{ data: { id: string; sourceVersion: number } }>(`${root(project, id)}/snapshots`, input, { timeout: 30000 })).data.data,
  viewSnapshot: async (project: string, id: string, snapshotId: string, signal?: AbortSignal) => (await api.get<{ data: ManuscriptSnapshot }>(`${root(project, id)}/snapshots/${encodeURIComponent(snapshotId)}`, { signal, timeout: 20000 })).data.data,
  restore: async (project: string, id: string, snapshotId: string, title: string, clientKey: string) => (await api.post<{ data: ManuscriptSummary }>(`${root(project, id)}/snapshots/${snapshotId}/restore`, { title, clientKey })).data.data,
  attributionCheck: async (project: string, id: string, snapshotId: string, checkId?: string) => (await api.get<{ data: import("@trend/shared-types").ManuscriptAttributionCheckView }>(`${root(project, id)}/snapshots/${encodeURIComponent(snapshotId)}/attribution-check`, { params: checkId ? { checkId } : undefined })).data.data,
  linkAttributionWork: async (project: string, id: string, snapshotId: string, contributionId: string, expectedVersion: number) =>
    (await api.put<{ data: import("@trend/shared-types").ManuscriptAttributionCheckView }>(
      `${root(project, id)}/snapshots/${encodeURIComponent(snapshotId)}/attribution-work`, { contributionId, expectedVersion },
    )).data.data,
  reopenAttribution: async (project: string, id: string, checkId: string) =>
    (await api.post<{ data: { manuscriptId: string; snapshotId: string } }>(
      `${root(project, id)}/attribution-checks/${encodeURIComponent(checkId)}/reopen`,
    )).data.data,
  saveAttributionCheck: async (project: string, id: string, snapshotId: string, data: import("@trend/shared-types").SaveManuscriptAttributionInput) => (await api.post<{ data: import("@trend/shared-types").ManuscriptAttributionCheckView }>(`${root(project, id)}/snapshots/${encodeURIComponent(snapshotId)}/attribution-check`, data)).data.data,
  applyAttributionLatex: async (
    project: string,
    id: string,
    data: {
      authorNames: string[];
      acknowledgements?: Array<{ name: string; contributionSummary: string }>;
      declaration?: import("@trend/shared-types").SaveManuscriptAttributionInput;
    },
  ) => (await api.post<{ data: { snapshotId: string; sourceVersion: number; mainFilePath: string; updatedAuthors: boolean; updatedAcknowledgements: boolean; declarationSaved: boolean; compileQueued: boolean } }>(`${root(project, id)}/apply-attribution-latex`, data, { timeout: 30000 })).data.data,
  decideAttributionCheck: async (project: string, id: string, checkId: string, data: { decision: "CONFIRM" | "CLARIFY" | "DISPUTE"; note?: string; expectedVersion?: number; expectedDecisionId?: string | null; orcidSharingConsent?: boolean }) => (await api.post<{ data: import("@trend/shared-types").ManuscriptAttributionCheckView }>(`${root(project, id)}/attribution-checks/${encodeURIComponent(checkId)}/decisions`, data)).data.data,
  remindAttributionParticipant: async (project: string, id: string, checkId: string, data: { targetUserId: string; expectedVersion?: number }) => (await api.post<{ data: import("@trend/shared-types").ManuscriptAttributionCheckView }>(`${root(project, id)}/attribution-checks/${encodeURIComponent(checkId)}/remind`, data)).data.data,
  replyToAttributionClarification: async (project: string, id: string, checkId: string, data: { targetUserId: string; reply: string; expectedVersion?: number }) => (await api.post<{ data: import("@trend/shared-types").ManuscriptAttributionCheckView }>(`${root(project, id)}/attribution-checks/${encodeURIComponent(checkId)}/clarification-reply`, data)).data.data,
  resolveAttributionBlocker: async (project: string, id: string, checkId: string, data: { targetUserId: string; kind: import("@trend/shared-types").ManuscriptAttributionBlockerResolutionKind; reason: string; expectedVersion?: number }) => (await api.post<{ data: import("@trend/shared-types").ManuscriptAttributionCheckView }>(`${root(project, id)}/attribution-checks/${encodeURIComponent(checkId)}/resolve-blocker`, data)).data.data,
  creditStatement: async (project: string, id: string, snapshotId: string) => (await api.get<{ data: import("@trend/shared-types").CreditContributionStatement }>(`${root(project, id)}/snapshots/${encodeURIComponent(snapshotId)}/credit-statement`)).data.data,
  attributionDocument: async (project: string, id: string, snapshotId: string) => (await api.get<Blob>(`${root(project, id)}/snapshots/${encodeURIComponent(snapshotId)}/attribution-document`, { responseType: "blob" })).data,
  createFile: async (project: string, id: string, path: string, kind: "TEXT" | "FOLDER", clientKey: string) => (await api.post(`${root(project, id)}/files`, { path, kind, content: "", clientKey })).data.data,
  changeFile: async (project: string, id: string, fileId: string, input: { expectedVersion: number; path?: string; main?: true; delete?: true }) => (await api.patch(`${root(project, id)}/files/${fileId}`, input)).data.data,
  upload: async (project: string, id: string, file: File, path: string, replace?: { id: string; version: number }) => { const form = new FormData(); form.append("path", path); form.append("asset", file); if (replace) { form.append("replaceId", replace.id); form.append("expectedVersion", String(replace.version)); } return (await api.post(`${root(project, id)}/assets`, form)).data.data; },
  downloadAsset: async (project: string, id: string, fileId: string) => (await api.get<Blob>(`${root(project, id)}/files/${fileId}/download`, { responseType: "blob" })).data,
  export: async (project: string, id: string, snapshotId?: string) => (await api.get<Blob>(`${root(project, id)}/export`, { params: { snapshotId }, responseType: "blob" })).data,
  comments: async (project: string, id: string, snapshotId?: string) => (await api.get<{ data: ManuscriptComment[] }>(`${root(project, id)}/comments`, { params: { snapshotId } })).data.data,
  commentPage: async (project: string, id: string, snapshotId?: string, cursor?: string) => (await api.get<{ data: import("@trend/shared-types").ManuscriptCommentPage }>(`${root(project, id)}/comment-pages`, { params: { snapshotId, cursor } })).data.data,
  comment: async (project: string, id: string, input: { body: string; clientKey: string; fileId?: string; snapshotId?: string; quote?: string; start?: unknown; end?: unknown; mentorRelationshipId?: string }) => (await api.post(`${root(project, id)}/comments`, input)).data.data,
  reply: async (project: string, threadId: string, body: string, clientKey: string) => (await api.post(`/projects/${project}/discussions/${threadId}/messages`, { body, clientKey, replyToId: null, mentions: [] })).data.data,
  resolve: async (project: string, threadId: string, status: "OPEN" | "RESOLVED", expectedVersion: number, conclusion: string) => (await api.post(`/projects/${project}/discussions/${threadId}/resolve`, { status, expectedVersion, conclusion })).data.data,
  mentors: async (project: string, id: string) => (await api.get<{ data: Array<{ id: string; mentor: { id: string; name: string } }> }>(`${root(project, id)}/mentors`)).data.data,
};
export function saveDownload(blob: Blob, name: string) { const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
