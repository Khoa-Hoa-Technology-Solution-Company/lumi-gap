import { MentorReviewFollowUp } from "@/features/reviews/components/mentor-review-follow-up";
import { RevisionResponseText } from "@/features/reviews/components/revision-response-text";
import { useReviewPageNavigation } from "@/features/reviews/hooks/use-review-page-navigation";
import { isMentorReviewReady } from "@/features/reviews/mentor-follow-up-helpers";
import { resolveManuscriptDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock3,
  ExternalLink,
  FileText,
  Info,
  Lightbulb,
  RotateCcw,
  Send,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormRequiredLegend, RequiredMark } from "@/components/ui/required-mark";
import { useReviewRequest, useReviewRequestAction } from "@/features/reviews";
import { useSubmissionRevisions } from "@/features/submissions";
import { submissionsApi } from "@/features/submissions/api/submissions.api";

const ResubmitPdfPreview = lazy(() => import("@/features/academic-profile/components/private-evidence-pdf-preview"));
import { ReviewIntegrityChecklist } from "@/features/reviews/components/review-integrity-checklist";
import { reviewsApi } from "@/features/reviews/api/reviews.api";
import { internalAssessmentLabel } from "@/features/reviews/scientific-review-model";
import { isLumiGapSystemRubric, localizeSystemCriterion } from "@/features/reviews/system-rubric-i18n";
import { formatSubmissionTypeLabel } from "@/features/submissions/submission-review-status";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { feedbackRequiresAction, type FeedbackItemPriority } from "@trend/shared-types";

const SEVERITY_SORT: Record<FeedbackItemPriority, number> = {
  MAJOR: 0,
  MINOR: 1,
  SUGGESTION: 2,
};

const REVISION_STATUS_META: Record<string, { label: string; className: string }> = {
  OPEN: {
    label: "Chưa xử lý",
    className: "border-border bg-muted/60 text-muted-foreground",
  },
  ADDRESSED: {
    label: "Đã xử lý bởi nhóm · Chờ giảng viên xác nhận",
    className: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  ACCEPTED: {
    label: "Giảng viên đã xác nhận",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  REOPENED: {
    label: "Cần chỉnh sửa lại",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
};

const QUICK_RESPONSE_CHIPS = [
  "Đã chỉnh sửa trong bản mới",
  "Đã ghi nhận và bổ sung",
  "Chưa áp dụng (kèm giải thích): ",
];

function severityDisplay(priority: FeedbackItemPriority) {
  if (priority === "MAJOR") {
    return {
      label: "Chỉnh sửa lớn",
      Icon: AlertCircle,
      className: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
    };
  }
  if (priority === "SUGGESTION") {
    return {
      label: "Gợi ý",
      Icon: Lightbulb,
      className: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
    };
  }
  return {
    label: "Chỉnh sửa nhỏ",
    Icon: AlertTriangle,
    className: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
  };
}

const DEFAULT_REVIEW_WINDOW_DAYS = 30; // backend DEFAULT_REVIEW_WINDOW_DAYS, used when a request has no due date

const REQUEST_STATUS_META: Record<string, { label: string; className: string; dot: string }> = {
  REQUESTED: { label: "Chờ giảng viên phản hồi", className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300", dot: "bg-amber-500" },
  ACCEPTED: { label: "Giảng viên đã nhận", className: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300", dot: "bg-blue-500" },
  IN_REVIEW: { label: "Giảng viên đang đánh giá", className: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300", dot: "bg-blue-500" },
  REVISION_REQUESTED: { label: "Cần chỉnh sửa", className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300", dot: "bg-rose-500" },
  RESUBMITTED: { label: "Đã gửi bản chỉnh sửa", className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300", dot: "bg-indigo-500" },
  SUBMITTED: { label: "Đã có góp ý", className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500" },
  COMPLETED: { label: "Đã hoàn tất góp ý", className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500" },
  DECLINED: { label: "Giảng viên đã từ chối", className: "border-border bg-muted/60 text-muted-foreground", dot: "bg-muted-foreground/50" },
  CANCELLED: { label: "Yêu cầu đã hủy", className: "border-border bg-muted/60 text-muted-foreground", dot: "bg-muted-foreground/50" },
};

const REVIEW_MODE_LABELS: Record<string, string> = {
  RUBRIC_ASSESSMENT: "Đánh giá theo thang tiêu chí",
  STRUCTURED_REVIEW: "Phản biện có cấu trúc",
  GUIDED_FEEDBACK: "Góp ý có hướng dẫn",
};

const ASSESSMENT_LABELS: Record<string, string> = {
  STRONG: "Tốt",
  ACCEPTABLE: "Đạt yêu cầu",
  NEEDS_IMPROVEMENT: "Cần cải thiện",
  WEAK: "Chưa đạt",
  NOT_APPLICABLE: "Không áp dụng",
};

export function ReviewRequestDetailPage({ forceReader = false }: { forceReader?: boolean } = {}) {
  const { embedded, param, navigate, href, returnTo } = useReviewPageNavigation();
  const Container = embedded ? "section" : "main";
  const requestId = param("requestId") ?? "";
  const { t, language } = useI18n();
  const currentUser = useAuthStore((state) => state.user);
  const query = useReviewRequest(requestId);
  const actions = useReviewRequestAction();
  const submissionId = query.data?.artifact.submissionId ?? "";
  const revisions = useSubmissionRevisions(submissionId, query.data?.artifact.revisionId);
  const [selectedVersion, setSelectedVersion] = useState("");
  const [selectedVersionBlob, setSelectedVersionBlob] = useState<Blob | null>(null);
  const [selectedVersionBlobLoading, setSelectedVersionBlobLoading] = useState(false);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const responseScope = useRef("");
  const [responseDirty, setResponseDirty] = useState(false);
  const [savingResponses, setSavingResponses] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const detail = query.data;
  const openItems = useMemo(
    () =>
      (detail?.reviews.flatMap((review) => review.requiredRevisions).filter((item) => ["OPEN", "REOPENED"].includes(item.status)) ?? [])
        .sort((a, b) => (SEVERITY_SORT[a.priority] ?? 1) - (SEVERITY_SORT[b.priority] ?? 1)),
    [detail],
  );

  useEffect(() => {
    if (!selectedVersion) {
      const draft = openItems.flatMap((item) => item.responses ?? []).find((response) => response.status === "DRAFT");
      if (draft) setSelectedVersion(draft.submissionRevisionId);
      return;
    }
    const scope = `${requestId}:${selectedVersion}`;
    if (responseScope.current === scope) return;
    responseScope.current = scope;
    setResponses(
      Object.fromEntries(
        openItems.map((item) => [
          item.id,
          item.responses?.find((response) => response.submissionRevisionId === selectedVersion && response.status === "DRAFT")?.responseText ?? "",
        ]),
      ),
    );
    setResponseDirty(false);
  }, [requestId, selectedVersion, openItems]);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (responseDirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [responseDirty]);

  useEffect(() => {
    setSelectedVersionBlob(null);
    if (!submissionId || !selectedVersion || typeof submissionsApi?.revisionBlob !== "function") {
      setSelectedVersionBlobLoading(false);
      return;
    }
    const controller = new AbortController();
    setSelectedVersionBlobLoading(true);
    submissionsApi
      .revisionBlob(submissionId, selectedVersion, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        setSelectedVersionBlob(blob instanceof Blob ? blob : new Blob([blob], { type: "application/pdf" }));
        setSelectedVersionBlobLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setSelectedVersionBlob(null);
        setSelectedVersionBlobLoading(false);
      });
    return () => controller.abort();
  }, [submissionId, selectedVersion]);

  if (query.isLoading) {
    return (
      <Container className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="space-y-4">
          <div className="h-32 animate-pulse rounded-xl bg-muted" />
          <div className="h-56 animate-pulse rounded-xl bg-muted" />
        </div>
      </Container>
    );
  }

  if (!detail || query.error) {
    const error = query.error as { response?: { status?: number }; status?: number } | null;
    const status = error?.response?.status ?? error?.status;
    const unavailable = status === 403 || status === 404;
    return (
      <Container className="mx-auto max-w-3xl px-4 py-12">
        <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-2">
            <p className="font-medium">
              {unavailable
                ? t("Không tìm thấy yêu cầu đánh giá này hoặc bạn không có quyền truy cập.")
                : t("mentorLifecycle.loadFailed")}
            </p>
            <div className="flex flex-wrap gap-2">
              {!unavailable ? (
                <Button size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
                  {t("Try again")}
                </Button>
              ) : null}
              <Button variant="outline" size="sm" asChild>
                <Link to={returnTo ?? href("/reviews")}>{returnTo ? t("Back") : t("Quay lại Trung tâm phản biện")}</Link>
              </Button>
            </div>
          </div>
        </div>
      </Container>
    );
  }

  const isRequester = currentUser?.id === detail.requester.id;
  const isReviewer = currentUser?.id === detail.reviewer.id;

  // Assigned reviewer / mentor in Mentor Workspace or explicit read-only mode renders the dedicated mentor follow-up & reader
  if (isReviewer && (embedded || forceReader || param("reader") === "1")) {
    return <MentorReviewFollowUp detail={detail} forceReader={forceReader} />;
  }

  const canAccept = isReviewer && detail.status === "REQUESTED" && detail.assignment?.status === "assigned";
  const readyForFeedback = isMentorReviewReady(detail);
  const canReviewerRead =
    isReviewer &&
    ["accepted", "completed"].includes(detail.assignment?.status ?? "") &&
    ["ACCEPTED", "IN_REVIEW", "RESUBMITTED", "REVISION_REQUESTED", "COMPLETED"].includes(detail.status);
  const reviewBackPath = detail.origin === "MENTOR_GUIDANCE" && isReviewer ? "/mentor-workspace?view=work" : "/reviews";
  const projectSubmissionHref = isReviewer
    ? null
    : resolveManuscriptDestination({
        actorRole: "REQUESTER",
        requestId: detail.id,
        projectId: detail.artifact.projectId,
        submissionId: detail.artifact.submissionId,
      });
  const manuscriptActionHref = isReviewer
    ? canReviewerRead
      ? resolveManuscriptDestination({
          actorRole: "REVIEWER",
          requestId: detail.id,
          revisionId: detail.artifact.revisionId,
        })
      : null
    : projectSubmissionHref;

  async function respondToInvitation(accept: boolean) {
    if (!detail || actions.accept.isPending || actions.decline.isPending) return;
    try {
      if (accept) {
        await actions.accept.mutateAsync(detail.id);
        navigate(`/reviews/${encodeURIComponent(detail.assignment.id)}`);
      } else {
        await actions.decline.mutateAsync({ id: detail.id });
        navigate(reviewBackPath);
      }
    } catch (error) {
      const message = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      toast.error(message || t("mentorWorkspace.reviewResponseError"));
    }
  }

  // Direct mentor requests can be cancelled until the mentor starts a review.
  const deadline = detail.dueAt
    ? new Date(detail.dueAt)
    : new Date(new Date(detail.createdAt).getTime() + DEFAULT_REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const acceptedNotOverdue = !readyForFeedback && ["ACCEPTED", "IN_REVIEW"].includes(detail.status) && deadline.getTime() >= Date.now();
  const canCancel = isRequester && (readyForFeedback || detail.status === "REQUESTED" || (["ACCEPTED", "IN_REVIEW"].includes(detail.status) && !acceptedNotOverdue));
  const canResubmit = (detail.canRespond ?? isRequester) && detail.status === "REVISION_REQUESTED";
  const pdfOptions = revisions.data?.filter((item) => item.revisionNumber > detail.artifact.revisionNumber) ?? [];

  const statusMeta = REQUEST_STATUS_META[readyForFeedback ? "ACCEPTED" : detail.status] ?? {
    label: detail.status.replaceAll("_", " "),
    className: "border-border bg-muted/60 text-muted-foreground",
    dot: "bg-muted-foreground/50",
  };
  const reviewModeLabel = detail.templateVersion ? REVIEW_MODE_LABELS[detail.templateVersion.reviewMode] ?? detail.templateVersion.reviewMode.replaceAll("_", " ") : t("reviewTemplates.selector.noTemplateShort");
  const artifactTypeLabel = formatSubmissionTypeLabel(detail.artifact.type);
  const canOpenWorkspace = isReviewer && ["ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(detail.status) && Boolean(detail.assignment?.id);

  async function resubmit() {
    if (!detail) return;
    if (!selectedVersion) return toast.error("Vui lòng chọn phiên bản bản thảo đã chỉnh sửa");
    const requiredOpen = openItems.filter(feedbackRequiresAction);
    if (requiredOpen.some((item) => !responses[item.id]?.trim())) {
      return toast.error("Vui lòng phản hồi đầy đủ các mục cần xử lý");
    }
    try {
      await actions.resubmit.mutateAsync({
        id: detail.id,
        input: {
          revisionId: selectedVersion,
          responses: openItems
            .filter((item) => feedbackRequiresAction(item) || Boolean(responses[item.id]?.trim()))
            .map((item) => ({ revisionItemId: item.id, responseText: (responses[item.id] ?? "").trim() })),
        },
      });
      setResponseDirty(false);
      toast.success("Đã gửi bản chỉnh sửa tới giảng viên đánh giá");
      await query.refetch();
    } catch (error) {
      const message = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      toast.error(message || "Không thể gửi lại bản chỉnh sửa lúc này");
    }
  }

  async function saveResponses() {
    if (!detail || !selectedVersion) return toast.error(t("Select the revised artifact version"));
    setSavingResponses(true);
    try {
      await reviewsApi.saveResponseDrafts(detail.id, {
        revisionId: selectedVersion,
        responses: openItems.map((item) => ({ revisionItemId: item.id, responseText: (responses[item.id] ?? "").trim() })),
      });
      setResponseDirty(false);
      toast.success(t("Response drafts saved"));
      await query.refetch();
    } catch {
      toast.error(t("Could not save response drafts. Your text is kept."));
    } finally {
      setSavingResponses(false);
    }
  }

  return (
    <Container className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 space-y-4" data-no-i18n>
      {/* Top Contextual Navigation Bar */}
      {(!embedded || canOpenWorkspace || canCancel) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!embedded ? (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {projectSubmissionHref && !isReviewer ? (
                <>
                  <Link
                    to={projectSubmissionHref}
                    className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Quay lại bản thảo trong dự án
                  </Link>
                  <span className="text-border" aria-hidden="true">·</span>
                  <Link to={href("/reviews")} className="text-muted-foreground transition-colors hover:text-foreground">
                    Trung tâm phản biện
                  </Link>
                </>
              ) : (
                <Link
                  to={href("/reviews")}
                  className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Trung tâm phản biện
                </Link>
              )}
            </div>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {canOpenWorkspace && (
              <Button size="sm" className="h-8 text-xs" asChild>
                <Link to={href(`/reviews/${encodeURIComponent(detail.assignment.id)}`)}>{t(readyForFeedback ? "mentorLifecycle.startFeedback" : "Open review workspace")}</Link>
              </Button>
            )}
            {canCancel && (
              <Button size="sm" variant="ghost" className="h-8 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setCancelOpen(true)}>
                Hủy yêu cầu
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Unified Header & Request Overview Card */}
      <header className="rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] shadow-xs overflow-hidden">
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-foreground sm:text-xl leading-snug break-words">
                {detail.artifact.title}
              </h1>
              <Badge variant="outline" className={`h-5 gap-1.5 px-2 text-[11px] font-medium ${statusMeta.className}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
                {readyForFeedback ? t("mentorLifecycle.readyForFeedback") : statusMeta.label}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground/80">{artifactTypeLabel}</span>
              <span aria-hidden="true">·</span>
              <span>Phiên bản v{detail.artifact.revisionNumber}</span>
              {reviewModeLabel ? <><span aria-hidden="true">·</span><span>{reviewModeLabel}</span></> : null}
            </div>
          </div>

          {manuscriptActionHref && (
            <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 text-xs" asChild>
              <Link to={manuscriptActionHref}>
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                Mở bản thảo (v{detail.artifact.revisionNumber})
              </Link>
            </Button>
          )}
        </div>

        {/* Structured Metadata Strip (Replaces loose dl + separate Template card) */}
        <dl className={`grid grid-cols-1 gap-3 border-t border-border/75 bg-muted/20 px-5 py-3 text-xs sm:grid-cols-2 ${detail.dueAt ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
          <div className="space-y-0.5 min-w-0">
            <dt className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <User className="h-3 w-3 shrink-0" aria-hidden="true" />
              Người gửi
            </dt>
            <dd className="truncate font-medium text-foreground">
              <Link to={`/academics/${encodeURIComponent(detail.requester.id)}`} className="hover:text-primary hover:underline">
                {detail.requester.fullName}
              </Link>
            </dd>
          </div>
          <div className="space-y-0.5 min-w-0">
            <dt className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <User className="h-3 w-3 shrink-0" aria-hidden="true" />
              Giảng viên đánh giá
            </dt>
            <dd className="truncate font-medium text-foreground">
              <Link to={`/academics/${encodeURIComponent(detail.reviewer.id)}`} className="hover:text-primary hover:underline">
                {detail.reviewer.fullName}
              </Link>
            </dd>
          </div>
          {detail.dueAt && (
            <div className="space-y-0.5 min-w-0">
              <dt className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                Hạn phản biện
              </dt>
              <dd className="font-medium text-foreground tabular-nums">
                {new Date(detail.dueAt).toLocaleDateString("vi-VN")}
              </dd>
            </div>
          )}
          <div className="space-y-0.5 min-w-0">
            <dt className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <ClipboardList className="h-3 w-3 shrink-0" aria-hidden="true" />
              Biểu mẫu đánh giá
            </dt>
            <dd className="font-medium text-foreground">
              {detail.templateVersion ? "v" + detail.templateVersion.versionNumber + " · " + t("reviewTemplates.criteriaCount", { count: detail.templateVersion.criteria.length }) : t("reviewTemplates.selector.noTemplateShort")}
            </dd>
          </div>
        </dl>

        {/* Optional Contextual Notes */}
        {(detail.message || (detail.mentorRelationshipActive && detail.origin !== "MENTOR_GUIDANCE") || (isRequester && acceptedNotOverdue)) && (
          <div className="space-y-2 border-t border-border/75 px-5 py-3 text-xs">
            {detail.message && (
              <p className="leading-relaxed text-foreground/90 whitespace-pre-wrap">
                <span className="font-semibold text-muted-foreground">Lời nhắn khi gửi: </span>
                {detail.message}
              </p>
            )}
            {detail.mentorRelationshipActive && detail.origin !== "MENTOR_GUIDANCE" && (
              <p className="text-muted-foreground">
                Giảng viên này hiện cũng là cố vấn của dự án. Yêu cầu phản biện chính thức này được theo dõi độc lập.
              </p>
            )}
            {isRequester && acceptedNotOverdue && (
              <div className="flex items-start gap-2 rounded-lg border border-blue-500/25 bg-blue-500/[0.06] px-3 py-2 text-blue-900 dark:text-blue-200">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <p className="leading-5">
                  Giảng viên đã tiếp nhận đánh giá nên tạm thời chưa thể hủy yêu cầu. Nếu quá hạn {deadline.toLocaleDateString("vi-VN")} mà chưa có phản hồi, bạn có thể hủy và mời giảng viên khác.
                </p>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Mentor Accept / Decline Invitation Card (Reviewer only) */}
      {canAccept && (
        <section className="rounded-xl border border-primary/25 bg-primary/[0.03] p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-foreground">{t(readyForFeedback ? "mentorLifecycle.readyForFeedback" : "mentorWorkspace.reviewInvitationTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{t(readyForFeedback ? "mentorLifecycle.readyForFeedbackBody" : "mentorWorkspace.reviewInvitationHint")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void respondToInvitation(true)} disabled={actions.accept.isPending || actions.decline.isPending}>
              {t(readyForFeedback ? "mentorLifecycle.startFeedback" : "mentorWorkspace.acceptReview")}
            </Button>
            {detail.origin !== "MENTOR_GUIDANCE" && !detail.directMentorDelivery && (
              <Button size="sm" variant="outline" onClick={() => void respondToInvitation(false)} disabled={actions.accept.isPending || actions.decline.isPending}>
                {t("mentorWorkspace.declineReview")}
              </Button>
            )}
          </div>
        </section>
      )}

      {/* Review History & Feedback Card */}
      <section className="rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] shadow-xs overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-border/75 bg-muted/20 px-5 py-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Lịch sử phản biện & góp ý</h2>
          </div>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
            {detail.reviews.length} vòng
          </span>
        </div>

        {detail.reviews.length > 0 ? (
          <div className="divide-y divide-border/75">
            {[...detail.reviews].reverse().map((review, index) => {
              const revNumber = review.artifactRevision?.revisionNumber ?? revisions.data?.find((item) => item._id === review.revisionId)?.revisionNumber;
              const pinnedTemplate = review.templateVersion ?? detail.templateVersion;
              return (
                <article key={review.id}>
                  <details open={index === 0}>
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-muted/25 transition-colors">
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">
                          Vòng {review.roundNumber}
                          {revNumber ? ` · Phiên bản v${revNumber}` : ""}
                          {review.weightedScore != null ? ` · Điểm ${review.weightedScore.toFixed(2)}` : ""}
                        </p>
                        <p className="text-sm font-semibold text-foreground">
                          {t(internalAssessmentLabel(review.overallAssessment, review.status, review.recommendation, review.mentorAction)) || review.status}
                        </p>
                      </div>
                      {review.submittedAt && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          Gửi ngày {new Date(review.submittedAt).toLocaleDateString("vi-VN")}
                        </span>
                      )}
                    </summary>

                    <div className="space-y-4 border-t border-border/70 px-5 py-4">
                      {(review.keyStrengths || review.keyConcerns || review.overallComment) && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {review.keyStrengths && (
                            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 text-xs">
                              <p className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Điểm nổi bật
                              </p>
                              <p className="mt-1.5 whitespace-pre-wrap leading-5 text-foreground">{review.keyStrengths}</p>
                            </div>
                          )}
                          {review.keyConcerns && (
                            <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] p-3.5 text-xs">
                              <p className="font-semibold text-amber-800 dark:text-amber-300">Điểm cần lưu ý</p>
                              <p className="mt-1.5 whitespace-pre-wrap leading-5 text-foreground">{review.keyConcerns}</p>
                            </div>
                          )}
                          {review.overallComment && (
                            <div className="rounded-lg border border-border/75 bg-muted/20 p-3.5 text-xs sm:col-span-2">
                              <p className="font-semibold text-muted-foreground">Nhận xét tổng quan</p>
                              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-6 text-foreground">{review.overallComment}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {pinnedTemplate?.criteria.some((c) => review.responses.some((r) => r.criterionKey === c.key)) && (
                        <details className="divide-y divide-border/70 rounded-lg border border-border/75">
                          <summary className="cursor-pointer px-3.5 py-2.5 text-sm font-medium">{t("reviewWorkspace.subTab.criteria")}</summary>
                          {pinnedTemplate.criteria.map((criterion) => {
                            const response = review.responses.find((item) => item.criterionKey === criterion.key);
                            if (!response) return null;
                            const isSys = isLumiGapSystemRubric(pinnedTemplate.guidelines, pinnedTemplate.templateSource);
                            const loc = localizeSystemCriterion(criterion, language, isSys, {
                              artifactType: detail.artifact.type,
                              versionNumber: pinnedTemplate.versionNumber,
                              guidelines: pinnedTemplate.guidelines,
                            });
                            return (
                              <div key={criterion.key} className="p-3.5 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h3 className="text-xs font-semibold text-foreground">{loc.title}</h3>
                                  <div className="flex items-center gap-1.5">
                                    {response.assessment && (
                                      <Badge variant="outline" className="h-5 px-2 text-[11px]">
                                        {ASSESSMENT_LABELS[response.assessment] ?? response.assessment.replaceAll("_", " ")}
                                      </Badge>
                                    )}
                                    {response.score !== undefined && response.score !== null && (
                                      <Badge variant="secondary" className="h-5 px-2 text-[11px] font-semibold">
                                        {response.score}{criterion.levels.length > 0 ? " / " + Math.max(...criterion.levels.map(level => level.score)) : ""}
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                                {response.comment && <p className="text-xs leading-5 text-muted-foreground">{response.comment}</p>}
                                {response.evidence && (
                                  <p className="text-xs text-muted-foreground">
                                    <span className="font-medium text-foreground/80">Dẫn chiếu: </span>
                                    {response.evidence}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </details>
                      )}

                      {review.integrityChecks && Object.keys(review.integrityChecks).length > 0 && (
                        <details className="rounded-lg border px-3.5 py-2.5">
                          <summary className="cursor-pointer text-sm font-medium">{t("reviewWorkspace.subTab.integrity")}</summary>
                          <div className="mt-3"><ReviewIntegrityChecklist variant="readonly" disabled value={review.integrityChecks} onChange={() => { }} /></div>
                        </details>
                      )}

                      {review.requiredRevisions.length > 0 && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-4">
                          <h3 className="text-xs font-semibold text-foreground">Danh sách góp ý & mục cần chỉnh sửa (ưu tiên từ cao xuống thấp)</h3>
                          <ul className="mt-2.5 space-y-2">
                            {[...review.requiredRevisions]
                              .sort((a, b) => (SEVERITY_SORT[a.priority] ?? 1) - (SEVERITY_SORT[b.priority] ?? 1))
                              .map((item) => {
                                const sev = severityDisplay(item.priority);
                                const SevIcon = sev.Icon;
                                const st = REVISION_STATUS_META[item.status] ?? {
                                  label: item.status,
                                  className: "border-border bg-muted/60 text-muted-foreground",
                                };
                                return (
                                  <li key={item.id} className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background p-3 text-xs sm:flex-row sm:items-start">
                                    <span
                                      className={`inline-flex shrink-0 items-center gap-1 self-start rounded-full border px-2 py-0.5 text-[10px] font-semibold ${sev.className}`}
                                    >
                                      <SevIcon className="h-3 w-3" aria-hidden="true" />
                                      {sev.label}
                                    </span>
                                    <div className="min-w-0 flex-1 space-y-1">
                                      <p className="text-sm text-foreground leading-5">{item.description}</p>
                                      {detail.origin === "MENTOR_GUIDANCE" && (
                                        <p className="text-xs text-muted-foreground">
                                          {t(feedbackRequiresAction(item) ? "reviewWorkspace.feedbackFirst.requiresAction" : "reviewWorkspace.feedbackFirst.feedbackOnlyItem")}
                                        </p>
                                      )}
                                      {item.locator && <span className="block text-xs text-muted-foreground">Vị trí: {item.locator}</span>}
                                      {item.quotation && <q className="block text-xs italic text-muted-foreground">{item.quotation}</q>}
                                      {item.responses
                                        ?.filter((response) => response.status !== "DRAFT")
                                        .map((response) => (
                                          <p key={response.submissionRevisionId} className="pt-1 text-xs text-muted-foreground">
                                            <span className="font-medium text-foreground">Phản hồi của nhóm: </span>
                                            <RevisionResponseText text={response.responseText} />
                                          </p>
                                        ))}
                                    </div>
                                    <Badge variant="outline" className={`shrink-0 self-start text-[10px] ${st.className}`}>
                                      {st.label}
                                    </Badge>
                                  </li>
                                );
                              })}
                          </ul>
                        </div>
                      )}
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="px-6 py-10 text-center space-y-2.5">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-muted/70 text-muted-foreground">
              <Clock3 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">Chưa có phản hồi từ giảng viên</p>
              <p className="mx-auto max-w-md text-xs leading-5 text-muted-foreground">
                Bạn sẽ nhận thông báo khi giảng viên hoàn tất đánh giá phiên bản v{detail.artifact.revisionNumber}.
              </p>
            </div>
            {projectSubmissionHref && (
              <div className="pt-1">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" asChild>
                  <Link to={projectSubmissionHref}>
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    Xem bản thảo trong dự án
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Resubmit Revisions Card (Requester when REVISION_REQUESTED) */}
      {canResubmit && (
        <section className="rounded-xl border border-blue-500/30 bg-blue-500/[0.04] p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">Phản hồi góp ý & gửi bản chỉnh sửa</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Cập nhật bản thảo trước, sau đó giải trình cách nhóm đã tiếp thu cho từng mục cần chỉnh sửa.
              </p>
              <FormRequiredLegend className="mt-1" />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-foreground">
              Phiên bản bản thảo đã chỉnh sửa
              <RequiredMark />
              <select
                required
                aria-required="true"
                value={selectedVersion}
                onChange={(event) => setSelectedVersion(event.target.value)}
                disabled={responseDirty}
                className="mt-1.5 h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Chọn phiên bản mới</option>
                {pdfOptions.map((revision) => (
                  <option key={revision._id} value={revision._id}>
                    Phiên bản v{revision.revisionNumber}
                    {revision.originalFileName ? ` · ${revision.originalFileName}` : ""} · {new Date(revision.createdAt).toLocaleDateString("vi-VN")}
                  </option>
                ))}
              </select>
            </label>
            {selectedVersion && (selectedVersionBlobLoading || selectedVersionBlob) ? (
              <details className="rounded-lg border border-border bg-background p-3 text-xs" open>
                <summary className="cursor-pointer font-semibold text-foreground">
                  {t("Preview PDF to be shared")}
                </summary>
                <div className="mt-2">
                  {selectedVersionBlobLoading ? (
                    <p role="status" className="text-muted-foreground">{t("Loading private PDF…")}</p>
                  ) : selectedVersionBlob ? (
                    <Suspense fallback={<p role="status">{t("Loading private PDF…")}</p>}>
                      <ResubmitPdfPreview blob={selectedVersionBlob} compact zoomable />
                    </Suspense>
                  ) : null}
                </div>
              </details>
            ) : null}
            <Link to={projectSubmissionHref ?? `/submissions/${submissionId}`} className="inline-block text-xs font-medium text-primary hover:underline">
              Quản lý phiên bản / tải lên bản thảo mới
            </Link>
          </div>

          <div className="space-y-3">
            {openItems.map((item, idx) => {
              const sev = severityDisplay(item.priority);
              const SevIcon = sev.Icon;
              const isOptional = !feedbackRequiresAction(item);
              const fieldId = `request-revision-response-${item.id}`;
              return (
                <div key={item.id} className="rounded-lg border border-border bg-background p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">Yêu cầu {idx + 1}</span>
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${sev.className}`}>
                      <SevIcon className="h-3 w-3" aria-hidden="true" />
                      {sev.label}
                    </span>
                    {isOptional ? (
                      <span className="text-[11px] text-muted-foreground">(không bắt buộc giải trình)</span>
                    ) : null}
                  </div>
                  <p className="text-sm font-medium text-foreground">{item.description}</p>
                  {item.locator ? <p className="text-xs text-muted-foreground">Vị trí: {item.locator}</p> : null}

                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_RESPONSE_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className="rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                        onClick={() => {
                          setResponses((current) => ({ ...current, [item.id]: chip }));
                          setResponseDirty(true);
                        }}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>

                  <label htmlFor={fieldId} className="block text-xs font-medium text-foreground pt-0.5">
                    Phản hồi của nhóm
                    {isOptional ? (
                      <span className="ml-1 font-normal text-muted-foreground">(Không bắt buộc)</span>
                    ) : (
                      <RequiredMark />
                    )}
                  </label>
                  <textarea
                    id={fieldId}
                    required={!isOptional}
                    aria-required={!isOptional}
                    aria-label={item.description}
                    value={responses[item.id] ?? ""}
                    onChange={(event) => {
                      setResponses((current) => ({ ...current, [item.id]: event.target.value }));
                      setResponseDirty(true);
                    }}
                    className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-normal"
                    placeholder={
                      isOptional
                        ? "Ghi chú cách nhóm đã xử lý hoặc lý do chưa áp dụng. Có thể kèm liên kết minh chứng."
                        : "Mô tả thay đổi, vị trí trong bản thảo mới và liên kết minh chứng nếu có."
                    }
                  />
                </div>
              );
            })}
          </div>

          <p className="text-xs text-muted-foreground">{t("Drafts stay private until you submit the revised manuscript. Only the mentor can accept a correction.")}</p>

          {!selectedVersion && (
            <p className="rounded-lg border border-border/80 bg-background/80 px-3 py-2 text-xs text-muted-foreground" role="status">
              <span className="font-medium text-foreground">Chưa thể lưu bản nháp hoặc gửi bản chỉnh sửa:</span> Vui lòng chọn phiên bản bản thảo mới trước.
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={saveResponses} disabled={!selectedVersion || savingResponses || actions.resubmit.isPending}>
              {t("Save response drafts")}
            </Button>
            <Button size="sm" className="gap-1.5" onClick={resubmit} disabled={actions.resubmit.isPending || savingResponses}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {actions.resubmit.isPending ? "Đang gửi…" : "Gửi bản chỉnh sửa"}
            </Button>
          </div>
        </section>
      )}

      {/* Completed Banner */}
      {detail.status === "COMPLETED" && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] p-4 text-xs leading-5 text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <div className="space-y-1">
            <p>{t("Internal review completed for this revision. This is not publication acceptance. Authorship, CRediT and submission declarations remain separate checks.")}</p>
            {(detail.canRespond ?? isRequester) && detail.artifact.projectId && (
              <Link className="inline-block font-semibold underline underline-offset-2" to={`/projects/${detail.artifact.projectId}?tab=contributions&contributionTab=readiness`}>
                {t("Open internal submission checks")}
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Cancel Request Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hủy yêu cầu đánh giá này?</DialogTitle>
            <DialogDescription>
              Giảng viên sẽ ngừng quyền truy cập vào không gian đánh giá của yêu cầu này. Mọi góp ý đã gửi trước đó luôn được giữ lại.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>Giữ lại yêu cầu</Button>
            <Button
              variant="destructive"
              onClick={async () => {
                try {
                  await actions.cancel.mutateAsync(detail.id);
                  toast.success("Đã hủy yêu cầu đánh giá");
                  navigate(projectSubmissionHref ?? "/reviews");
                } catch {
                  toast.error("Không thể hủy yêu cầu này ở thời điểm hiện tại");
                }
              }}
            >
              Xác nhận hủy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Container>
  );
}
