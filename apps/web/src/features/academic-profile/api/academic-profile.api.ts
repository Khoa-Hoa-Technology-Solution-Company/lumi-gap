import type {
  OrcidRecoveryView, AdminOrcidRecoveryView, OrcidRecoveryReviewInput,
  AcademicProfile,
  AcademicFeaturedWork,
  AcademicFeaturedWorkKind,
  AdminAcademicVerificationItem,
  AcademicIdentityLink,
  OrcidConnectionAvailability,
  AcademicIdentityProvider,
  AcademicIdentityVisibility,
  AcademicVerificationListResponse,
  AcademicVerificationDecision,
  LecturerEvidenceType,
  LecturerEvidenceEntry,
  LecturerDirectoryResponse,
  InstitutionalEmailVerificationStatus,
  PublicAcademicProfile,
  PublicForumActivity,
  ForumActivityFilter,
  UpdateAcademicProfileDetailsRequest,
  LecturerVerificationSubmitInput,
  LecturerVerificationSubmission,
  AcademicVerificationStatusResponse,
  OrcidConnectionStatus,
  OrcidConnectStartResponse,
  OrcidConnectCompleteResponse,
  OrcidImportPreviewResponse,
  OrcidImportRequest,
  OrcidImportResult,
  OrcidImportedRecordView,
  OrcidRefreshResult,
  OrcidSyncStatusView,
} from "@trend/shared-types";
import { API_ROUTES } from "@/constants";
import { api } from "@/services/api-client";

export const academicProfileApi = {
  async orcidRecoveryRequests(): Promise<OrcidRecoveryView[]> { return (await api.get(`${API_ROUTES.academicProfiles.orcid}/recovery`)).data.data; },
  async orcidRecoveryRequest(id: string): Promise<OrcidRecoveryView> { return (await api.get(`${API_ROUTES.academicProfiles.orcid}/recovery/${encodeURIComponent(id)}`)).data.data; },
  async createOrcidRecovery(input: { proofToken: string; ownershipEvidence: string; clientKey: string }): Promise<OrcidRecoveryView> { return (await api.post(`${API_ROUTES.academicProfiles.orcid}/recovery`, input)).data.data; },
  async respondOrcidRecovery(id: string, input: { action: "CANCEL" | "CONSENT" | "DISPUTE"; expectedVersion: number; confirmed: true }): Promise<OrcidRecoveryView> { return (await api.post(`${API_ROUTES.academicProfiles.orcid}/recovery/${encodeURIComponent(id)}/respond`, input)).data.data; },
  async completeOrcidRecovery(id: string, input: { proofToken: string; expectedVersion: number; confirmed: true }): Promise<OrcidRecoveryView> { return (await api.post(`${API_ROUTES.academicProfiles.orcid}/recovery/${encodeURIComponent(id)}/complete`, input)).data.data; },
  async adminOrcidRecovery(page: number): Promise<{ items: AdminOrcidRecoveryView[]; total: number }> { return (await api.get("/admin/orcid-recovery", { params: { page } })).data.data; },
  async reviewOrcidRecovery(id: string, input: OrcidRecoveryReviewInput): Promise<AdminOrcidRecoveryView> { return (await api.post(`/admin/orcid-recovery/${encodeURIComponent(id)}/review`, input)).data.data; },
  async stageLecturerEvidence(file: File, institutionId: string, onUploadProgress?: (percent: number) => void, expectedUserId?: string): Promise<{ uploadId: string; status: "UPLOADED"; expiresAt: string }> {
    const form = new FormData(); form.append("institutionId", institutionId); form.append("evidence", file);
    const response = await api.post(`${API_ROUTES.academicProfiles.me}/verification-evidence`, form, { expectedUserId, timeout: 90000, onUploadProgress: event => { if (event.total) onUploadProgress?.(Math.round(event.loaded / event.total * 100)); } });
    return response.data.data;
  },
  async verificationStatus(submissionKey?: string, expectedUserId?: string): Promise<AcademicVerificationStatusResponse> {
    const response = await api.get(`${API_ROUTES.academicProfiles.me}/verification-status`, { expectedUserId, params: { submissionKey }, timeout: 15000 });
    return response.data.data;
  },
  async lecturerTracking(requestId?: string, page = 1): Promise<AcademicVerificationStatusResponse> {
    const response = await api.get(`${API_ROUTES.academicProfiles.me}/verification-status`, { params: { requestId, page }, timeout: 15000 });
    return response.data.data;
  },
  async ownVerificationEvidenceFile(requestId: string, sourceId?: string): Promise<Blob> {
    const response = await api.get(`${API_ROUTES.academicProfiles.me}/verification-requests/${encodeURIComponent(requestId)}/evidence`, { params: { sourceId }, responseType: "blob" });
    return response.data;
  },
  async submitLecturerVerification(input: LecturerVerificationSubmitInput, expectedUserId?: string): Promise<LecturerVerificationSubmission> {
    try {
      const response = await api.post(API_ROUTES.academicProfiles.verificationRequest, input, { expectedUserId, timeout: 20000 });
      return response.data.data;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      if (!status || status >= 500 || status === 429) {
        try {
          const current = await academicProfileApi.verificationStatus(input.submissionKey, expectedUserId);
          if (current.submission?.accepted && current.submission.submissionKey === input.submissionKey) return current.submission;
        } catch { /* Unknown outcome: keep draft and the same idempotency key for retry. */ }
      }
      throw error;
    }
  },
  async featuredWorkOptions(kind: AcademicFeaturedWorkKind, q: string, signal?: AbortSignal): Promise<AcademicFeaturedWork[]> {
    const response = await api.get(`${API_ROUTES.academicProfiles.me}/featured-work-options`, { params: { kind, q }, signal });
    return response.data.data;
  },
  async forumActivity(userId: string, filter: ForumActivityFilter, page: number, signal?: AbortSignal): Promise<PublicForumActivity> {
    const response = await api.get(API_ROUTES.academicProfiles.forumActivity(userId), { params: { filter, page }, signal });
    return response.data.data;
  },
  async mine(): Promise<AcademicProfile> {
    const response = await api.get(API_ROUTES.academicProfiles.me);
    return response.data.data;
  },
  async update(input: UpdateAcademicProfileDetailsRequest): Promise<AcademicProfile> {
    const response = await api.patch(API_ROUTES.academicProfiles.me, input);
    return response.data.data;
  },
  async orcidAvailability(): Promise<OrcidConnectionAvailability> {
    const value = (await api.get(API_ROUTES.academicProfiles.orcid)).data.data;
    return { configured: value.configured, environment: value.environment === "production" || value.environment === "PRODUCTION" ? "PRODUCTION" : "SANDBOX" };
  },
  async startOrcid(): Promise<{ authorizationUrl: string; state: string }> {
    return (await api.post(`${API_ROUTES.academicProfiles.orcid}/start`, {})).data.data;
  },
  async completeOrcid(input: { state: string; code?: string; error?: string }): Promise<{ cancelled: boolean; identity?: AcademicIdentityLink }> {
    return (await api.post(`${API_ROUTES.academicProfiles.orcid}/callback`, input)).data.data;
  },
  async listAcademicIdentities(): Promise<AcademicIdentityLink[]> {
    const response = await api.get(API_ROUTES.academicProfiles.academicIdentities);
    return response.data.data;
  },
  async createAcademicIdentity(input: {
    provider: AcademicIdentityProvider;
    label?: string;
    identifier?: string;
    profileUrl?: string;
    visibility: AcademicIdentityVisibility;
  }): Promise<AcademicIdentityLink> {
    const response = await api.post(API_ROUTES.academicProfiles.academicIdentities, input);
    return response.data.data;
  },
  async updateAcademicIdentity(identityId: string, input: Partial<{
    provider: AcademicIdentityProvider;
    label: string;
    identifier: string | null;
    profileUrl: string | null;
    visibility: AcademicIdentityVisibility;
  }>): Promise<AcademicIdentityLink> {
    const response = await api.patch(API_ROUTES.academicProfiles.academicIdentity(identityId), input);
    return response.data.data;
  },
  async deleteAcademicIdentity(identityId: string): Promise<void> {
    await api.delete(API_ROUTES.academicProfiles.academicIdentity(identityId));
  },
  async orcidStatus(signal?: AbortSignal): Promise<OrcidConnectionStatus> {
    const response = await api.get(API_ROUTES.academicProfiles.orcid, { signal });
    return response.data.data;
  },
  async startOrcidConnection(returnTo = "/profile"): Promise<OrcidConnectStartResponse> {
    const response = await api.post(API_ROUTES.academicProfiles.orcidConnect, {
      returnTo,
      returnOrigin: typeof window !== "undefined" ? window.location.origin : undefined,
    });
    return response.data.data;
  },
  async completeOrcidConnection(input: {
    code?: string;
    state?: string;
    error?: string;
    error_description?: string;
  }): Promise<OrcidConnectCompleteResponse> {
    const response = await api.post(API_ROUTES.academicProfiles.orcidCallback, input);
    return response.data.data;
  },
  async disconnectOrcid(options?: { removeImportedRecords?: boolean }): Promise<{ disconnected: true }> {
    const response = await api.delete(API_ROUTES.academicProfiles.orcid, {
      data: options ?? {},
    });
    return response.data.data;
  },
  async orcidSyncStatus(signal?: AbortSignal): Promise<OrcidSyncStatusView> {
    const response = await api.get(`${API_ROUTES.academicProfiles.orcid}/sync-status`, { signal });
    return response.data.data;
  },
  async orcidImportPreview(signal?: AbortSignal): Promise<OrcidImportPreviewResponse> {
    const response = await api.get(`${API_ROUTES.academicProfiles.orcid}/import-preview`, {
      signal,
      timeout: 30000,
    });
    return response.data.data;
  },
  async orcidConfirmImport(input: OrcidImportRequest): Promise<OrcidImportResult> {
    const response = await api.post(`${API_ROUTES.academicProfiles.orcid}/import`, input, {
      timeout: 30000,
    });
    return response.data.data;
  },
  async orcidRefresh(): Promise<OrcidRefreshResult> {
    const response = await api.post(`${API_ROUTES.academicProfiles.orcid}/refresh`, {}, {
      timeout: 30000,
    });
    return response.data.data;
  },
  async updateOrcidRecordVisibility(
    recordId: string,
    visibility: AcademicIdentityVisibility,
  ): Promise<OrcidImportedRecordView> {
    const response = await api.patch(
      `${API_ROUTES.academicProfiles.orcid}/records/${encodeURIComponent(recordId)}`,
      { visibility },
    );
    return response.data.data;
  },
  async removeOrcidRecord(recordId: string): Promise<{ removed: true }> {
    const response = await api.delete(
      `${API_ROUTES.academicProfiles.orcid}/records/${encodeURIComponent(recordId)}`,
    );
    return response.data.data;
  },
  async requestVerification(input: { type?: "POSITION" | "AFFILIATION"; evidenceType?: "INSTITUTIONAL_EMAIL" | "INSTITUTIONAL_PROFILE" | "ORCID" | "EXTERNAL_ACADEMIC_PROFILE" | "DOCUMENT" | "OTHER"; reference?: string; file?: File; additionalFile?: File; sources?: LecturerEvidenceEntry[]; evidenceFiles?: File[]; onUploadProgress?: (percent: number) => void; path?: "STANDARD" | "MANUAL"; primarySourceType?: LecturerEvidenceType; additionalSourceType?: LecturerEvidenceType; additionalReference?: string; institutionId?: string; studentId?: string; staffId?: string; additionalNote?: string; proofType?: "STUDENT_CARD" | "ENROLLMENT" | "STAFF" | "APPOINTMENT" } = {}): Promise<AcademicProfile> {
    const { file, additionalFile, sources, evidenceFiles, onUploadProgress, ...request } = input;
    const form = new FormData();
    form.append("type", request.type || "POSITION");
    form.append("evidenceType", request.evidenceType || "INSTITUTIONAL_EMAIL");
    if (request.reference) form.append("reference", request.reference);
    for (const field of ["institutionId", "studentId", "staffId", "additionalNote", "proofType", "path", "primarySourceType", "additionalSourceType", "additionalReference"] as const) if (request[field]) form.append(field, request[field]);
    if (file) form.append("evidence", file);
    if (additionalFile) form.append("additionalEvidence", additionalFile);
    if (sources) form.append("sources", JSON.stringify(sources));
    for (const evidenceFile of evidenceFiles ?? []) form.append("evidenceFiles", evidenceFile);
    const response = await api.post(API_ROUTES.academicProfiles.verificationRequest, form, { onUploadProgress: event => { if (event.total) onUploadProgress?.(Math.round(event.loaded / event.total * 100)); } });
    return response.data.data;
  },
  async institutionalEmailStatus(): Promise<InstitutionalEmailVerificationStatus> {
    const response = await api.get(API_ROUTES.academicProfiles.institutionalEmailStatus);
    return response.data.data;
  },
  async requestInstitutionalEmailChallenge(email?: string): Promise<{ email: string; expiresAt?: string; resendAt?: string; alreadyVerified?: boolean }> {
    const response = await api.post(API_ROUTES.academicProfiles.institutionalEmailChallenge, email ? { email } : {});
    return response.data.data;
  },
  async verifyInstitutionalEmail(code: string, email?: string): Promise<InstitutionalEmailVerificationStatus> {
    const response = await api.post(API_ROUTES.academicProfiles.institutionalEmailVerify, { code, email });
    return response.data.data;
  },
  async publicProfile(userId: string, options?: { preview?: "public" }): Promise<PublicAcademicProfile> {
    const response = await api.get(API_ROUTES.academicProfiles.public(userId), {
      params: options?.preview ? { preview: options.preview } : undefined,
    });
    return response.data.data;
  },
  async publicProfileByHandle(handle: string, options?: { preview?: "public" }): Promise<PublicAcademicProfile> {
    const response = await api.get(API_ROUTES.academicProfiles.byHandle(handle), {
      params: options?.preview ? { preview: options.preview } : undefined,
    });
    return response.data.data;
  },
  async setPublicHandle(handle: string): Promise<AcademicProfile> {
    const response = await api.patch(API_ROUTES.academicProfiles.publicHandle, { handle });
    return response.data.data;
  },
  async uploadCover(file: File): Promise<AcademicProfile> {
    const form = new FormData();
    form.append("cover", file);
    const response = await api.post(API_ROUTES.academicProfiles.cover, form);
    return response.data.data;
  },
  async uploadAvatar(file: File): Promise<AcademicProfile> {
    const form = new FormData();
    form.append("avatar", file);
    const response = await api.post(API_ROUTES.academicProfiles.avatar, form);
    return response.data.data;
  },
  async removeAvatar(): Promise<AcademicProfile> {
    const response = await api.delete(API_ROUTES.academicProfiles.avatar);
    return response.data.data;
  },
  async removeCover(): Promise<AcademicProfile> {
    const response = await api.delete(API_ROUTES.academicProfiles.cover);
    return response.data.data;
  },
  async media(url: string): Promise<Blob> {
    const response = await api.get(url, { responseType: "blob" });
    return response.data;
  },
  async lecturers(params: {
    page?: number;
    pageSize?: number;
    expertise?: string;
    institution?: string;
    supportAvailable?: boolean;
    reviewAvailable?: boolean;
    verifiedOnly?: boolean;
  } = {}): Promise<LecturerDirectoryResponse> {
    const response = await api.get(API_ROUTES.academicProfiles.lecturers, { params });
    return { data: response.data.data, meta: response.data.meta };
  },
  async listVerifications(
    status = "ALL",
    page = 1,
    pageSize = 10,
    options?: { search?: string; verificationType?: "ALL" | "POSITION" | "AFFILIATION"; sortOrder?: "asc" | "desc" },
  ): Promise<AcademicVerificationListResponse> {
    const response = await api.get(API_ROUTES.admin.academicVerifications, {
      params: {
        status,
        page,
        pageSize,
        ...(options?.search?.trim() ? { search: options.search.trim() } : {}),
        ...(options?.verificationType && options.verificationType !== "ALL" ? { verificationType: options.verificationType } : {}),
        ...(options?.sortOrder ? { sortOrder: options.sortOrder } : {}),
      },
    });
    return { data: response.data.data, meta: response.data.meta };
  },
  async decide(requestId: string, input: AcademicVerificationDecision): Promise<AcademicProfile> {
    const response = await api.patch(`${API_ROUTES.admin.academicVerifications}/${requestId}`, input);
    return response.data.data;
  },
  async revoke(requestId: string, input: { reason: string; note?: string }): Promise<AcademicProfile> {
    const response = await api.post(`${API_ROUTES.admin.academicVerifications}/${requestId}/revoke`, input);
    return response.data.data;
  },
  async verificationDetails(requestId: string): Promise<AdminAcademicVerificationItem> {
    const response = await api.get(API_ROUTES.admin.academicVerification(requestId));
    return response.data.data;
  },
  async verificationEvidenceFile(input: string | { requestId: string; sourceId: string }): Promise<Blob> {
    const requestId = typeof input === "string" ? input : input.requestId;
    const response = await api.get(API_ROUTES.academicProfiles.verificationEvidence(requestId), { responseType: "blob", params: typeof input === "string" ? undefined : { sourceId: input.sourceId } });
    return response.data;
  },
};
