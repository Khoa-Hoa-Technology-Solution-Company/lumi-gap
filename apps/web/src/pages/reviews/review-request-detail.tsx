import { MentorReviewFollowUp } from "@/features/reviews/components/mentor-review-follow-up";
import { RevisionResponseText } from "@/features/reviews/components/revision-response-text";
import { useReviewPageNavigation } from "@/features/reviews/hooks/use-review-page-navigation";
import { isMentorReviewReady } from "@/features/reviews/mentor-follow-up-helpers";
import { resolveManuscriptDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileText,
  Lightbulb,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RequiredMark } from "@/components/ui/required-mark";
import { useReviewRequest, useReviewRequestAction } from "@/features/reviews";
import { useSubmissionRevisions } from "@/features/submissions";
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
    className: "border-border bg-muted/50 text-muted-foreground",
  },
  ADDRESSED: {
    label: "Chờ giảng viên xác nhận",
    className: "border-primary/25 bg-primary/5 text-primary",
  },
  ACCEPTED: {
    label: "Đã xác nhận",
    className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  REOPENED: {
    label: "Cần sửa lại",
    className: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
};

function severityDisplay(priority: FeedbackItemPriority) {
  if (priority === "MAJOR") {
    return {
      label: "Chỉnh sửa lớn",
      Icon: AlertCircle,
      className: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25",
    };
  }
  if (priority === "SUGGESTION") {
    return {
      label: "Gợi ý",
      Icon: Lightbulb,
      className: "bg-muted text-muted-foreground border-border",
    };
  }
  return {
    label: "Chỉnh sửa nhỏ",
    Icon: AlertTriangle,
    className: "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25",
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
  const canResubmit = (detail.canRespond ?? isRequester) && detail.status === "REVISION_REQUESTED" && openItems.length > 0;
  const pdfOptions = revisions.data?.filter((item) => item.revisionNumber > detail.artifact.revisionNumber) ?? [];
  const hasNewerRevision = pdfOptions.length > 0;
  const canResubmitInline = canResubmit && hasNewerRevision;

  const statusMeta = REQUEST_STATUS_META[readyForFeedback ? "ACCEPTED" : detail.status] ?? {
    label: detail.status.replaceAll("_", " "),
    className: "border-border bg-muted/60 text-muted-foreground",
    dot: "bg-muted-foreground/50",
  };
  const reviewMode = detail.templateVersion?.reviewMode;
  const reviewModeLabel = reviewMode ? REVIEW_MODE_LABELS[reviewMode] ?? reviewMode.replaceAll("_", " ") : undefined;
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
    <Container className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 space-y-6" data-no-i18n>
      {/* Top Contextual Navigation Bar */}
      {(!embedded || canOpenWorkspace || canCancel) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!embedded ? (
            <nav aria-label="Điều hướng" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {projectSubmissionHref && !isReviewer ? (
                <>
                  <Link
                    to={projectSubmissionHref}
                    className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Quay lại bản thảo trong dự án
                  </Link>
                  <span aria-hidden="true">/</span>
                  <Link to={href("/reviews")} className="transition-colors hover:text-foreground">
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
            </nav>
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

      {/* Flat Document Header */}
      <header className="space-y-4 border-b border-border pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl leading-snug break-words">
                {detail.artifact.title}
              </h1>
              <Badge variant="outline" className={`h-5 gap-1.5 px-2 text-[11px] font-medium ${statusMeta.className}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
                {readyForFeedback ? t("mentorLifecycle.readyForFeedback") : statusMeta.label}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {artifactTypeLabel} · Phiên bản v{detail.artifact.revisionNumber}
              {reviewModeLabel ? ` · ${reviewModeLabel}` : ""}
            </p>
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

        {/* Compact Key-Value Metadata Row */}
        <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">Người gửi:</dt>
            <dd className="font-medium text-foreground">
              <Link to={`/academics/${encodeURIComponent(detail.requester.id)}`} className="hover:text-primary hover:underline">
                {detail.requester.fullName}
              </Link>
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">Giảng viên đánh giá:</dt>
            <dd className="font-medium text-foreground">
              <Link to={`/academics/${encodeURIComponent(detail.reviewer.id)}`} className="hover:text-primary hover:underline">
                {detail.reviewer.fullName}
              </Link>
            </dd>
          </div>
          {detail.dueAt && (
            <div className="flex items-center gap-1.5">
              <dt className="text-muted-foreground">Hạn phản biện:</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {new Date(detail.dueAt).toLocaleDateString("vi-VN")}
              </dd>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">Biểu mẫu:</dt>
            <dd className="font-medium text-foreground">
              {detail.templateVersion
                ? t("mentorLifecycle.templateValue", { version: detail.templateVersion.versionNumber, count: detail.templateVersion.criteria.length })
                : t("mentorLifecycle.noTemplate")}
            </dd>
          </div>
        </dl>

        {/* Optional Contextual Notes */}
        {(detail.message || (detail.mentorRelationshipActive && detail.origin !== "MENTOR_GUIDANCE") || (isRequester && acceptedNotOverdue)) && (
          <div className="space-y-2 pt-1 text-xs">
            {detail.message && (
              <p className="max-w-[70ch] leading-relaxed text-foreground/90 whitespace-pre-wrap">
                <span className="font-medium text-muted-foreground">Lời nhắn khi gửi: </span>
                {detail.message}
              </p>
            )}
            {detail.mentorRelationshipActive && detail.origin !== "MENTOR_GUIDANCE" && (
              <p className="text-muted-foreground">
                Giảng viên này hiện cũng là cố vấn của dự án. Yêu cầu phản biện này được theo dõi độc lập.
              </p>
            )}
            {isRequester && acceptedNotOverdue && (
              <p className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 leading-5 text-muted-foreground">
                Giảng viên đã tiếp nhận đánh giá nên tạm thời chưa thể hủy yêu cầu. Nếu quá hạn{" "}
                <span className="font-medium text-foreground tabular-nums">{deadline.toLocaleDateString("vi-VN")}</span>{" "}
                mà chưa có phản hồi, bạn có thể hủy và mời giảng viên khác.
              </p>
            )}
          </div>
        )}
      </header>

      {/* Mentor Accept / Decline Invitation (Reviewer only) */}
      {canAccept && (
        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold text-foreground">{t(readyForFeedback ? "mentorLifecycle.readyForFeedback" : "mentorWorkspace.reviewInvitationTitle")}</h2>
          <p className="mt-1 max-w-[68ch] text-xs leading-5 text-muted-foreground">{t(readyForFeedback ? "mentorLifecycle.readyForFeedbackBody" : "mentorWorkspace.reviewInvitationHint")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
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

      {/* Review Feedback & History */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            {detail.reviews.length > 1 ? "Lịch sử phản biện & góp ý" : "Góp ý của giảng viên"}
          </h2>
          {detail.reviews.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {detail.reviews.length} vòng
            </span>
          )}
        </div>

        {detail.reviews.length > 0 ? (
          <div className="divide-y divide-border rounded-lg border border-border bg-card">
            {[...detail.reviews].reverse().map((review, index) => {
              const roundTemplate = review.templateVersion ?? detail.templateVersion;
              const revNumber = revisions.data?.find((item) => item._id === review.revisionId)?.revisionNumber;
              const isLatestRound = index === 0;
              const sortedRevisions = [...review.requiredRevisions].sort(
                (a, b) => (SEVERITY_SORT[a.priority] ?? 1) - (SEVERITY_SORT[b.priority] ?? 1),
              );
              const openInThisRound = sortedRevisions.filter((item) => ["OPEN", "REOPENED"].includes(item.status));
              // Avoid duplicating open items only when the inline response form is actually actionable below.
              const hideOpenItemsHere = canResubmitInline && isLatestRound && openInThisRound.length > 0;
              const displayedRevisions = hideOpenItemsHere
                ? sortedRevisions.filter((item) => !["OPEN", "REOPENED"].includes(item.status))
                : sortedRevisions;

              return (
                <article key={review.id}>
                  <details open={isLatestRound}>
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-muted/30">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-sm font-semibold text-foreground">
                          Vòng {review.roundNumber}
                          {revNumber ? ` · v${revNumber}` : ""}
                        </span>
                        <Badge variant="outline" className="h-5 px-2 text-[11px] font-medium">
                          {t(internalAssessmentLabel(review.overallAssessment, review.status)) || review.status}
                        </Badge>
                        {review.weightedScore != null && review.weightedScore > 0 && (
                          <span className="text-xs font-medium tabular-nums text-muted-foreground">
                            {review.weightedScore.toFixed(2)} / 5.0
                          </span>
                        )}
                      </div>
                      {review.submittedAt && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {new Date(review.submittedAt).toLocaleDateString("vi-VN")}
                        </span>
                      )}
                    </summary>

                    <div className="space-y-4 border-t border-border/80 px-5 py-4">
                      {review.overallComment && (
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-muted-foreground">Nhận xét tổng quan</p>
                          <p className="max-w-[72ch] whitespace-pre-wrap text-sm leading-6 text-foreground">
                            {review.overallComment}
                          </p>
                        </div>
                      )}

                      {(review.keyStrengths || review.keyConcerns) && (
                        <div className="grid gap-4 border-t border-border/60 pt-3.5 sm:grid-cols-2">
                          {review.keyStrengths && (
                            <div className="space-y-1 text-xs">
                              <p className="font-medium text-foreground">Điểm nổi bật</p>
                              <p className="whitespace-pre-wrap leading-5 text-muted-foreground">{review.keyStrengths}</p>
                            </div>
                          )}
                          {review.keyConcerns && (
                            <div className="space-y-1 text-xs">
                              <p className="font-medium text-foreground">Điểm cần lưu ý</p>
                              <p className="whitespace-pre-wrap leading-5 text-muted-foreground">{review.keyConcerns}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {roundTemplate?.criteria.some((c) => review.responses.some((r) => r.criterionKey === c.key)) && (
                        <div className="space-y-1.5 border-t border-border/60 pt-3.5">
                          <p className="text-xs font-medium text-muted-foreground">Đánh giá theo tiêu chí</p>
                          <div className="divide-y divide-border/70 rounded-md border border-border/80">
                            {roundTemplate.criteria.map((criterion) => {
                              const response = review.responses.find((item) => item.criterionKey === criterion.key);
                              if (!response) return null;
                              const isSys = isLumiGapSystemRubric(roundTemplate.guidelines);
                              const loc = localizeSystemCriterion(criterion, language, isSys, {
                                artifactType: detail.artifact.type,
                                versionNumber: roundTemplate.versionNumber,
                                guidelines: roundTemplate.guidelines,
                              });
                              return (
                                <div key={criterion.key} className="space-y-1 px-3.5 py-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="text-xs font-medium text-foreground">{loc.title}</h3>
                                    <div className="flex items-center gap-1.5">
                                      {response.assessment && (
                                        <span className="text-xs text-muted-foreground">
                                          {ASSESSMENT_LABELS[response.assessment] ?? response.assessment.replaceAll("_", " ")}
                                        </span>
                                      )}
                                      {response.score !== undefined && response.score !== null && (
                                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
                                          {response.score}/5
                                        </span>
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
                          </div>
                        </div>
                      )}

                      {review.integrityChecks && Object.keys(review.integrityChecks).length > 0 && (
                        <ReviewIntegrityChecklist variant="readonly" disabled value={review.integrityChecks} onChange={() => { }} />
                      )}

                      {hideOpenItemsHere && (
                        <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">
                          Có <span className="font-medium text-foreground tabular-nums">{openInThisRound.length}</span> mục cần chỉnh sửa từ vòng này, xem và phản hồi ngay ở phần bên dưới.
                        </p>
                      )}

                      {displayedRevisions.length > 0 && (
                        <div className="space-y-2 border-t border-border/60 pt-3.5">
                          <h3 className="text-xs font-medium text-muted-foreground">Mục cần chỉnh sửa</h3>
                          <ul className="divide-y divide-border/70 rounded-md border border-border/80">
                            {displayedRevisions.map((item) => {
                              const sev = severityDisplay(item.priority);
                              const SevIcon = sev.Icon;
                              const st = REVISION_STATUS_META[item.status] ?? {
                                label: item.status,
                                className: "border-border bg-muted/50 text-muted-foreground",
                              };
                              return (
                                <li key={item.id} className="space-y-1.5 px-3.5 py-3 text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${sev.className}`}>
                                        <SevIcon className="h-3 w-3" aria-hidden="true" />
                                        {sev.label}
                                      </span>
                                      {item.locator && <span className="text-muted-foreground">· {item.locator}</span>}
                                    </div>
                                    <Badge variant="outline" className={`h-5 px-2 text-[10px] font-medium ${st.className}`}>
                                      {st.label}
                                    </Badge>
                                  </div>
                                  <p className="max-w-[70ch] text-sm leading-5 text-foreground">{item.description}</p>
                                  {item.quotation && <q className="block text-xs italic text-muted-foreground">{item.quotation}</q>}
                                  {item.responses
                                    ?.filter((response) => response.status !== "DRAFT")
                                    .map((response) => (
                                      <p key={response.submissionRevisionId} className="rounded bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                                        <span className="font-medium text-foreground">Phản hồi của nhóm: </span>
                                        <RevisionResponseText text={response.responseText} />
                                      </p>
                                    ))}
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
          <div className="rounded-lg border border-border bg-card px-6 py-10 text-center space-y-2.5">
            <Clock3 className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Chưa có phản hồi từ giảng viên</p>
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

      {/* Next-Step Action When No Newer Manuscript Revision Exists Yet */}
      {canResubmit && !hasNewerRevision && (
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">Cập nhật bản thảo để gửi bản chỉnh sửa</h2>
            <p className="max-w-[66ch] text-xs leading-5 text-muted-foreground">
              Chưa có phiên bản mới hơn v{detail.artifact.revisionNumber}. Hãy chỉnh sửa bản thảo, tạo phiên bản mới và phản hồi trực tiếp trong trang bản thảo của dự án.
            </p>
          </div>
          <Button size="sm" className="h-8 shrink-0 gap-1.5 text-xs" asChild>
            <Link to={projectSubmissionHref ?? `/submissions/${submissionId}`}>
              Mở bản thảo để chỉnh sửa & gửi lại
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </section>
      )}

      {/* Actionable 2-Step Revision Response & Resubmit Workspace (Only when a newer version exists) */}
      {canResubmitInline && (
        <section className="space-y-5 rounded-lg border border-border bg-card p-5 sm:p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">Gửi bản chỉnh sửa & phản hồi</h2>
            <p className="max-w-[70ch] text-xs leading-5 text-muted-foreground">
              Chọn phiên bản bản thảo mới đã cập nhật, sau đó giải trình cách nhóm xử lý từng yêu cầu bên dưới.
            </p>
          </div>

          {/* Step 1: Select revised manuscript version */}
          <div className="space-y-2.5 border-t border-border/80 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-muted px-1.5 font-mono text-[11px] font-semibold text-foreground">
                  1
                </span>
                <label htmlFor="resubmit-version-select" className="text-xs font-semibold text-foreground">
                  Chọn phiên bản bản thảo mới
                  <RequiredMark />
                </label>
              </div>
              <Link
                to={projectSubmissionHref ?? `/submissions/${submissionId}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Quản lý / tải phiên bản khác
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <select
              id="resubmit-version-select"
              required
              aria-required="true"
              value={selectedVersion}
              onChange={(event) => setSelectedVersion(event.target.value)}
              disabled={responseDirty}
              className="h-9 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Chọn phiên bản đã chỉnh sửa</option>
              {pdfOptions.map((revision) => (
                <option key={revision._id} value={revision._id}>
                  Phiên bản v{revision.revisionNumber} · {new Date(revision.createdAt).toLocaleDateString("vi-VN")}
                </option>
              ))}
            </select>
          </div>

          {/* Step 2: Address each open revision item */}
          <div className="space-y-3 border-t border-border/80 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-muted px-1.5 font-mono text-[11px] font-semibold text-foreground">
                  2
                </span>
                <h3 className="text-xs font-semibold text-foreground">
                  Giải trình từng mục cần chỉnh sửa ({openItems.length})
                </h3>
              </div>
            </div>

            <div className="divide-y divide-border rounded-md border border-border">
              {openItems.map((item, idx) => {
                const sev = severityDisplay(item.priority);
                const SevIcon = sev.Icon;
                const isOptional = !feedbackRequiresAction(item);
                const fieldId = `request-revision-response-${item.id}`;
                return (
                  <div key={item.id} className="space-y-2.5 p-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${sev.className}`}>
                        <SevIcon className="h-3 w-3" aria-hidden="true" />
                        {sev.label}
                      </span>
                      {item.locator ? (
                        <span className="text-muted-foreground">· {item.locator}</span>
                      ) : null}
                      {isOptional ? (
                        <span className="text-muted-foreground">· Tùy chọn</span>
                      ) : null}
                    </div>

                    <p className="max-w-[70ch] text-sm font-medium leading-6 text-foreground">
                      {item.description}
                    </p>

                    <div className="space-y-1.5 pt-0.5">
                      <label htmlFor={fieldId} className="block text-xs font-medium text-muted-foreground">
                        Phản hồi của nhóm
                        {isOptional ? (
                          <span className="ml-1 font-normal">(không bắt buộc)</span>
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
                        className="min-h-[84px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        placeholder={
                          isOptional
                            ? "Ghi chú ngắn cách nhóm đã xử lý hoặc lý do chưa áp dụng…"
                            : "Mô tả ngắn phần đã chỉnh sửa và vị trí trong bản thảo mới…"
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-border/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-md text-xs leading-5 text-muted-foreground">
              {selectedVersion
                ? t("Drafts stay private until you submit the revised manuscript. Only the mentor can accept a correction.")
                : "Chọn phiên bản bản thảo mới ở Bước 1 để bật nút lưu nháp và gửi chỉnh sửa."}
            </p>
            <div className="flex shrink-0 items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={saveResponses} disabled={!selectedVersion || savingResponses || actions.resubmit.isPending}>
                {t("Save response drafts")}
              </Button>
              <Button size="sm" className="gap-1.5" onClick={resubmit} disabled={!selectedVersion || actions.resubmit.isPending || savingResponses}>
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {actions.resubmit.isPending ? "Đang gửi…" : "Gửi bản chỉnh sửa"}
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Completed Notice */}
      {detail.status === "COMPLETED" && (
        <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/35 p-4 text-xs leading-5 text-muted-foreground">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-foreground">{t("Internal review completed for this revision. This is not publication acceptance. Authorship, CRediT and submission declarations remain separate checks.")}</p>
            {(detail.canRespond ?? isRequester) && detail.artifact.projectId && (
              <Link className="inline-block font-medium text-primary hover:underline" to={`/projects/${detail.artifact.projectId}?tab=contributions&contributionTab=readiness`}>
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
