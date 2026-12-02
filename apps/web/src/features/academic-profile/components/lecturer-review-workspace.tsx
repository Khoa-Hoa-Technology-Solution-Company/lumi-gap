import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileImage,
  FileText,
  Globe,
  HelpCircle,
  History,
  Link2,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  User,
  XCircle,
} from "lucide-react";
import type {
  AcademicVerificationDecision,
  AcademicVerificationSource,
  AdminAcademicVerificationItem,
  AdminVerificationReviewClaim,
  LecturerApprovalAssessment,
  LecturerReviewChecklist,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { academicProfileApi } from "../api/academic-profile.api";
import {
  useAcademicVerificationEvidenceFile,
  useDecideAcademicVerification,
  useRevokeAcademicVerification,
} from "../hooks/use-academic-profile";
import { LecturerApproveDialog, LecturerFeedbackDialog } from "./lecturer-review-dialogs";

const PdfPreview = lazy(() => import("./private-evidence-pdf-preview"));

type TriState = "unchecked" | "pass" | "fail";
type SourceJudgment = "unchecked" | "official" | "inconclusive" | "invalid";

interface PreviewEntry {
  blob: Blob;
  url: string;
  mime: string;
}

const inputBase =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

/** Blockers that are ONLY resolved inside the Gate 2 Approve dialog. */
const GATE_2_BLOCKER_CODES = new Set([
  "RATIONALE_REQUIRED",
  "INDEPENDENT_LINKAGE_REFERENCE_REQUIRED",
  "EXISTING_LINKAGE_EVIDENCE_REQUIRED",
]);

const POLICY_LABELS: Record<string, [string, string]> = {
  PENDING_CURRENT_REVISION: ["Hồ sơ không còn ở phiên bản chờ duyệt hiện tại", "Request is no longer on the pending revision"],
  DIFFERENT_REVIEWER: ["Người xét duyệt không thể tự duyệt hồ sơ của mình", "Reviewer cannot approve their own request"],
  ACTIVE_VERIFIED_ACCOUNT: ["Tài khoản chưa hoạt động hoặc chưa xác minh email", "Account must be active with a verified email"],
  ACTIVE_INSTITUTION: ["Đơn vị công tác hiện không hoạt động", "Selected institution is inactive"],
  INSTITUTION_MAILBOX_VERIFIED: ["Email tổ chức không còn hợp lệ với đơn vị khai báo", "Institutional email is no longer valid"],
  INSTITUTION_MAILBOX_REQUIRED: ["Email tổ chức trong yêu cầu phải còn hiệu lực", "Institutional email must remain verified"],
  CLAIM_UNCHANGED: ["Thông tin khai báo trên hồ sơ đã thay đổi, cần tải lại", "Applicant claim changed; refresh before deciding"],
  SUPPORTED_REQUEST: ["Hồ sơ theo định dạng cũ, cần yêu cầu bổ sung minh chứng mới", "Legacy request format requires updated evidence"],
  EVIDENCE_AVAILABLE: ["Minh chứng đính kèm không còn khả dụng", "Submitted evidence is no longer available"],
  SOURCE_UNAVAILABLE: ["Minh chứng đã chọn không còn khả dụng", "Selected evidence is unavailable"],
  EVIDENCE_SCOPE_MISMATCH: ["Danh sách minh chứng không khớp phiên bản hiện tại", "Evidence scope mismatch"],
  INSTITUTION_SOURCE_INVALID: ["Liên kết nguồn không thuộc tên miền đơn vị hợp lệ", "Source URL is not a valid institutional link"],
  INSTITUTION_DOMAIN_UNCONFIRMED: ["Cần đối chiếu và đánh giá lại nguồn chính thức đã chọn", "Recheck and assess the selected official source"],
  SOURCE_REVIEW_REQUIRED: ["Chưa đánh giá hết tất cả minh chứng đã nộp", "Assess every submitted evidence source"],
  INVALID_EVIDENCE_PRESENT: ["Có minh chứng không hợp lệ — không thể phê duyệt", "An evidence source is marked invalid — cannot approve"],
  INCONCLUSIVE_EVIDENCE_PRESENT: ["Có minh chứng không đủ căn cứ — không thể phê duyệt", "An evidence source is marked insufficient — cannot approve"],
  INSTITUTION_EVIDENCE_REQUIRED: ["Chưa có minh chứng đủ căn cứ", "No sufficient official evidence source"],
  RELIABLE_INSTITUTION_SOURCE_REQUIRED: ["Chưa có minh chứng đủ căn cứ", "Selected source is not marked sufficient"],
  INSTITUTION_SOURCE_UNCONFIRMED: ["Chưa có minh chứng đủ căn cứ", "Official evidence source not confirmed"],
  APPLICANT_LINK_NOT_ESTABLISHED: ["Chưa xác nhận danh tính", "Applicant identity not confirmed"],
  CURRENT_LECTURER_CLAIM_UNSUPPORTED: ["Chưa xác nhận vị trí giảng viên", "Lecturer position not confirmed"],
  MATERIAL_CONTRADICTION_UNRESOLVED: ["Chưa hoàn tất đối chiếu mâu thuẫn", "Contradiction check not completed"],
  RATIONALE_REQUIRED: ["Nhập giải thích ngắn dựa trên minh chứng", "Provide a short evidence-based rationale"],
  INDEPENDENT_LINKAGE_REFERENCE_REQUIRED: ["Nhập URL hồ sơ chính thức hoặc email đơn vị đã đối chiếu", "Provide a valid official URL or institution contact email"],
  EXISTING_LINKAGE_EVIDENCE_REQUIRED: ["Chọn minh chứng đáng tin cậy đã lưu của tài khoản", "Select an existing trusted linkage record"],
  ASSESSMENT_REQUIRED: ["Hoàn thành xác minh hồ sơ", "Complete verification assessment"],
};

function safeHostname(reference?: string): string | null {
  if (!reference) return null;
  try {
    return new URL(reference).hostname;
  } catch {
    return null;
  }
}

type InvalidReasonPreset =
  | ""
  | "NOT_OFFICIAL_DOCUMENT"
  | "INFO_MISMATCH"
  | "UNREADABLE_OR_CROPPED"
  | "EXPIRED_OR_TAMPERED"
  | "INVALID_OR_UNREACHABLE_LINK"
  | "OTHER";

const INVALID_REASON_PRESETS: Array<{ value: Exclude<InvalidReasonPreset, "">; vi: string; en: string }> = [
  {
    value: "NOT_OFFICIAL_DOCUMENT",
    vi: "Tài liệu không phải minh chứng chính thức (VD: CV cá nhân)",
    en: "Not an official institutional document (e.g. personal CV)",
  },
  {
    value: "INFO_MISMATCH",
    vi: "Thông tin trên minh chứng không khớp người nộp / đơn vị",
    en: "Details do not match the applicant or declared institution",
  },
  {
    value: "UNREADABLE_OR_CROPPED",
    vi: "Tài liệu mờ, bị cắt xén hoặc không đọc được",
    en: "Document is blurry, cropped, or unreadable",
  },
  {
    value: "EXPIRED_OR_TAMPERED",
    vi: "Tài liệu hết hạn hoặc có dấu hiệu chỉnh sửa",
    en: "Document is expired or shows signs of alteration",
  },
  {
    value: "INVALID_OR_UNREACHABLE_LINK",
    vi: "Liên kết không thuộc trang chính thức của đơn vị hoặc không truy cập được",
    en: "Link is not an official institutional page or is unreachable",
  },
  {
    value: "OTHER",
    vi: "Lý do khác…",
    en: "Other reason…",
  },
];

function judgmentToStatus(judgment: SourceJudgment): AcademicVerificationSource["status"] {
  switch (judgment) {
    case "official":
      return "VALID";
    case "inconclusive":
      return "INCONCLUSIVE";
    case "invalid":
      return "INVALID";
    default:
      return "UNCHECKED";
  }
}

function initialJudgment(source: AcademicVerificationSource, _reliedIds: string[]): SourceJudgment {
  if (source.status === "VALID") return "official";
  if (source.status === "INCONCLUSIVE") return "inconclusive";
  if (source.status === "INVALID") return "invalid";
  return "unchecked";
}

export function LecturerReviewWorkspace({
  item,
  onDone,
  onInspectRequest,
}: {
  item: AdminAcademicVerificationItem;
  onDone: () => void;
  onInspectRequest?: (id: string) => void;
}) {
  const { language, t } = useI18n();
  const isVi = language === "vi";
  const L = useCallback((vi: string, en: string) => (isVi ? vi : en), [isVi]);
  const policyText = useCallback(
    (code: string) => POLICY_LABELS[code]?.[isVi ? 0 : 1] ?? L("Cần kiểm tra lại điều kiện phê duyệt", "Verify approval condition"),
    [isVi, L],
  );

  const { request, profile } = item;
  const tabsId = useId();
  const isInstitutionalEmailMethod = request.verificationMethod === "INSTITUTIONAL_EMAIL_AND_PROFILE";

  const statusMeta = useCallback(
    (status: string) => {
      switch (status) {
        case "VERIFIED":
          return {
            label: L("Đã xác minh", "Verified"),
            tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
          };
        case "PENDING":
          return {
            label: L("Chờ xét duyệt", "Pending review"),
            tone: "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
          };
        case "NEEDS_MORE_INFORMATION":
          return {
            label: L("Cần bổ sung", "Needs info"),
            tone: "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
          };
        case "REJECTED":
          return {
            label: L("Đã từ chối", "Rejected"),
            tone: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
          };
        case "INVALIDATED":
          return {
            label: L("Đã thu hồi", "Revoked"),
            tone: "border-border bg-muted text-muted-foreground",
          };
        case "EXPIRED":
          return {
            label: L("Hết hạn", "Expired"),
            tone: "border-border bg-muted text-muted-foreground",
          };
        default:
          return {
            label: L("Hồ sơ lịch sử", "Historical"),
            tone: "border-border bg-muted text-muted-foreground",
          };
      }
    },
    [L],
  );

  const evidenceTypeLabel = useCallback(
    (type: string) =>
      ({
        INSTITUTIONAL_EMAIL: L("Email tổ chức", "Institutional email"),
        OFFICIAL_FACULTY_PROFILE: L("Hồ sơ giảng viên chính thức", "Official faculty profile"),
        OFFICIAL_STAFF_DIRECTORY: L("Danh bạ nhân sự chính thức", "Official staff directory"),
        DEPARTMENT_DIRECTORY: L("Danh bạ khoa / bộ môn", "Department directory"),
        INSTITUTION_ISSUED_PROFILE: L("Hồ sơ do đơn vị cấp", "Institution-issued profile"),
        EMPLOYMENT_DOCUMENT: L("Xác nhận công tác", "Employment confirmation"),
        APPOINTMENT_DOCUMENT: L("Quyết định bổ nhiệm", "Appointment document"),
        STAFF_ID: L("Thẻ giảng viên / nhân viên", "Staff ID card"),
        OTHER_INSTITUTION_SOURCE: L("Nguồn tổ chức khác", "Other institutional source"),
      }[type] ?? L("Minh chứng tổ chức", "Institutional evidence")),
    [L],
  );

  const lecturer =
    request.type === "POSITION" &&
    (request.metadata?.academicRole === "LECTURER" ||
      request.metadata?.primaryPosition === "LECTURER" ||
      request.metadata?.positionCategory === "LECTURER" ||
      profile.academicRole === "LECTURER");
  const pending = request.status === "PENDING" && lecturer && item.accountActive !== false;
  const canRevoke = !pending && lecturer && item.accountActive !== false && request.status === "VERIFIED";

  const claimedName = String(request.metadata?.claimedName ?? profile.displayName ?? "");
  const institutionName = String(request.metadata?.institutionName ?? profile.affiliation?.institutionName ?? "");
  const department = profile.affiliation?.department ?? "";
  const positionTitle = String(request.metadata?.positionTitle ?? request.targetValue ?? profile.positionTitle ?? "");
  const mailboxSource = useMemo(() => (request.sources ?? []).find(s => s.slot === 0), [request.sources]);
  const institutionalEmail = String(
    mailboxSource?.reference ?? (isInstitutionalEmailMethod ? request.metadata?.institutionalEmail ?? "" : ""),
  );
  const additionalNote = typeof request.metadata?.additionalNote === "string" ? request.metadata.additionalNote.trim() : "";

  const reviewableSources = useMemo(
    () => (request.sources ?? []).filter(s => s.slot !== 0),
    [request.sources],
  );

  const [tab, setTab] = useState<"review" | "profile" | "history">("review");
  const publicProfilePath = profile.publicHandle
    ? `/u/${encodeURIComponent(profile.publicHandle)}`
    : profile.userId
      ? `/academics/${encodeURIComponent(profile.userId)}`
      : null;
  const [activeSourceIdx, setActiveSourceIdx] = useState(0);
  const activeSource = reviewableSources[activeSourceIdx] ?? reviewableSources[0] ?? null;

  // Source-level 5-state evaluation (separates validity from institutional reliance)
  const storedReliedIds = useMemo(() => {
    const saved = (request.metadata?.approvalAssessment as { institutionSourceIds?: string[] } | undefined)?.institutionSourceIds;
    return Array.isArray(saved) ? saved : [];
  }, [request.metadata?.approvalAssessment]);

  const [sourceJudgments, setSourceJudgments] = useState<Record<string, SourceJudgment>>(() =>
    Object.fromEntries(reviewableSources.map(s => [s.id, initialJudgment(s, storedReliedIds)])),
  );
  const [sourceNotes, setSourceNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(reviewableSources.map(s => [s.id, s.reviewerNote ?? ""])),
  );
  const [invalidReasonPresets, setInvalidReasonPresets] = useState<Record<string, InvalidReasonPreset>>(() =>
    Object.fromEntries(
      reviewableSources.map(s => [s.id, s.status === "INVALID" && s.reviewerNote ? ("OTHER" as const) : ("" as const)]),
    ),
  );
  const [savedSourceNotes, setSavedSourceNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(reviewableSources.filter(s => Boolean(s.reviewerNote?.trim())).map(s => [s.id, s.reviewerNote!.trim()])),
  );

  // Right column — Simple human verification judgments (NEVER defaults to pass!)
  const [identityState, setIdentityState] = useState<TriState>("unchecked");
  const [positionState, setPositionState] = useState<TriState>("unchecked");
  const [applicantMessage, setApplicantMessage] = useState("");

  // Gate 2 Approval dialog state (draft preserved if Gate 1 changes)
  const [applicantLink, setApplicantLink] = useState<LecturerApprovalAssessment["applicantLink"]>(
    isInstitutionalEmailMethod ? "VERIFIED_INSTITUTIONAL_MAILBOX" : "TRUSTED_INSTITUTION_RECORD",
  );
  const [applicantLinkTouched, setApplicantLinkTouched] = useState(false);
  const [linkageReference, setLinkageReference] = useState("");
  const [linkageReferenceTouched, setLinkageReferenceTouched] = useState(false);
  const [linkageSourceId, setLinkageSourceId] = useState<string | undefined>(undefined);

  // Active dialog: null | "approve" | "more_info" | "reject"
  const [activeDialog, setActiveDialog] = useState<"approve" | "more_info" | "reject" | null>(null);
  const [moreInfoReason, setMoreInfoReason] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeNote, setRevokeNote] = useState("");
  const [submitError, setSubmitError] = useState("");

  // Concurrent Admin review soft-lock (prevents duplicate review / conflicting decisions)
  const [activeClaim, setActiveClaim] = useState<AdminVerificationReviewClaim | null>(item.activeReview ?? null);
  const [externallyDecided, setExternallyDecided] = useState(false);
  const [takingOver, setTakingOver] = useState(false);
  const heldSelfClaimRef = useRef(Boolean(item.activeReview?.isSelf));
  const decidedBySelfRef = useRef(false);

  const syncReviewClaim = useCallback(
    async (force = false) => {
      if (!pending || typeof academicProfileApi.claimReview !== "function") return;
      if (force) setTakingOver(true);
      try {
        const res = await academicProfileApi.claimReview(request.id, force);
        if (res.requestStatus !== "PENDING") {
          setExternallyDecided(true);
          setActiveClaim(null);
          heldSelfClaimRef.current = false;
          setActiveDialog(null);
          return;
        }
        setActiveClaim(res.claim);
        heldSelfClaimRef.current = Boolean(res.acquired && res.claim?.isSelf);
      } catch {
        // Backend commit lock remains authoritative if heartbeat fails transiently.
      } finally {
        if (force) setTakingOver(false);
      }
    },
    [pending, request.id],
  );

  useEffect(() => {
    if (!pending || typeof academicProfileApi.claimReview !== "function") return;
    void syncReviewClaim(false);
    const heartbeat = window.setInterval(() => {
      void syncReviewClaim(false);
    }, 30_000);
    return () => {
      window.clearInterval(heartbeat);
      if (heldSelfClaimRef.current && !decidedBySelfRef.current && typeof academicProfileApi.releaseReview === "function") {
        void academicProfileApi.releaseReview(request.id).catch(() => undefined);
      }
    };
  }, [pending, request.id, syncReviewClaim]);

  const lockedByOther = Boolean(pending && activeClaim && !activeClaim.isSelf);
  const canEditReview = pending && !lockedByOther && !externallyDecided;

  // Private evidence preview cache (direct inline preview without forced download)
  const evidenceMutation = useAcademicVerificationEvidenceFile();
  const evidenceMutateRef = useRef(evidenceMutation.mutateAsync);
  evidenceMutateRef.current = evidenceMutation.mutateAsync;
  const [previews, setPreviews] = useState<Record<string, PreviewEntry>>({});
  const [loadingPreviews, setLoadingPreviews] = useState<Record<string, boolean>>({});
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({});
  const fetchedKeysRef = useRef<Set<string>>(new Set());
  const previewUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) URL.revokeObjectURL(url);
      previewUrlsRef.current = [];
    };
  }, []);

  const loadEvidencePreview = useCallback(
    async (cacheKey: string, source?: AcademicVerificationSource, force = false) => {
      if (!force && fetchedKeysRef.current.has(cacheKey)) return;
      fetchedKeysRef.current.add(cacheKey);
      setLoadingPreviews(prev => ({ ...prev, [cacheKey]: true }));
      setPreviewErrors(prev => {
        const next = { ...prev };
        delete next[cacheKey];
        return next;
      });
      try {
        const blob = await evidenceMutateRef.current(
          source ? { requestId: request.id, sourceId: source.id } : request.id,
        );
        const url = URL.createObjectURL(blob);
        previewUrlsRef.current.push(url);
        const mime = source?.mimeType || blob.type || request.evidenceMimeType || "application/pdf";
        setPreviews(prev => ({ ...prev, [cacheKey]: { blob, url, mime } }));
      } catch {
        setPreviewErrors(prev => ({
          ...prev,
          [cacheKey]: L("Không thể tải bản xem trước tài liệu. Thử tải lại.", "Could not load private evidence preview. Retry."),
        }));
      } finally {
        setLoadingPreviews(prev => ({ ...prev, [cacheKey]: false }));
      }
    },
    [request.id, request.evidenceMimeType, L],
  );

  useEffect(() => {
    if (tab !== "review") return;
    if (activeSource?.documentAvailable) {
      void loadEvidencePreview(activeSource.id, activeSource);
    } else if (!request.sources?.length && request.evidenceFileName) {
      void loadEvidencePreview("legacy", undefined);
    }
  }, [tab, activeSource, request.sources?.length, request.evidenceFileName, loadEvidencePreview]);

  const invalidPresetLabel = useCallback(
    (preset: InvalidReasonPreset) => {
      if (!preset || preset === "OTHER") return "";
      const found = INVALID_REASON_PRESETS.find(item => item.value === preset);
      return found ? (isVi ? found.vi : found.en) : "";
    },
    [isVi],
  );

  const effectiveSourceNote = useCallback(
    (sourceId: string): string => {
      const judgment = sourceJudgments[sourceId] ?? "unchecked";
      const customNote = (sourceNotes[sourceId] ?? "").trim();
      if (judgment === "invalid") {
        const preset = invalidReasonPresets[sourceId] ?? "";
        const presetText = invalidPresetLabel(preset);
        if (presetText) {
          return customNote ? `${presetText} — ${customNote}`.slice(0, 500) : presetText;
        }
        return customNote;
      }
      return customNote;
    },
    [sourceJudgments, sourceNotes, invalidReasonPresets, invalidPresetLabel],
  );

  const saveSourceNote = useCallback(
    (sourceId: string, overrideText?: string) => {
      const text = (overrideText ?? effectiveSourceNote(sourceId)).trim();
      setSubmitError("");
      setSavedSourceNotes(prev => {
        if (!text) {
          const next = { ...prev };
          delete next[sourceId];
          return next;
        }
        return { ...prev, [sourceId]: text };
      });
    },
    [effectiveSourceNote],
  );

  const sourceDisplayName = useCallback(
    (src: AcademicVerificationSource) => src.customEvidenceName ?? src.fileName ?? evidenceTypeLabel(src.type),
    [evidenceTypeLabel],
  );

  // Derived official sources & checks from 3-state per-source judgment
  const officialSourceIds = useMemo(
    () => reviewableSources.filter(s => sourceJudgments[s.id] === "official").map(s => s.id),
    [reviewableSources, sourceJudgments],
  );

  // Auto-reuse a verified official URL source as identity linkage when untouched so confirmation needs no redundant typing
  useEffect(() => {
    if (isInstitutionalEmailMethod || applicantLink !== "TRUSTED_INSTITUTION_RECORD" || linkageReferenceTouched) return;
    const reliedUrl = reviewableSources.find(s => officialSourceIds.includes(s.id) && s.reference)?.reference ?? "";
    if (reliedUrl !== linkageReference) {
      setLinkageReference(reliedUrl);
    }
  }, [isInstitutionalEmailMethod, applicantLink, linkageReferenceTouched, reviewableSources, officialSourceIds, linkageReference]);

  // Auto-compose factual evidence-grounded audit rationale from the admin's completed review checks
  const autoApprovalRationale = useMemo(() => {
    const verifiedSources = reviewableSources.filter(s => officialSourceIds.includes(s.id));
    if (verifiedSources.length === 0) return "";
    const summary = verifiedSources
      .map(src => {
        const name = sourceDisplayName(src);
        const noteText = effectiveSourceNote(src.id);
        return noteText ? `${name} (${noteText})` : name;
      })
      .join(", ");
    return L(
      `Đã đối chiếu và xác nhận đủ căn cứ: ${summary}. Xác nhận đúng người nộp hồ sơ và đang là giảng viên tại ${institutionName || "đơn vị khai báo"}.`,
      `Reviewed and confirmed sufficient evidence: ${summary}. Confirmed applicant identity and current Lecturer position at ${institutionName || "declared institution"}.`,
    ).slice(0, 2000);
  }, [reviewableSources, officialSourceIds, sourceDisplayName, effectiveSourceNote, institutionName, L]);

  const evidenceChecks = useMemo<NonNullable<AcademicVerificationDecision["evidenceChecks"]>>(
    () =>
      (request.sources ?? []).map(s => {
        if (s.slot === 0) {
          return { id: s.id, status: s.status };
        }
        const judgment = sourceJudgments[s.id] ?? "unchecked";
        const noteText = effectiveSourceNote(s.id);
        return {
          id: s.id,
          status: judgmentToStatus(judgment),
          ...(noteText ? { note: noteText } : {}),
          // Choosing Sufficient evidence on a pending URL explicitly confirms institutional control.
          ...(judgment === "official" && s.reference &&
            (s.urlTrustStatus === "PENDING_ADMIN_VALIDATION" || s.urlTrustStatus === "ADMIN_VALIDATED")
            ? { institutionDomainConfirmed: true } : {}),
        };
      }),
    [request.sources, sourceJudgments, effectiveSourceNote],
  );

  // Build authoritative approval draft synced 1:1 with backend policy
  const approvalDraft: AcademicVerificationDecision = useMemo(() => {
    const coreChecksPassed = identityState === "pass" && positionState === "pass";
    const assessment: LecturerApprovalAssessment = {
      institutionSourceIds: officialSourceIds,
      applicantLink,
      linkageSourceId: applicantLink === "EXISTING_TRUSTED_EVIDENCE" ? linkageSourceId : undefined,
      linkageReference:
        applicantLink === "TRUSTED_INSTITUTION_RECORD" || applicantLink === "INSTITUTION_CONTACT"
          ? linkageReference.trim() || undefined
          : undefined,
      applicantLinked: identityState === "pass",
      currentLecturerClaimSupported: positionState === "pass",
      noMaterialContradiction: coreChecksPassed,
      rationale: autoApprovalRationale,
    };
    const checklist: LecturerReviewChecklist = {
      institutionControlled: officialSourceIds.length > 0,
      identityMatches: identityState === "pass",
      identityBound: identityState === "pass",
      institutionMatches: positionState === "pass",
      currentPositionConfirmed: positionState === "pass",
      noConflicts: coreChecksPassed,
      independentEvidence: isInstitutionalEmailMethod
        ? officialSourceIds.length > 0 && identityState === "pass"
        : identityState === "pass" &&
          (applicantLink === "EXISTING_TRUSTED_EVIDENCE"
            ? Boolean(linkageSourceId)
            : Boolean(linkageReference.trim())),
    };
    return {
      decision: "approve",
      expectedRevision: request.revision ?? 1,
      assessment,
      checklist,
      evidenceChecks,
    };
  }, [
    officialSourceIds,
    applicantLink,
    linkageSourceId,
    linkageReference,
    identityState,
    positionState,
    autoApprovalRationale,
    isInstitutionalEmailMethod,
    request.revision,
    evidenceChecks,
  ]);

  const serializedDraft = JSON.stringify(approvalDraft);
  const [settledDraft, setSettledDraft] = useState(serializedDraft);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledDraft(serializedDraft), 200);
    return () => window.clearTimeout(timer);
  }, [serializedDraft]);

  const policy = useQuery({
    queryKey: ["academic-verifications", request.id, "assessment", settledDraft],
    queryFn: () => academicProfileApi.assess(request.id, JSON.parse(settledDraft)),
    enabled: pending && tab === "review",
    retry: false,
  });

  // Auto-select existing trusted linkage evidence on manual requests if available and untouched
  const existingLinkage = useMemo(
    () => policy.data?.existingLinkageEvidence ?? [],
    [policy.data?.existingLinkageEvidence],
  );
  useEffect(() => {
    if (!isInstitutionalEmailMethod && !applicantLinkTouched && existingLinkage.length > 0) {
      setApplicantLink("EXISTING_TRUSTED_EVIDENCE");
      setLinkageSourceId(existingLinkage[0]!.id);
    }
  }, [isInstitutionalEmailMethod, applicantLinkTouched, existingLinkage]);

  const policySyncing = settledDraft !== serializedDraft || policy.isFetching;
  const failedTechnicalChecks = useMemo(
    () => (policy.data?.technicalChecks ?? []).filter(c => !c.passed),
    [policy.data?.technicalChecks],
  );
  const mailboxCheckFailed =
    isInstitutionalEmailMethod &&
    failedTechnicalChecks.some(c => c.code === "INSTITUTION_MAILBOX_VERIFIED");

  const gate1BlockersFromBackend = useMemo(
    () => (policy.data?.blockers ?? []).filter(b => !GATE_2_BLOCKER_CODES.has(b.code)),
    [policy.data?.blockers],
  );
  const gate2BlockersFromBackend = useMemo(
    () => (policy.data?.blockers ?? []).filter(b => GATE_2_BLOCKER_CODES.has(b.code)),
    [policy.data?.blockers],
  );

  const uncheckedSourceCount = useMemo(
    () => reviewableSources.filter(s => (sourceJudgments[s.id] ?? "unchecked") === "unchecked").length,
    [reviewableSources, sourceJudgments],
  );
  const inconclusiveSources = useMemo(
    () => reviewableSources.filter(s => sourceJudgments[s.id] === "inconclusive"),
    [reviewableSources, sourceJudgments],
  );
  const invalidSources = useMemo(
    () => reviewableSources.filter(s => sourceJudgments[s.id] === "invalid"),
    [reviewableSources, sourceJudgments],
  );
  const missingInvalidReasonSources = useMemo(
    () => invalidSources.filter(s => effectiveSourceNote(s.id).length < 5),
    [invalidSources, effectiveSourceNote],
  );
  const hasInvalidSource = invalidSources.length > 0;
  const hasInconclusiveSource = inconclusiveSources.length > 0;

  // Gate 1: Strict fail-closed check — EVERY submitted source must be Sufficient ("official") with zero Invalid/Inconclusive/Unchecked
  const localGate1Ready =
    canEditReview &&
    reviewableSources.length > 0 &&
    officialSourceIds.length === reviewableSources.length &&
    uncheckedSourceCount === 0 &&
    !hasInconclusiveSource &&
    !hasInvalidSource &&
    identityState === "pass" &&
    positionState === "pass";

  const gate1Eligible =
    localGate1Ready &&
    Boolean(policy.data) &&
    !policy.isError &&
    !policySyncing &&
    failedTechnicalChecks.length === 0 &&
    gate1BlockersFromBackend.length === 0;

  // Gate 2: Full backend eligibility on current draft
  const approveEligible =
    gate1Eligible &&
    Boolean(policy.data?.eligible) &&
    !policySyncing &&
    !policy.isError;

  // Concise Gate 1 missing reasons (human-readable, shown cleanly in right panel & near footer)
  const gate1MissingReasons = useMemo(() => {
    if (!pending) return [];
    const reasons: string[] = [];
    const push = (msg: string) => {
      if (!reasons.includes(msg)) reasons.push(msg);
    };
    if (policy.isError) {
      push(L("Chưa kiểm tra được điều kiện từ máy chủ", "Could not verify server eligibility"));
      return reasons;
    }
    for (const check of failedTechnicalChecks) {
      push(policyText(check.code));
    }
    if (invalidSources.length > 0) {
      const names = invalidSources.map(sourceDisplayName).join(", ");
      push(
        L(
          `Có minh chứng không hợp lệ (${names}) — không thể phê duyệt`,
          `Invalid evidence (${names}) — cannot approve`,
        ),
      );
    }
    if (missingInvalidReasonSources.length > 0) {
      push(
        L(
          "Chưa chọn hoặc nhập lý do cho minh chứng không hợp lệ",
          "Reason is required for invalid evidence",
        ),
      );
    }
    if (inconclusiveSources.length > 0) {
      const names = inconclusiveSources.map(sourceDisplayName).join(", ");
      push(
        L(
          `Có minh chứng không đủ căn cứ (${names}) — không thể phê duyệt`,
          `Insufficient evidence (${names}) — cannot approve`,
        ),
      );
    }
    if (uncheckedSourceCount > 0) {
      push(
        reviewableSources.length > 1
          ? L(`Còn ${uncheckedSourceCount} minh chứng chưa kiểm tra`, `${uncheckedSourceCount} evidence source(s) unchecked`)
          : L("Chưa kiểm tra minh chứng", "Evidence source not yet checked"),
      );
    }
    if (officialSourceIds.length === 0 && invalidSources.length === 0 && inconclusiveSources.length === 0) {
      push(L("Chưa có minh chứng đủ căn cứ", "No sufficient evidence source"));
    } else if (officialSourceIds.length > 0) {
      for (const b of gate1BlockersFromBackend) {
        if (["INSTITUTION_DOMAIN_UNCONFIRMED", "INSTITUTION_SOURCE_INVALID", "SOURCE_UNAVAILABLE", "RELIABLE_INSTITUTION_SOURCE_REQUIRED"].includes(b.code)) {
          push(policyText(b.code));
        }
      }
    }
    if (identityState === "fail") {
      push(L("Thông tin danh tính không khớp", "Applicant identity does not match"));
    } else if (identityState !== "pass") {
      push(L("Chưa xác nhận danh tính", "Identity not yet confirmed"));
    }
    if (positionState === "fail") {
      push(L("Vị trí giảng viên không khớp", "Lecturer position does not match"));
    } else if (positionState !== "pass") {
      push(L("Chưa xác nhận vị trí giảng viên", "Lecturer position not yet confirmed"));
    }
    return reasons;
  }, [
    pending,
    policy.isError,
    failedTechnicalChecks,
    invalidSources,
    missingInvalidReasonSources.length,
    inconclusiveSources,
    uncheckedSourceCount,
    reviewableSources.length,
    officialSourceIds.length,
    gate1BlockersFromBackend,
    identityState,
    positionState,
    sourceDisplayName,
    policyText,
    L,
  ]);

  const decide = useDecideAcademicVerification();
  const revoke = useRevokeAcademicVerification();

  // Smart editable feedback suggestion for "Yêu cầu bổ sung" / "Từ chối"
  const buildSuggestedMoreInfoFeedback = useCallback(() => {
    const parts: string[] = [];
    for (const src of invalidSources) {
      const note = effectiveSourceNote(src.id);
      const label = sourceDisplayName(src);
      parts.push(
        note
          ? L(`Minh chứng "${label}" không hợp lệ: ${note}.`, `Evidence "${label}" is invalid: ${note}.`)
          : L(
              `Minh chứng "${label}" không hợp lệ. Vui lòng thay thế bằng quyết định bổ nhiệm, xác nhận công tác hoặc liên kết hồ sơ giảng viên chính thức.`,
              `Evidence "${label}" is invalid. Please replace it with an appointment letter, employment confirmation, or official faculty profile link.`,
            ),
      );
    }
    for (const src of inconclusiveSources) {
      const note = effectiveSourceNote(src.id);
      const label = sourceDisplayName(src);
      parts.push(
        note
          ? L(`Minh chứng "${label}" chưa đủ căn cứ: ${note}.`, `Evidence "${label}" is insufficient: ${note}.`)
          : L(
              `Minh chứng "${label}" chưa đủ căn cứ để xác nhận. Vui lòng bổ sung minh chứng chính thức do đơn vị công tác cấp hoặc trang danh bạ giảng viên trên tên miền chính thức của đơn vị.`,
              `Evidence "${label}" is insufficient. Please provide official institutional proof or a faculty directory link on your institution's official domain.`,
            ),
      );
    }
    if (officialSourceIds.length === 0 && invalidSources.length === 0 && inconclusiveSources.length === 0) {
      parts.push(
        L(
          "Vui lòng bổ sung minh chứng chính thức do đơn vị công tác cấp hoặc trang danh bạ giảng viên trên tên miền chính thức của đơn vị.",
          "Please provide official institutional evidence or a faculty directory link on your institution's official domain.",
        ),
      );
    }
    if (identityState === "fail") {
      parts.push(
        L(
          "Thông tin cá nhân trên minh chứng chưa khớp với tên/tài khoản đăng ký. Vui lòng làm rõ hoặc cung cấp tài liệu thể hiện đúng họ tên.",
          "The name/details on the evidence do not match the account profile. Please clarify or provide matching official documentation.",
        ),
      );
    }
    if (positionState === "fail") {
      parts.push(
        L(
          "Minh chứng hiện tại chưa thể hiện rõ vị trí giảng viên đang công tác tại đơn vị khai báo. Vui lòng bổ sung minh chứng cập nhật.",
          "Current evidence does not clearly confirm an active Lecturer position at the declared institution. Please upload updated proof.",
        ),
      );
    }
    return parts.join("\n\n");
  }, [
    invalidSources,
    inconclusiveSources,
    officialSourceIds.length,
    identityState,
    positionState,
    effectiveSourceNote,
    sourceDisplayName,
    L,
  ]);

  const ensureInvalidReasonsComplete = useCallback(() => {
    if (missingInvalidReasonSources.length === 0) return true;
    const firstMissing = missingInvalidReasonSources[0]!;
    const idx = reviewableSources.findIndex(s => s.id === firstMissing.id);
    if (idx >= 0) setActiveSourceIdx(idx);
    setSubmitError(
      L(
        `Vui lòng chọn hoặc nhập lý do không hợp lệ (tối thiểu 5 ký tự) cho minh chứng "${sourceDisplayName(firstMissing)}" trước khi tiếp tục.`,
        `Please select or enter an invalid reason (at least 5 characters) for "${sourceDisplayName(firstMissing)}" before continuing.`,
      ),
    );
    return false;
  }, [missingInvalidReasonSources, reviewableSources, sourceDisplayName, L]);

  const openApproveDialog = () => {
    if (!gate1Eligible) return;
    setSubmitError("");
    // Auto-reuse relied official URL source as linkage reference on manual requests if admin hasn't typed one
    if (!isInstitutionalEmailMethod && applicantLink === "TRUSTED_INSTITUTION_RECORD" && !linkageReferenceTouched && !linkageReference.trim()) {
      const reliedUrl = reviewableSources.find(s => officialSourceIds.includes(s.id) && s.reference)?.reference;
      if (reliedUrl) setLinkageReference(reliedUrl);
    }
    setActiveDialog("approve");
  };

  const openMoreInfoDialog = () => {
    if (!ensureInvalidReasonsComplete()) return;
    setSubmitError("");
    const customMsg = applicantMessage.trim();
    if (customMsg) {
      setMoreInfoReason(customMsg);
    } else {
      setMoreInfoReason(buildSuggestedMoreInfoFeedback());
    }
    setActiveDialog("more_info");
  };

  const openRejectDialog = () => {
    if (!ensureInvalidReasonsComplete()) return;
    setSubmitError("");
    const customMsg = applicantMessage.trim();
    if (customMsg) {
      setRejectReason(customMsg);
    } else if (!rejectReason.trim()) {
      setRejectReason(buildSuggestedMoreInfoFeedback());
    }
    setActiveDialog("reject");
  };

  async function submitDecision(decision: "approve" | "more_info" | "reject") {
    if (decide.isPending || (decision === "approve" && (!approveEligible || activeDialog !== "approve"))) return;
    setSubmitError("");
    try {
      const decisionReason = decision === "more_info" ? moreInfoReason.trim() : rejectReason.trim();
      const reviewOutcome = {
        identityStatus: identityState === "pass" ? ("CONFIRMED" as const) : identityState === "fail" ? ("MISMATCH" as const) : ("UNCHECKED" as const),
        positionStatus: positionState === "pass" ? ("CONFIRMED" as const) : positionState === "fail" ? ("MISMATCH" as const) : ("UNCHECKED" as const),
        officialSourceIds,
      };
      const payload: AcademicVerificationDecision =
        decision === "approve"
          ? {
              ...approvalDraft,
              decision: "approve",
              applicantMessage: applicantMessage.trim() || undefined,
              note: internalNote.trim() || undefined,
            }
          : {
              decision,
              expectedRevision: request.revision ?? 1,
              reason: decisionReason,
              note: internalNote.trim() || undefined,
              evidenceChecks,
              reviewOutcome,
            };
      await decide.mutateAsync({ requestId: request.id, input: payload });
      decidedBySelfRef.current = true;
      setActiveDialog(null);
      onDone();
    } catch (failure) {
      setSubmitError(
        (failure as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ??
          L("Không thể lưu quyết định. Tải lại nếu hồ sơ đã thay đổi.", "Could not save decision. Refresh if the claim changed."),
      );
    }
  }

  async function handleRevoke() {
    if (!canRevoke || revoke.isPending || revokeReason.trim().length < 10) return;
    setSubmitError("");
    try {
      await revoke.mutateAsync({
        requestId: request.id,
        input: { reason: revokeReason.trim(), note: revokeNote.trim() || undefined },
      });
      onDone();
    } catch (failure) {
      setSubmitError(
        (failure as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ??
          L("Không thể thu hồi xác minh. Thử lại.", "Could not revoke verification. Try again."),
      );
    }
  }

  const activePreviewKey = activeSource?.id ?? "legacy";
  const activePreview = previews[activePreviewKey];
  const activePreviewLoading = Boolean(loadingPreviews[activePreviewKey]);
  const activePreviewError = previewErrors[activePreviewKey];
  const reqStatus = statusMeta(request.status);

  const submittedDateShort = useMemo(() => {
    const d = new Date(request.submittedAt);
    return Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleDateString(isVi ? "vi-VN" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  }, [request.submittedAt, isVi]);

  const sourceDotTone = (j: SourceJudgment) => {
    if (j === "official") return "bg-emerald-500";
    if (j === "inconclusive") return "bg-amber-500";
    if (j === "invalid") return "bg-rose-500";
    return "bg-muted-foreground/35";
  };

  // Official evidence read-only summary in right column
  const officialSummary = useMemo(() => {
    const names = reviewableSources
      .filter(s => officialSourceIds.includes(s.id))
      .map(sourceDisplayName);
    const domainPending = gate1BlockersFromBackend.some(b => b.code === "INSTITUTION_DOMAIN_UNCONFIRMED");
    const sourceInvalid = gate1BlockersFromBackend.some(b => b.code === "INSTITUTION_SOURCE_INVALID");

    if (invalidSources.length > 0) {
      const invalidNames = invalidSources.map(sourceDisplayName).join(", ");
      return {
        tone: "fail" as const,
        text: L(
          `Có minh chứng không hợp lệ (${invalidNames}) — không thể phê duyệt.`,
          `Invalid evidence flagged (${invalidNames}) — cannot approve.`,
        ),
      };
    }
    if (inconclusiveSources.length > 0) {
      const inconclusiveNames = inconclusiveSources.map(sourceDisplayName).join(", ");
      return {
        tone: "fail" as const,
        text: L(
          `Có minh chứng không đủ căn cứ (${inconclusiveNames}) — cần yêu cầu bổ sung hoặc từ chối.`,
          `Insufficient evidence (${inconclusiveNames}) — request more info or reject.`,
        ),
      };
    }
    if (names.length > 0 && names.length === reviewableSources.length && !domainPending && !sourceInvalid && uncheckedSourceCount === 0) {
      return {
        tone: "pass" as const,
        text: L(
          `Đủ căn cứ (${names.length}/${reviewableSources.length}): ${names.join(", ")}.`,
          `Sufficient evidence (${names.length}/${reviewableSources.length}): ${names.join(", ")}.`,
        ),
      };
    }
    if (names.length > 0 && domainPending) {
      return {
        tone: "warn" as const,
        text: L(
          `Đã chọn ${names.join(", ")} · cần đối chiếu lại tên miền chính thức ở cột trái.`,
          `Selected ${names.join(", ")} · recheck the official domain on the left.`,
        ),
      };
    }
    if (names.length > 0 && uncheckedSourceCount > 0) {
      return {
        tone: "warn" as const,
        text: L(
          `Đã xác nhận ${names.join(", ")} · còn ${uncheckedSourceCount} minh chứng chưa kiểm tra.`,
          `Confirmed ${names.join(", ")} · ${uncheckedSourceCount} source(s) still unchecked.`,
        ),
      };
    }
    return {
      tone: "neutral" as const,
      text: L("Chưa có minh chứng đủ căn cứ.", "No sufficient evidence confirmed yet."),
    };
  }, [
    reviewableSources,
    officialSourceIds,
    invalidSources,
    inconclusiveSources,
    gate1BlockersFromBackend,
    uncheckedSourceCount,
    sourceDisplayName,
    L,
  ]);

  const sourceJudgmentOptions: Array<{ value: Exclude<SourceJudgment, "unchecked">; label: string }> = [
    { value: "official", label: L("Đủ căn cứ", "Sufficient evidence") },
    { value: "inconclusive", label: L("Không đủ căn cứ", "Insufficient evidence") },
    { value: "invalid", label: L("Không hợp lệ", "Invalid") },
  ];

  const remainingGate2Messages = useMemo(
    () => [...new Set(gate2BlockersFromBackend.map(b => policyText(b.code)))],
    [gate2BlockersFromBackend, policyText],
  );

  return (
    <div data-no-i18n className="flex min-h-0 flex-1 flex-col bg-background text-foreground">
      {/* HEADER — Fixed, clean, single source of applicant title/role/institution/status */}
      <header className="shrink-0 border-b border-border bg-background px-6 pt-4 pr-14">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">
            {L("Xác minh giảng viên", "Lecturer verification")}
          </span>
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
              reqStatus.tone,
            )}
          >
            {reqStatus.label}
          </span>
        </div>

        <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-[22px]">
          {claimedName}
        </h2>
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {positionTitle || L("Giảng viên", "Lecturer")} · {institutionName || L("Chưa khai báo đơn vị", "No institution")}
          </p>
          {publicProfilePath && (
            <a
              href={publicProfilePath}
              target="_blank"
              rel="noopener noreferrer"
              data-verification-link="public-profile"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted/60"
            >
              <User className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span>{L("Xem trang cá nhân", "Open profile")}</span>
              <ExternalLink className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Three clean underline tabs: Xét duyệt | Hồ sơ cá nhân | Lịch sử */}
        <div
          className="mt-3 flex items-center gap-6"
          role="tablist"
          aria-label={L("Khu vực xét duyệt hồ sơ", "Verification review sections")}
        >
          {(
            [
              ["review", L("Xét duyệt", "Review")],
              ["profile", L("Hồ sơ cá nhân", "Profile")],
              [
                "history",
                item.history.length > 1
                  ? `${L("Lịch sử", "History")} (${item.history.length})`
                  : L("Lịch sử", "History"),
              ],
            ] as const
          ).map(([value, label]) => {
            const selected = tab === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                id={`${tabsId}-${value}`}
                aria-controls={`${tabsId}-panel`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(value)}
                onKeyDown={e => {
                  if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                    e.preventDefault();
                    const next =
                      e.key === "Home"
                        ? "review"
                        : e.key === "End"
                          ? "history"
                          : value === "review"
                            ? "history"
                            : "review";
                    setTab(next);
                    document.getElementById(`${tabsId}-${next}`)?.focus();
                  }
                }}
                className={cn(
                  "relative -mb-px border-b-2 pb-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </header>

      {item.accountActive === false && (
        <div
          role="status"
          className="shrink-0 border-b border-border bg-muted/50 px-6 py-2 text-xs text-muted-foreground"
        >
          {L(
            "Tài khoản hiện không hoạt động. Hồ sơ chỉ hiển thị ở chế độ tra cứu lịch sử.",
            "This account is inactive. The request is retained as read-only history.",
          )}
        </div>
      )}

      {lockedByOther && activeClaim && (
        <div
          role="status"
          data-verification-lock="other"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-6 py-2.5 text-xs text-amber-950 dark:text-amber-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              {L(
                `${activeClaim.reviewerName} đang xét duyệt hồ sơ này. Bạn đang xem ở chế độ chỉ đọc để tránh xung đột quyết định.`,
                `${activeClaim.reviewerName} is currently reviewing this request. Controls are locked in read-only mode to prevent duplicate decisions.`,
              )}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={takingOver}
            onClick={() => void syncReviewClaim(true)}
            className="h-7 shrink-0 border-amber-600/40 bg-background text-xs font-medium hover:bg-amber-500/15"
          >
            {takingOver ? L("Đang tiếp quản…", "Taking over…") : L("Tiếp quản xét duyệt", "Take over review")}
          </Button>
        </div>
      )}

      {externallyDecided && (
        <div
          role="alert"
          data-verification-lock="decided"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-500/10 px-6 py-2.5 text-xs text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {L(
                "Hồ sơ này vừa được quản trị viên khác xử lý. Đóng hộp thoại để tải lại trạng thái mới nhất.",
                "Another administrator has just decided this request. Close to refresh the latest status.",
              )}
            </span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onDone} className="h-7 shrink-0 text-xs">
            {L("Đóng & tải lại", "Close & refresh")}
          </Button>
        </div>
      )}

      {/* TAB PANEL */}
      <div
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${tab}`}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {tab === "profile" ? (
          <div
            data-verification-section="applicant-profile"
            className="min-h-0 flex-1 overflow-y-auto px-6 py-5"
          >
            {(() => {
              const biography = (profile.biography ?? profile.bio ?? "").trim();
              const expertise = profile.expertiseAreas ?? [];
              const specializations = profile.researchSpecializations ?? [];
              const interests = profile.researchInterests ?? [];
              const methods = profile.researchMethods ?? [];
              const skills = profile.skills ?? [];
              const hasResearchFields =
                expertise.length > 0 ||
                specializations.length > 0 ||
                interests.length > 0 ||
                methods.length > 0 ||
                skills.length > 0;
              const identityLinks = profile.academicIdentityLinks ?? [];
              const externalLinks = profile.externalIdentities ?? [];
              const affiliationHistory = profile.affiliationHistory ?? [];
              const visibilityLabel =
                profile.profileVisibility === "PUBLIC"
                  ? L("Công khai", "Public")
                  : profile.profileVisibility === "MEMBERS_ONLY"
                    ? L("Chỉ thành viên", "Members only")
                    : profile.profileVisibility === "PRIVATE"
                      ? L("Riêng tư", "Private")
                      : null;
              const safeLinkUrl = (raw?: string) => {
                if (!raw) return null;
                try {
                  const u = new URL(raw);
                  return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
                } catch {
                  return null;
                }
              };
              return (
                <div className="mx-auto max-w-3xl space-y-5">
                  {/* Profile header card */}
                  <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-muted/15 p-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground">
                          {profile.displayName || claimedName}
                        </h3>
                        {profile.publicHandle && (
                          <span className="text-xs font-mono text-muted-foreground">@{profile.publicHandle}</span>
                        )}
                        {visibilityLabel && (
                          <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            {visibilityLabel}
                          </span>
                        )}
                      </div>
                      {profile.headline && (
                        <p className="text-sm text-foreground/90">{profile.headline}</p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {[
                          profile.academicTitle,
                          profile.positionTitle || positionTitle,
                          profile.affiliation?.department,
                          profile.affiliation?.institutionName || institutionName,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {publicProfilePath && (
                      <a
                        href={publicProfilePath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-primary hover:bg-muted/60"
                      >
                        <span>{L("Mở trang cá nhân", "Open full profile")}</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  {/* Academic & contact details */}
                  <section className="space-y-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {L("Thông tin học thuật & liên hệ", "Academic & contact details")}
                    </h4>
                    <dl className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-background p-4 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-muted-foreground">{L("Đơn vị công tác", "Institution")}</dt>
                        <dd className="mt-0.5 font-medium text-foreground">
                          {profile.affiliation?.institutionName || institutionName || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">{L("Khoa / Bộ môn", "Department / Faculty")}</dt>
                        <dd className="mt-0.5 font-medium text-foreground">
                          {profile.affiliation?.department || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">{L("Chức danh / Học vị", "Position / Title")}</dt>
                        <dd className="mt-0.5 font-medium text-foreground">
                          {[profile.academicTitle, profile.positionTitle || positionTitle].filter(Boolean).join(" · ") || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">{L("Email tài khoản", "Account email")}</dt>
                        <dd className="mt-0.5 font-medium text-foreground [overflow-wrap:anywhere]">
                          {item.accountEmail ?? "—"}
                        </dd>
                      </div>
                      {institutionalEmail && (
                        <div className="sm:col-span-2">
                          <dt className="text-xs text-muted-foreground">{L("Email tổ chức", "Institutional email")}</dt>
                          <dd className="mt-0.5 font-medium text-foreground [overflow-wrap:anywhere]">
                            {institutionalEmail}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </section>

                  {/* Biography */}
                  <section className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {L("Giới thiệu", "Biography")}
                    </h4>
                    <div className="rounded-xl border border-border bg-background p-4 text-sm leading-relaxed text-foreground">
                      {biography ? (
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{biography}</p>
                      ) : (
                        <p className="text-xs italic text-muted-foreground">
                          {L("Giảng viên chưa cập nhật phần giới thiệu.", "No biography provided yet.")}
                        </p>
                      )}
                    </div>
                  </section>

                  {/* Research areas, expertise & methods */}
                  <section className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {L("Chuyên môn & hướng nghiên cứu", "Expertise & research focus")}
                    </h4>
                    <div className="space-y-3 rounded-xl border border-border bg-background p-4">
                      {!hasResearchFields ? (
                        <p className="text-xs italic text-muted-foreground">
                          {L("Chưa cập nhật lĩnh vực chuyên môn hoặc hướng nghiên cứu.", "No expertise or research interests listed yet.")}
                        </p>
                      ) : (
                        <>
                          {(
                            [
                              [L("Lĩnh vực chuyên môn", "Expertise areas"), expertise],
                              [L("Chuyên ngành sâu", "Specializations"), specializations],
                              [L("Hướng nghiên cứu", "Research interests"), interests],
                              [L("Phương pháp nghiên cứu", "Research methods"), methods],
                              [L("Kỹ năng", "Skills"), skills],
                            ] as const
                          ).map(([groupLabel, tags]) =>
                            tags.length > 0 ? (
                              <div key={groupLabel} className="space-y-1.5">
                                <p className="text-xs font-medium text-muted-foreground">{groupLabel}</p>
                                <div className="flex flex-wrap gap-1.5">
                                  {tags.map(tag => (
                                    <span
                                      key={tag}
                                      className="inline-flex items-center rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs text-foreground"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ) : null,
                          )}
                        </>
                      )}
                    </div>
                  </section>

                  {/* Academic identities & external links */}
                  {(identityLinks.length > 0 || externalLinks.length > 0) && (
                    <section className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("Liên kết định danh học thuật", "Academic identity links")}
                      </h4>
                      <ul className="divide-y divide-border rounded-xl border border-border bg-background">
                        {identityLinks.map(link => {
                          const href = safeLinkUrl(link.profileUrl);
                          return (
                            <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                              <div className="min-w-0">
                                <p className="font-medium text-foreground">
                                  {link.label || link.provider}
                                  {link.identifier ? <span className="ml-2 font-mono text-muted-foreground">{link.identifier}</span> : null}
                                </p>
                              </div>
                              {href && (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                                >
                                  <span>{L("Mở liên kết", "Open link")}</span>
                                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </a>
                              )}
                            </li>
                          );
                        })}
                        {identityLinks.length === 0 &&
                          externalLinks.map((ext, i) => {
                            const href = safeLinkUrl(ext.profileUrl);
                            return (
                              <li key={`${ext.provider}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                                <p className="font-medium text-foreground">
                                  {ext.provider}
                                  {ext.externalId ? <span className="ml-2 font-mono text-muted-foreground">{ext.externalId}</span> : null}
                                </p>
                                {href && (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                                  >
                                    <span>{L("Mở liên kết", "Open link")}</span>
                                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                  </a>
                                )}
                              </li>
                            );
                          })}
                      </ul>
                    </section>
                  )}

                  {/* Mentoring & Review availability */}
                  {(profile.supportAvailability || profile.reviewAvailability) && (
                    <section className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("Trạng thái hoạt động học thuật", "Academic availability")}
                      </h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-xl border border-border bg-background p-3.5 text-xs">
                          <p className="text-muted-foreground">{L("Nhận hướng dẫn nghiên cứu", "Mentoring availability")}</p>
                          <p className="mt-1 font-medium text-foreground">
                            {profile.supportAvailability?.enabled
                              ? L("Đang bật", "Enabled")
                              : L("Chưa bật", "Disabled")}
                          </p>
                        </div>
                        <div className="rounded-xl border border-border bg-background p-3.5 text-xs">
                          <p className="text-muted-foreground">{L("Nhận phản biện học thuật", "Formal review availability")}</p>
                          <p className="mt-1 font-medium text-foreground">
                            {profile.reviewAvailability?.enabled
                              ? L("Đang bật", "Enabled")
                              : L("Chưa bật", "Disabled")}
                          </p>
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Affiliation history */}
                  {affiliationHistory.length > 0 && (
                    <section className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("Lịch sử công tác", "Affiliation history")}
                      </h4>
                      <ul className="divide-y divide-border rounded-xl border border-border bg-background text-xs">
                        {affiliationHistory.map((aff, idx) => (
                          <li key={aff.id ?? idx} className="px-4 py-2.5">
                            <p className="font-medium text-foreground">{aff.institutionName || "—"}</p>
                            <p className="text-muted-foreground">
                              {[aff.department, aff.positionTitle].filter(Boolean).join(" · ") || "—"}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              );
            })()}
          </div>
        ) : tab === "history" ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <div className="mx-auto max-w-3xl space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{L("Lịch sử yêu cầu xác minh", "Verification request history")}</span>
              </div>
              {item.history.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {L("Chưa có lịch sử phiên bản trước.", "No previous submissions recorded.")}
                </p>
              ) : (
                <ol className="divide-y divide-border border-y border-border">
                  {item.history.map(entry => {
                    const entryStatus = statusMeta(entry.status);
                    const isCurrent = entry.id === request.id;
                    return (
                      <li key={entry.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-foreground">
                              {L(`Phiên bản ${entry.revision ?? 1}`, `Revision ${entry.revision ?? 1}`)}
                            </span>
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                entryStatus.tone,
                              )}
                            >
                              {entryStatus.label}
                            </span>
                            {isCurrent && (
                              <span className="text-[11px] font-medium text-primary">
                                {L("Đang xem", "Viewing")}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {L("Nộp lúc", "Submitted")}: {new Date(entry.submittedAt).toLocaleString(language)}
                            {entry.reviewedAt
                              ? ` · ${L("Xét duyệt lúc", "Reviewed")}: ${new Date(entry.reviewedAt).toLocaleString(language)}`
                              : ""}
                          </p>
                          {entry.rejectionReason && (
                            <p className="mt-1 whitespace-pre-wrap border-l-2 border-border pl-2.5 text-xs text-foreground/90">
                              {entry.rejectionReason}
                            </p>
                          )}
                        </div>
                        {!isCurrent && onInspectRequest && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => {
                              onInspectRequest(entry.id);
                              setTab("review");
                            }}
                          >
                            {L("Xem phiên bản này", "Inspect revision")}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        ) : (
          /* TWO-COLUMN 60/40 MINIMAL ADMIN REVIEW WORKSPACE */
          <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[minmax(0,60fr)_minmax(0,40fr)] lg:overflow-hidden">
            {/* LEFT COLUMN (60%) — Hồ sơ & Minh chứng */}
            <section
              aria-label={L("Thông tin người nộp và minh chứng", "Applicant dossier and evidence")}
              className="min-w-0 space-y-5 border-b border-border px-6 py-5 lg:overflow-y-auto lg:border-r lg:border-b-0"
            >
              {/* Applicant compact summary — ZERO header duplication */}
              <div className="space-y-2.5 border-b border-border pb-4">
                <h3 className="text-[15px] font-semibold text-foreground">
                  {L("Thông tin người nộp", "Applicant details")}
                </h3>
                <div className="space-y-1 text-sm">
                  <p className="text-xs text-muted-foreground">{L("Email liên hệ", "Contact email")}</p>
                  <p className="font-medium text-foreground [overflow-wrap:anywhere]">{item.accountEmail ?? "—"}</p>
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium">
                    {item.accountEmailVerified ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {L("Đã xác minh email", "Email verified")}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        {L("Chưa xác minh email", "Email unverified")}
                      </span>
                    )}
                  </p>
                </div>

                {/* Only render Institutional Email when genuinely present & applicable */}
                {institutionalEmail && (
                  <div className="space-y-0.5 pt-1 text-sm">
                    <p className="text-xs text-muted-foreground">{L("Email tổ chức", "Institutional email")}</p>
                    <p className="inline-flex items-center gap-1.5 font-medium text-foreground [overflow-wrap:anywhere]">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span>{institutionalEmail}</span>
                    </p>
                  </div>
                )}

                <p className="pt-0.5 text-xs text-muted-foreground tabular-nums">
                  {[department, submittedDateShort, `v${request.revision ?? 1}`].filter(Boolean).join(" · ")}
                </p>

                {additionalNote && (
                  <p className="border-l-2 border-border pl-3 text-xs leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground">{L("Ghi chú:", "Note:")}</span> {additionalNote}
                  </p>
                )}
              </div>

              {/* Evidence Section */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-foreground">
                    {L("Minh chứng", "Evidence")}
                  </h3>
                  {reviewableSources.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 w-7 p-0"
                        aria-label={L("Minh chứng trước", "Previous evidence")}
                        disabled={activeSourceIdx <= 0}
                        onClick={() => setActiveSourceIdx(idx => Math.max(0, idx - 1))}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <span className="px-1 text-xs font-medium text-muted-foreground tabular-nums">
                        {activeSourceIdx + 1} / {reviewableSources.length}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 w-7 p-0"
                        aria-label={L("Minh chứng tiếp theo", "Next evidence")}
                        disabled={activeSourceIdx >= reviewableSources.length - 1}
                        onClick={() => setActiveSourceIdx(idx => Math.min(reviewableSources.length - 1, idx + 1))}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>

                {/* Multi-source switcher when 2+ sources */}
                {reviewableSources.length > 1 && (
                  <div className="flex flex-wrap gap-1.5" role="list" aria-label={L("Danh sách minh chứng", "Evidence list")}>
                    {reviewableSources.map((src, idx) => {
                      const isSelected = idx === activeSourceIdx;
                      const judgment = sourceJudgments[src.id] ?? "unchecked";
                      const Icon =
                        src.sourceKind === "URL"
                          ? Globe
                          : src.mimeType?.startsWith("image/")
                            ? FileImage
                            : FileText;
                      return (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setActiveSourceIdx(idx)}
                          className={cn(
                            "inline-flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors",
                            isSelected
                              ? "border-primary bg-primary/8 font-semibold text-foreground"
                              : "border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                          )}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="max-w-[200px] truncate">
                            {src.customEvidenceName ?? src.fileName ?? evidenceTypeLabel(src.type)}
                          </span>
                          <span className={cn("h-2 w-2 shrink-0 rounded-full", sourceDotTone(judgment))} />
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeSource ? (
                  <div className="space-y-4" data-verification-evidence={activeSource.id}>
                    {/* Source header line */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {activeSource.sourceKind === "URL" ? (
                          <Globe className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        ) : activeSource.mimeType?.startsWith("image/") ? (
                          <FileImage className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        ) : (
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground break-words">
                            {activeSource.customEvidenceName ?? activeSource.fileName ?? evidenceTypeLabel(activeSource.type)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {evidenceTypeLabel(activeSource.type)}
                            {activeSource.documentAvailable ? ` · ${L("Tài liệu riêng tư", "Private document")}` : ""}
                          </p>
                          {activeSource.additionalExplanation && (
                            <p className="mt-1 text-xs text-muted-foreground">{activeSource.additionalExplanation}</p>
                          )}
                        </div>
                      </div>
                      {activeSource.reference && (
                        <a
                          href={activeSource.reference}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-primary hover:bg-muted/50"
                        >
                          <span>{L("Mở nguồn", "Open source")}</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>

                    {/* Large Direct Preview Surface */}
                    {activeSource.documentAvailable ? (
                      <div className="min-h-[420px] overflow-hidden rounded-xl border border-border bg-muted/25 p-3">
                        {activePreviewLoading && !activePreview ? (
                          <div className="flex h-[390px] flex-col items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
                            <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
                            <span>{L("Đang tải bản xem trước tài liệu…", "Loading document preview…")}</span>
                          </div>
                        ) : activePreviewError ? (
                          <div className="flex h-[320px] flex-col items-center justify-center gap-3 text-center">
                            <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                            <p role="alert" className="max-w-sm text-xs text-destructive">
                              {activePreviewError}
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 gap-1.5 text-xs"
                              onClick={() => void loadEvidencePreview(activeSource.id, activeSource, true)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                              {L("Thử tải lại", "Retry preview")}
                            </Button>
                          </div>
                        ) : activePreview ? (
                          activePreview.mime.startsWith("image/") ? (
                            <div className="flex justify-center">
                              <img
                                src={activePreview.url}
                                alt={L("Minh chứng riêng tư", "Private evidence")}
                                className="max-h-[540px] max-w-full rounded object-contain"
                              />
                            </div>
                          ) : (
                            <Suspense
                              fallback={
                                <p role="status" className="py-16 text-center text-xs text-muted-foreground">
                                  {t("Loading…")}
                                </p>
                              }
                            >
                              <PdfPreview blob={activePreview.blob} compact zoomable />
                            </Suspense>
                          )
                        ) : (
                          <div className="flex h-[320px] items-center justify-center">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void loadEvidencePreview(activeSource.id, activeSource, true)}
                            >
                              {L("Xem tài liệu riêng tư", "View private document")}
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : activeSource.reference ? (
                      <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                        <div className="flex items-start gap-2.5">
                          <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                          <div className="min-w-0 space-y-1">
                            <p className="text-xs text-muted-foreground">
                              {L("Tên miền:", "Domain:")}{" "}
                              <span className="font-semibold text-foreground">{safeHostname(activeSource.reference) ?? "—"}</span>
                            </p>
                            <a
                              href={activeSource.reference}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block break-all font-mono text-xs text-primary hover:underline"
                            >
                              {activeSource.reference}
                            </a>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div
                        role="status"
                        className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/8 p-4 text-xs text-amber-900 dark:text-amber-300"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <p>
                          {L(
                            "Tài liệu này không còn khả dụng trên hệ thống. Hãy yêu cầu người nộp bổ sung nếu cần đối chiếu.",
                            "This evidence document is no longer available. Request updated evidence before approving.",
                          )}
                        </p>
                      </div>
                    )}

                    {/* 3-Option Radio Source Evaluation + Required Invalid Reason / Optional Comment */}
                    {pending && (() => {
                      const activeJudgment = sourceJudgments[activeSource.id] ?? "unchecked";
                      const activePreset = invalidReasonPresets[activeSource.id] ?? "";
                      const activeRawNote = sourceNotes[activeSource.id] ?? "";
                      const activeEffectiveNote = effectiveSourceNote(activeSource.id);
                      const activeSavedNote = savedSourceNotes[activeSource.id] ?? "";
                      const isInvalid = activeJudgment === "invalid";
                      const invalidReasonValid = activeEffectiveNote.length >= 5;
                      const hasUnsavedNote = activeEffectiveNote !== activeSavedNote;
                      return (
                      <div className="space-y-3 pt-1" data-source-evaluation={activeSource.id}>
                        <h4 className="text-[15px] font-semibold text-foreground">
                          {L("Đánh giá minh chứng", "Evidence evaluation")}
                        </h4>
                        {activeSource.urlTrustStatus === "PENDING_ADMIN_VALIDATION" && (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {L(
                              "Chỉ chọn Đủ căn cứ sau khi đã đối chiếu tên miền thuộc đơn vị khai báo.",
                              "Select Sufficient evidence only after checking that the domain belongs to the declared institution.",
                            )}
                          </p>
                        )}
                        <div
                          className="space-y-2"
                          role="radiogroup"
                          aria-label={L("Đánh giá minh chứng", "Evidence evaluation")}
                        >
                          {sourceJudgmentOptions.map(opt => {
                            const selected = activeJudgment === opt.value;
                            return (
                              <label
                                key={opt.value}
                                className="flex cursor-pointer items-center gap-3 py-0.5 text-sm text-foreground"
                              >
                                <input
                                  type="radio"
                                  name={`source-judgment-${activeSource.id}`}
                                  className="h-4 w-4 shrink-0 accent-foreground"
                                  disabled={!canEditReview}
                                  checked={selected}
                                  onChange={() => {
                                    setSubmitError("");
                                    setSourceJudgments(prev => ({ ...prev, [activeSource.id]: opt.value }));
                                  }}
                                />
                                <span
                                  className={cn(
                                    selected ? "font-medium" : "font-normal",
                                    selected && opt.value === "official" && "text-emerald-700 dark:text-emerald-400",
                                    selected && opt.value === "inconclusive" && "text-amber-700 dark:text-amber-400",
                                    selected && opt.value === "invalid" && "text-rose-700 dark:text-rose-400",
                                  )}
                                >
                                  {opt.label}
                                </span>
                              </label>
                            );
                          })}
                        </div>

                        {isInvalid ? (
                          <div
                            data-invalid-reason-panel={activeSource.id}
                            className="space-y-2.5 rounded-xl border border-rose-500/30 bg-rose-500/[0.04] p-3.5"
                          >
                            <div className="space-y-1.5">
                              <label
                                htmlFor={`invalid-reason-select-${activeSource.id}`}
                                className="block text-xs font-semibold text-foreground"
                              >
                                {L("Lý do không hợp lệ", "Reason for invalidity")}{" "}
                                <span className="text-rose-600 dark:text-rose-400">*</span>
                              </label>
                              <select
                                id={`invalid-reason-select-${activeSource.id}`}
                                disabled={!canEditReview}
                                value={activePreset}
                                onChange={e => {
                                  const nextPreset = e.target.value as InvalidReasonPreset;
                                  setSubmitError("");
                                  setInvalidReasonPresets(prev => ({ ...prev, [activeSource.id]: nextPreset }));
                                  if (nextPreset && nextPreset !== "OTHER") {
                                    const label = invalidPresetLabel(nextPreset);
                                    const extra = activeRawNote.trim();
                                    saveSourceNote(activeSource.id, extra ? `${label} — ${extra}`.slice(0, 500) : label);
                                  }
                                }}
                                className={cn(inputBase, "h-9 py-1 text-xs")}
                              >
                                <option value="">{L("— Chọn lý do không hợp lệ —", "— Select an invalid reason —")}</option>
                                {INVALID_REASON_PRESETS.map(preset => (
                                  <option key={preset.value} value={preset.value}>
                                    {isVi ? preset.vi : preset.en}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {(activePreset === "OTHER" || (activePreset !== "" && activePreset !== undefined)) && (
                              <div className="space-y-1.5">
                                <label
                                  htmlFor={`source-note-${activeSource.id}`}
                                  className="block text-xs font-medium text-muted-foreground"
                                >
                                  {activePreset === "OTHER"
                                    ? L("Nhập lý do khác *", "Specify other reason *")
                                    : L("Chi tiết bổ sung (tùy chọn)", "Additional detail (optional)")}
                                </label>
                                <textarea
                                  id={`source-note-${activeSource.id}`}
                                  rows={2}
                                  disabled={!canEditReview}
                                  value={activeRawNote}
                                  maxLength={500}
                                  onChange={e => {
                                    setSubmitError("");
                                    setSourceNotes(prev => ({ ...prev, [activeSource.id]: e.target.value }));
                                  }}
                                  placeholder={
                                    activePreset === "OTHER"
                                      ? L("Mô tả rõ lý do minh chứng không hợp lệ (tối thiểu 5 ký tự)…", "Describe why this evidence is invalid (at least 5 characters)…")
                                      : L("Ghi thêm chi tiết nếu cần làm rõ cho giảng viên…", "Add extra details if needed…")
                                  }
                                  className={cn(inputBase, "resize-y text-xs")}
                                />
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              {invalidReasonValid ? (
                                <span
                                  data-saved-source-note={activeSource.id}
                                  className="inline-flex min-w-0 items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span className="truncate">
                                    {hasUnsavedNote
                                      ? L("Có thay đổi chưa lưu — bấm Lưu lý do để ghi nhận.", "Unsaved edits — click Save reason to record.")
                                      : L("Đã lưu lý do cho minh chứng này.", "Reason saved for this evidence.")}
                                  </span>
                                </span>
                              ) : (
                                <span role="alert" className="text-xs text-rose-700 dark:text-rose-400">
                                  {L(
                                    "Vui lòng chọn lý do hoặc nhập lý do khác (tối thiểu 5 ký tự).",
                                    "Select a reason or enter another reason (at least 5 characters).",
                                  )}
                                </span>
                              )}

                              <Button
                                type="button"
                                size="sm"
                                variant={hasUnsavedNote && invalidReasonValid ? "default" : "outline"}
                                disabled={!canEditReview || !invalidReasonValid || !hasUnsavedNote}
                                onClick={() => saveSourceNote(activeSource.id)}
                                className="h-7 shrink-0 px-3 text-xs"
                              >
                                {L("Lưu lý do", "Save reason")}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor={`source-note-${activeSource.id}`}
                                className="block text-xs font-medium text-muted-foreground"
                              >
                                {L("Nhận xét (tùy chọn)", "Comment (optional)")}
                              </label>
                              {activeSavedNote && !hasUnsavedNote && (
                                <span
                                  data-saved-source-note={activeSource.id}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
                                >
                                  <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  {L("Đã lưu nhận xét", "Comment saved")}
                                </span>
                              )}
                            </div>
                            <textarea
                              id={`source-note-${activeSource.id}`}
                              rows={2}
                              disabled={!canEditReview}
                              value={activeRawNote}
                              maxLength={500}
                              onChange={e =>
                                setSourceNotes(prev => ({ ...prev, [activeSource.id]: e.target.value }))
                              }
                              placeholder={L("Nhập nhận xét cho minh chứng này…", "Add an optional comment for this evidence…")}
                              className={cn(inputBase, "resize-y text-xs")}
                            />
                            {hasUnsavedNote && (
                              <div className="flex justify-end">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={!canEditReview}
                                  onClick={() => saveSourceNote(activeSource.id)}
                                  className="h-7 px-3 text-xs"
                                >
                                  {L("Lưu nhận xét", "Save comment")}
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })()}
                  </div>
                ) : (
                  /* Legacy request without structured sources */
                  <div className="space-y-3">
                    {request.reference && (
                      <p className="break-all text-sm">
                        {request.reference.startsWith("https://") ? (
                          <a
                            className="inline-flex items-center gap-1 text-primary underline"
                            href={request.reference}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <span>{L("Mở nguồn đã nộp trước đây", "Open previously submitted source")}</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        ) : (
                          request.reference
                        )}
                      </p>
                    )}
                    {request.evidenceFileName && (
                      <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
                        <p className="text-xs font-medium text-foreground">{request.evidenceFileName}</p>
                        {activePreviewLoading && !activePreview ? (
                          <p role="status" className="text-xs text-muted-foreground">
                            {L("Đang tải bản xem trước…", "Loading preview…")}
                          </p>
                        ) : activePreview ? (
                          activePreview.mime.startsWith("image/") ? (
                            <img src={activePreview.url} alt={L("Minh chứng riêng tư", "Private evidence")} className="max-h-[420px] max-w-full rounded" />
                          ) : (
                            <Suspense fallback={<p role="status">{t("Loading…")}</p>}>
                              <PdfPreview blob={activePreview.blob} compact zoomable />
                            </Suspense>
                          )
                        ) : null}
                      </div>
                    )}
                    <p className="rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-300">
                      {lecturer
                        ? L(
                            "Hồ sơ theo định dạng cũ. Hãy yêu cầu người nộp bổ sung minh chứng mới trước khi phê duyệt.",
                            "Legacy request format. Request updated evidence before approval.",
                          )
                        : L(
                            "Hồ sơ lịch sử chỉ đọc.",
                            "Read-only historical record.",
                          )}
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* RIGHT COLUMN (40%) — Xác minh hồ sơ */}
            <section
              aria-label={L("Xác minh hồ sơ", "Profile verification")}
              className="min-w-0 px-6 py-4 lg:overflow-y-auto"
            >
              {pending ? (
                <div className="space-y-4" data-verification-section="profile-review">
                  <h3 className="text-[15px] font-semibold text-foreground">
                    {L("Xác minh hồ sơ", "Profile verification")}
                  </h3>

                  {/* Show technical blockers ONLY when something actually failed (never show PASS / N/A table) */}
                  {policy.isError && (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/8 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
                    >
                      <span>{L("Không thể kiểm tra điều kiện hệ thống.", "Could not check approval eligibility.")}</span>
                      <button type="button" className="font-semibold underline" onClick={() => void policy.refetch()}>
                        {t("Retry")}
                      </button>
                    </div>
                  )}

                  {!policy.isError && failedTechnicalChecks.length > 0 && (
                    <div
                      role="alert"
                      className="space-y-1 rounded-lg border border-rose-500/30 bg-rose-500/8 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
                    >
                      <p className="font-semibold">{L("Vấn đề kỹ thuật cần xử lý:", "Technical issue blocking approval:")}</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {failedTechnicalChecks.map(c => (
                          <li key={c.code}>{policyText(c.code)}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Read-only Official Evidence Summary */}
                  <div className="flex items-start gap-2.5 border-b border-border pb-3.5" data-verification-summary="official-evidence">
                    {officialSummary.tone === "pass" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    ) : officialSummary.tone === "fail" ? (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                    ) : (
                      <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-foreground">
                        {L("Minh chứng chính thức", "Official evidence")}
                      </p>
                      <p
                        className={cn(
                          "text-xs leading-relaxed",
                          officialSummary.tone === "pass"
                            ? "text-emerald-700 dark:text-emerald-400"
                            : officialSummary.tone === "fail"
                              ? "text-rose-700 dark:text-rose-400"
                              : "text-muted-foreground",
                        )}
                      >
                        {officialSummary.text}
                      </p>
                    </div>
                  </div>

                  {/* Question 1: Identity */}
                  <fieldset className="space-y-2 border-b border-border pb-4" data-verification-question="identity">
                    <legend className="text-sm font-semibold leading-snug text-foreground">
                      {L("1. Có xác nhận được đúng người nộp hồ sơ không?", "1. Can you confirm this is the right applicant?")}
                    </legend>
                    <div className="space-y-1.5 pt-0.5" role="radiogroup">
                      {(
                        [
                          ["unchecked", L("Chưa xác nhận được", "Cannot confirm yet")],
                          ["pass", L("Đúng người", "Confirmed right person")],
                          ["fail", L("Thông tin không khớp", "Information does not match")],
                        ] as const
                      ).map(([val, lbl]) => (
                        <label key={val} className="flex cursor-pointer items-center gap-3 py-0.5 text-sm text-foreground">
                          <input
                            type="radio"
                            name="verify-identity"
                            className="h-4 w-4 shrink-0 accent-foreground"
                            disabled={!canEditReview}
                            checked={identityState === val}
                            onChange={() => setIdentityState(val)}
                          />
                          <span
                            className={cn(
                              identityState === val && "font-medium",
                              identityState === val && val === "pass" && "text-emerald-700 dark:text-emerald-400",
                              identityState === val && val === "fail" && "text-rose-700 dark:text-rose-400",
                            )}
                          >
                            {lbl}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {/* Question 2: Current Lecturer Position */}
                  <fieldset className="space-y-2 border-b border-border pb-4" data-verification-question="position">
                    <legend className="text-sm font-semibold leading-snug text-foreground">
                      {L("2. Đang là giảng viên tại đơn vị khai báo?", "2. Currently a Lecturer at the declared institution?")}
                    </legend>
                    <div className="space-y-1.5 pt-0.5" role="radiogroup">
                      {(
                        [
                          ["unchecked", L("Chưa xác nhận được", "Cannot confirm yet")],
                          ["pass", L("Đã xác nhận", "Confirmed")],
                          ["fail", L("Thông tin không khớp", "Information does not match")],
                        ] as const
                      ).map(([val, lbl]) => (
                        <label key={val} className="flex cursor-pointer items-center gap-3 py-0.5 text-sm text-foreground">
                          <input
                            type="radio"
                            name="verify-position"
                            className="h-4 w-4 shrink-0 accent-foreground"
                            disabled={!canEditReview}
                            checked={positionState === val}
                            onChange={() => setPositionState(val)}
                          />
                          <span
                            className={cn(
                              positionState === val && "font-medium",
                              positionState === val && val === "pass" && "text-emerald-700 dark:text-emerald-400",
                              positionState === val && val === "fail" && "text-rose-700 dark:text-rose-400",
                            )}
                          >
                            {lbl}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {/* Optional Message to Lecturer / Mentor (shared across Approve email, More info, Reject) */}
                  <div className="space-y-1.5 border-b border-border pb-4" data-verification-field="applicant-message">
                    <label className="block space-y-1.5">
                      <span className="text-sm font-semibold text-foreground">
                        {L("Lời nhắn gửi giảng viên", "Message to lecturer")}{" "}
                        <span className="font-normal text-muted-foreground">{L("(tùy chọn)", "(optional)")}</span>
                      </span>
                      <textarea
                        rows={2}
                        maxLength={1000}
                        className={inputBase}
                        disabled={!canEditReview}
                        value={applicantMessage}
                        onChange={e => setApplicantMessage(e.target.value)}
                        placeholder={L(
                          "Gửi kèm email khi phê duyệt, hoặc nhập sẵn nội dung khi yêu cầu bổ sung / từ chối…",
                          "Included in the approval email, or pre-filled when requesting info or rejecting…",
                        )}
                      />
                    </label>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      {L(
                        "Hiển thị trong email và thông báo gửi tới giảng viên.",
                        "Sent to the lecturer via email and in-app notification.",
                      )}
                    </p>
                  </div>

                  {/* Gate 1 Readiness Summary */}
                  <div className="space-y-1.5" data-verification-gate="gate-1" aria-live="polite">
                    {gate1Eligible ? (
                      <div className="space-y-1">
                        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{L("Đủ điều kiện mở phê duyệt", "Ready to open approval")}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {L(
                            "Nhấn \"Phê duyệt\" bên dưới để hoàn thiện căn cứ và xác nhận.",
                            "Click \"Approve\" below to complete the basis and confirm.",
                          )}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                          <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span>{L("Chưa thể phê duyệt", "Cannot approve yet")}</span>
                        </p>
                        {policySyncing && gate1MissingReasons.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {L("Đang kiểm tra điều kiện…", "Checking eligibility…")}
                          </p>
                        ) : (
                          <ul className="space-y-1 text-xs text-muted-foreground">
                            {gate1MissingReasons.map(reasonMsg => (
                              <li key={reasonMsg} className="flex items-start gap-1.5">
                                <span aria-hidden="true">–</span>
                                <span>{reasonMsg}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Non-pending / Historical / Revocation View */
                <div className="space-y-4">
                  <h3 className="text-[15px] font-semibold text-foreground">
                    {L("Kết quả xét duyệt", "Review record")}
                  </h3>
                  {Boolean(request.metadata?.approvalAssessment) && (
                    <div className="space-y-1">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("Căn cứ đã ghi nhận", "Recorded verification rationale")}
                      </h4>
                      <p className="whitespace-pre-wrap text-sm text-foreground">
                        {String((request.metadata?.approvalAssessment as { rationale?: string } | undefined)?.rationale ?? "—")}
                      </p>
                    </div>
                  )}
                  {(request.rejectionReason || typeof request.metadata?.applicantMessage === "string") && (
                    <div className="space-y-1">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("Lời nhắn đã gửi giảng viên", "Recorded message sent to lecturer")}
                      </h4>
                      <p className="whitespace-pre-wrap rounded-lg border border-border bg-muted/20 p-3 text-sm text-foreground">
                        {request.rejectionReason ?? String(request.metadata?.applicantMessage ?? "")}
                      </p>
                    </div>
                  )}
                  {!canRevoke && !request.rejectionReason && typeof request.metadata?.applicantMessage !== "string" && !request.metadata?.approvalAssessment && (
                    <p className="text-sm text-muted-foreground">
                      {L("Hồ sơ lịch sử chỉ đọc.", "Read-only historical record.")}
                    </p>
                  )}
                  {canRevoke && (
                    <div className="space-y-3 border-t border-border pt-4" data-verification-section="revoke">
                      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{L("Thu hồi xác minh tư cách giảng viên", "Revoke Lecturer verification")}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {L(
                          "Thu hồi sẽ tắt trạng thái nhận hướng dẫn và quyền giảng viên ngay lập tức, đồng thời bảo toàn lịch sử trước đây.",
                          "Revocation immediately disables mentoring availability and Lecturer privileges while preserving prior history.",
                        )}
                      </p>
                      {submitError && (
                        <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{submitError}</span>
                        </p>
                      )}
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-foreground">
                          {L("Lý do thu hồi gửi người nộp", "Revocation reason (required)")}
                        </span>
                        <textarea
                          rows={3}
                          maxLength={1000}
                          className={inputBase}
                          value={revokeReason}
                          onChange={e => setRevokeReason(e.target.value)}
                          placeholder={L("Nêu rõ lý do thu hồi xác minh (tối thiểu 10 ký tự)…", "State clear revocation reason (at least 10 characters)…")}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">
                          {L("Ghi chú nội bộ (tùy chọn)", "Internal note (optional)")}
                        </span>
                        <textarea
                          rows={2}
                          maxLength={1000}
                          className={inputBase}
                          value={revokeNote}
                          onChange={e => setRevokeNote(e.target.value)}
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* STICKY FOOTER — Three direct actions: Từ chối | Yêu cầu bổ sung | Phê duyệt */}
        {tab === "review" && (
          <footer
            data-verification-section="sticky-footer"
            className="shrink-0 border-t border-border bg-background/95 px-6 py-3 backdrop-blur-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 text-xs text-muted-foreground" aria-live="polite">
                {pending && submitError ? (
                  <span role="alert" className="inline-flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{submitError}</span>
                  </span>
                ) : pending ? (
                  gate1Eligible ? (
                    <span className="font-medium text-emerald-700 dark:text-emerald-400">
                      {L("Đủ điều kiện mở phê duyệt.", "Ready to open approval.")}
                    </span>
                  ) : (
                    <span className="block truncate" title={gate1MissingReasons.join(" · ")}>
                      {gate1MissingReasons[0] ?? L("Hoàn tất kiểm tra để mở phê duyệt.", "Complete checks to enable approval.")}
                    </span>
                  )
                ) : canRevoke ? (
                  <span>
                    {revokeReason.trim().length < 10
                      ? L("Nhập lý do tối thiểu 10 ký tự để thu hồi.", "Enter at least 10 characters to revoke.")
                      : L("Sẵn sàng thu hồi xác minh.", "Ready to revoke verification.")}
                  </span>
                ) : (
                  <span>{L("Hồ sơ ở chế độ chỉ đọc.", "Read-only historical record.")}</span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                {pending ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!canEditReview || decide.isPending}
                      onClick={openRejectDialog}
                      className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-400"
                    >
                      {L("Từ chối", "Reject")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canEditReview || decide.isPending}
                      onClick={openMoreInfoDialog}
                      className="rounded-full px-4"
                    >
                      {L("Yêu cầu bổ sung", "Request info")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={gate1Eligible ? "default" : "secondary"}
                      disabled={!canEditReview || !gate1Eligible || decide.isPending}
                      onClick={openApproveDialog}
                      title={!gate1Eligible ? gate1MissingReasons.join(" · ") : undefined}
                      className={cn(
                        "gap-1.5 rounded-full px-4",
                        gate1Eligible
                          ? "bg-emerald-600 text-white hover:bg-emerald-700"
                          : "border border-border bg-muted text-muted-foreground opacity-90",
                      )}
                    >
                      {!gate1Eligible && <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>{L("Phê duyệt", "Approve")}</span>
                    </Button>
                  </>
                ) : canRevoke ? (
                  <>
                    <Button type="button" variant="ghost" size="sm" onClick={onDone}>
                      {L("Đóng", "Close")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={revoke.isPending || revokeReason.trim().length < 10}
                      onClick={() => void handleRevoke()}
                    >
                      {revoke.isPending
                        ? L("Đang thu hồi…", "Revoking…")
                        : L("Thu hồi xác minh", "Revoke verification")}
                    </Button>
                  </>
                ) : (
                  <Button type="button" variant="ghost" size="sm" onClick={onDone}>
                    {L("Đóng", "Close")}
                  </Button>
                )}
              </div>
            </div>
          </footer>
        )}
      </div>

      {/* Gate 2 Approve Dialog */}
      <LecturerApproveDialog
        open={activeDialog === "approve"}
        onOpenChange={open => { if (!open) setActiveDialog(null); }}
        isVi={isVi}
        applicantName={claimedName}
        institutionName={institutionName}
        positionTitle={positionTitle}
        officialSources={reviewableSources.filter(source => officialSourceIds.includes(source.id)).map(source => ({
          id: source.id, label: source.fileName || evidenceTypeLabel(source.type), reference: source.reference,
        }))}
        isInstitutionalEmailMethod={isInstitutionalEmailMethod}
        mailboxCheckFailed={mailboxCheckFailed}
        institutionalEmail={institutionalEmail}
        applicantLink={applicantLink}
        onApplicantLinkChange={val => { setApplicantLinkTouched(true); setApplicantLink(val); }}
        linkageReference={linkageReference}
        onLinkageReferenceChange={val => { setLinkageReferenceTouched(true); setLinkageReference(val); }}
        linkageSourceId={linkageSourceId}
        onLinkageSourceIdChange={setLinkageSourceId}
        applicantMessage={applicantMessage}
        note={internalNote}
        existingLinkageEvidence={existingLinkage}
        gate1Eligible={gate1Eligible}
        approveEligible={approveEligible}
        policySyncing={policySyncing}
        policyError={policy.isError}
        onRetryPolicy={() => void policy.refetch()}
        remainingBlockerMessages={remainingGate2Messages}
        submitError={submitError}
        isSubmitting={decide.isPending}
        onConfirmApprove={() => void submitDecision("approve")}
      />

      {/* Request More Info / Reject Dialog */}
      {(activeDialog === "more_info" || activeDialog === "reject") && (
        <LecturerFeedbackDialog
          mode={activeDialog}
          open
          onOpenChange={open => { if (!open) setActiveDialog(null); }}
          isVi={isVi}
          reason={activeDialog === "more_info" ? moreInfoReason : rejectReason}
          onReasonChange={activeDialog === "more_info" ? setMoreInfoReason : setRejectReason}
          note={internalNote}
          onNoteChange={setInternalNote}
          submitError={submitError}
          isSubmitting={decide.isPending}
          onSubmit={() => void submitDecision(activeDialog)}
        />
      )}
    </div>
  );
}
