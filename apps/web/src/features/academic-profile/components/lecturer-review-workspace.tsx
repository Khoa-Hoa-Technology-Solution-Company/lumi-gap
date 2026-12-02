import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileImage,
  FileText,
  Globe,
  History,
  Link2,
  Loader2,
  Mail,
  MinusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  AcademicVerificationDecision,
  AcademicVerificationSource,
  AdminAcademicVerificationItem,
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

const PdfPreview = lazy(() => import("./private-evidence-pdf-preview"));

type TriState = "unchecked" | "pass" | "fail";

interface PreviewEntry {
  blob: Blob;
  url: string;
  mime: string;
}

const inputBase =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

const POLICY_LABELS: Record<string, [string, string]> = {
  PENDING_CURRENT_REVISION: ["Đúng phiên bản đang chờ duyệt", "Pending, current revision"],
  DIFFERENT_REVIEWER: ["Người duyệt khác người nộp", "Reviewer differs from applicant"],
  ACTIVE_VERIFIED_ACCOUNT: ["Tài khoản hoạt động & email đã xác minh", "Active account with verified email"],
  ACTIVE_INSTITUTION: ["Đơn vị công tác đang hoạt động", "Institution is active"],
  INSTITUTION_MAILBOX_VERIFIED: ["Email tổ chức & tên miền hợp lệ", "Verified institutional email & domain"],
  CLAIM_UNCHANGED: ["Hồ sơ khai báo chưa thay đổi", "Submitted claim is unchanged"],
  SUPPORTED_REQUEST: ["Hồ sơ có dữ liệu & phương thức hợp lệ", "Supported verification method"],
  EVIDENCE_AVAILABLE: ["Minh chứng còn khả dụng", "Submitted evidence is available"],
  ASSESSMENT_REQUIRED: ["Hoàn thành xác minh và căn cứ phê duyệt", "Complete verification assessment"],
  INSTITUTION_EVIDENCE_REQUIRED: ["Chọn ít nhất 1 nguồn chính thức đã đối chiếu", "Select at least one official source"],
  INSTITUTION_SOURCE_UNCONFIRMED: ["Xác nhận nguồn minh chứng chính thức đạt yêu cầu", "Confirm official evidence source passes"],
  RELIABLE_INSTITUTION_SOURCE_REQUIRED: ["Nguồn đã chọn cần được đánh giá Hợp lệ", "Selected source must be assessed as Valid"],
  SOURCE_REVIEW_REQUIRED: ["Đánh giá từng nguồn minh chứng đã nộp", "Assess every submitted evidence source"],
  SOURCE_UNAVAILABLE: ["Minh chứng không còn khả dụng để đối chiếu", "Evidence is unavailable"],
  INSTITUTION_DOMAIN_UNCONFIRMED: ["Xác nhận tên miền trang web thuộc đơn vị", "Confirm institution controls website domain"],
  INSTITUTION_SOURCE_INVALID: ["Liên kết không thuộc nguồn đơn vị hợp lệ", "Source URL is not a valid institutional link"],
  APPLICANT_LINK_NOT_ESTABLISHED: ["Chưa xác minh danh tính người nộp", "Applicant identity is not verified"],
  CURRENT_LECTURER_CLAIM_UNSUPPORTED: ["Chưa xác nhận vị trí giảng viên hiện tại", "Current Lecturer position is not confirmed"],
  MATERIAL_CONTRADICTION_UNRESOLVED: ["Còn mâu thuẫn thông tin chưa được giải quyết", "Unresolved material contradiction"],
  RATIONALE_REQUIRED: ["Nhập giải thích ngắn dựa trên minh chứng", "Provide a short evidence-based rationale"],
  INSTITUTION_MAILBOX_REQUIRED: ["Email tổ chức trong yêu cầu phải còn hiệu lực", "Institutional email must remain verified"],
  INDEPENDENT_LINKAGE_REFERENCE_REQUIRED: ["Nhập URL hồ sơ chính thức hoặc email đơn vị đã đối chiếu", "Provide an independently checked official URL or institution email"],
  EXISTING_LINKAGE_EVIDENCE_REQUIRED: ["Chọn minh chứng đáng tin cậy đã lưu của tài khoản", "Select an existing trusted linkage record"],
  EVIDENCE_SCOPE_MISMATCH: ["Minh chứng không khớp phiên bản hiện tại", "Evidence scope mismatch"],
};

function safeHostname(reference?: string): string | null {
  if (!reference) return null;
  try {
    return new URL(reference).hostname;
  } catch {
    return null;
  }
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
    (code: string) => POLICY_LABELS[code]?.[isVi ? 0 : 1] ?? L("Cần tải lại để kiểm tra điều kiện", "Refresh to verify condition"),
    [isVi, L],
  );

  const { request, profile } = item;
  const tabsId = useId();
  const isInstitutionalEmailMethod = request.verificationMethod === "INSTITUTIONAL_EMAIL_AND_PROFILE";
  const isManualMethod = request.verificationMethod === "MANUAL_INSTITUTIONAL_EVIDENCE";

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
            tone: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
          };
        case "NEEDS_MORE_INFORMATION":
          return {
            label: L("Cần bổ sung", "Needs info"),
            tone: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
          };
        case "REJECTED":
          return {
            label: L("Đã từ chối", "Rejected"),
            tone: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
          };
        case "INVALIDATED":
          return {
            label: L("Đã thu hồi / Hết hiệu lực", "Invalidated"),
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

  const methodLabel = useMemo(() => {
    if (isInstitutionalEmailMethod) return L("Email tổ chức & hồ sơ chính thức", "Institutional email & official profile");
    if (isManualMethod) return L("Minh chứng tổ chức thủ công", "Manual institutional evidence");
    return request.verificationMethod?.replaceAll("_", " ") ?? L("Hồ sơ lịch sử", "Legacy request");
  }, [isInstitutionalEmailMethod, isManualMethod, request.verificationMethod, L]);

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
    mailboxSource?.reference ?? request.metadata?.institutionalEmail ?? profile.affiliation?.institutionalEmail ?? "",
  );
  const additionalNote = typeof request.metadata?.additionalNote === "string" ? request.metadata.additionalNote.trim() : "";

  const reviewableSources = useMemo(
    () => (request.sources ?? []).filter(s => s.slot !== 0),
    [request.sources],
  );

  const [tab, setTab] = useState<"review" | "history">("review");
  const [activeSourceIdx, setActiveSourceIdx] = useState(0);
  const activeSource = reviewableSources[activeSourceIdx] ?? reviewableSources[0] ?? null;

  // Verification 4-row table state (tri-state, NEVER defaults to pass)
  const [tableState, setTableState] = useState<{
    source: TriState;
    identity: TriState;
    position: TriState;
    conflicts: TriState;
  }>({
    source: "unchecked",
    identity: "unchecked",
    position: "unchecked",
    conflicts: "unchecked",
  });

  // Verification basis & evidence checks
  const [institutionSourceIds, setInstitutionSourceIds] = useState<string[]>([]);
  const [applicantLink, setApplicantLink] = useState<LecturerApprovalAssessment["applicantLink"]>(
    isInstitutionalEmailMethod ? "VERIFIED_INSTITUTIONAL_MAILBOX" : "TRUSTED_INSTITUTION_RECORD",
  );
  const [linkageReference, setLinkageReference] = useState("");
  const [linkageSourceId, setLinkageSourceId] = useState<string | undefined>(undefined);
  const [rationale, setRationale] = useState("");
  const [checks, setChecks] = useState<NonNullable<AcademicVerificationDecision["evidenceChecks"]>>(() =>
    (request.sources ?? []).map(s => ({
      id: s.id,
      status: s.status,
      note: s.reviewerNote ?? undefined,
      institutionDomainConfirmed: s.urlTrustStatus === "ADMIN_VALIDATED" ? true : undefined,
    })),
  );

  // Decision state — NEVER pre-select Approve!
  const [mode, setMode] = useState<AcademicVerificationDecision["decision"] | null>(null);
  const [approveConfirmed, setApproveConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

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
          [cacheKey]: L("Không thể tải bản xem trước minh chứng. Thử tải lại.", "Could not load private evidence preview. Retry."),
        }));
      } finally {
        setLoadingPreviews(prev => ({ ...prev, [cacheKey]: false }));
      }
    },
    [request.id, request.evidenceMimeType, L],
  );

  // Auto-load document preview for active source (or legacy file) when viewing review tab
  useEffect(() => {
    if (tab !== "review") return;
    if (activeSource?.documentAvailable) {
      void loadEvidencePreview(activeSource.id, activeSource);
    } else if (!request.sources?.length && request.evidenceFileName) {
      void loadEvidencePreview("legacy", undefined);
    }
  }, [tab, activeSource, request.sources?.length, request.evidenceFileName, loadEvidencePreview]);

  // Build authoritative approval draft (synced 1:1 with both assessment & checklist)
  const approvalDraft: AcademicVerificationDecision = useMemo(() => {
    const assessment: LecturerApprovalAssessment = {
      institutionSourceIds,
      applicantLink,
      linkageSourceId: applicantLink === "EXISTING_TRUSTED_EVIDENCE" ? linkageSourceId : undefined,
      linkageReference:
        applicantLink === "TRUSTED_INSTITUTION_RECORD" || applicantLink === "INSTITUTION_CONTACT"
          ? linkageReference.trim() || undefined
          : undefined,
      applicantLinked: tableState.identity === "pass",
      currentLecturerClaimSupported: tableState.position === "pass",
      noMaterialContradiction: tableState.conflicts === "pass",
      rationale: rationale.trim(),
    };
    const checklist: LecturerReviewChecklist = {
      institutionControlled: tableState.source === "pass",
      identityMatches: tableState.identity === "pass",
      identityBound: tableState.identity === "pass",
      institutionMatches: tableState.position === "pass",
      currentPositionConfirmed: tableState.position === "pass",
      noConflicts: tableState.conflicts === "pass",
      independentEvidence: isInstitutionalEmailMethod
        ? tableState.source === "pass" && tableState.identity === "pass"
        : tableState.identity === "pass" &&
          (applicantLink === "EXISTING_TRUSTED_EVIDENCE"
            ? Boolean(linkageSourceId)
            : Boolean(linkageReference.trim())),
    };
    return {
      decision: "approve",
      expectedRevision: request.revision ?? 1,
      assessment,
      checklist,
      evidenceChecks: checks.map(c => ({
        id: c.id,
        status: c.status,
        ...(c.note?.trim() ? { note: c.note.trim() } : {}),
        ...(c.institutionDomainConfirmed ? { institutionDomainConfirmed: true } : {}),
      })),
    };
  }, [
    institutionSourceIds,
    applicantLink,
    linkageSourceId,
    linkageReference,
    tableState,
    rationale,
    isInstitutionalEmailMethod,
    request.revision,
    checks,
  ]);

  const serializedDraft = JSON.stringify(approvalDraft);
  const [settledDraft, setSettledDraft] = useState(serializedDraft);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledDraft(serializedDraft), 250);
    return () => window.clearTimeout(timer);
  }, [serializedDraft]);

  const policy = useQuery({
    queryKey: ["academic-verifications", request.id, "assessment", settledDraft],
    queryFn: () => academicProfileApi.assess(request.id, JSON.parse(settledDraft)),
    enabled: pending && tab === "review",
    retry: false,
  });

  // Reset confirmation whenever approval eligibility changes or mode changes
  useEffect(() => {
    if (!policy.data?.eligible || mode !== "approve") {
      setApproveConfirmed(false);
    }
  }, [policy.data?.eligible, mode]);

  const decide = useDecideAcademicVerification();
  const revoke = useRevokeAcademicVerification();

  const updateCheck = (
    id: string,
    patch: Partial<NonNullable<AcademicVerificationDecision["evidenceChecks"]>[number]>,
  ) => {
    setChecks(rows => rows.map(row => (row.id === id ? { ...row, ...patch } : row)));
    if (patch.status && patch.status !== "VALID") {
      setInstitutionSourceIds(ids => ids.filter(existing => existing !== id));
    }
  };

  const toggleReliedSource = (sourceId: string, checked: boolean) => {
    setInstitutionSourceIds(prev =>
      checked ? (prev.includes(sourceId) ? prev : [...prev, sourceId]) : prev.filter(id => id !== sourceId),
    );
  };

  const uniqueBlockerCodes = useMemo(
    () => [...new Set((policy.data?.blockers ?? []).map(b => b.code))],
    [policy.data?.blockers],
  );

  const policySyncing = settledDraft !== serializedDraft || policy.isFetching;
  const approveEligible = Boolean(policy.data?.eligible) && !policySyncing && !policy.isError;

  const canSubmit = useMemo(() => {
    if (!pending || decide.isPending || !mode) return false;
    if (mode === "approve") return approveEligible && approveConfirmed;
    return reason.trim().length >= 10;
  }, [pending, decide.isPending, mode, approveEligible, approveConfirmed, reason]);

  async function handleSubmit() {
    if (!mode || !canSubmit) return;
    setError("");
    try {
      const payload: AcademicVerificationDecision =
        mode === "approve"
          ? {
              ...approvalDraft,
              decision: "approve",
              note: note.trim() || undefined,
            }
          : {
              decision: mode,
              expectedRevision: request.revision ?? 1,
              reason: reason.trim(),
              note: note.trim() || undefined,
              evidenceChecks: approvalDraft.evidenceChecks,
            };
      await decide.mutateAsync({ requestId: request.id, input: payload });
      onDone();
    } catch (failure) {
      setError(
        (failure as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ??
          L("Không thể lưu quyết định. Tải lại nếu hồ sơ đã thay đổi.", "Could not save decision. Refresh if the claim changed."),
      );
    }
  }

  async function handleRevoke() {
    if (!canRevoke || revoke.isPending || reason.trim().length < 10) return;
    setError("");
    try {
      await revoke.mutateAsync({
        requestId: request.id,
        input: { reason: reason.trim(), note: note.trim() || undefined },
      });
      onDone();
    } catch (failure) {
      setError(
        (failure as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message ??
          L("Không thể thu hồi xác minh. Thử lại.", "Could not revoke verification. Try again."),
      );
    }
  }

  // Automated technical checks view model (never fakes PASS)
  const automatedRows = useMemo(() => {
    const checkMap = new Map((policy.data?.technicalChecks ?? []).map(c => [c.code, c.passed]));
    const hasLoaded = Boolean(policy.data) && !policy.isError;
    const stateOf = (code: string): "pass" | "fail" | "loading" => {
      if (!hasLoaded) return "loading";
      return checkMap.get(code) === true ? "pass" : "fail";
    };
    const pendingAndDiff =
      !hasLoaded
        ? "loading"
        : checkMap.get("PENDING_CURRENT_REVISION") === true && checkMap.get("DIFFERENT_REVIEWER") === true
          ? "pass"
          : "fail";

    return [
      {
        key: "account",
        label: L("Tài khoản hoạt động & email xác minh", "Active account & verified email"),
        detail: item.accountEmail ?? "—",
        state: pending ? stateOf("ACTIVE_VERIFIED_ACCOUNT") : item.accountActive !== false && item.accountEmailVerified ? "pass" : "fail",
      },
      {
        key: "inst-email",
        label: L("Email tổ chức & tên miền", "Institutional email & domain"),
        detail: isInstitutionalEmailMethod
          ? institutionalEmail || L("Thiếu email tổ chức", "Missing institutional email")
          : L("Không áp dụng (minh chứng thủ công)", "Not applicable (manual evidence)"),
        state: !isInstitutionalEmailMethod
          ? ("na" as const)
          : pending
            ? stateOf("INSTITUTION_MAILBOX_VERIFIED")
            : institutionalEmail
              ? ("pass" as const)
              : ("fail" as const),
      },
      {
        key: "claim",
        label: L("Hồ sơ khai báo chưa thay đổi", "Submitted claim unchanged"),
        detail: `${positionTitle} · ${institutionName}`,
        state: pending ? stateOf("CLAIM_UNCHANGED") : ("na" as const),
      },
      {
        key: "evidence",
        label: L("Minh chứng còn khả dụng", "Evidence still available"),
        detail:
          reviewableSources.length > 0
            ? L(`${reviewableSources.length} nguồn đính kèm`, `${reviewableSources.length} submitted source(s)`)
            : L("Không có nguồn minh chứng chuẩn", "No standard evidence sources"),
        state: pending
          ? stateOf("EVIDENCE_AVAILABLE")
          : reviewableSources.some(s => Boolean(s.reference || s.documentAvailable))
            ? ("pass" as const)
            : ("fail" as const),
      },
      ...(pending
        ? [
            {
              key: "integrity",
              label: L("Đúng phiên bản & người duyệt hợp lệ", "Current revision & valid reviewer"),
              detail: L(`Phiên bản ${request.revision ?? 1}`, `Revision ${request.revision ?? 1}`),
              state: pendingAndDiff,
            },
          ]
        : []),
    ];
  }, [
    policy.data,
    policy.isError,
    pending,
    item.accountEmail,
    item.accountActive,
    item.accountEmailVerified,
    isInstitutionalEmailMethod,
    institutionalEmail,
    positionTitle,
    institutionName,
    reviewableSources,
    request.revision,
    L,
  ]);

  const mailboxCheckFailed =
    isInstitutionalEmailMethod &&
    Boolean(policy.data) &&
    policy.data?.technicalChecks.some(c => c.code === "INSTITUTION_MAILBOX_VERIFIED" && !c.passed);

  const activeCheck = activeSource ? checks.find(c => c.id === activeSource.id) : undefined;
  const activePreviewKey = activeSource?.id ?? "legacy";
  const activePreview = previews[activePreviewKey];
  const activePreviewLoading = Boolean(loadingPreviews[activePreviewKey]);
  const activePreviewError = previewErrors[activePreviewKey];
  const reqStatus = statusMeta(request.status);

  const sourceStatusTone = (s?: AcademicVerificationSource["status"]) => {
    if (s === "VALID") return "bg-emerald-500";
    if (s === "INVALID") return "bg-rose-500";
    if (s === "INCONCLUSIVE") return "bg-amber-500";
    return "bg-muted-foreground/40";
  };

  const sourceStatusLabel = (s?: AcademicVerificationSource["status"]) => {
    if (s === "VALID") return L("Hợp lệ", "Valid");
    if (s === "INVALID") return L("Không hợp lệ", "Invalid");
    if (s === "INCONCLUSIVE") return L("Chưa đủ", "Inconclusive");
    return L("Chưa kiểm tra", "Unchecked");
  };

  return (
    <div data-no-i18n className="flex min-h-0 flex-1 flex-col bg-background text-foreground">
      {/* HEADER — Compact, appears once */}
      <header className="shrink-0 border-b border-border bg-background px-5 pt-4 pr-14 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            {claimedName}
          </h2>
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
              reqStatus.tone,
            )}
          >
            {reqStatus.label}
          </span>
          {(request.revision ?? 1) > 1 && (
            <span className="inline-flex items-center rounded-full border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {L(`Lần nộp ${request.revision}`, `Revision ${request.revision}`)}
            </span>
          )}
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground sm:text-[13px]">
          <span className="font-medium text-foreground">{positionTitle || L("Giảng viên", "Lecturer")}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {institutionName || L("Chưa khai báo đơn vị", "No institution")}
            {department ? ` (${department})` : ""}
          </span>
          <span aria-hidden="true">·</span>
          <span>{methodLabel}</span>
        </p>

        {/* Two flat underline tabs: Xét duyệt | Lịch sử */}
        <div
          className="mt-3 flex items-center gap-6"
          role="tablist"
          aria-label={L("Khu vực xét duyệt hồ sơ", "Verification review sections")}
        >
          {(
            [
              ["review", L("Xét duyệt", "Review")],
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
          className="shrink-0 border-b border-border bg-muted/50 px-5 py-2 text-xs text-muted-foreground sm:px-6"
        >
          {L(
            "Tài khoản hiện không hoạt động. Hồ sơ chỉ hiển thị ở chế độ tra cứu lịch sử.",
            "This account is inactive. The request is retained as read-only history.",
          )}
        </div>
      )}

      {/* TAB PANEL */}
      <div
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${tab}`}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {tab === "history" ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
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
                              {L(`Lần nộp ${entry.revision ?? 1}`, `Revision ${entry.revision ?? 1}`)}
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
                            {L("Xem lần gửi này", "Inspect revision")}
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
          /* TWO-COLUMN 55/45 SPLIT WORKSPACE — Independent scrolling on desktop */
          <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] lg:overflow-hidden">
            {/* LEFT COLUMN (55%) — Hồ sơ & Minh chứng */}
            <section
              aria-label={L("Hồ sơ và minh chứng", "Applicant dossier and evidence")}
              className="min-w-0 space-y-5 border-b border-border px-5 py-5 sm:px-6 lg:overflow-y-auto lg:border-r lg:border-b-0"
            >
              {/* Declared Contact & Submission Details — Flat key-value, zero header duplication */}
              <div className="space-y-2.5 border-b border-border pb-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {L("Thông tin liên hệ & hồ sơ nộp", "Contact & submission details")}
                </h3>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">{L("Email tài khoản", "Account email")}</dt>
                    <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-medium text-foreground [overflow-wrap:anywhere]">
                      <span>{item.accountEmail ?? "—"}</span>
                      {item.accountEmailVerified ? (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          {L("Đã xác minh", "Verified")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-400">
                          <XCircle className="h-3 w-3" aria-hidden="true" />
                          {L("Chưa xác minh", "Unverified")}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{L("Email tổ chức", "Institutional email")}</dt>
                    <dd className="mt-0.5 font-medium text-foreground [overflow-wrap:anywhere]">
                      {institutionalEmail ? (
                        <span className="inline-flex items-start gap-1.5">
                          <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span>{institutionalEmail}</span>
                        </span>
                      ) : (
                        <span className="font-normal text-muted-foreground">
                          {L("Không sử dụng trong hồ sơ này", "Not provided for this request")}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{L("Thời điểm nộp", "Submitted at")}</dt>
                    <dd className="mt-0.5 font-medium text-foreground tabular-nums">
                      {new Date(request.submittedAt).toLocaleString(language)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{L("Khoa / Bộ môn & phiên bản", "Department & revision")}</dt>
                    <dd className="mt-0.5 font-medium text-foreground">
                      {department ? `${department} · ` : ""}
                      {L(`Phiên bản ${request.revision ?? 1}`, `Revision ${request.revision ?? 1}`)}
                    </dd>
                  </div>
                </dl>
                {additionalNote && (
                  <p className="border-l-2 border-border pl-3 text-xs leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground">{L("Ghi chú người nộp:", "Applicant note:")}</span>{" "}
                    {additionalNote}
                  </p>
                )}
              </div>

              {/* Evidence List & Direct Preview */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {L("Minh chứng đính kèm", "Submitted evidence")}
                    {reviewableSources.length > 0 ? ` (${reviewableSources.length})` : ""}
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

                {/* Multi-source selector strip */}
                {reviewableSources.length > 1 && (
                  <div className="flex flex-wrap gap-1.5" role="list" aria-label={L("Danh sách minh chứng", "Evidence list")}>
                    {reviewableSources.map((src, idx) => {
                      const isSelected = idx === activeSourceIdx;
                      const srcCheck = checks.find(c => c.id === src.id);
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
                          <span className="max-w-[180px] truncate">
                            {src.customEvidenceName ?? src.fileName ?? evidenceTypeLabel(src.type)}
                          </span>
                          <span
                            className={cn("h-2 w-2 shrink-0 rounded-full", sourceStatusTone(srcCheck?.status ?? src.status))}
                            title={sourceStatusLabel(srcCheck?.status ?? src.status)}
                          />
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Active Evidence Surface */}
                {activeSource ? (
                  <div className="space-y-3" data-verification-evidence={activeSource.id}>
                    {/* Compact source header bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border py-2.5">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground break-words">
                            {activeSource.customEvidenceName ?? activeSource.fileName ?? evidenceTypeLabel(activeSource.type)}
                          </span>
                          {(activeSource.customEvidenceName || activeSource.fileName) && (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                              {evidenceTypeLabel(activeSource.type)}
                            </span>
                          )}
                          {activeSource.urlTrustStatus && (
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[11px] font-medium",
                                activeSource.urlTrustStatus === "PENDING_ADMIN_VALIDATION"
                                  ? "bg-amber-500/12 text-amber-800 dark:text-amber-300"
                                  : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
                              )}
                            >
                              {activeSource.urlTrustStatus === "PENDING_ADMIN_VALIDATION"
                                ? L("Cần xác nhận tên miền", "Domain needs validation")
                                : L("Tên miền đã đăng ký", "Approved domain")}
                            </span>
                          )}
                        </div>
                        {activeSource.additionalExplanation && (
                          <p className="text-xs text-muted-foreground">{activeSource.additionalExplanation}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {activeSource.reference && (
                          <a
                            href={activeSource.reference}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-primary hover:bg-muted/50"
                          >
                            <span>{L("Mở nguồn chính thức", "Open official source")}</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Direct Preview Area (PDF / Image / Official URL) */}
                    {activeSource.documentAvailable ? (
                      <div className="min-h-[300px] overflow-hidden rounded-lg border border-border bg-muted/20 p-3">
                        {activePreviewLoading && !activePreview ? (
                          <div className="flex h-[300px] flex-col items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
                            <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
                            <span>{L("Đang tải bản xem trước tài liệu riêng tư…", "Loading private document preview…")}</span>
                          </div>
                        ) : activePreviewError ? (
                          <div className="flex h-[240px] flex-col items-center justify-center gap-3 text-center">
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
                                className="max-h-[480px] max-w-full rounded object-contain"
                              />
                            </div>
                          ) : (
                            <Suspense
                              fallback={
                                <p role="status" className="py-12 text-center text-xs text-muted-foreground">
                                  {t("Loading…")}
                                </p>
                              }
                            >
                              <PdfPreview blob={activePreview.blob} compact zoomable />
                            </Suspense>
                          )
                        ) : (
                          <div className="flex h-[240px] items-center justify-center">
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
                      <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
                        <div className="flex items-start gap-2.5">
                          <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                          <div className="min-w-0 space-y-1">
                            <p className="text-xs font-medium text-muted-foreground">
                              {L("Tên miền nguồn:", "Source domain:")}{" "}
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
                        {pending && activeSource.urlTrustStatus === "PENDING_ADMIN_VALIDATION" && (
                          <label className="flex items-start gap-2 border-t border-border pt-3 text-xs text-foreground">
                            <input
                              type="checkbox"
                              className="mt-0.5 h-3.5 w-3.5 accent-primary"
                              checked={Boolean(activeCheck?.institutionDomainConfirmed)}
                              onChange={e =>
                                updateCheck(activeSource.id, { institutionDomainConfirmed: e.target.checked })
                              }
                            />
                            <span>
                              {L(
                                "Tôi đã kiểm tra độc lập tên miền này thuộc quyền quản lý chính thức của đơn vị.",
                                "I independently confirmed the institution controls this website domain.",
                              )}
                            </span>
                          </label>
                        )}
                      </div>
                    ) : (
                      <div
                        role="status"
                        className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/8 p-4 text-xs text-amber-900 dark:text-amber-300"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <p>
                          {L(
                            "Tệp minh chứng này không còn khả dụng trên hệ thống (có thể đã hết thời hạn lưu trữ hoặc bị gỡ). Cần yêu cầu người nộp bổ sung nếu muốn phê duyệt.",
                            "This evidence document is no longer available (expired or removed). Request updated evidence before approving.",
                          )}
                        </p>
                      </div>
                    )}

                    {/* Compact Inline Source Assessment Strip */}
                    {pending && (
                      <div className="space-y-2 border-t border-border pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-muted-foreground">
                            {L("Kết quả kiểm tra nguồn này:", "Assessment for this source:")}
                          </span>
                          <div className="inline-flex flex-wrap rounded-lg border border-border bg-muted/30 p-0.5" role="group" aria-label={L("Đánh giá nguồn", "Source assessment")}>
                            {(
                              [
                                ["UNCHECKED", L("Chưa kiểm tra", "Unchecked"), "default"],
                                ["VALID", L("Hợp lệ", "Valid"), "pass"],
                                ["INCONCLUSIVE", L("Chưa đủ", "Inconclusive"), "warn"],
                                ["INVALID", L("Không hợp lệ", "Invalid"), "fail"],
                              ] as const
                            ).map(([val, lbl, tone]) => {
                              const selected = (activeCheck?.status ?? "UNCHECKED") === val;
                              return (
                                <button
                                  key={val}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => updateCheck(activeSource.id, { status: val })}
                                  className={cn(
                                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                                    selected
                                      ? tone === "pass"
                                        ? "bg-emerald-600 text-white"
                                        : tone === "fail"
                                          ? "bg-rose-600 text-white"
                                          : tone === "warn"
                                            ? "bg-amber-600 text-white"
                                            : "bg-background text-foreground shadow-2xs"
                                      : "text-muted-foreground hover:text-foreground",
                                  )}
                                >
                                  {lbl}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={activeCheck?.note ?? ""}
                          maxLength={500}
                          onChange={e => updateCheck(activeSource.id, { note: e.target.value })}
                          placeholder={L("Ghi chú ngắn cho nguồn này (nội bộ, tùy chọn)…", "Short internal note for this source (optional)…")}
                          className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      </div>
                    )}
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
                      <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                        <p className="text-xs font-medium text-foreground">{request.evidenceFileName}</p>
                        {activePreviewLoading && !activePreview ? (
                          <p role="status" className="text-xs text-muted-foreground">
                            {L("Đang tải bản xem trước…", "Loading preview…")}
                          </p>
                        ) : activePreview ? (
                          activePreview.mime.startsWith("image/") ? (
                            <img src={activePreview.url} alt={L("Minh chứng riêng tư", "Private evidence")} className="max-h-[400px] max-w-full rounded" />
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
                            "Hồ sơ theo định dạng cũ. Yêu cầu người nộp bổ sung minh chứng mới trước khi phê duyệt.",
                            "Legacy request format. Request updated evidence before approval.",
                          )
                        : L(
                            "Hồ sơ lịch sử chỉ đọc. Thông tin đơn vị và vai trò được cập nhật trực tiếp trên hồ sơ cá nhân.",
                            "Historical read-only request. Role and affiliation are managed on the academic profile.",
                          )}
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* RIGHT COLUMN (45%) — Xác minh & Quyết định */}
            <section
              aria-label={L("Xác minh và quyết định", "Verification and decision")}
              className="min-w-0 space-y-6 px-5 py-5 sm:px-6 lg:overflow-y-auto"
            >
              {/* A. Automated Checks — Always visible, Read-only */}
              <div className="space-y-2.5" data-verification-section="automated-checks">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {L("A. Kiểm tra tự động", "A. Automated checks")}
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    {L("Chỉ đọc · Dữ liệu hệ thống", "Read-only · Live system")}
                  </span>
                </div>
                {pending && policy.isError ? (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/8 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                  >
                    <span>{L("Không thể kiểm tra điều kiện hệ thống.", "Could not check approval eligibility.")}</span>
                    <button type="button" className="font-semibold underline" onClick={() => void policy.refetch()}>
                      {t("Retry")}
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-border rounded-lg border border-border bg-muted/15 text-xs">
                    {automatedRows.map(row => (
                      <li key={row.key} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <p className="font-medium text-foreground">{row.label}</p>
                          <p className="truncate text-[11px] text-muted-foreground">{row.detail}</p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 font-medium">
                          {row.state === "pass" ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {L("Đạt", "Pass")}
                            </span>
                          ) : row.state === "fail" ? (
                            <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              {L("Không đạt", "Fail")}
                            </span>
                          ) : row.state === "na" ? (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              {L("Không áp dụng", "N/A")}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              {L("Đang kiểm tra", "Checking")}
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Pending Lecturer Review Sections B, C, D */}
              {pending ? (
                <>
                  {/* B. Admin Verification Table (4 compact rows, direct tri-state controls) */}
                  <div className="space-y-2.5" data-verification-section="admin-table">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("B. Nội dung cần admin xác minh", "B. Admin verification checks")}
                      </h3>
                      {(mode === "more_info" || mode === "reject") && (
                        <span className="text-[11px] text-muted-foreground">
                          {L("Không bắt buộc cho quyết định này", "Not required for this decision")}
                        </span>
                      )}
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2">{L("Điều kiện", "Condition")}</th>
                            <th className="px-3 py-2 text-right">{L("Kết quả", "Result")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {(
                            [
                              {
                                key: "source" as const,
                                title: L("Nguồn minh chứng chính thức", "Official evidence source"),
                                desc: L("Thuộc đơn vị quản lý, hợp lệ và còn hiệu lực", "Institution-controlled, valid and current"),
                                labels: [L("Chưa kiểm tra", "Unchecked"), L("Đạt", "Pass"), L("Không đạt", "Fail")] as const,
                              },
                              {
                                key: "identity" as const,
                                title: L("Danh tính người nộp", "Applicant identity"),
                                desc: L("Tài khoản gắn đúng với cá nhân trong minh chứng", "Account matches and binds to the named person"),
                                labels: [L("Chưa xác minh", "Unverified"), L("Đạt", "Pass"), L("Không đạt", "Fail")] as const,
                              },
                              {
                                key: "position" as const,
                                title: L("Vị trí giảng viên hiện tại", "Current Lecturer position"),
                                desc: L("Đang giữ vị trí giảng viên tại đúng đơn vị khai báo", "Current Lecturer role at the declared institution"),
                                labels: [L("Chưa xác minh", "Unverified"), L("Đạt", "Pass"), L("Không đạt", "Fail")] as const,
                              },
                              {
                                key: "conflicts" as const,
                                title: L("Mâu thuẫn thông tin", "Information conflicts"),
                                desc: L("Không có dữ liệu trái ngược chưa giải quyết", "No unresolved contradictory evidence"),
                                labels: [L("Chưa kiểm tra", "Unchecked"), L("Không có", "None"), L("Chưa giải quyết", "Unresolved")] as const,
                              },
                            ] as const
                          ).map(row => {
                            const current = tableState[row.key];
                            return (
                              <tr key={row.key} data-verification-row={row.key} className="align-middle">
                                <td className="px-3 py-2.5 pr-2">
                                  <p className="font-medium text-foreground">{row.title}</p>
                                  <p className="mt-0.5 text-[11px] text-muted-foreground">{row.desc}</p>
                                </td>
                                <td className="px-3 py-2.5 pl-2 text-right">
                                  <div
                                    className="inline-flex rounded-md border border-border bg-muted/30 p-0.5"
                                    role="group"
                                    aria-label={row.title}
                                  >
                                    {(
                                      [
                                        ["unchecked", row.labels[0]],
                                        ["pass", row.labels[1]],
                                        ["fail", row.labels[2]],
                                      ] as const
                                    ).map(([val, lbl]) => {
                                      const active = current === val;
                                      return (
                                        <button
                                          key={val}
                                          type="button"
                                          aria-pressed={active}
                                          onClick={() => setTableState(prev => ({ ...prev, [row.key]: val }))}
                                          className={cn(
                                            "whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition-colors",
                                            active
                                              ? val === "pass"
                                                ? "bg-emerald-600 text-white"
                                                : val === "fail"
                                                  ? "bg-rose-600 text-white"
                                                  : "bg-background text-foreground shadow-2xs"
                                              : "text-muted-foreground hover:text-foreground",
                                          )}
                                        >
                                          {lbl}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* C. Verification Basis — Adaptive to verification method, hidden when More Info / Reject selected */}
                  {mode !== "more_info" && mode !== "reject" && (
                    <div className="space-y-3.5 border-t border-border pt-4" data-verification-section="verification-basis">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("C. Căn cứ xác minh", "C. Verification basis")}
                      </h3>

                      {/* 1. Official sources relied upon */}
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-foreground">
                          {L("Nguồn chính thức đã đối chiếu", "Official sources relied upon")}
                        </span>
                        {reviewableSources.length === 0 ? (
                          <p className="text-xs text-amber-700 dark:text-amber-300">
                            {L("Không có nguồn minh chứng chính thức để chọn.", "No official sources available to select.")}
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {reviewableSources.map(src => {
                              const checked = institutionSourceIds.includes(src.id);
                              const srcStatus = checks.find(c => c.id === src.id)?.status ?? src.status;
                              return (
                                <label
                                  key={src.id}
                                  className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-border px-2.5 py-2 text-xs hover:bg-muted/30"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <input
                                      type="checkbox"
                                      className="h-3.5 w-3.5 accent-primary"
                                      checked={checked}
                                      onChange={e => toggleReliedSource(src.id, e.target.checked)}
                                    />
                                    <span className="truncate font-medium text-foreground">
                                      {src.customEvidenceName ?? src.fileName ?? evidenceTypeLabel(src.type)}
                                    </span>
                                  </span>
                                  <span
                                    className={cn(
                                      "shrink-0 text-[11px] font-medium",
                                      srcStatus === "VALID"
                                        ? "text-emerald-700 dark:text-emerald-400"
                                        : srcStatus === "INVALID"
                                          ? "text-rose-700 dark:text-rose-400"
                                          : srcStatus === "INCONCLUSIVE"
                                            ? "text-amber-700 dark:text-amber-400"
                                            : "text-muted-foreground",
                                    )}
                                  >
                                    {sourceStatusLabel(srcStatus)}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* 2. Adaptive Applicant Identity Linkage */}
                      <div className="space-y-2">
                        <span className="block text-xs font-medium text-foreground">
                          {L("Cách xác nhận tài khoản thuộc đúng cá nhân", "How account linkage to the person is confirmed")}
                        </span>
                        {isInstitutionalEmailMethod && !mailboxCheckFailed ? (
                          <div className="flex items-center gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                              {L(
                                `Đã liên kết qua email tổ chức xác minh (${institutionalEmail}). Không cần liên hệ đơn vị nếu hồ sơ chính thức đã khớp.`,
                                `Linked via verified institutional email (${institutionalEmail}). No extra institution contact required when official profile matches.`,
                              )}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={L("Phương thức liên kết danh tính", "Identity linkage method")}>
                              {(
                                [
                                  ...(policy.data?.existingLinkageEvidence?.length
                                    ? [["EXISTING_TRUSTED_EVIDENCE", L("Minh chứng đã đối chiếu", "Existing trusted record")] as const]
                                    : []),
                                  ["TRUSTED_INSTITUTION_RECORD", L("Hồ sơ chính thức đã đối chiếu", "Checked official record")] as const,
                                  ["INSTITUTION_CONTACT", L("Liên hệ đơn vị", "Institution contact")] as const,
                                ]
                              ).map(([val, lbl]) => {
                                const selected = applicantLink === val;
                                return (
                                  <button
                                    key={val}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    onClick={() => setApplicantLink(val)}
                                    className={cn(
                                      "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                                      selected
                                        ? "border-primary bg-primary/10 text-primary"
                                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                                    )}
                                  >
                                    {lbl}
                                  </button>
                                );
                              })}
                            </div>

                            {applicantLink === "EXISTING_TRUSTED_EVIDENCE" ? (
                              <select
                                aria-label={L("Chọn minh chứng đáng tin cậy đã có", "Select existing trusted record")}
                                className={inputBase}
                                value={linkageSourceId ?? ""}
                                onChange={e => setLinkageSourceId(e.target.value || undefined)}
                              >
                                <option value="">{L("Chọn bản ghi đã đối chiếu…", "Choose existing record…")}</option>
                                {policy.data?.existingLinkageEvidence?.map(src => (
                                  <option key={src.id} value={src.id}>
                                    {src.type === "TRUSTED_SSO_FACULTY"
                                      ? L("Định danh giảng viên qua SSO đơn vị", "Institution faculty SSO identity")
                                      : src.type === "INSTITUTION_EMPLOYMENT_API"
                                        ? L("Hồ sơ công tác từ hệ thống đơn vị", "Institution employment record")
                                        : L("Đối chiếu đơn vị đã được admin xác nhận", "Previously admin-validated linkage")}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                className={inputBase}
                                maxLength={500}
                                value={linkageReference}
                                onChange={e => setLinkageReference(e.target.value)}
                                placeholder={
                                  applicantLink === "INSTITUTION_CONTACT"
                                    ? L("Email đơn vị đã đối chiếu (vd: phongdaotao@university.edu.vn)", "Institution contact email (e.g. hr@university.edu)")
                                    : L("URL trang hồ sơ chính thức thuộc tên miền đơn vị (https://…)", "Official institutional record URL (https://…)")
                                }
                              />
                            )}
                            <p className="text-[11px] text-muted-foreground">
                              {L(
                                "CV, ORCID tự khai báo, bằng cấp, tên tệp hoặc tên trùng khớp không đủ làm căn cứ xác minh.",
                                "CVs, self-declared ORCID, degrees, filenames or name similarity alone are not sufficient.",
                              )}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* 3. Short evidence-based rationale */}
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-foreground">
                          {L("Giải thích ngắn dựa trên minh chứng", "Short evidence-based rationale")}
                        </span>
                        <textarea
                          rows={2}
                          maxLength={2000}
                          className={inputBase}
                          value={rationale}
                          onChange={e => setRationale(e.target.value)}
                          placeholder={L(
                            "Tóm tắt ngắn nguồn chính thức nào xác nhận đúng người và vị trí giảng viên hiện tại…",
                            "Briefly note which official source confirms the person and current Lecturer position…",
                          )}
                        />
                      </label>
                    </div>
                  )}

                  {/* D. Decision — Direct 3-choice selector, NO default pre-selection */}
                  <div className="space-y-3 border-t border-border pt-4" data-verification-section="decision">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {L("D. Quyết định", "D. Decision")}
                    </h3>
                    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={L("Chọn quyết định xét duyệt", "Select verification decision")}>
                      {(
                        [
                          {
                            value: "approve" as const,
                            label: L("Phê duyệt", "Approve"),
                            icon: CheckCircle2,
                            activeClass: "border-emerald-600 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
                          },
                          {
                            value: "more_info" as const,
                            label: L("Yêu cầu bổ sung", "Request info"),
                            icon: AlertCircle,
                            activeClass: "border-amber-600 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                          },
                          {
                            value: "reject" as const,
                            label: L("Từ chối", "Reject"),
                            icon: XCircle,
                            activeClass: "border-rose-600 bg-rose-500/10 text-rose-800 dark:text-rose-300",
                          },
                        ] as const
                      ).map(option => {
                        const Icon = option.icon;
                        const selected = mode === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            data-decision-option={option.value}
                            onClick={() => {
                              setMode(option.value);
                              setError("");
                            }}
                            className={cn(
                              "flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2.5 text-xs font-semibold transition-colors",
                              selected
                                ? option.activeClass
                                : "border-border bg-background text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                            )}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{option.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Contextual fields based on decision — zero duplicate entry */}
                    {mode === "more_info" && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-foreground">
                          {L("Phản hồi cần bổ sung gửi người nộp", "Applicant-facing feedback (required)")}
                        </span>
                        <textarea
                          rows={3}
                          maxLength={1000}
                          className={inputBase}
                          value={reason}
                          onChange={e => setReason(e.target.value)}
                          placeholder={L(
                            "Nêu cụ thể tài liệu hoặc thông tin cần cập nhật (tối thiểu 10 ký tự)…",
                            "Specify the evidence or detail needed (at least 10 characters)…",
                          )}
                        />
                        <span className="block text-[11px] text-muted-foreground">
                          {L(
                            "Người nộp sẽ cập nhật hồ sơ thành phiên bản mới và quay lại hàng đợi xét duyệt.",
                            "Applicant can supplement evidence as a new revision and return to the review queue.",
                          )}
                        </span>
                      </label>
                    )}

                    {mode === "reject" && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-foreground">
                          {L("Lý do từ chối gửi người nộp", "Applicant-facing rejection reason (required)")}
                        </span>
                        <textarea
                          rows={3}
                          maxLength={1000}
                          className={inputBase}
                          value={reason}
                          onChange={e => setReason(e.target.value)}
                          placeholder={L(
                            "Giải thích rõ tiêu chí chưa đáp ứng theo minh chứng hiện có (tối thiểu 10 ký tự)…",
                            "Explain objectively which requirement is not met (at least 10 characters)…",
                          )}
                        />
                        <span className="block text-[11px] text-muted-foreground">
                          {L(
                            "Kết thúc yêu cầu hiện tại mà không quy kết gian lận; người dùng vẫn sử dụng công cụ nghiên cứu bình thường.",
                            "Closes this request objectively without accusing fraud; ordinary research access remains intact.",
                          )}
                        </span>
                      </label>
                    )}

                    {mode === "approve" && (
                      <div className="space-y-2.5">
                        <label
                          className={cn(
                            "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs transition-colors",
                            approveEligible
                              ? "cursor-pointer border-emerald-500/30 bg-emerald-500/6 text-foreground"
                              : "cursor-not-allowed border-border bg-muted/30 text-muted-foreground",
                          )}
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 h-3.5 w-3.5 accent-emerald-600"
                            disabled={!approveEligible}
                            checked={approveConfirmed}
                            onChange={e => setApproveConfirmed(e.target.checked)}
                          />
                          <span>
                            {L(
                              "Xác nhận phê duyệt tư cách giảng viên dựa trên minh chứng đã kiểm tra. Trạng thái nhận hướng dẫn sẽ không tự động bật.",
                              "Confirm Lecturer verification approval based on checked evidence. Mentoring availability will not be auto-enabled.",
                            )}
                          </span>
                        </label>
                      </div>
                    )}

                    {mode !== null && (
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">
                          {L("Ghi chú nội bộ (chỉ admin xem · tùy chọn)", "Internal admin note (private · optional)")}
                        </span>
                        <textarea
                          rows={2}
                          maxLength={1000}
                          className={inputBase}
                          value={note}
                          onChange={e => setNote(e.target.value)}
                          placeholder={L("Ghi chú riêng cho đội ngũ quản trị nếu cần…", "Optional private note for administrators…")}
                        />
                      </label>
                    )}
                  </div>
                </>
              ) : (
                /* Non-pending / Historical / Revocation View */
                <div className="space-y-4 border-t border-border pt-4">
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
                  {request.rejectionReason && (
                    <div className="space-y-1">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {L("Phản hồi đã gửi người nộp", "Recorded applicant-facing message")}
                      </h4>
                      <p className="whitespace-pre-wrap rounded-lg border border-border bg-muted/20 p-3 text-sm text-foreground">
                        {request.rejectionReason}
                      </p>
                    </div>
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
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-foreground">
                          {L("Lý do thu hồi gửi người nộp", "Revocation reason (required)")}
                        </span>
                        <textarea
                          rows={3}
                          maxLength={1000}
                          className={inputBase}
                          value={reason}
                          onChange={e => setReason(e.target.value)}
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
                          value={note}
                          onChange={e => setNote(e.target.value)}
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* STICKY FOOTER — Always accessible on Review tab */}
        {tab === "review" && (
          <footer
            data-verification-section="sticky-footer"
            className="shrink-0 border-t border-border bg-background/95 px-5 py-3 backdrop-blur-xs sm:px-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Left: Live missing conditions / status */}
              <div className="min-w-0 flex-1 text-xs" aria-live="polite">
                {error ? (
                  <p role="alert" className="flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-400">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </p>
                ) : pending ? (
                  mode === null ? (
                    <p className="text-muted-foreground">
                      {L("Chọn quyết định (Phê duyệt, Yêu cầu bổ sung hoặc Từ chối) để tiếp tục.", "Select a decision (Approve, Request info, or Reject) to continue.")}
                    </p>
                  ) : mode === "approve" ? (
                    policy.isError ? (
                      <p role="alert" className="font-medium text-rose-700 dark:text-rose-400">
                        {L("Chưa kiểm tra được điều kiện duyệt từ máy chủ.", "Could not check approval eligibility.")}{" "}
                        <button type="button" className="underline" onClick={() => void policy.refetch()}>
                          {t("Retry")}
                        </button>
                      </p>
                    ) : policySyncing ? (
                      <p className="text-muted-foreground">
                        {L("Đang kiểm tra điều kiện phê duyệt…", "Checking approval requirements…")}
                      </p>
                    ) : uniqueBlockerCodes.length > 0 ? (
                      <div className="space-y-0.5 text-amber-800 dark:text-amber-300">
                        <p className="font-medium">
                          {L(`Còn ${uniqueBlockerCodes.length} điều kiện chưa đạt để phê duyệt:`, `${uniqueBlockerCodes.length} requirement(s) remaining for approval:`)}
                        </p>
                        <p className="truncate text-[11px]" title={uniqueBlockerCodes.map(policyText).join(" · ")}>
                          {uniqueBlockerCodes.slice(0, 2).map(policyText).join(" · ")}
                          {uniqueBlockerCodes.length > 2 ? ` (+${uniqueBlockerCodes.length - 2})` : ""}
                        </p>
                      </div>
                    ) : !approveConfirmed ? (
                      <p className="font-medium text-emerald-700 dark:text-emerald-400">
                        {L("Đủ điều kiện phê duyệt · Tích xác nhận ở trên để hoàn tất.", "All approval conditions met · Check confirmation above to proceed.")}
                      </p>
                    ) : (
                      <p className="font-medium text-emerald-700 dark:text-emerald-400">
                        {L("Sẵn sàng phê duyệt tư cách giảng viên.", "Ready to approve Lecturer verification.")}
                      </p>
                    )
                  ) : mode === "more_info" ? (
                    reason.trim().length < 10 ? (
                      <p className="text-amber-800 dark:text-amber-300">
                        {L("Nhập nội dung cần người nộp bổ sung (tối thiểu 10 ký tự).", "Enter applicant feedback (at least 10 characters).")}
                      </p>
                    ) : (
                      <p className="font-medium text-foreground">
                        {L("Sẵn sàng gửi yêu cầu bổ sung (không bắt buộc checklist phê duyệt).", "Ready to request more information.")}
                      </p>
                    )
                  ) : reason.trim().length < 10 ? (
                    <p className="text-amber-800 dark:text-amber-300">
                      {L("Nhập lý do từ chối hợp lệ gửi người nộp (tối thiểu 10 ký tự).", "Enter a valid rejection reason (at least 10 characters).")}
                    </p>
                  ) : (
                    <p className="font-medium text-rose-700 dark:text-rose-400">
                      {L("Sẵn sàng từ chối yêu cầu xác minh hiện tại.", "Ready to reject this verification request.")}
                    </p>
                  )
                ) : canRevoke ? (
                  reason.trim().length < 10 ? (
                    <p className="text-muted-foreground">
                      {L("Nhập lý do tối thiểu 10 ký tự nếu cần thu hồi xác minh này.", "Enter at least 10 characters to revoke this verification.")}
                    </p>
                  ) : (
                    <p className="font-medium text-rose-700 dark:text-rose-400">
                      {L("Sẵn sàng thu hồi xác minh tư cách giảng viên.", "Ready to revoke Lecturer verification.")}
                    </p>
                  )
                ) : (
                  <p className="text-muted-foreground">
                    {L("Hồ sơ ở chế độ chỉ đọc.", "Read-only historical record.")}
                  </p>
                )}
              </div>

              {/* Right: Cancel + Decision CTA */}
              <div className="flex shrink-0 items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={onDone}>
                  {L("Đóng", "Close")}
                </Button>
                {pending ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={mode === "reject" ? "destructive" : "default"}
                    disabled={!canSubmit}
                    onClick={() => void handleSubmit()}
                    className={cn(
                      mode === "approve" && "bg-emerald-600 text-white hover:bg-emerald-700",
                      mode === "more_info" && "bg-amber-600 text-white hover:bg-amber-700",
                    )}
                  >
                    {decide.isPending
                      ? L("Đang lưu…", "Saving…")
                      : mode === "approve"
                        ? L("Phê duyệt giảng viên", "Approve Lecturer")
                        : mode === "more_info"
                          ? L("Gửi yêu cầu bổ sung", "Request more info")
                          : mode === "reject"
                            ? L("Xác nhận từ chối", "Confirm rejection")
                            : L("Chọn quyết định", "Select a decision")}
                  </Button>
                ) : canRevoke ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={revoke.isPending || reason.trim().length < 10}
                    onClick={() => void handleRevoke()}
                  >
                    {revoke.isPending
                      ? L("Đang thu hồi…", "Revoking…")
                      : L("Thu hồi xác minh", "Revoke verification")}
                  </Button>
                ) : null}
              </div>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
