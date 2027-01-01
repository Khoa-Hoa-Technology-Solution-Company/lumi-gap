import { MentorReviewFollowUp } from "@/features/reviews/components/mentor-review-follow-up";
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
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock3,
  ExternalLink,
  FileText,
  FolderKanban,
  Lightbulb,
  MessageSquareQuote,
  Send,
  Sparkles,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RequiredMark } from "@/components/ui/required-mark";
import { UserAvatar, getAvatarToneClass } from "@/components/ui/user-avatar";
import { useReviewRequest, useReviewRequestAction } from "@/features/reviews";
import { useSubmissionRevisions } from "@/features/submissions";
import { ReviewIntegrityChecklist } from "@/features/reviews/components/review-integrity-checklist";
import { ReviewTemplatePreviewDialog } from "@/features/reviews/components/review-template-selector-dialog";
import { reviewsApi } from "@/features/reviews/api/reviews.api";
import { internalAssessmentLabel } from "@/features/reviews/scientific-review-model";
import { isLumiGapSystemRubric, localizeSystemCriterion } from "@/features/reviews/system-rubric-i18n";
import { formatSubmissionTypeLabel } from "@/features/submissions/submission-review-status";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { feedbackRequiresAction, type FeedbackItemPriority } from "@trend/shared-types";
import { RevisionResponseText } from "@/features/reviews/components/revision-response-text";

const SEVERITY_SORT: Record<FeedbackItemPriority, number> = {
  MAJOR: 0,
  MINOR: 1,
  SUGGESTION: 2,
};

const REVISION_STATUS_META: Record<string, { labelVi: string; labelEn: string; className: string }> = {
  OPEN: {
    labelVi: "Chưa xử lý",
    labelEn: "Open",
    className: "border-border bg-muted/60 text-muted-foreground",
  },
  ADDRESSED: {
    labelVi: "Chờ giảng viên xác nhận",
    labelEn: "Awaiting mentor verification",
    className: "border-primary/25 bg-primary/10 text-primary",
  },
  ACCEPTED: {
    labelVi: "Đã xác nhận",
    labelEn: "Verified",
    className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  REOPENED: {
    labelVi: "Cần sửa lại",
    labelEn: "Reopened",
    className: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
};

function severityDisplay(priority: FeedbackItemPriority, isVi: boolean) {
  if (priority === "MAJOR") {
    return {
      label: isVi ? "Chỉnh sửa lớn" : "Major revision",
      Icon: AlertCircle,
      badgeClass: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25",
      accentBar: "border-l-rose-500/80 dark:border-l-rose-400/80",
    };
  }
  if (priority === "SUGGESTION") {
    return {
      label: isVi ? "Gợi ý" : "Suggestion",
      Icon: Lightbulb,
      badgeClass: "bg-muted text-muted-foreground border-border",
      accentBar: "border-l-border",
    };
  }
  return {
    label: isVi ? "Chỉnh sửa nhỏ" : "Minor revision",
    Icon: AlertTriangle,
    badgeClass: "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25",
    accentBar: "border-l-amber-500/80 dark:border-l-amber-400/80",
  };
}

const DEFAULT_REVIEW_WINDOW_DAYS = 30;

const REQUEST_STATUS_META: Record<string, { labelVi: string; labelEn: string; className: string; dot: string }> = {
  REQUESTED: {
    labelVi: "Chờ giảng viên phản hồi",
    labelEn: "Awaiting mentor response",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  ACCEPTED: {
    labelVi: "Giảng viên đã nhận",
    labelEn: "Accepted by mentor",
    className: "border-primary/30 bg-primary/10 text-primary",
    dot: "bg-primary",
  },
  IN_REVIEW: {
    labelVi: "Giảng viên đang đánh giá",
    labelEn: "In review",
    className: "border-primary/30 bg-primary/10 text-primary",
    dot: "bg-primary",
  },
  REVISION_REQUESTED: {
    labelVi: "Cần chỉnh sửa",
    labelEn: "Revision requested",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
    dot: "bg-rose-500",
  },
  RESUBMITTED: {
    labelVi: "Đã gửi bản chỉnh sửa",
    labelEn: "Revision resubmitted",
    className: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  SUBMITTED: {
    labelVi: "Đã có góp ý",
    labelEn: "Feedback submitted",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  COMPLETED: {
    labelVi: "Đã hoàn tất góp ý",
    labelEn: "Feedback completed",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  DECLINED: {
    labelVi: "Giảng viên đã từ chối",
    labelEn: "Declined",
    className: "border-border bg-muted/70 text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  CANCELLED: {
    labelVi: "Yêu cầu đã hủy",
    labelEn: "Cancelled",
    className: "border-border bg-muted/70 text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
};

const REVIEW_MODE_LABELS: Record<string, { vi: string; en: string }> = {
  RUBRIC_ASSESSMENT: { vi: "Đánh giá theo thang tiêu chí", en: "Rubric assessment" },
  STRUCTURED_REVIEW: { vi: "Phản biện có cấu trúc", en: "Structured review" },
  GUIDED_FEEDBACK: { vi: "Góp ý có hướng dẫn", en: "Guided feedback" },
};

const ASSESSMENT_META: Record<string, { vi: string; en: string; className: string }> = {
  STRONG: {
    vi: "Tốt",
    en: "Strong",
    className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  ACCEPTABLE: {
    vi: "Đạt yêu cầu",
    en: "Acceptable",
    className: "border-primary/25 bg-primary/10 text-primary",
  },
  NEEDS_IMPROVEMENT: {
    vi: "Cần cải thiện",
    en: "Needs improvement",
    className: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  WEAK: {
    vi: "Chưa đạt",
    en: "Weak",
    className: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  NOT_APPLICABLE: {
    vi: "Không áp dụng",
    en: "N/A",
    className: "border-border bg-muted text-muted-foreground",
  },
};

export function ReviewRequestDetailPage({ forceReader = false }: { forceReader?: boolean } = {}) {
  const { embedded, param, navigate, href, returnTo } = useReviewPageNavigation();
  const Container = embedded ? "section" : "main";
  const requestId = param("requestId") ?? "";
  const { t, language } = useI18n();
  const isVi = language !== "en";
  const dateLocale = isVi ? "vi-VN" : "en-US";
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
  const [templatePreviewOpen, setTemplatePreviewOpen] = useState(false);
  const [activeRoundId, setActiveRoundId] = useState<string>("");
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
      <Container className="mx-auto w-full max-w-[1160px] px-4 py-6 sm:px-6 lg:px-8">
        <div className="space-y-6">
          <div className="h-5 w-52 animate-pulse rounded bg-muted" />
          <div className="space-y-3 border-b border-border pb-6">
            <div className="h-5 w-44 animate-pulse rounded-full bg-muted" />
            <div className="h-8 w-2/3 animate-pulse rounded-lg bg-muted" />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-4">
              <div className="h-64 animate-pulse rounded-xl bg-muted" />
              <div className="h-44 animate-pulse rounded-xl bg-muted" />
            </div>
            <div className="space-y-4">
              <div className="h-40 animate-pulse rounded-xl bg-muted" />
              <div className="h-52 animate-pulse rounded-xl bg-muted" />
            </div>
          </div>
        </div>
      </Container>
    );
  }

  if (!detail || query.error) {
    const error = query.error as {
      response?: { status?: number; data?: { error?: { message?: string }; message?: string } };
      status?: number;
      message?: string;
    } | null;
    const status = error?.response?.status ?? error?.status;
    const serverMessage = (
      error?.response?.data?.error?.message ??
      error?.response?.data?.message ??
      error?.message ??
      ""
    ).toLowerCase();
    const unavailable = status === 403 || status === 404;
    const projectDeleted = status === 404 && serverMessage.includes("project not found");
    const requestMissing = status === 404 && !projectDeleted;
    const errorHeadline = projectDeleted
      ? (isVi
        ? "Dự án chứa yêu cầu phản biện này đã bị chuyển vào Thùng rác hoặc đã bị xóa."
        : "The project for this review request has been moved to Trash or deleted.")
      : requestMissing
        ? (isVi
          ? "Yêu cầu phản biện này không còn tồn tại (có thể dự án hoặc bản thảo liên quan đã bị xóa)."
          : "This review request no longer exists (the related project or manuscript may have been deleted).")
        : status === 403
          ? (isVi
            ? "Bạn không có quyền truy cập yêu cầu phản biện này."
            : "You do not have access to this review request.")
          : unavailable
            ? t("Không tìm thấy yêu cầu đánh giá này hoặc bạn không có quyền truy cập.")
            : t("mentorLifecycle.loadFailed");
    return (
      <Container className="mx-auto max-w-3xl px-4 py-12">
        <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-2.5">
            <p className="font-medium">{errorHeadline}</p>
            <div className="flex flex-wrap gap-2">
              {!unavailable ? (
                <Button size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
                  {t("Try again")}
                </Button>
              ) : null}
              {projectDeleted ? (
                <Button variant="outline" size="sm" asChild>
                  <Link to="/projects?view=trash">
                    {isVi ? "Mở Thùng rác dự án" : "Open project Trash"}
                  </Link>
                </Button>
              ) : null}
              <Button variant="outline" size="sm" asChild>
                <Link to={returnTo ?? href("/reviews")}>
                  {returnTo ? t("Back") : (isVi ? "Quay lại Trung tâm phản biện" : "Back to Review Center")}
                </Link>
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
  const isOverdue = Boolean(
    detail.dueAt &&
    new Date(detail.dueAt).getTime() < Date.now() &&
    ["REQUESTED", "ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(detail.status),
  );
  const acceptedNotOverdue = !readyForFeedback && ["ACCEPTED", "IN_REVIEW"].includes(detail.status) && deadline.getTime() >= Date.now();
  const canCancel = isRequester && (readyForFeedback || detail.status === "REQUESTED" || (["ACCEPTED", "IN_REVIEW"].includes(detail.status) && !acceptedNotOverdue));
  const canResubmit = (detail.canRespond ?? isRequester) && detail.status === "REVISION_REQUESTED" && openItems.length > 0;
  const pdfOptions = revisions.data?.filter((item) => item.revisionNumber > detail.artifact.revisionNumber) ?? [];
  const hasNewerRevision = pdfOptions.length > 0;
  const canResubmitInline = canResubmit && hasNewerRevision;

  const statusMeta = REQUEST_STATUS_META[readyForFeedback ? "ACCEPTED" : detail.status] ?? {
    labelVi: detail.status.replaceAll("_", " "),
    labelEn: detail.status.replaceAll("_", " "),
    className: "border-border bg-muted/70 text-muted-foreground",
    dot: "bg-muted-foreground/60",
  };
  const statusLabel = readyForFeedback
    ? t("mentorLifecycle.readyForFeedback")
    : (isVi ? statusMeta.labelVi : statusMeta.labelEn);
  const reviewMode = detail.templateVersion?.reviewMode;
  const reviewModeLabel = reviewMode
    ? (REVIEW_MODE_LABELS[reviewMode] ? (isVi ? REVIEW_MODE_LABELS[reviewMode]!.vi : REVIEW_MODE_LABELS[reviewMode]!.en) : reviewMode.replaceAll("_", " "))
    : undefined;
  const artifactTypeLabel = formatSubmissionTypeLabel(detail.artifact.type);
  const canOpenWorkspace = isReviewer && ["ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(detail.status) && Boolean(detail.assignment?.id);
  const orderedReviews = [...detail.reviews].reverse();

  async function resubmit() {
    if (!detail) return;
    if (!selectedVersion) return toast.error(isVi ? "Vui lòng chọn phiên bản bản thảo đã chỉnh sửa" : "Please select the revised manuscript version");
    for (const item of openItems) {
      const text = responses[item.id]?.trim() ?? "";
      if (!text && !feedbackRequiresAction(item)) continue;
      if (text.length < 3) {
        document.getElementById(`request-revision-response-${item.id}`)?.focus();
        return toast.error(isVi ? "Hãy nhập ít nhất 3 ký tự cho phản hồi này." : "Enter at least 3 characters for this response.");
      }
    }
    try {
      await actions.resubmit.mutateAsync({
        id: detail.id,
        input: {
          revisionId: selectedVersion,
          responses: openItems
            .filter((item) => Boolean(responses[item.id]?.trim()))
            .map((item) => ({ revisionItemId: item.id, responseText: (responses[item.id] ?? "").trim() })),
        },
      });
      setResponseDirty(false);
      toast.success(isVi ? "Đã gửi bản chỉnh sửa tới giảng viên đánh giá" : "Revised manuscript sent to mentor");
      await query.refetch();
    } catch (error) {
      const message = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      toast.error(message || (isVi ? "Không thể gửi lại bản chỉnh sửa lúc này" : "Could not resubmit revision right now"));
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
    <Container className="mx-auto w-full max-w-[1160px] px-4 py-6 sm:px-6 lg:px-8 space-y-6" data-no-i18n>
      {/* Top Contextual Breadcrumb */}
      {!embedded && (
        <nav aria-label={isVi ? "Điều hướng" : "Breadcrumb"} className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {projectSubmissionHref && !isReviewer ? (
            <>
              <Link
                to={projectSubmissionHref}
                className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                {isVi ? "Quay lại bản thảo trong dự án" : "Back to project manuscript"}
              </Link>
              <span aria-hidden="true" className="text-border-strong">/</span>
              <Link to={href("/reviews")} className="transition-colors hover:text-foreground">
                {isVi ? "Trung tâm phản biện" : "Review Center"}
              </Link>
            </>
          ) : (
            <Link
              to={href("/reviews")}
              className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {isVi ? "Trung tâm phản biện" : "Review Center"}
            </Link>
          )}
        </nav>
      )}

      {/* Clean Editorial Header */}
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline" className={`h-6 gap-1.5 rounded-full px-2.5 text-[11px] font-medium ${statusMeta.className}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
              {statusLabel}
            </Badge>
            <span className="inline-flex items-center rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
              {artifactTypeLabel} · v{detail.artifact.revisionNumber}
            </span>
            {detail.artifact.projectTitle && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <FolderKanban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {!isReviewer && detail.artifact.projectId ? (
                  <Link
                    to={`/projects/${encodeURIComponent(detail.artifact.projectId)}`}
                    className="truncate max-w-[260px] hover:text-foreground hover:underline"
                  >
                    {detail.artifact.projectTitle}
                  </Link>
                ) : (
                  <span className="truncate max-w-[260px]">{detail.artifact.projectTitle}</span>
                )}
              </span>
            )}
          </div>

          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] leading-snug text-foreground break-words sm:text-[26px]">
            {detail.artifact.title}
          </h1>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canOpenWorkspace && (
            <Button size="sm" className="h-9 gap-1.5 px-4 text-xs" asChild>
              <Link to={href(`/reviews/${encodeURIComponent(detail.assignment.id)}`)}>
                {t(readyForFeedback ? "mentorLifecycle.startFeedback" : "Open review workspace")}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          )}
          {manuscriptActionHref && (
            <Button
              size="sm"
              variant={canOpenWorkspace ? "outline" : "default"}
              className="h-9 gap-1.5 px-3.5 text-xs"
              asChild
            >
              <Link to={manuscriptActionHref}>
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                {isVi ? `Mở bản thảo (v${detail.artifact.revisionNumber})` : `Open manuscript (v${detail.artifact.revisionNumber})`}
              </Link>
            </Button>
          )}
        </div>
      </header>

      {/* Main 2-Column Reading + Metadata Layout */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left Primary Column: Action & Review History */}
        <div className="min-w-0 space-y-6">
          {/* Mentor Accept / Decline Invitation (Reviewer only) */}
          {canAccept && (
            <section className="rounded-xl border border-primary/25 bg-primary/[0.04] p-5 space-y-3">
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold text-foreground">
                  {t(readyForFeedback ? "mentorLifecycle.readyForFeedback" : "mentorWorkspace.reviewInvitationTitle")}
                </h2>
                <p className="max-w-[66ch] text-sm leading-relaxed text-muted-foreground">
                  {t(readyForFeedback ? "mentorLifecycle.readyForFeedbackBody" : "mentorWorkspace.reviewInvitationHint")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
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

          {/* Next-Step Banner When Revision Is Requested But No Newer Manuscript Exists Yet */}
          {canResubmit && !hasNewerRevision && (
            <section className="flex flex-col gap-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-background text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-foreground">
                    {isVi ? "Cập nhật bản thảo để gửi bản chỉnh sửa" : "Update manuscript before resubmitting"}
                  </h2>
                  <p className="max-w-[62ch] text-xs leading-5 text-muted-foreground">
                    {isVi
                      ? `Chưa có phiên bản mới hơn v${detail.artifact.revisionNumber}. Hãy chỉnh sửa theo ${openItems.length} góp ý bên dưới, tạo phiên bản mới rồi quay lại gửi giải trình.`
                      : `No version newer than v${detail.artifact.revisionNumber} exists yet. Revise the manuscript based on the ${openItems.length} item(s) below, save a new version, then resubmit.`}
                  </p>
                </div>
              </div>
              <Button size="sm" className="h-9 shrink-0 gap-1.5 text-xs" asChild>
                <Link to={projectSubmissionHref ?? `/submissions/${submissionId}`}>
                  {isVi ? "Mở bản thảo để chỉnh sửa" : "Open manuscript to revise"}
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </section>
          )}

          {/* Completed Notice */}
          {detail.status === "COMPLETED" && (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4 text-xs leading-5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium text-foreground">
                  {t("Internal review completed for this revision. This is not publication acceptance. Authorship, CRediT and submission declarations remain separate checks.")}
                </p>
                {(detail.canRespond ?? isRequester) && detail.artifact.projectId && (
                  <Link className="inline-flex items-center gap-1 font-medium text-primary hover:underline" to={`/projects/${detail.artifact.projectId}?tab=contributions&contributionTab=readiness`}>
                    {t("Open internal submission checks")}
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </div>
          )}

          {/* Actionable 2-Step Revision Response & Resubmit Workspace */}
          {canResubmitInline && (
            <section className="space-y-5 rounded-xl border border-primary/25 bg-card p-5 shadow-[var(--shadow-glass)] sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <h2 className="font-display text-base font-semibold text-foreground">
                    {isVi ? "Gửi bản chỉnh sửa & giải trình phản hồi" : "Submit revised manuscript & responses"}
                  </h2>
                  <p className="max-w-[66ch] text-xs leading-5 text-muted-foreground">
                    {isVi
                      ? "Chọn phiên bản bản thảo mới đã cập nhật, sau đó mô tả ngắn cách nhóm đã xử lý từng yêu cầu bên dưới."
                      : "Select the revised manuscript version, then explain how your team addressed each item below."}
                  </p>
                </div>
                <Badge variant="outline" className="h-6 px-2.5 text-[11px] font-medium tabular-nums">
                  {isVi ? `${openItems.length} mục cần phản hồi` : `${openItems.length} open item(s)`}
                </Badge>
              </div>

              {/* Step 1: Select revised manuscript version */}
              <div className="space-y-2.5 border-t border-border/80 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 font-mono text-[11px] font-semibold text-primary">
                      1
                    </span>
                    <label htmlFor="resubmit-version-select" className="text-xs font-semibold text-foreground">
                      {isVi ? "Chọn phiên bản bản thảo mới" : "Select revised manuscript version"}
                      <RequiredMark />
                    </label>
                  </div>
                  <Link
                    to={projectSubmissionHref ?? `/submissions/${submissionId}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    {isVi ? "Quản lý / tải phiên bản khác" : "Manage versions"}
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
                  <option value="">{isVi ? "Chọn phiên bản đã chỉnh sửa" : "Choose revised version"}</option>
                  {pdfOptions.map((revision) => (
                    <option key={revision._id} value={revision._id}>
                      {isVi ? `Phiên bản v${revision.revisionNumber}` : `Version v${revision.revisionNumber}`} · {new Date(revision.createdAt).toLocaleDateString(dateLocale)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Step 2: Address each open revision item */}
              <div className="space-y-3 border-t border-border/80 pt-4">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 font-mono text-[11px] font-semibold text-primary">
                    2
                  </span>
                  <h3 className="text-xs font-semibold text-foreground">
                    {isVi ? `Giải trình từng mục cần chỉnh sửa (${openItems.length})` : `Address revision items (${openItems.length})`}
                  </h3>
                </div>

                <div className="space-y-3">
                  {openItems.map((item, idx) => {
                    const sev = severityDisplay(item.priority, isVi);
                    const SevIcon = sev.Icon;
                    const isOptional = !feedbackRequiresAction(item);
                    const fieldId = `request-revision-response-${item.id}`;
                    return (
                      <div
                        key={item.id}
                        className={`space-y-2.5 rounded-lg border border-border border-l-2 bg-muted/15 p-4 ${sev.accentBar}`}
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${sev.badgeClass}`}>
                            <SevIcon className="h-3 w-3" aria-hidden="true" />
                            {sev.label}
                          </span>
                          {item.locator ? (
                            <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground border border-border/70">
                              {item.locator}
                            </span>
                          ) : null}
                          {isOptional ? (
                            <span className="text-muted-foreground">· {isVi ? "Tùy chọn" : "Optional"}</span>
                          ) : null}
                        </div>

                        <p className="max-w-[68ch] text-sm font-medium leading-6 text-foreground">
                          {item.description}
                        </p>

                        <div className="space-y-1.5 pt-0.5">
                          <label htmlFor={fieldId} className="block text-xs font-medium text-muted-foreground">
                            {isVi ? "Phản hồi của nhóm" : "Team response"}
                            {isOptional ? (
                              <span className="ml-1 font-normal">({isVi ? "không bắt buộc" : "optional"})</span>
                            ) : (
                              <RequiredMark />
                            )}
                          </label>
                          <textarea
                            id={fieldId}
                            minLength={3}
                            maxLength={10000}
                            required={!isOptional}
                            aria-required={!isOptional}
                            aria-label={item.description}
                            value={responses[item.id] ?? ""}
                            onChange={(event) => {
                              setResponses((current) => ({ ...current, [item.id]: event.target.value }));
                              setResponseDirty(true);
                            }}
                            className="min-h-[84px] w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            placeholder={
                              isOptional
                                ? (isVi ? "Ghi chú ngắn cách nhóm đã xử lý hoặc lý do chưa áp dụng…" : "Briefly note how you addressed this or why you skipped it…")
                                : (isVi ? "Mô tả ngắn phần đã chỉnh sửa và vị trí trong bản thảo mới…" : "Briefly describe what changed and where in the revised manuscript…")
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
                    : (isVi ? "Chọn phiên bản bản thảo mới ở Bước 1 để bật nút lưu nháp và gửi chỉnh sửa." : "Select a revised manuscript in Step 1 to enable saving drafts and submitting.")}
                </p>
                <div className="flex shrink-0 items-center justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={saveResponses} disabled={!selectedVersion || savingResponses || actions.resubmit.isPending}>
                    {t("Save response drafts")}
                  </Button>
                  <Button size="sm" className="gap-1.5" onClick={resubmit} disabled={!selectedVersion || actions.resubmit.isPending || savingResponses}>
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    {actions.resubmit.isPending
                      ? (isVi ? "Đang gửi…" : "Submitting…")
                      : (isVi ? "Gửi bản chỉnh sửa" : "Submit revision")}
                  </Button>
                </div>
              </div>
            </section>
          )}

          {/* Review Feedback & Rounds */}
          <section className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <h2 className="font-display text-base font-semibold text-foreground">
                {orderedReviews.length > 1
                  ? (isVi ? "Lịch sử phản biện & góp ý" : "Review history & feedback")
                  : (isVi ? "Góp ý của giảng viên" : "Mentor feedback")}
              </h2>

              {orderedReviews.length > 1 && (
                <div
                  role="tablist"
                  aria-label={isVi ? "Chọn vòng phản biện" : "Select review round"}
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5"
                >
                  {orderedReviews.map((r, idx) => {
                    const selectedId = orderedReviews.some((x) => x.id === activeRoundId)
                      ? activeRoundId
                      : orderedReviews[0]?.id;
                    const isSelected = r.id === selectedId;
                    const rVer = revisions.data?.find((item) => item._id === r.revisionId)?.revisionNumber;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        onClick={() => setActiveRoundId(r.id)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          isSelected
                            ? "bg-card text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <span>{isVi ? `Vòng ${r.roundNumber}` : `Round ${r.roundNumber}`}</span>
                        {rVer ? (
                          <span className="font-mono text-[10px] opacity-75 tabular-nums">v{rVer}</span>
                        ) : null}
                        {idx === 0 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {orderedReviews.length > 0 ? (() => {
              const selectedReview = orderedReviews.find((r) => r.id === activeRoundId) ?? orderedReviews[0]!;
              const isLatestRound = selectedReview.id === orderedReviews[0]?.id;
              const review = selectedReview;
              const roundTemplate = review.templateVersion ?? detail.templateVersion;
              const revNumber = revisions.data?.find((item) => item._id === review.revisionId)?.revisionNumber;
              const sortedRevisions = [...review.requiredRevisions].sort(
                (a, b) => (SEVERITY_SORT[a.priority] ?? 1) - (SEVERITY_SORT[b.priority] ?? 1),
              );
              const openInThisRound = sortedRevisions.filter((item) => ["OPEN", "REOPENED"].includes(item.status));
              const acceptedInThisRound = sortedRevisions.filter((item) => item.status === "ACCEPTED");
              const hideOpenItemsHere = canResubmitInline && isLatestRound && openInThisRound.length > 0;
              const displayedRevisions = hideOpenItemsHere
                ? sortedRevisions.filter((item) => !["OPEN", "REOPENED"].includes(item.status))
                : sortedRevisions;
              const hasCriteriaResponses = Boolean(
                roundTemplate?.criteria.some((c) => review.responses.some((r) => r.criterionKey === c.key)),
              );

              return (
                <article
                  key={review.id}
                  className="overflow-hidden rounded-xl border border-border bg-card shadow-[var(--shadow-glass)]"
                >
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-muted/20 px-5 py-3.5 sm:px-6">
                    <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                      <span className="font-display text-[15px] font-semibold text-foreground">
                        {isVi ? `Vòng ${review.roundNumber}` : `Round ${review.roundNumber}`}
                      </span>
                      {revNumber ? (
                        <span className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground border border-border/70 tabular-nums">
                          v{revNumber}
                        </span>
                      ) : null}
                      <Badge variant="outline" className="h-5 bg-background px-2 text-[11px] font-medium">
                        {t(internalAssessmentLabel(review.overallAssessment, review.status)) || review.status}
                      </Badge>
                      {review.weightedScore != null && review.weightedScore > 0 && (
                        <span className="inline-flex items-center rounded-md border border-border bg-background px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground">
                          {review.weightedScore.toFixed(2)} <span className="ml-0.5 font-normal text-muted-foreground">/ 5.0</span>
                        </span>
                      )}
                    </div>
                    {review.submittedAt && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {new Date(review.submittedAt).toLocaleDateString(dateLocale)}
                      </span>
                    )}
                  </header>

                  <div className="space-y-5 px-5 py-5 sm:px-6">
                          {/* Overall Comment */}
                          {review.overallComment && (
                            <div className="space-y-1.5">
                              <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                                {isVi ? "Nhận xét tổng quan" : "Overall assessment"}
                              </h3>
                              <p className="max-w-[70ch] whitespace-pre-wrap text-[15px] leading-[1.65] text-foreground">
                                {review.overallComment}
                              </p>
                            </div>
                          )}

                          {/* Strengths & Concerns */}
                          {(review.keyStrengths || review.keyConcerns) && (
                            <div className="grid gap-3.5 sm:grid-cols-2">
                              {review.keyStrengths && (
                                <div className="rounded-lg border border-border/80 bg-muted/25 p-4 space-y-1.5">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                    <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                    <span>{isVi ? "Điểm nổi bật" : "Key strengths"}</span>
                                  </div>
                                  <p className="whitespace-pre-wrap text-[13px] leading-6 text-foreground/85">
                                    {review.keyStrengths}
                                  </p>
                                </div>
                              )}
                              {review.keyConcerns && (
                                <div className="rounded-lg border border-border/80 bg-muted/25 p-4 space-y-1.5">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                    <span>{isVi ? "Điểm cần lưu ý" : "Key concerns"}</span>
                                  </div>
                                  <p className="whitespace-pre-wrap text-[13px] leading-6 text-foreground/85">
                                    {review.keyConcerns}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Rubric Criteria Breakdown */}
                          {hasCriteriaResponses && roundTemplate && (
                            <div className="space-y-2.5 border-t border-border/70 pt-4">
                              <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                                 {review.artifactRevision?.reviewScope?.mode === "EXCERPT"
                                   ? t("reviewWorkspace.scopedRubric.result")
                                   : t("reviewWorkspace.modeTab.rubric")}
                              </h3>
                              <div className="divide-y divide-border/70 overflow-hidden rounded-lg border border-border/80 bg-background/50">
                                {roundTemplate.criteria.map((criterion) => {
                                  const response = review.responses.find((item) => item.criterionKey === criterion.key);
                                  if (!response) return null;
                                  const isSys = isLumiGapSystemRubric(roundTemplate.guidelines);
                                  const loc = localizeSystemCriterion(criterion, language, isSys, {
                                    artifactType: detail.artifact.type,
                                    versionNumber: roundTemplate.versionNumber,
                                    guidelines: roundTemplate.guidelines,
                                  });
                                  const assessMeta = response.assessment ? ASSESSMENT_META[response.assessment] : undefined;
                                  return (
                                    <div key={criterion.key} className="space-y-1.5 px-4 py-3">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h4 className="text-[13px] font-semibold text-foreground">{loc.title}</h4>
                                        <div className="flex items-center gap-2">
                                           {response.scopeStatus ? (
                                             <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                               {t(`reviewWorkspace.scopedRubric.${response.scopeStatus}`)}
                                             </span>
                                           ) : null}
                                          {response.assessment && (
                                            <span
                                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                                assessMeta?.className ?? "border-border bg-muted text-muted-foreground"
                                              }`}
                                            >
                                              {assessMeta
                                                ? (isVi ? assessMeta.vi : assessMeta.en)
                                                : response.assessment.replaceAll("_", " ")}
                                            </span>
                                          )}
                                          {response.score !== undefined && response.score !== null && (
                                            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground">
                                              {criterion.levels.length
                                                ? `${response.score}/${Math.max(...criterion.levels.map(level => level.score))}`
                                                : response.score}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      {response.comment && (
                                        <p className="max-w-[68ch] whitespace-pre-wrap text-[13px] leading-6 text-foreground/85">
                                          {response.comment}
                                        </p>
                                      )}
                                      {response.evidence && (
                                        <p className="border-l-2 border-border pl-2.5 text-xs leading-5 text-muted-foreground">
                                          <span className="font-medium text-foreground/80">{isVi ? "Dẫn chiếu: " : "Reference: "}</span>
                                          {response.evidence}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Integrity Checklist (read-only) */}
                          {review.integrityChecks && Object.keys(review.integrityChecks).length > 0 && (
                            <div className="border-t border-border/70 pt-4">
                              <ReviewIntegrityChecklist variant="readonly" disabled value={review.integrityChecks} onChange={() => {}} />
                            </div>
                          )}

                          {hideOpenItemsHere && (
                            <p className="rounded-lg border border-primary/20 bg-primary/[0.04] px-3.5 py-2.5 text-xs text-muted-foreground">
                              {isVi ? (
                                <>
                                  Có <span className="font-semibold text-foreground tabular-nums">{openInThisRound.length}</span> mục cần chỉnh sửa từ vòng này — hãy phản hồi ngay ở khung <span className="font-medium text-foreground">Gửi bản chỉnh sửa</span> phía trên.
                                </>
                              ) : (
                                <>
                                  <span className="font-semibold text-foreground tabular-nums">{openInThisRound.length}</span> open item(s) from this round — respond in the submission panel above.
                                </>
                              )}
                            </p>
                          )}

                          {/* Revision Items */}
                          {displayedRevisions.length > 0 && (
                            <div className="space-y-2.5 border-t border-border/70 pt-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                                  {isVi ? "Mục cần chỉnh sửa" : "Requested revisions"}
                                </h3>
                                <span className="text-[11px] tabular-nums text-muted-foreground">
                                  {isVi
                                    ? `${displayedRevisions.length} mục${acceptedInThisRound.length > 0 ? ` · ${acceptedInThisRound.length} đã xác nhận` : ""}`
                                    : `${displayedRevisions.length} item(s)${acceptedInThisRound.length > 0 ? ` · ${acceptedInThisRound.length} verified` : ""}`}
                                </span>
                              </div>
                              <ul className="space-y-2.5">
                                {displayedRevisions.map((item) => {
                                  const sev = severityDisplay(item.priority, isVi);
                                  const SevIcon = sev.Icon;
                                  const st = REVISION_STATUS_META[item.status] ?? {
                                    labelVi: item.status,
                                    labelEn: item.status,
                                    className: "border-border bg-muted/50 text-muted-foreground",
                                  };
                                  return (
                                    <li
                                      key={item.id}
                                      className={`space-y-2 rounded-lg border border-border/80 border-l-2 bg-background/60 p-3.5 text-xs ${sev.accentBar}`}
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${sev.badgeClass}`}>
                                            <SevIcon className="h-3 w-3" aria-hidden="true" />
                                            {sev.label}
                                          </span>
                                          {item.locator && (
                                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                                              {item.locator}
                                            </span>
                                          )}
                                        </div>
                                        <Badge variant="outline" className={`h-5 px-2 text-[10px] font-medium ${st.className}`}>
                                          {isVi ? st.labelVi : st.labelEn}
                                        </Badge>
                                      </div>

                                      <p className="max-w-[68ch] text-sm leading-6 text-foreground">{item.description}</p>

                                      {item.quotation && (
                                        <blockquote className="border-l-2 border-border pl-3 text-xs italic leading-5 text-muted-foreground">
                                          “{item.quotation}”
                                        </blockquote>
                                      )}

                                      {item.responses
                                        ?.filter((response) => response.status !== "DRAFT")
                                        .map((response) => (
                                          <div
                                            key={response.submissionRevisionId}
                                            className="rounded-md border border-border/70 bg-muted/35 px-3 py-2 text-xs leading-5 text-foreground/90"
                                          >
                                            <span className="font-semibold text-muted-foreground">
                                              {isVi ? "Phản hồi của nhóm: " : "Team response: "}
                                            </span>
                                            <RevisionResponseText text={response.responseText} />
                                          </div>
                                        ))}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                  </div>
                </article>
              );
            })() : (
              <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card px-6 py-12 text-center shadow-[var(--shadow-glass)]">
                <div className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-muted/50 text-muted-foreground">
                  <Clock3 className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 text-sm font-semibold text-foreground">
                  {isVi ? "Chưa có phản hồi từ giảng viên" : "No mentor feedback yet"}
                </h3>
                <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                  {isVi
                    ? `Hệ thống sẽ thông báo ngay khi giảng viên hoàn tất nhận xét cho phiên bản v${detail.artifact.revisionNumber}.`
                    : `You will be notified as soon as the mentor submits feedback for version v${detail.artifact.revisionNumber}.`}
                </p>
                {projectSubmissionHref && (
                  <div className="mt-4">
                    <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" asChild>
                      <Link to={projectSubmissionHref}>
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        {isVi ? "Xem bản thảo trong dự án" : "View manuscript in project"}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Metadata Sidebar */}
        <aside className="space-y-4 lg:sticky lg:top-6">
          {/* People Card */}
          <section className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-glass)] space-y-3.5">
            <h2 className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              {isVi ? "Người tham gia" : "Participants"}
            </h2>

            <div className="space-y-3">
              {/* Reviewer */}
              <div className="flex items-start gap-3">
                <UserAvatar
                  src={detail.reviewer.avatarUrl}
                  name={detail.reviewer.fullName}
                  className={`h-9 w-9 text-xs ${getAvatarToneClass(detail.reviewer.fullName)}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {isVi ? "Giảng viên đánh giá" : "Assigned mentor"}
                  </p>
                  <Link
                    to={`/academics/${encodeURIComponent(detail.reviewer.id)}`}
                    className="block truncate text-sm font-semibold text-foreground transition-colors hover:text-primary hover:underline"
                  >
                    {detail.reviewer.fullName}
                  </Link>
                  {detail.reviewer.institution && (
                    <p className="truncate text-xs text-muted-foreground">{detail.reviewer.institution}</p>
                  )}
                </div>
              </div>

              <div className="border-t border-border/70" />

              {/* Requester */}
              <div className="flex items-start gap-3">
                <UserAvatar
                  src={detail.requester.avatarUrl}
                  name={detail.requester.fullName}
                  className={`h-9 w-9 text-xs ${getAvatarToneClass(detail.requester.fullName)}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {isVi ? "Người gửi yêu cầu" : "Requested by"}
                  </p>
                  <Link
                    to={`/academics/${encodeURIComponent(detail.requester.id)}`}
                    className="block truncate text-sm font-semibold text-foreground transition-colors hover:text-primary hover:underline"
                  >
                    {detail.requester.fullName}
                  </Link>
                </div>
              </div>
            </div>

            {detail.mentorRelationshipActive && detail.origin !== "MENTOR_GUIDANCE" && (
              <p className="rounded-lg border border-border/70 bg-muted/35 px-3 py-2 text-[11px] leading-4 text-muted-foreground">
                {isVi
                  ? "Giảng viên này cũng đang là cố vấn dự án. Yêu cầu phản biện này được theo dõi độc lập."
                  : "This lecturer is also a project advisor. This review request is tracked independently."}
              </p>
            )}
          </section>

          {/* Request Details Card */}
          <section className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-glass)] space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              {isVi ? "Thông tin đánh giá" : "Review details"}
            </h2>

            <dl className="divide-y divide-border/60 text-xs">
              <div className="flex items-center justify-between gap-3 py-2 first:pt-0">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <Calendar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isVi ? "Ngày gửi" : "Sent on"}</span>
                </dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {new Date(detail.createdAt).toLocaleDateString(dateLocale)}
                </dd>
              </div>

              {detail.dueAt && (
                <div className="flex items-center justify-between gap-3 py-2">
                  <dt className="flex items-center gap-1.5 text-muted-foreground">
                    <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{isVi ? "Hạn phản biện" : "Due date"}</span>
                  </dt>
                  <dd className={`font-medium tabular-nums ${isOverdue ? "text-destructive" : "text-foreground"}`}>
                    {new Date(detail.dueAt).toLocaleDateString(dateLocale)}
                  </dd>
                </div>
              )}

              {reviewModeLabel && (
                <div className="flex items-start justify-between gap-3 py-2">
                  <dt className="flex items-center gap-1.5 text-muted-foreground shrink-0">
                    <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{isVi ? "Hình thức" : "Review mode"}</span>
                  </dt>
                  <dd className="text-right font-medium text-foreground">{reviewModeLabel}</dd>
                </div>
              )}

              <div className="flex items-start justify-between gap-3 py-2 last:pb-0">
                <dt className="flex items-center gap-1.5 text-muted-foreground shrink-0">
                  <ClipboardList className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isVi ? "Biểu mẫu" : "Rubric"}</span>
                </dt>
                <dd className="text-right font-medium text-foreground">
                  {detail.templateVersion ? (
                    <button
                      type="button"
                      onClick={() => setTemplatePreviewOpen(true)}
                      className="inline-flex items-center gap-1 text-right font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                    >
                      <span>
                        {t("mentorLifecycle.templateValue", {
                          version: detail.templateVersion.versionNumber,
                          count: detail.templateVersion.criteria.length,
                        })}
                      </span>
                      <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </button>
                  ) : (
                    t("mentorLifecycle.noTemplate")
                  )}
                </dd>
              </div>
            </dl>

            {detail.message && (
              <div className="space-y-1.5 border-t border-border/70 pt-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                  <MessageSquareQuote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isVi ? "Lời nhắn khi gửi" : "Message to mentor"}</span>
                </div>
                <p className="whitespace-pre-wrap rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-xs leading-5 text-foreground/90 break-words">
                  {detail.message}
                </p>
              </div>
            )}
          </section>

          {/* Cancellation Window / Secondary Action Card */}
          {(canCancel || (isRequester && acceptedNotOverdue)) && (
            <section className="rounded-xl border border-border bg-card p-4 space-y-2.5">
              {isRequester && acceptedNotOverdue && (
                <p className="text-xs leading-5 text-muted-foreground">
                  {isVi ? (
                    <>
                      Giảng viên đã tiếp nhận đánh giá nên tạm thời chưa thể hủy. Nếu quá hạn{" "}
                      <span className="font-medium text-foreground tabular-nums">{deadline.toLocaleDateString(dateLocale)}</span>{" "}
                      mà chưa có phản hồi, bạn có thể hủy và mời giảng viên khác.
                    </>
                  ) : (
                    <>
                      The mentor has accepted this review, so it cannot be cancelled yet. If there is no response after{" "}
                      <span className="font-medium text-foreground tabular-nums">{deadline.toLocaleDateString(dateLocale)}</span>,
                      you can cancel and invite another reviewer.
                    </>
                  )}
                </p>
              )}
              {canCancel && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 w-full justify-center gap-1.5 border-destructive/30 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setCancelOpen(true)}
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  {isVi ? "Hủy yêu cầu đánh giá" : "Cancel review request"}
                </Button>
              )}
            </section>
          )}
        </aside>
      </div>

      {/* Rubric Template Criteria Preview Dialog */}
      {detail.templateVersion && (
        <ReviewTemplatePreviewDialog
          open={templatePreviewOpen}
          onOpenChange={setTemplatePreviewOpen}
          templateVersion={detail.templateVersion}
          artifactType={detail.artifact.type}
        />
      )}

      {/* Cancel Request Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{isVi ? "Hủy yêu cầu đánh giá này?" : "Cancel this review request?"}</DialogTitle>
            <DialogDescription>
              {isVi
                ? "Giảng viên sẽ ngừng quyền truy cập vào không gian đánh giá của yêu cầu này. Mọi góp ý đã gửi trước đó luôn được giữ lại."
                : "The mentor will lose access to this review workspace. Any previously submitted feedback is always preserved."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              {isVi ? "Giữ lại yêu cầu" : "Keep request"}
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                try {
                  await actions.cancel.mutateAsync(detail.id);
                  toast.success(isVi ? "Đã hủy yêu cầu đánh giá" : "Review request cancelled");
                  navigate(projectSubmissionHref ?? "/reviews");
                } catch {
                  toast.error(isVi ? "Không thể hủy yêu cầu này ở thời điểm hiện tại" : "Could not cancel this request right now");
                }
              }}
            >
              {isVi ? "Xác nhận hủy" : "Confirm cancel"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Container>
  );
}
