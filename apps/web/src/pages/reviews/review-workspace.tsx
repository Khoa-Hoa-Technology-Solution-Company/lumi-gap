import { ReadOnlyAssignmentView } from "@/features/reviews/components/mentor-review-follow-up";
import { MentorReviewScopeNote } from "@/features/submissions/components/mentor-review-scope";
import { useReviewPageNavigation } from "@/features/reviews/hooks/use-review-page-navigation";
import { useQueryClient } from "@tanstack/react-query";
import { AssignedRevisionReader } from "@/features/reviews/components/assigned-revision-reader";
import type { PdfViewState } from "@/features/reviews/components/pdf-manuscript-viewer";
import { PreviousRevisionPanel } from "@/features/reviews/components/previous-revision-panel";
import { RevisionCompareView } from "@/features/reviews/components/revision-compare-view";
import {
  buildCompatiblePriorCriteriaMap,
  resolveComparisonBaseline,
} from "@/features/reviews/revision-comparison";
import { submissionsApi } from "@/features/submissions";
import { reviewsApi } from "@/features/reviews/api/reviews.api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLatest } from "@/hooks/use-latest";
import {
  feedbackRequiresAction,
  isFeedbackItemComplete,
  hasIntegrityExplanation,
  hasLinkedReviewFeedback,
  mentorFeedbackIssue,
  requiresScientificIntegrity,
  scientificIntegrityChecks,
  type AcademicReviewInput,
  type FeedbackItemPriority,
  type MentorReviewOutcome as MentorOutcome,
  type ReviewRevisionSeverity,
  type RequiredRevisionInput,
  type OverallAcademicAssessment,
  type ScientificIntegrityCheckKey,
  type StructuredAssessment,
} from "@trend/shared-types";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Columns2,
  Download,
  FileText,
  GripVertical,
  History,
  Lock,
  MessageSquareText,
  Plus,
  RotateCcw,
  Save,
  Send,
  Shapes,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageSkeleton, SectionErrorState } from "@/components/loading";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useReviewWorkspace, useSaveReview, useSubmitReview } from "@/features/reviews";
import { CompactRubricMatrix } from "@/features/reviews/components/compact-rubric-matrix";
import { ReviewFeedbackItems } from "@/features/reviews/components/review-feedback-items";
import { ReviewIntegrityChecklist } from "@/features/reviews/components/review-integrity-checklist";
import { formatFriendlyTemplateName, ReviewTemplateSelectorDialog } from "@/features/reviews/components/review-template-selector-dialog";
import {
  computeRubricReadiness,
  criterionNeedsLowScoreComment,
  type ReadinessIssue,
} from "@/features/reviews/review-readiness";
import { internalAssessmentLabel, rubricDetailedMetrics } from "@/features/reviews/scientific-review-model";
import {
  isLumiGapSystemRubric,
  localizeIntegrityTitle,
  localizeSystemCriterion,
  localizeSystemGuideline,
  localizeSystemLevelDescription,
} from "@/features/reviews/system-rubric-i18n";
import { useI18n } from "@/i18n";
import { AssignedReviewAdvisory } from "@/features/reviews/components/assigned-review-advisory";
import { MentorReviewOutcome } from "@/features/reviews/components/mentor-review-outcome";
import { NextMentorReview } from "@/features/reviews/components/next-mentor-review";
import { useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import "./review-workspace.css";

type CriterionState = {
  comment: string;
  evidence: string;
  assessment?: StructuredAssessment;
  performanceLevelId?: string;
  notApplicable: boolean;
};
type ResponseState = Record<string, CriterionState>;
type RevisionDraft = RequiredRevisionInput;
type RubricSection = "criteria" | "integrity" | "summary";
type CriteriaViewMode = "compact" | "full";
type CriteriaFilter = "all" | "unscored";
type MobileTab = "manuscript" | "feedback";
type RoundPanel = "current" | "previous";

const DEFAULT_SPLIT_PCT = 55;

const assessmentOptions: Array<{ value: StructuredAssessment; key: string }> = [
  { value: "MAJOR_ISSUES", key: "reviewWorkspace.assessment.MAJOR_ISSUES" },
  { value: "NEEDS_IMPROVEMENT", key: "reviewWorkspace.assessment.NEEDS_IMPROVEMENT" },
  { value: "ADEQUATE", key: "reviewWorkspace.assessment.ADEQUATE" },
  { value: "STRONG", key: "reviewWorkspace.assessment.STRONG" },
  { value: "NOT_APPLICABLE", key: "reviewWorkspace.assessment.NOT_APPLICABLE" },
];

function shortLevelLabel(rawLabel: string, language: string): string {
  const parts = rawLabel.split(/\s*\/\s*/).map(p => p.trim()).filter(Boolean);
  if (parts.length === 2) {
    return language === "vi" ? parts[1]! : parts[0]!;
  }
  return rawLabel;
}

function modeLabel(mode: string, t: (key: string) => string): string {
  if (["RUBRIC_ASSESSMENT", "STRUCTURED_REVIEW", "GUIDED_FEEDBACK"].includes(mode)) {
    return t(`reviewTemplates.mode.${mode}`);
  }
  return mode.replaceAll("_", " ");
}

function formatScoreValue(score: number, language: string): string {
  const fixed = score.toFixed(2);
  return language === "vi" ? fixed.replace(".", ",") : fixed;
}

export function ReviewAssignmentReaderPage() {
  const { href, param, returnTo } = useReviewPageNavigation();
  const assignmentId = param("assignmentId") ?? "";
  const query = useReviewWorkspace(assignmentId);
  const { t } = useI18n();
  if (query.isLoading) return <p role="status" className="py-6 text-sm">{t("loading.reviewCenter")}</p>;
  if (query.error || !query.data) return <div role="alert" className="space-y-3 py-6 text-sm">
    <p>{t("mentorLifecycle.unavailable")}</p>
    <Link className="text-primary underline" to={returnTo ?? href("/reviews")}>{t("Back")}</Link>
  </div>;
  return <ReadOnlyAssignmentView workspace={query.data} assignmentId={assignmentId} />;
}

export function ReviewWorkspacePage() {
  const { t, language } = useI18n();
  const client = useQueryClient();
  const { embedded, param, navigate, href } = useReviewPageNavigation();
  const Container = embedded ? "section" : "main";
  const assignmentId = param("assignmentId") ?? "";
  const query = useReviewWorkspace(assignmentId);
  const save = useSaveReview(assignmentId);
  const submit = useSubmitReview(assignmentId);

  const initialized = useRef<string>();
  const sending = useRef(false);
  const editGeneration = useRef(0);
  const submitKey = useRef(crypto.randomUUID());

  // Core review state
  const [integrityChecks, setIntegrityChecks] = useState<NonNullable<AcademicReviewInput["integrityChecks"]>>({});
  const [responses, setResponses] = useState<ResponseState>({});
  const [keyStrengths, setKeyStrengths] = useState("");
  const [keyConcerns, setKeyConcerns] = useState("");
  const [overallComment, setOverallComment] = useState("");
  const [overallAssessment, setOverallAssessment] = useState<OverallAcademicAssessment>();
  const [feedbackIntegrityChecks, setFeedbackIntegrityChecks] = useState<NonNullable<AcademicReviewInput["feedbackIntegrityChecks"]>>({});
  const [mentorOutcome, setMentorOutcome] = useState<MentorOutcome>();
  const [revisionSeverity, setRevisionSeverity] = useState<ReviewRevisionSeverity>("MINOR_REVISION");
  const draftUpdatedAt = useRef<string | null>(null);
  const [requiredRevisions, setRequiredRevisions] = useState<RevisionDraft[]>([]);

  // Workspace mode & UI state
  const [workspaceView, setWorkspaceView] = useState<"review" | "compare">("review");
  const [selectedBaselineId, setSelectedBaselineId] = useState<string>("");
  const [verifyingItemIds, setVerifyingItemIds] = useState<Record<string, boolean>>({});
  const verificationLocks = useRef(new Set<string>());
  const [verificationErrors, setVerificationErrors] = useState<Record<string, string>>({});
  const [jumpToPageRequest, setJumpToPageRequest] = useState<{ page: number; nonce: number } | null>(null);
  const [assignedPdfCache, setAssignedPdfCache] = useState<{ revisionId: string; blob: Blob } | null>(null);
  const assignedPdfViewRef = useRef<PdfViewState | null>(null);
  const initializedDocument = useRef("");
  const [rubricSection, setRubricSection] = useState<RubricSection>("criteria");
  const [criteriaViewMode, setCriteriaViewMode] = useState<CriteriaViewMode>("compact");
  const [roundPanel, setRoundPanel] = useState<RoundPanel>("current");
  const [mobileTab, setMobileTab] = useState<MobileTab>("manuscript");
  const [criteriaFilter, setCriteriaFilter] = useState<CriteriaFilter>("all");
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  // Save & Dialog state
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [guidelinesOpen, setGuidelinesOpen] = useState(false);
  const [templateSelectorOpen, setTemplateSelectorOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [artifactOpen, setArtifactOpen] = useState(false);

  // Split view draggable divider state
  const gridRef = useRef<HTMLDivElement>(null);
  const evalPaneRef = useRef<HTMLDivElement>(null);
  const evalScrollRef = useRef<HTMLDivElement>(null);
  const [splitPct, setSplitPct] = useState<number>(DEFAULT_SPLIT_PCT);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [isNarrowPanel, setIsNarrowPanel] = useState(false);

  // Criteria & Integrity UI focus state
  const [expandedCriterionKey, setExpandedCriterionKey] = useState<string | null>(null);
  const [focusedIntegrityKey, setFocusedIntegrityKey] = useState<ScientificIntegrityCheckKey | null>(null);
  const [missingListOpen, setMissingListOpen] = useState(false);
  const [activeKey, setActiveKey] = useState<string>("");
  const [openKeys, setOpenKeys] = useState<Record<string, boolean>>({});
  const [fullEvidenceOpenKeys, setFullEvidenceOpenKeys] = useState<Record<string, boolean>>({});

  useUnsavedWorkspace(dirty);

  const isMentorGuidance = query.data?.request?.origin === "MENTOR_GUIDANCE";
  const effectiveFeedbackMode = isMentorGuidance && !query.data?.request?.formalReviewRequired &&
    (!query.data?.templateVersion || query.data.review?.feedbackOnly === true || query.data.review?.recommendation === "COMMENT_ONLY");
  const templatePin = query.data?.request?.templateVersionId === undefined ? query.data?.templateVersion?.id : query.data.request.templateVersionId;
  const allowsFormalAssessment = query.data?.artifactRevision?.reviewScope?.mode !== "EXCERPT";
  const commentOnly = !isMentorGuidance && query.data?.review?.recommendation === "COMMENT_ONLY";

  const paramRef = useLatest(param);
  useEffect(() => {
    const initKey = `${assignmentId}:${query.data?.roundNumber}:${query.data?.artifactRevision?.id}:${query.data?.templateVersion?.id ?? ""}:${effectiveFeedbackMode}`;
    if (!query.data || initialized.current === initKey) return;
    initialized.current = initKey;
    setVerificationErrors({});

    const documentKey = assignmentId + ":" + query.data.artifactRevision?.id;
    const sameDocument = initializedDocument.current === documentKey;
    if (!sameDocument) {
      initializedDocument.current = documentKey;
      const requestedCompare = paramRef.current("mode") === "compare" &&
        (query.data.comparisonVersions?.length ?? 0) >= 2 && Boolean(query.data.artifactRevision?.id);
      setWorkspaceView(requestedCompare ? "compare" : "review");
      setSelectedBaselineId("");
      setJumpToPageRequest(null);
      assignedPdfViewRef.current = null;
    }
    setRubricSection(effectiveFeedbackMode ? "summary" : "criteria");
    const hasPendingPreviousItems = query.data.previousRevisionItems.some(
      item => feedbackRequiresAction(item) && item.status !== "ACCEPTED",
    );
    setRoundPanel(!sameDocument && hasPendingPreviousItems ? "previous" : "current");
    setAttemptedSubmit(false);
    setCriteriaFilter("all");
    setExpandedCriterionKey(null);

    const savedReview = query.data.review;
    const completedFeedback = savedReview?.status === "SUBMITTED" && effectiveFeedbackMode;
    setIntegrityChecks(completedFeedback ? {} : savedReview?.integrityChecks ?? {});
    setFeedbackIntegrityChecks(completedFeedback
      ? Object.fromEntries(Object.entries(savedReview.integrityChecks ?? {}).flatMap(([key, value]) => value.status === "CONCERN" ? [[key, { status: "CONCERN", note: value.note } as const]] : []))
      : savedReview?.feedbackIntegrityChecks ?? {});
    draftUpdatedAt.current = savedReview?.status === "DRAFT" ? savedReview.updatedAt ?? null : null;
    submitKey.current = crypto.randomUUID();
    setKeyStrengths(query.data.review?.keyStrengths ?? "");
    setKeyConcerns(query.data.review?.keyConcerns ?? "");
    setOverallComment(query.data.review?.overallComment ?? "");
    setOverallAssessment(savedReview?.overallAssessment ?? undefined);
    setRevisionSeverity(savedReview?.overallAssessment === "MAJOR_REVISION" || savedReview?.overallAssessment === "NOT_READY" ? "MAJOR_REVISION" : "MINOR_REVISION");
    if (savedReview?.mentorAction === "RESUBMIT" || ["MINOR_REVISION", "MAJOR_REVISION", "NOT_READY"].includes(savedReview?.overallAssessment ?? "")) {
      setMentorOutcome("REQUEST_RESUBMISSION");
    } else if (savedReview?.overallAssessment === "STRONG" && !effectiveFeedbackMode) {
      setMentorOutcome("INTERNAL_APPROVAL");
    } else {
      setMentorOutcome(effectiveFeedbackMode || savedReview?.overallAssessment === "COMPLETE" ? "SEND_FEEDBACK" : undefined);
    }

    setRequiredRevisions(
      query.data.requiredRevisions.map(item => ({
        priority: item.priority,
        description: item.description,
        locator: item.locator ?? undefined,
        criterionKey: item.criterionKey ?? undefined,
        integrityCheckKey: item.integrityCheckKey ?? undefined,
        requiresAction: item.requiresAction ?? undefined,
        quotation: item.quotation ?? undefined,
      })),
    );
    setResponses(
      Object.fromEntries(
        query.data.criteria.map(criterion => {
          const stored = query.data!.responses.find(item => item.criterionKey === criterion.key);
          return [
            criterion.key,
            {
              comment: stored?.comment ?? "",
              evidence: stored?.evidence ?? "",
              assessment: (stored?.assessment ?? undefined) as StructuredAssessment | undefined,
              performanceLevelId: stored?.performanceLevelId ?? undefined,
              notApplicable: stored?.notApplicable ?? false,
            },
          ];
        }),
      ),
    );
    const firstKey = query.data.criteria[0]?.key ?? "";
    setActiveKey(firstKey);
    setOpenKeys(firstKey ? { [firstKey]: true } : {});
    setDirty(false);
    setSaveState("saved");
  }, [assignmentId, query.data, paramRef, effectiveFeedbackMode]);

  const payload = useCallback((submitting = false): AcademicReviewInput => {
    const quickSubmission = submitting && effectiveFeedbackMode;
    return {
      expectedRevisionId: query.data?.artifactRevision?.id,
      expectedTemplateVersionId: templatePin,
      expectedRoundNumber: query.data?.roundNumber,
      expectedDraftUpdatedAt: draftUpdatedAt.current,
      overallComment: overallComment.trim() || undefined,
      overallAssessment: isMentorGuidance ? undefined : overallAssessment,
      keyStrengths: keyStrengths.trim() || undefined,
      keyConcerns: keyConcerns.trim() || undefined,
      feedbackOnly: effectiveFeedbackMode && templatePin ? true : undefined,
      mentorOutcome: isMentorGuidance ? mentorOutcome : undefined,
      ...(isMentorGuidance && mentorOutcome === "REQUEST_RESUBMISSION" ? { revisionSeverity } : {}),
      integrityChecks: quickSubmission ? undefined : integrityChecks,
      feedbackIntegrityChecks: isMentorGuidance ? feedbackIntegrityChecks : undefined,
      responses: effectiveFeedbackMode ? [] : (query.data?.criteria ?? []).map(criterion => ({
        criterionKey: criterion.key,
        comment: responses[criterion.key]?.comment.trim() || undefined,
        evidence: responses[criterion.key]?.evidence.trim() || undefined,
        assessment: responses[criterion.key]?.assessment,
        performanceLevelId: responses[criterion.key]?.performanceLevelId,
        notApplicable: responses[criterion.key]?.notApplicable,
      })),
      requiredRevisions: requiredRevisions
        .filter(item => !submitting || item.description.trim())
        .map(item => ({
          ...item,
          description: item.description.trim(),
          locator: item.locator?.trim() || undefined,
          quotation: item.quotation?.trim() || undefined,
        })),
    };
  }, [
    effectiveFeedbackMode, feedbackIntegrityChecks, integrityChecks, isMentorGuidance, keyConcerns,
    keyStrengths, mentorOutcome, revisionSeverity, overallAssessment, overallComment, query.data?.artifactRevision?.id,
    query.data?.criteria, query.data?.roundNumber, templatePin, requiredRevisions, responses,
  ]);

  useEffect(() => {
    if (!dirty || saveState === "error" || !query.data || query.data.review?.status === "SUBMITTED") return;
    const generation = editGeneration.current;
    const timer = window.setTimeout(async () => {
      if (save.isPending || sending.current) return;
      setSaveState("saving");
      try {
        const saved = await save.mutateAsync(payload());
        draftUpdatedAt.current = saved?.review?.updatedAt ?? draftUpdatedAt.current;
        if (editGeneration.current === generation) {
          setDirty(false);
          setSaveState("saved");
        }
      } catch {
        if (editGeneration.current === generation) setSaveState("error");
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [dirty, payload, query.data, save, saveState]);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  // Drag-to-resize split pane handler
  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (event: PointerEvent) => {
      const container = gridRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPct = ((event.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.max(32, Math.min(72, Math.round(rawPct))));
    };
    const onUp = () => setDraggingSplit(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [draggingSplit]);

  // Observe Review Panel width to switch matrix cleanly to narrow-panel list fallback
  useEffect(() => {
    const node = evalPaneRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width ?? 0;
      if (width > 0) setIsNarrowPanel(width < 500);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [query.data]);

  const markDirty = () => {
    editGeneration.current += 1;
    submitKey.current = crypto.randomUUID();
    setDirty(true);
    setSaveState("saving");
  };

  const isCriterionComplete = useCallback(
    (criterion: { key: string; allowNotApplicable: boolean }) => {
      const response = responses[criterion.key];
      if (!response) return false;
      if (response.notApplicable) return criterion.allowNotApplicable;
      if (query.data?.templateVersion?.reviewMode === "RUBRIC_ASSESSMENT") return Boolean(response.performanceLevelId);
      if (query.data?.templateVersion?.reviewMode === "STRUCTURED_REVIEW") {
        return Boolean(response.assessment);
      }
      return Boolean(response.comment.trim());
    },
    [query.data?.templateVersion?.reviewMode, responses],
  );

  const completedCount = useMemo(
    () => (query.data?.criteria ?? []).filter(isCriterionComplete).length,
    [isCriterionComplete, query.data?.criteria],
  );

  if (query.isLoading) {
    return (
      <Container className={embedded ? "rw-shell" : "rw-shell rw-shell-standalone"}>
        <PageSkeleton variant="review-workspace" embedded={embedded} label={t("loading.reviewWorkspace")} />
      </Container>
    );
  }
  if (!query.data || query.error) {
    return (
      <Container className="mx-auto max-w-2xl px-4 py-12">
        <SectionErrorState
          error={query.error}
          title={t("reviewWorkspace.unavailable")}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Container>
    );
  }

  const workspace = query.data;
  const assignedType = workspace.artifactRevision?.contentType;
  const assignedContentType = isMentorGuidance && assignedType === "LATEX" ? "PDF" : assignedType;
  const assignedPdf = assignedContentType === "PDF";
  const artifactText = assignedPdf ? undefined : workspace.artifactContent;
  const mode = workspace.templateVersion?.reviewMode ?? "GUIDED_FEEDBACK";
  const systemRubric = isLumiGapSystemRubric(workspace.templateVersion?.guidelines, workspace.templateVersion?.templateSource);
  const rubricContext = {
    artifactType: workspace.assignment.submissionId.submissionType,
    versionNumber: workspace.templateVersion?.versionNumber,
    guidelines: workspace.templateVersion?.guidelines,
  };
  const metrics = rubricDetailedMetrics(workspace.criteria, responses);
  const uniformMaxScore = (() => {
    if (mode !== "RUBRIC_ASSESSMENT" || workspace.criteria.length === 0) return null;
    const maxes = workspace.criteria.map(c =>
      c.levels.length > 0 ? Math.max(...c.levels.map(l => l.score)) : null,
    );
    const first = maxes[0];
    if (first == null || maxes.some(m => m !== first)) return null;
    return first;
  })();
  const mentorPolicy = isMentorGuidance ? { formalReviewRequired: workspace.request?.formalReviewRequired, internalApproval: mentorOutcome === "INTERNAL_APPROVAL" } : undefined;
  const integrityRequired = !effectiveFeedbackMode && requiresScientificIntegrity(workspace.templateVersion?.guidelines, workspace.request?.origin, mentorPolicy);
  const showIntegrity = integrityRequired || (!effectiveFeedbackMode && Object.keys(integrityChecks).length > 0);
  const decisionAssessment = !isMentorGuidance ? overallAssessment :
    mentorOutcome === "INTERNAL_APPROVAL" ? "STRONG" :
    mentorOutcome === "SEND_FEEDBACK" ? "COMPLETE" :
    mentorOutcome === "REQUEST_RESUBMISSION" ? revisionSeverity : undefined;
  const completed = workspace.review?.status === "SUBMITTED" && workspace.request?.status !== "RESUBMITTED";
  const revisionNum = workspace.artifactRevision?.revisionNumber ?? workspace.assignment.submissionId.currentRevisionNumber;
  const allExpanded = workspace.criteria.length > 0 && workspace.criteria.every(c => openKeys[c.key]);
  const totalCriteria = workspace.criteria.length;
  const unscoredCount = totalCriteria - completedCount;

  const hasPreviousRound =
    workspace.previousRevisionItems.length > 0 || (workspace.previousReviews?.length ?? 0) > 0;
  const previousCount = workspace.previousRevisionItems.length || (workspace.previousReviews?.length ?? 0);

  const comparisonBaseline = resolveComparisonBaseline({
    artifactRevision: workspace.artifactRevision,
    comparisonVersions: workspace.comparisonVersions,
    previousReviews: workspace.previousReviews,
    previousRevisionItems: workspace.previousRevisionItems,
  });

  const activeCompareBefore =
    comparisonBaseline.status === "available"
      ? comparisonBaseline.selectableBaselines.find(v => v.id === selectedBaselineId) ?? comparisonBaseline.defaultBefore
      : undefined;

  const priorCriteriaMap = buildCompatiblePriorCriteriaMap({
    previousReviews: workspace.previousReviews,
    currentTemplateVersionId: workspace.templateVersion?.id,
  });

  const latestPriorIntegrityReview = [...(workspace.previousReviews ?? [])]
    .sort((a, b) => b.roundNumber - a.roundNumber)
    .find(rev => rev.integrityChecks && Object.keys(rev.integrityChecks).length > 0);
  const priorIntegrity = latestPriorIntegrityReview
    ? { roundNumber: latestPriorIntegrityReview.roundNumber, checks: latestPriorIntegrityReview.integrityChecks }
    : undefined;

  const handleVerifyRevisionItem = async (itemId: string, status: "ACCEPTED" | "REOPENED") => {
    const lockKey = `${assignmentId}:${workspace.artifactRevision?.id}:${itemId}`;
    if (!workspace.request || verificationLocks.current.has(lockKey)) return;
    verificationLocks.current.add(lockKey);
    setVerifyingItemIds(prev => ({ ...prev, [itemId]: true }));
    setVerificationErrors(prev => ({ ...prev, [itemId]: "" }));
    let saved = false;
    try {
      await reviewsApi.verifyRevision(
        workspace.request.id,
        itemId,
        status,
        workspace.artifactRevision?.id,
      );
      saved = true;
      await query.refetch({ throwOnError: true });
      await client.invalidateQueries({ queryKey: ["review-requests"] });
      await client.invalidateQueries({ queryKey: ["submissions"] });
      await client.invalidateQueries({ queryKey: ["mentor-workspace"] });
    } catch {
      const message = t(saved ? "reviewWorkspace.revisionFirst.refreshError" : "reviewWorkspace.verifyError");
      setVerificationErrors(prev => ({ ...prev, [itemId]: message }));
      toast.error(message);
    } finally {
      verificationLocks.current.delete(lockKey);
      setVerifyingItemIds(prev => ({ ...prev, [itemId]: false }));
    }
  };

  const handleJumpToPdfPage = (pageNum: number) => {
    setWorkspaceView("review");
    setMobileTab("manuscript");
    setJumpToPageRequest({ page: pageNum, nonce: Date.now() });
  };

  const handleAssignedBlobLoaded = (revId: string, blob: Blob) => {
    setAssignedPdfCache(prev => (prev?.revisionId === revId && prev.blob === blob ? prev : { revisionId: revId, blob }));
  };

  const cachedBlobForAssigned =
    workspace.artifactRevision?.id && assignedPdfCache?.revisionId === workspace.artifactRevision.id
      ? assignedPdfCache.blob
      : null;

  const visibleCriteria =
    criteriaFilter === "unscored"
      ? workspace.criteria.filter(c => !isCriterionComplete(c))
      : workspace.criteria;

  const nonEmptyIssues = requiredRevisions.filter(isFeedbackItemComplete);
  const allCriteriaOrderMap = new Map(workspace.criteria.map((c, idx) => [c.key, idx]));
  const revisionCountByCriterion = nonEmptyIssues.reduce<Record<string, number>>((acc, item) => {
    if (item.criterionKey) acc[item.criterionKey] = (acc[item.criterionKey] ?? 0) + 1;
    return acc;
  }, {});

  const readiness = computeRubricReadiness({
    criteria: workspace.criteria,
    getCriterionTitle: criterion => localizeSystemCriterion(criterion, language, systemRubric, rubricContext).title,
    responses,
    reviewMode: mode,
    commentOnly,
    overallAssessment: decisionAssessment ?? "",
    assessmentPolicy: mentorPolicy,
    optionalIntegrityInSummary: isMentorGuidance && !showIntegrity,
    overallComment,
    requiredRevisions,
    integrityChecks: { ...feedbackIntegrityChecks, ...integrityChecks },
    guidelines: workspace.templateVersion?.guidelines ?? [],
    origin: workspace.request?.origin,
    previousRevisionItems: workspace.previousRevisionItems,
  });

  const criteriaIssueCount =
    readiness.missingRequiredCriteria.length + readiness.lowScoreMissingCommentCriteria.length;
  function switchRubricSection(next: RubricSection) {
    setRoundPanel("current");
    setRubricSection(next);
    if (evalScrollRef.current) {
      evalScrollRef.current.scrollTop = 0;
    }
  }

  function handleCreateRevisionFromCriterion(draft: {
    criterionKey: string;
    description: string;
    priority: FeedbackItemPriority;
    locator?: string;
    quotation?: string;
  }): { added: boolean; duplicate?: boolean } {
    const normalizedDesc = draft.description.trim().toLowerCase();
    if (!normalizedDesc) return { added: false };
    const isDuplicate = requiredRevisions.some(
      item =>
        (item.criterionKey ?? "") === draft.criterionKey &&
        item.description.trim().toLowerCase() === normalizedDesc,
    );
    if (isDuplicate) return { added: false, duplicate: true };
    setRequiredRevisions(current => [
      ...current,
      {
        priority: draft.priority,
        description: draft.description.trim(),
        criterionKey: draft.criterionKey,
        locator: draft.locator?.trim() || undefined,
        quotation: draft.quotation?.trim() || undefined,
      },
    ]);
    markDirty();
    return { added: true };
  }

  function handleUpdateRevisionFromCriterion(
    index: number,
    draft: {
      criterionKey: string;
      description: string;
      priority: FeedbackItemPriority;
      locator?: string;
      quotation?: string;
    },
  ): { updated: boolean; duplicate?: boolean } {
    const normalizedDesc = draft.description.trim().toLowerCase();
    if (!normalizedDesc) return { updated: false };
    const isDuplicate = requiredRevisions.some(
      (item, i) =>
        i !== index &&
        (item.criterionKey ?? "") === draft.criterionKey &&
        item.description.trim().toLowerCase() === normalizedDesc,
    );
    if (isDuplicate) return { updated: false, duplicate: true };
    setRequiredRevisions(current =>
      current.map((item, i) =>
        i === index
          ? {
            priority: draft.priority,
            description: draft.description.trim(),
            criterionKey: draft.criterionKey,
            locator: draft.locator?.trim() || undefined,
            quotation: draft.quotation?.trim() || undefined,
          }
          : item,
      ),
    );
    markDirty();
    return { updated: true };
  }

  function handleDeleteRevisionFromCriterion(index: number) {
    setRequiredRevisions(current => current.filter((_, i) => i !== index));
    markDirty();
  }

  function handleCreateRevisionFromConcern(draft: {
    description: string;
    priority: FeedbackItemPriority;
    locator?: string;
  }): { added: boolean; duplicate?: boolean } {
    const normalizedDesc = draft.description.trim().toLowerCase();
    if (!normalizedDesc) return { added: false };
    const isDuplicate = requiredRevisions.some(
      item => !item.criterionKey && item.description.trim().toLowerCase() === normalizedDesc,
    );
    if (isDuplicate) return { added: false, duplicate: true };
    setRequiredRevisions(current => [
      ...current,
      {
        priority: draft.priority,
        description: draft.description.trim(),
        locator: draft.locator?.trim() || undefined,
      },
    ]);
    markDirty();
    return { added: true };
  }

  function jumpToIntegrityCheck(checkKey?: ScientificIntegrityCheckKey) {
    setSubmitOpen(false);
    setMissingListOpen(false);
    setRoundPanel("current");
    setRubricSection("integrity");
    setFocusedIntegrityKey(checkKey ?? null);
    window.requestAnimationFrame(() => {
      scrollInnerTo(checkKey ? `integrity-row-${checkKey}` : "review-integrity");
    });
  }

  function jumpToReadinessIssue(issue: ReadinessIssue) {
    setSubmitOpen(false);
    setMissingListOpen(false);
    if (issue.targetSection === "previous") {
      setRoundPanel("previous");
      return;
    }
    if (issue.targetSection === "integrity") {
      jumpToIntegrityCheck(issue.integrityCheckKey);
      return;
    }
    setRoundPanel("current");
    setRubricSection(issue.targetSection === "revisions" ? "summary" : issue.targetSection);
    if (issue.criterionKey) {
      setCriteriaFilter("all");
      setExpandedCriterionKey(issue.criterionKey);
      setActiveKey(issue.criterionKey);
      setOpenKeys(current => ({ ...current, [issue.criterionKey!]: true }));
      window.requestAnimationFrame(() => scrollInnerTo(`criterion-${issue.criterionKey}`));
      return;
    }
    if (issue.focusElementId) {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(issue.focusElementId!);
        if (!el) return;
        const details = el.closest("details");
        if (details) details.open = true;
        scrollInnerTo(issue.focusElementId!);
        el.focus({ preventScroll: true });
      });
    }
  }

  const feedbackIssues = (): ReadinessIssue[] => {
    const action = mentorOutcome === "REQUEST_RESUBMISSION" ? "RESUBMIT" : "CONTINUE";
    const issue = mentorFeedbackIssue({ overallComment, requiredRevisions, feedbackIntegrityChecks }, action, {
      unresolved: readiness.unresolvedPreviousCount,
      awaitingVerification: readiness.addressedPreviousCount,
      verified: workspace.previousRevisionItems.filter(item => feedbackRequiresAction(item) && item.status === "ACCEPTED").length,
    });
    if (issue === "verifyPrevious" || issue === "unresolvedPrevious") {
      return [{
        id: issue, category: "previous_round", targetSection: "previous",
        labelKey: issue === "verifyPrevious" ? "reviewWorkspace.readiness.verifyPreviousAddressed" : "reviewWorkspace.readiness.resolvePreviousForCommentOnly",
        labelValues: { count: issue === "verifyPrevious" ? readiness.addressedPreviousCount : readiness.unresolvedPreviousCount },
      }];
    }
    const issues: ReadinessIssue[] = [];
    const shortItem = requiredRevisions.some(item => item.description.trim() && !isFeedbackItemComplete(item));
    const concern = Object.keys(feedbackIntegrityChecks).find(key => !hasIntegrityExplanation({ integrityChecks: feedbackIntegrityChecks, requiredRevisions }, key));
    if (issue && (issue !== "missingComment" || (!shortItem && !concern))) issues.push({
      id: issue, category: issue === "missingComment" ? "summary" : "revisions", targetSection: "summary",
      focusElementId: issue === "missingComment" ? "review-overall-comment" : "review-feedback-items",
      labelKey: "reviewWorkspace.feedbackFirst." + issue,
    });
    if (shortItem) issues.push({
      id: "feedback-length", category: "revisions", targetSection: "summary",
      focusElementId: "review-feedback-items", labelKey: "reviewWorkspace.feedbackFirst.itemTooShort",
    });
    if (concern) issues.push({
      id: "feedback-integrity-note", category: "integrity", targetSection: "summary",
      focusElementId: `integrity-note-${concern}`, labelKey: "reviewWorkspace.feedbackFirst.concernNoteMin",
    });
    return issues;
  };
  const submissionIssues = effectiveFeedbackMode ? feedbackIssues() : readiness.issues;

  const handleDownloadPdf = () => {
    if (!workspace.artifactRevision) return;
    void submissionsApi
      .downloadRevision(
        workspace.assignment.submissionId.id,
        workspace.artifactRevision.id,
        workspace.artifactRevision.revisionNumber,
      )
      .catch(() => toast.error(t("reviewWorkspace.pdfUnavailable")));
  };

  function updateResponse(key: string, change: Partial<CriterionState>) {
    setResponses(current => ({
      ...current,
      [key]: {
        ...current[key],
        comment: current[key]?.comment ?? "",
        evidence: current[key]?.evidence ?? "",
        notApplicable: current[key]?.notApplicable ?? false,
        ...change,
      },
    }));
    markDirty();
  }

  function scrollInnerTo(elementId: string) {
    const container = evalScrollRef.current;
    const target = document.getElementById(elementId);
    if (!target) return;
    if (container && container.scrollHeight > container.clientHeight + 2) {
      const top = target.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 8;
      container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    } else if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function focusCriterion(key: string, collapseOthers = true) {
    setActiveKey(key);
    setOpenKeys(current => (collapseOthers ? { [key]: true } : { ...current, [key]: true }));
    window.requestAnimationFrame(() => scrollInnerTo(`criterion-${key}`));
  }

  function toggleExpandAll() {
    if (allExpanded) {
      const keep = activeKey || workspace.criteria[0]?.key || "";
      setOpenKeys(keep ? { [keep]: true } : {});
    } else {
      setOpenKeys(Object.fromEntries(workspace.criteria.map(c => [c.key, true])));
    }
  }

  async function saveNow() {
    const generation = editGeneration.current;
    setSaveState("saving");
    try {
      const saved = await save.mutateAsync(payload());
      draftUpdatedAt.current = saved?.review?.updatedAt ?? draftUpdatedAt.current;
      if (editGeneration.current === generation) {
        setDirty(false);
        setSaveState("saved");
      }
      toast.success(t("reviewWorkspace.toast.saved"));
      return true;
    } catch {
      if (editGeneration.current === generation) setSaveState("error");
      toast.error(t("reviewWorkspace.toast.saveError"));
      return false;
    }
  }

  function requestOpenSubmit() {
    setAttemptedSubmit(true);
    if (save.isPending) return;
    if (submissionIssues.length > 0) {
      jumpToReadinessIssue(submissionIssues[0]!);
      setMissingListOpen(true);
      return;
    }
    setSubmitOpen(true);
  }

  async function submitNow() {
    if (sending.current) return;
    sending.current = true;
    try {
      const submitted = await submit.mutateAsync({ ...payload(true), clientKey: submitKey.current });
      toast.success(t("reviewWorkspace.toast.submitted"));
      setDirty(false);
      setSaveState("saved");
      setAttemptedSubmit(false);
      if (workspace.request?.origin === "MENTOR_GUIDANCE" && workspace.request.id) {
        const context = new URLSearchParams({ detailTab: "feedback" });
        if (submitted?.review?.id) context.set("reviewId", submitted.review.id);
        navigate(`/review-requests/${encodeURIComponent(workspace.request.id)}?${context}`, { replace: true });
      } else if (!embedded) navigate("/reviews");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      toast.error(message || t("reviewWorkspace.toast.submitError"));
    } finally {
      sending.current = false;
      setSubmitOpen(false);
    }
  }

  const saveIndicator = (
          <span className="rw-save-pill" data-state={saveState} role="status" aria-live="polite">
            <span className="rw-save-dot" aria-hidden="true" />
            <span>
              {saveState === "saving"
                ? t("reviewWorkspace.savingDraft")
                : saveState === "error"
                  ? t("reviewWorkspace.autosaveFailed")
                  : t("reviewWorkspace.draftSaved")}
            </span>
          </span>
  );
  const reviewComment = (
    <label className="block space-y-1 text-sm font-semibold">
      <span id="review-overall-heading">{t("reviewWorkspace.feedbackFirst.overallLabel")}</span>
      <textarea id="review-overall-comment" disabled={completed} value={overallComment} maxLength={20000}
        onChange={event => { setOverallComment(event.target.value); markDirty(); }}
        placeholder={t("reviewWorkspace.feedbackFirst.overallPlaceholder")}
        className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm font-normal leading-6 focus-visible:ring-2 focus-visible:ring-ring" />
    </label>
  );
  const resubmission = mentorOutcome === "REQUEST_RESUBMISSION";
  const firstRequiredDraftIndex = resubmission
    ? requiredRevisions.findIndex(item => feedbackRequiresAction(item) && !item.description.trim())
    : -1;
  const renderFeedbackItems = (scope?: Pick<RequiredRevisionInput, "criterionKey" | "integrityCheckKey">) => {
    const criterionKey = scope?.criterionKey;
    const criterionComment = criterionKey ? responses[criterionKey]?.comment.trim() : undefined;
    const canMoveComment = criterionKey && criterionComment && mode !== "GUIDED_FEEDBACK"
      && isFeedbackItemComplete({ description: criterionComment })
      && !requiredRevisions.some(item => item.criterionKey === criterionKey && item.description.trim() === criterionComment);
    return <ReviewFeedbackItems
      key={scope ? undefined : resubmission ? "resubmission" : "feedback"}
      startEditingIndex={!scope && firstRequiredDraftIndex >= 0 ? firstRequiredDraftIndex : undefined}
      items={requiredRevisions} disabled={completed}
      scope={scope}
      getPage={assignedPdf ? () => assignedPdfViewRef.current?.page : undefined}
      canEditQuotation={Boolean(artifactText)}
      takeCriterionComment={canMoveComment ? () => {
        updateResponse(criterionKey, { comment: "" });
        return criterionComment;
      } : undefined}
      canSetAction={isMentorGuidance}
      newItemsRequireAction={!scope && resubmission}
      compactEditor={isMentorGuidance && !scope}
      criteria={effectiveFeedbackMode ? [] : workspace.criteria.map(criterion => ({
        key: criterion.key, title: localizeSystemCriterion(criterion, language, systemRubric, rubricContext).title,
      }))}
      onOpenCriterion={criterionKey => jumpToReadinessIssue({
        id: criterionKey, category: "criterion", targetSection: "criteria", criterionKey, labelKey: "",
      })}
      onChange={update => { setRequiredRevisions(update); markDirty(); }} />;
  };
  const feedbackItems = renderFeedbackItems();

  const showProjectSubtitle =
    Boolean(workspace.projectTitle) &&
    workspace.projectTitle!.trim().toLowerCase() !== workspace.assignment.submissionId.title.trim().toLowerCase();

  return (
    <Container className={embedded ? "rw-shell" : "rw-shell rw-shell-standalone"} data-no-i18n>
      {!embedded ? (
        <div className="mb-2.5">
          <Link
            to={href("/reviews")}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t("reviewWorkspace.backToCenter")}</span>
          </Link>
        </div>
      ) : null}

      {/* Compact Single-Row Header */}
      <header className="rw-header">
        <div className="rw-header-main">
          <div className="rw-header-title-row">
            <h1 className="truncate" title={workspace.assignment.submissionId.title}>{workspace.assignment.submissionId.title}</h1>
            <Badge variant="secondary" className="h-5 px-2 text-[11px] font-semibold">
              v{revisionNum}
            </Badge>
            <Badge variant="outline" className="h-5 px-2 text-[11px]">
              {t("reviewWorkspace.round", { round: workspace.roundNumber })}
            </Badge>
            <Badge
              variant="outline"
              className={
                effectiveFeedbackMode
                  ? "h-5 border-primary/30 bg-primary/10 px-2 text-[11px] text-primary"
                  : !isMentorGuidance
                    ? "h-5 border-indigo-500/30 bg-indigo-500/10 px-2 text-[11px] text-indigo-700 dark:text-indigo-300"
                    : "h-5 px-2 text-[11px]"
              }
            >
              {effectiveFeedbackMode
                ? t("reviewTemplates.selector.noTemplateShort")
                : !isMentorGuidance
                  ? t("reviewWorkspace.modeBadge.peerReview")
                  : workspace.templateVersion ? formatFriendlyTemplateName(workspace.templateVersion.templateName, workspace.assignment.submissionId.submissionType, t) + " · v" + workspace.templateVersion.versionNumber : modeLabel(mode, t)}
            </Badge>
          </div>
          <div className="rw-header-meta">
            {showProjectSubtitle ? (
              <>
                <span className="font-medium text-foreground/80">{workspace.projectTitle}</span>
                <span aria-hidden="true">·</span>
              </>
            ) : null}
            {workspace.delivery ? (
              <>
                <span>{workspace.delivery.authors.join(", ")}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {t("mentorWorkspace.sentAt")} {new Date(workspace.delivery.sentAt).toLocaleString(language)}
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="rw-header-actions">
          {saveIndicator}

          {/* Compact Compare Mode Toggle (Review Mode only — Compare Mode has its own Back to review bar) */}
          {workspaceView === "review" && comparisonBaseline.status === "available" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              data-testid="header-compare-toggle"
              onClick={() => setWorkspaceView("compare")}
            >
              <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {t("reviewWorkspace.compare.ctaVersions", {
                  before: comparisonBaseline.defaultBefore.revisionNumber,
                  after: comparisonBaseline.after.revisionNumber,
                })}
              </span>
            </Button>
          ) : null}

          {/* Split Presets (Desktop only, Review Mode only) */}
          {workspaceView === "review" ? (
            <div className="rw-layout-switch" role="group" aria-label={t("reviewWorkspace.layoutBalanced")}>
              <button
                type="button"
                data-active={splitPct >= 62}
                title={t("reviewWorkspace.layoutReaderLabel")}
                onClick={() => setSplitPct(66)}
              >
                {t("reviewWorkspace.layoutReaderLabel")}
              </button>
              <button
                type="button"
                data-active={splitPct > 45 && splitPct < 62}
                title={t("reviewWorkspace.layoutBalancedLabel")}
                onClick={() => setSplitPct(DEFAULT_SPLIT_PCT)}
              >
                <Columns2 size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                data-active={splitPct <= 45}
                title={t("reviewWorkspace.layoutFeedbackLabel")}
                onClick={() => setSplitPct(40)}
              >
                {t("reviewWorkspace.layoutFeedbackLabel")}
              </button>
              {splitPct !== DEFAULT_SPLIT_PCT ? (
                <button
                  type="button"
                  title={t("reviewWorkspace.layoutReset")}
                  aria-label={t("reviewWorkspace.layoutReset")}
                  onClick={() => setSplitPct(DEFAULT_SPLIT_PCT)}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          {workspace.templateSelection?.canChangeTemplate && workspace.request && !completed ? (
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={save.isPending || submit.isPending}
              onClick={async () => { if (!dirty || await saveNow()) setTemplateSelectorOpen(true); }}>
              <Shapes className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("reviewTemplates.selector.changeAction")}</span>
            </Button>
          ) : null}

          <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2 text-xs sm:px-3" aria-label={t("reviewWorkspace.guidelines")} title={t("reviewWorkspace.guidelines")} onClick={() => setGuidelinesOpen(true)}>
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t("reviewWorkspace.guidelines")}</span>
          </Button>
          {!isMentorGuidance && workspace.manuscriptSource ? (
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link
                to={`/projects/${workspace.manuscriptSource.projectId}/manuscripts/${workspace.manuscriptSource.manuscriptId}?snapshot=${workspace.manuscriptSource.snapshotId}`}
              >
                {t("View manuscript source version")}
              </Link>
            </Button>
          ) : null}
          {artifactText ? (
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setArtifactOpen(true)}>
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("reviewWorkspace.viewArtifact")}</span>
            </Button>
          ) : null}
          {assignedPdf ? (
            <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2 text-xs sm:px-3" aria-label={t("reviewWorkspace.downloadPdf")} title={t("reviewWorkspace.downloadPdf")} onClick={handleDownloadPdf}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t("reviewWorkspace.downloadPdf")}</span>
            </Button>
          ) : null}
          {workspace.request ? (
            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 px-2 text-xs sm:px-3">
              <Link to={href(`/review-requests/${encodeURIComponent(workspace.request.id)}`)} aria-label={t("reviewWorkspace.reviewHistory")} title={t("reviewWorkspace.reviewHistory")}>
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t("reviewWorkspace.reviewHistory")}</span>
              </Link>
            </Button>
          ) : null}
        </div>
      </header>

      {/* COMPARE MODE (2 PDFs max, full workspace) OR REVIEW MODE (1 PDF + Evaluation Panel) */}
      {workspaceView === "compare" && comparisonBaseline.status === "available" && activeCompareBefore ? (
        <RevisionCompareView
          assignmentId={workspace.assignment.id}
          submissionId={workspace.assignment.submissionId.id}
          before={activeCompareBefore}
          after={comparisonBaseline.after}
          selectableBaselines={comparisonBaseline.selectableBaselines}
          onSelectBaseline={setSelectedBaselineId}
          baselineRoundNumber={
            workspace.previousReviews?.find(r => r.revisionId === activeCompareBefore.id)?.roundNumber ??
            comparisonBaseline.baselineRoundNumber
          }
          currentRoundNumber={workspace.roundNumber}
          hasPreviousFeedback={(workspace.previousReviews?.length ?? 0) > 0}
          previousFeedbackCount={
            workspace.previousRevisionItems.length > 0
              ? workspace.previousRevisionItems.length
              : (workspace.previousReviews?.length ?? 0)
          }
          currentCriteria={workspace.criteria}
          currentTemplateGuidelines={workspace.templateVersion?.guidelines}
          assignedCachedBlob={cachedBlobForAssigned}
          onAssignedBlobLoaded={handleAssignedBlobLoaded}
          initialAssignedView={assignedPdfViewRef.current}
          onAssignedViewChange={state => {
            assignedPdfViewRef.current = state;
          }}
          onExitCompare={() => setWorkspaceView("review")}
        />
      ) : (
        <>
          {/* Mobile / Tablet Tab Switcher (<= 1024px) */}
          <div className="rw-mobile-tabs" role="tablist" aria-label={t("reviewWorkspace.mobileTab.manuscript")}>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "manuscript"}
              className="rw-mobile-tab"
              data-active={mobileTab === "manuscript" ? "true" : undefined}
              onClick={() => setMobileTab("manuscript")}
            >
              <FileText size={14} aria-hidden="true" />
              <span>
                {t("reviewWorkspace.mobileTab.manuscript")} (v{revisionNum})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "feedback"}
              className="rw-mobile-tab"
              data-active={mobileTab === "feedback" ? "true" : undefined}
              onClick={() => setMobileTab("feedback")}
            >
              <MessageSquareText size={14} aria-hidden="true" />
              <span>
                {roundPanel === "previous" && hasPreviousRound
                  ? t("reviewWorkspace.roundTab.previous", { count: previousCount })
                  : effectiveFeedbackMode
                    ? t("reviewWorkspace.mobileTab.feedback")
                    : t("reviewWorkspace.modeTab.rubric")}
              </span>
            </button>
          </div>

          {/* Main Split Grid */}
          <div
            ref={gridRef}
            className="rw-grid"
            data-mobile-tab={mobileTab}
            data-dragging={draggingSplit ? "true" : undefined}
            style={{ "--rw-left-pct": `${splitPct}%` } as React.CSSProperties}
          >
            {/* Left Fixed Manuscript Reader Pane (Single PDF in Review Mode) */}
            <aside className="rw-reader-pane" data-testid="review-mode-reader">
              <div className="rw-reader-header">
                <div className="rw-reader-title">
                  <Lock size={13} className="text-muted-foreground shrink-0" aria-hidden="true" />
                  <span className="truncate">{t("reviewWorkspace.assignedRevision", { version: revisionNum })}</span>
                </div>
                <span className="text-[11px] text-muted-foreground truncate hidden sm:inline">
                  {t("reviewWorkspace.immutableHint")}
                </span>
              </div>

              <MentorReviewScopeNote scope={workspace.artifactRevision?.reviewScope} />
              <AssignedRevisionReader
                key={`review-assigned-${workspace.artifactRevision?.id ?? "none"}`}
                compact
                submissionId={workspace.assignment.submissionId.id}
                revisionId={workspace.artifactRevision?.id}
                contentType={assignedContentType}
                text={artifactText}
                cachedBlob={cachedBlobForAssigned}
                onBlobLoaded={handleAssignedBlobLoaded}
                initialPage={assignedPdfViewRef.current?.page}
                initialFitMode={assignedPdfViewRef.current?.fitMode}
                initialZoom={assignedPdfViewRef.current?.customZoom}
                jumpToPageRequest={jumpToPageRequest}
                onViewStateChange={state => {
                  assignedPdfViewRef.current = state;
                }}
                onDownload={assignedPdf ? handleDownloadPdf : undefined}
              />
            </aside>

            {/* Draggable Split Resize Handle (Desktop) */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("reviewWorkspace.dragResize")}
              aria-valuenow={splitPct}
              aria-valuemin={32}
              aria-valuemax={72}
              tabIndex={0}
              className="rw-resizer"
              onPointerDown={e => {
                e.preventDefault();
                setDraggingSplit(true);
              }}
              onDoubleClick={() => setSplitPct(DEFAULT_SPLIT_PCT)}
              onKeyDown={e => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setSplitPct(prev => Math.max(32, prev - 3));
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setSplitPct(prev => Math.min(72, prev + 3));
                } else if (e.key === "Home") {
                  e.preventDefault();
                  setSplitPct(DEFAULT_SPLIT_PCT);
                }
              }}
            >
              <span className="rw-resizer-grip" aria-hidden="true">
                <GripVertical size={13} />
              </span>
            </div>

            {/* Right Evaluation & Feedback Pane */}
            <div ref={evalPaneRef} className="rw-eval-pane">
              {/* Mode Switcher + Revision-First Tab Bar (no duplicate tab layers) */}
              {hasPreviousRound ? (
                <div className="rw-pane-switcher">
                  <div className="rw-segmented" role="tablist" aria-label={t("reviewWorkspace.modeTab.feedback")}>
                    {hasPreviousRound ? (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={roundPanel === "previous"}
                        className="rw-segmented-btn"
                        data-active={roundPanel === "previous" ? "true" : undefined}
                        onClick={() => setRoundPanel("previous")}
                      >
                        <History size={14} aria-hidden="true" />
                        <span>{t("reviewWorkspace.roundTab.previous", { count: previousCount })}</span>
                        {readiness.addressedPreviousCount > 0 ? (
                          <span className="rw-subnav-badge" data-tone="warn">
                            {readiness.addressedPreviousCount}
                          </span>
                        ) : null}
                      </button>
                    ) : null}

                      <button
                        type="button"
                        role="tab"
                        aria-selected={roundPanel === "current"}
                        className="rw-segmented-btn"
                        data-active={roundPanel === "current" ? "true" : undefined}
                        onClick={() => setRoundPanel("current")}
                      >
                        <ClipboardCheck size={14} aria-hidden="true" />
                        <span>{t("reviewWorkspace.roundTab.current")}</span>
                      </button>
                  </div>
                </div>
              ) : null}

              <div ref={evalScrollRef} className="rw-eval-scroll">
                {/* PREVIOUS ROUND REVISION-FIRST VERIFICATION PANEL */}
                {roundPanel === "previous" && hasPreviousRound ? (
                  <PreviousRevisionPanel
                    assignedRevisionId={workspace.artifactRevision?.id}
                    assignedRevisionNumber={revisionNum}
                    currentRoundNumber={workspace.roundNumber}
                    previousReviews={workspace.previousReviews}
                    previousRevisionItems={workspace.previousRevisionItems}
                    baseline={comparisonBaseline}
                    completed={completed}
                    canVerify={Boolean(workspace.request)}
                    verifyingItemIds={verifyingItemIds}
                    verificationErrors={verificationErrors}
                    onVerifyItem={handleVerifyRevisionItem}
                    onOpenCompare={() => setWorkspaceView("compare")}
                    onJumpToPage={assignedPdf ? handleJumpToPdfPage : undefined}
                    onProceedToAssessment={() => setRoundPanel("current")}
                  />
                ) : (
                  <>
                    <AssignedReviewAdvisory
                      submissionId={workspace.assignment.submissionId.id}
                      revisionId={workspace.artifactRevision?.id}
                    />

                    {/* Team Request Context Card (if team wrote a message) */}
                    {workspace.request?.message ? (
                      <section className="rw-request-note">
                        <p className="text-xs font-semibold text-primary">
                          {t("reviewWorkspace.teamRequestTitle")}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                          {workspace.request.message}
                        </p>
                      </section>
                    ) : null}

                    {!effectiveFeedbackMode && (
                      <>
                        {/* The assessment panes share one feedback list in Summary. */}
                        <nav className="rw-subnav" role="tablist" aria-label={t("reviewWorkspace.jumpBarLabel")}>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={rubricSection === "criteria"}
                            className="rw-subnav-tab"
                            data-active={rubricSection === "criteria" ? "true" : undefined}
                            onClick={() => switchRubricSection("criteria")}
                          >
                            <span className="truncate">{t("reviewWorkspace.subTab.criteria")}</span>
                            <span
                              className="rw-subnav-badge"
                              data-tone={
                                !commentOnly && attemptedSubmit && criteriaIssueCount > 0
                                  ? "warn"
                                  : readiness.allCriteriaScored && totalCriteria > 0
                                    ? "done"
                                    : undefined
                              }
                            >
                              {completedCount}/{totalCriteria}
                            </span>
                          </button>

                          {showIntegrity ? (
                            <button
                              type="button"
                              role="tab"
                              aria-selected={rubricSection === "integrity"}
                              className="rw-subnav-tab"
                              data-active={rubricSection === "integrity" ? "true" : undefined}
                              onClick={() => switchRubricSection("integrity")}
                            >
                              <span className="truncate">{t("reviewWorkspace.subTab.integrity")}</span>
                              <span
                                className="rw-subnav-badge"
                                data-tone={
                                  !commentOnly &&
                                    (readiness.integrityConcernMissingNoteKeys.length > 0 ||
                                      (attemptedSubmit &&
                                        (readiness.integrityCompleteCount < readiness.integrityTotalCount ||
                                          (overallAssessment === "STRONG" && readiness.hasIntegrityConcern))))
                                    ? "warn"
                                    : readiness.integrityCompleteCount === readiness.integrityTotalCount
                                      ? "done"
                                      : undefined
                                }
                              >
                                {readiness.integrityCompleteCount}/{readiness.integrityTotalCount}
                              </span>
                            </button>
                          ) : null}

                          <button
                            type="button"
                            role="tab"
                            aria-selected={rubricSection === "summary"}
                            className="rw-subnav-tab"
                            data-active={rubricSection === "summary" ? "true" : undefined}
                            onClick={() => switchRubricSection("summary")}
                          >
                            <span className="truncate">{t("reviewWorkspace.subTab.summary")}</span>
                          </button>
                        </nav>

                        {/* SUB-TAB 1: CRITERIA */}
                        {rubricSection === "criteria" ? (
                          <div role="tabpanel" className="space-y-2.5">
                            {mode === "RUBRIC_ASSESSMENT" && workspace.criteria.some(criterion => criterion.levels.length > 0) && (
                              <p className="rw-score-summary-pill text-sm" title={t("reviewWorkspace.scoringFormula")}>
                                <span>{t(metrics.isProvisional ? "reviewWorkspace.provisionalScore" : "reviewWorkspace.weightedScore")}</span>
                                <strong>{metrics.score === null ? t("Not assessed") :
                                  `${formatScoreValue(metrics.score, language)}${uniformMaxScore == null ? "" : " / " + uniformMaxScore}`}</strong>
                              </p>
                            )}
                            {totalCriteria > 0 ? (
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <div className="flex items-center gap-1.5" role="group">
                                  <button
                                    type="button"
                                    className="rw-filter-pill"
                                    data-active={criteriaFilter === "all" ? "true" : undefined}
                                    onClick={() => setCriteriaFilter("all")}
                                  >
                                    {t("reviewWorkspace.filterAll", { count: totalCriteria })}
                                  </button>
                                  <button
                                    type="button"
                                    className="rw-filter-pill"
                                    data-active={criteriaFilter === "unscored" ? "true" : undefined}
                                    onClick={() => setCriteriaFilter("unscored")}
                                  >
                                    {t("reviewWorkspace.filterUnscored", { count: unscoredCount })}
                                  </button>
                                </div>

                                {!isMentorGuidance && <div className="flex items-center gap-1.5">
                                  {criteriaViewMode === "full" ? (
                                    <button type="button" className="rw-jump-toggle" onClick={toggleExpandAll}>
                                      {allExpanded ? t("reviewWorkspace.collapseOthers") : t("reviewWorkspace.expandAll")}
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    className="rw-jump-toggle"
                                    onClick={() =>
                                      setCriteriaViewMode(prev => (prev === "compact" ? "full" : "compact"))
                                    }
                                  >
                                    {criteriaViewMode === "compact"
                                      ? t("reviewWorkspace.viewMode.full")
                                      : t("reviewWorkspace.viewMode.compact")}
                                  </button>
                                </div>}
                              </div>
                            ) : null}

                            {visibleCriteria.length === 0 && criteriaFilter === "unscored" ? (
                              <div className="rw-card p-5 text-center text-sm text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="mx-auto mb-1.5 h-5 w-5" aria-hidden="true" />
                                <p>{t("reviewWorkspace.allCriteriaDone")}</p>
                              </div>
                            ) : criteriaViewMode === "compact" ? (
                              <CompactRubricMatrix
                                criteria={visibleCriteria}
                                allCriteriaOrderMap={allCriteriaOrderMap}
                                reviewMode={mode}
                                isSystemRubric={systemRubric}
                                rubricContext={rubricContext}
                                responses={responses}
                                requiredRevisions={requiredRevisions}
                                revisionCountByCriterion={revisionCountByCriterion}
                                expandedKey={expandedCriterionKey}
                                onToggleExpand={setExpandedCriterionKey}
                                onUpdateResponse={updateResponse}
                                onCreateRevisionRequest={handleCreateRevisionFromCriterion}
                                onUpdateRevisionRequest={handleUpdateRevisionFromCriterion}
                                onDeleteRevisionRequest={handleDeleteRevisionFromCriterion}
                                onNavigateToRevisions={() => switchRubricSection("summary")}
                                disabled={completed}
                                showMissingHighlight={attemptedSubmit && !commentOnly}
                                isCriterionComplete={isCriterionComplete}
                                needsLowScoreComment={criterion =>
                                  !hasLinkedReviewFeedback(requiredRevisions, criterion.key) && criterionNeedsLowScoreComment(criterion, responses[criterion.key], mode)
                                }
                                isNarrowPanel={isNarrowPanel}
                                preferAccordion={isMentorGuidance}
                                renderFeedbackItems={isMentorGuidance ? criterionKey => renderFeedbackItems({ criterionKey }) : undefined}
                                previousCriteriaMap={priorCriteriaMap}
                              />
                            ) : (
                              /* Optional Full Rubric View (Classic Accordion) */
                              <div className="space-y-2">
                                {visibleCriteria.map(criterion => {
                                  const originalIndex = workspace.criteria.findIndex(c => c.key === criterion.key);
                                  const state = responses[criterion.key] ?? { comment: "", evidence: "", notApplicable: false };
                                  const done = isCriterionComplete(criterion);
                                  const showMissingError = attemptedSubmit && criterion.required && !commentOnly && !done;
                                  const isOpen = Boolean(openKeys[criterion.key]);
                                  const selectedLevel = criterion.levels.find(l => l.id === state.performanceLevelId);
                                  const prevCriterion = workspace.criteria[originalIndex - 1];
                                  const nextCriterion = workspace.criteria[originalIndex + 1];
                                  const localized = localizeSystemCriterion(criterion, language, systemRubric, rubricContext);
                                  const levelDescCtx = {
                                    criterionKey: criterion.key,
                                    criterionTitle: criterion.title,
                                    ...rubricContext,
                                  };
                                  const hasEvidence = state.evidence.trim().length > 0;
                                  const isFullEvidenceOpen = hasEvidence || Boolean(fullEvidenceOpenKeys[criterion.key]);

                                  return (
                                    <section
                                      id={`criterion-${criterion.key}`}
                                      key={criterion.key}
                                      className="rw-card"
                                      data-active={activeKey === criterion.key ? "true" : undefined}
                                      data-error={showMissingError ? "true" : undefined}
                                    >
                                      <details
                                        open={isOpen}
                                        onToggle={event => {
                                          const nextOpen = event.currentTarget.open;
                                          setOpenKeys(current => {
                                            if (!nextOpen) return { ...current, [criterion.key]: false };
                                            return allExpanded ? { ...current, [criterion.key]: true } : { [criterion.key]: true };
                                          });
                                          if (nextOpen) setActiveKey(criterion.key);
                                        }}
                                      >
                                        <summary className="rw-card-summary">
                                          <div className="flex items-start gap-2.5 min-w-0">
                                            <span className="rw-step-badge" data-done={done ? "true" : undefined}>
                                              {done ? <Check size={13} aria-hidden="true" /> : originalIndex + 1}
                                            </span>
                                            <div className="min-w-0">
                                              <h2 className="text-sm font-semibold leading-snug text-foreground">
                                                {localized.title}
                                              </h2>
                                              <div className="rw-criterion-tags">
                                                {criterion.weight ? (
                                                  <span className="rw-weight-tag">
                                                    {t("reviewWorkspace.weight", { weight: criterion.weight })}
                                                  </span>
                                                ) : null}
                                                {showMissingError ? (
                                                  <span className="rw-inline-warn">
                                                    <AlertCircle size={11} aria-hidden="true" />
                                                    <span>{t("reviewWorkspace.criterionRequiredWarning")}</span>
                                                  </span>
                                                ) : null}
                                              </div>
                                            </div>
                                          </div>
                                          <span className="rw-score-badge" data-assessed={done ? "true" : undefined}>
                                            {state.notApplicable
                                              ? t("Not applicable")
                                              : selectedLevel
                                                ? `${selectedLevel.score} · ${shortLevelLabel(selectedLevel.label, language)}`
                                                : state.assessment
                                                  ? t(`reviewWorkspace.assessment.${state.assessment}`)
                                                  : state.comment.trim()
                                                    ? t("Draft response")
                                                    : t("Not assessed")}
                                          </span>
                                        </summary>

                                        <div className="rw-card-body">
                                          {localized.description ? (
                                            <p className="rw-criterion-desc">{localized.description}</p>
                                          ) : null}

                                          {mode === "STRUCTURED_REVIEW" ? (
                                            <div className="mb-4">
                                              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                                {t("reviewWorkspace.assessment")}
                                              </p>
                                              <div className="mt-2 flex flex-wrap gap-2">
                                                {assessmentOptions
                                                  .filter(option => option.value !== "NOT_APPLICABLE" || criterion.allowNotApplicable)
                                                  .map(option => (
                                                    <button
                                                      key={option.value}
                                                      type="button"
                                                      disabled={completed}
                                                      onClick={() =>
                                                        updateResponse(criterion.key, {
                                                          assessment: option.value,
                                                          notApplicable: option.value === "NOT_APPLICABLE",
                                                        })
                                                      }
                                                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${state.assessment === option.value
                                                        ? "border-primary bg-primary/10 text-primary"
                                                        : "hover:bg-muted"
                                                        }`}
                                                    >
                                                      {t(option.key)}
                                                    </button>
                                                  ))}
                                              </div>
                                            </div>
                                          ) : null}

                                          {mode === "RUBRIC_ASSESSMENT" ? (
                                            <div className="mb-4">
                                              <div className="rw-score-strip" role="group" aria-label={localized.title}>
                                                {criterion.levels.map(level => {
                                                  const pressed = state.performanceLevelId === level.id && !state.notApplicable;
                                                  const levelDesc = localizeSystemLevelDescription(
                                                    level,
                                                    language,
                                                    systemRubric,
                                                    levelDescCtx,
                                                  );
                                                  return (
                                                    <button
                                                      key={level.id}
                                                      type="button"
                                                      disabled={completed}
                                                      aria-pressed={pressed}
                                                      title={levelDesc || shortLevelLabel(level.label, language)}
                                                      className="rw-score-btn"
                                                      onClick={() =>
                                                        updateResponse(criterion.key, {
                                                          performanceLevelId: level.id,
                                                          notApplicable: false,
                                                        })
                                                      }
                                                    >
                                                      <span className="rw-score-num">{level.score}</span>
                                                      <span className="rw-score-label">{shortLevelLabel(level.label, language)}</span>
                                                    </button>
                                                  );
                                                })}
                                              </div>

                                              {state.notApplicable ? (
                                                <div className="rw-descriptor-box" data-compact="true">
                                                  <strong>{t("reviewWorkspace.notApplicable")}</strong>
                                                </div>
                                              ) : selectedLevel ? (
                                                <div className="rw-descriptor-box">
                                                  <div className="rw-descriptor-heading">
                                                    <strong>
                                                      {selectedLevel.score} — {shortLevelLabel(selectedLevel.label, language)}
                                                    </strong>
                                                  </div>
                                                  {localizeSystemLevelDescription(
                                                    selectedLevel,
                                                    language,
                                                    systemRubric,
                                                    levelDescCtx,
                                                  ) ? (
                                                    <p className="rw-descriptor-body">
                                                      {localizeSystemLevelDescription(
                                                        selectedLevel,
                                                        language,
                                                        systemRubric,
                                                        levelDescCtx,
                                                      )}
                                                    </p>
                                                  ) : null}
                                                </div>
                                              ) : (
                                                <p className="rw-descriptor-empty mt-2">{t("reviewWorkspace.selectScoreHint")}</p>
                                              )}

                                              {criterion.allowNotApplicable ? (
                                                <div className="rw-scale-controls">
                                                  <button
                                                    type="button"
                                                    disabled={completed}
                                                    onClick={() =>
                                                      updateResponse(criterion.key, {
                                                        performanceLevelId: undefined,
                                                        notApplicable: !state.notApplicable,
                                                      })
                                                    }
                                                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${state.notApplicable
                                                      ? "border-primary bg-primary/10 text-primary"
                                                      : "text-muted-foreground hover:bg-muted"
                                                      }`}
                                                  >
                                                    {t("reviewWorkspace.notApplicable")}
                                                  </button>
                                                </div>
                                              ) : null}

                                            </div>
                                          ) : null}

                                          <label className="block text-xs font-medium text-foreground">
                                            {mode === "GUIDED_FEEDBACK"
                                              ? t("reviewWorkspace.responseLabel")
                                              : t("reviewWorkspace.commentLabel")}
                                            <textarea
                                              disabled={completed}
                                              rows={2}
                                              value={state.comment}
                                              onChange={event => updateResponse(criterion.key, { comment: event.target.value })}
                                              className="rw-comment-textarea mt-1.5"
                                              placeholder={
                                                mode === "GUIDED_FEEDBACK"
                                                  ? t("reviewWorkspace.responsePlaceholder")
                                                  : t("reviewWorkspace.commentPlaceholder")
                                              }
                                            />
                                          </label>

                                          <div className="mt-2">
                                            {isFullEvidenceOpen ? (
                                              <div className="space-y-1">
                                                <div className="flex items-center justify-between gap-2">
                                                  <label
                                                    htmlFor={`rw-full-evidence-${criterion.key}`}
                                                    className="text-xs font-medium text-foreground"
                                                  >
                                                    {t("reviewWorkspace.evidenceLabel")}{" "}
                                                    <span className="font-normal text-muted-foreground">
                                                      {t("reviewWorkspace.optional")}
                                                    </span>
                                                  </label>
                                                  {!hasEvidence && !completed ? (
                                                    <button
                                                      type="button"
                                                      className="rw-text-action"
                                                      onClick={() =>
                                                        setFullEvidenceOpenKeys(current => ({
                                                          ...current,
                                                          [criterion.key]: false,
                                                        }))
                                                      }
                                                    >
                                                      {t("reviewWorkspace.hideEvidence")}
                                                    </button>
                                                  ) : null}
                                                </div>
                                                <Input
                                                  id={`rw-full-evidence-${criterion.key}`}
                                                  disabled={completed}
                                                  value={state.evidence}
                                                  onChange={event => updateResponse(criterion.key, { evidence: event.target.value })}
                                                  className="h-8 text-sm font-normal"
                                                  placeholder={t("reviewWorkspace.evidencePlaceholder")}
                                                />
                                              </div>
                                            ) : !completed ? (
                                              <button
                                                type="button"
                                                className="rw-subtle-add-btn"
                                                onClick={() =>
                                                  setFullEvidenceOpenKeys(current => ({
                                                    ...current,
                                                    [criterion.key]: true,
                                                  }))
                                                }
                                              >
                                                <Plus size={12} aria-hidden="true" />
                                                <span>{t("reviewWorkspace.addEvidenceCta")}</span>
                                              </button>
                                            ) : null}
                                          </div>

                                          <div className="rw-criterion-footer">
                                            {prevCriterion ? (
                                              <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                className="gap-1.5 text-xs"
                                                onClick={() => focusCriterion(prevCriterion.key, !allExpanded)}
                                              >
                                                <ArrowLeft size={13} aria-hidden="true" />
                                                <span>{t("reviewWorkspace.prevCriterion")}</span>
                                              </Button>
                                            ) : (
                                              <span />
                                            )}
                                            {nextCriterion ? (
                                              <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                className="gap-1.5 text-xs"
                                                onClick={() => focusCriterion(nextCriterion.key, !allExpanded)}
                                              >
                                                <span>
                                                  {t("reviewWorkspace.nextCriterion")} ({originalIndex + 2}/{totalCriteria})
                                                </span>
                                                <ArrowRight size={13} aria-hidden="true" />
                                              </Button>
                                            ) : (
                                              <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                className="gap-1.5 text-xs"
                                                onClick={() => switchRubricSection("summary")}
                                              >
                                                <span>{t("reviewWorkspace.goToSummary")}</span>
                                                <ArrowRight size={13} aria-hidden="true" />
                                              </Button>
                                            )}
                                          </div>
                                        </div>
                                      </details>
                                    </section>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ) : null}

                        {/* SUB-TAB 2: INTEGRITY & RESEARCH ETHICS */}
                        {rubricSection === "integrity" && showIntegrity ? (
                          <div role="tabpanel" className="space-y-3">
                            <ReviewIntegrityChecklist
                              disabled={completed}
                              value={{ ...feedbackIntegrityChecks, ...integrityChecks }}
                              evidence={workspace.integrityEvidence}
                              focusedCheckKey={focusedIntegrityKey}
                              showMissingHighlight={attemptedSubmit && !commentOnly}
                              commentOnly={commentOnly}
                              previousIntegrity={priorIntegrity}
                              onCreateRevisionFromConcern={handleCreateRevisionFromConcern}
                              renderFeedbackItems={isMentorGuidance ? integrityCheckKey => renderFeedbackItems({ integrityCheckKey }) : undefined}
                              hasLinkedExplanation={isMentorGuidance ? key => hasIntegrityExplanation({ requiredRevisions }, key) : undefined}
                              onNavigateToRevisions={() => switchRubricSection("summary")}
                              onChange={value => {
                                setIntegrityChecks(value);
                                markDirty();
                              }}
                            />
                          </div>
                        ) : null}

                      </>
                    )}

                    {(effectiveFeedbackMode || rubricSection === "summary") ? (
                      <div role={effectiveFeedbackMode ? undefined : "tabpanel"}>
                        <section id="review-summary" className="rw-card space-y-4 p-4 sm:p-5" aria-label={t("reviewWorkspace.summaryTitle")}>
                          <section className="space-y-3" aria-labelledby="review-overall-heading">
                            {reviewComment}
                            {(keyStrengths || keyConcerns) && (
                              <details className="space-y-2 text-sm">
                                <summary className="cursor-pointer font-medium">{t("reviewWorkspace.legacyNotes")}</summary>
                                {keyStrengths && <p className="whitespace-pre-wrap"><strong>{t("reviewWorkspace.keyStrengths")}</strong><br />{keyStrengths}</p>}
                                {keyConcerns && <p className="whitespace-pre-wrap"><strong>{t("reviewWorkspace.keyConcerns")}</strong><br />{keyConcerns}</p>}
                              </details>
                            )}
                          </section>
                          <div className="space-y-3 border-t pt-4">
                            {feedbackItems}
                              {isMentorGuidance && !showIntegrity ? (
                                <details className="border-t pt-3 text-sm">
                                  <summary className="cursor-pointer font-medium">{t("reviewWorkspace.feedbackFirst.integrityClarification")}</summary>
                                  <p className="my-2 text-xs text-muted-foreground">{t("reviewWorkspace.feedbackFirst.integrityClarificationHint")}</p>
                                  {scientificIntegrityChecks.map(check => (
                                    <div key={check.key} className="space-y-1 border-t py-2">
                                      <label className="flex items-center gap-2">
                                        <input type="checkbox" disabled={completed} checked={Boolean(feedbackIntegrityChecks[check.key])}
                                          onChange={event => {
                                            const checked = event.target.checked;
                                            setFeedbackIntegrityChecks(current => {
                                              const next = { ...current };
                                              if (checked) next[check.key] = { status: "CONCERN" };
                                              else delete next[check.key];
                                              return next;
                                            });
                                            markDirty();
                                          }} />
                                        <span>{localizeIntegrityTitle(check.key, language)}</span>
                                      </label>
                                      {feedbackIntegrityChecks[check.key] && (
                                        <textarea id={`integrity-note-${check.key}`} disabled={completed} aria-label={localizeIntegrityTitle(check.key, language)} maxLength={2000}
                                          className="min-h-16 w-full rounded-md border bg-background px-2 py-1"
                                          value={feedbackIntegrityChecks[check.key]?.note ?? ""}
                                          onChange={event => {
                                            const note = event.target.value;
                                            setFeedbackIntegrityChecks(current => ({ ...current, [check.key]: { status: "CONCERN", note } }));
                                            markDirty();
                                          }} />
                                      )}
                                    </div>
                                  ))}
                                </details>
                              ) : null}
                          </div>
                          {isMentorGuidance ? (
                            <MentorReviewOutcome
                              value={mentorOutcome}
                              disabled={completed}
                              canApprove={!effectiveFeedbackMode && allowsFormalAssessment}
                              revisionSeverity={revisionSeverity}
                              onRevisionSeverityChange={severity => { setRevisionSeverity(severity); markDirty(); }}
                              onChange={value => {
                                setMentorOutcome(value);
                                if (value === "REQUEST_RESUBMISSION" && readiness.unresolvedPreviousCount === 0) {
                                  setRequiredRevisions(current => current.length >= 30 || current.some(feedbackRequiresAction)
                                    ? current
                                    : [...current, { priority: "MINOR", description: "", requiresAction: true }],
                                  );
                                }
                                markDirty();
                              }}
                            />
                          ) : (
                            <label id="review-decision-section" className="block space-y-1 border-t pt-4 text-sm font-medium">
                              <span>{t("reviewWorkspace.finalDecision")}</span>
                              <select disabled={completed} value={overallAssessment ?? ""}
                                onChange={event => {
                                  setOverallAssessment((event.target.value || undefined) as OverallAcademicAssessment | undefined);
                                  markDirty();
                                }}
                                className="block h-9 rounded-md border bg-background px-2">
                                <option value="">{t("reviewWorkspace.selectAssessment")}</option>
                                <option value="STRONG">{t("Ready to advance internally")}</option>
                                <option value="MINOR_REVISION">{t("Minor revision")}</option>
                                <option value="MAJOR_REVISION">{t("Major revision")}</option>
                                <option value="NOT_READY">{t("Not ready")}</option>
                              </select>
                            </label>
                          )}
                        </section>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Fixed Sticky Action Footer (contextual: Compare Mode returns safely without accidental submit) */}
      {!completed ? (
        <footer className="rw-footer-shell">
          {workspaceView === "compare" ? (
            <div className="rw-footer-bar">
              <div className="rw-footer-progress">
                <span className="text-xs text-muted-foreground">
                  {t("reviewWorkspace.compare.footerNote")}
                </span>
              </div>
              <div className="rw-footer-actions">
                <Button type="button" size="sm" onClick={() => setWorkspaceView("review")}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>{t("reviewWorkspace.compare.backToReview")}</span>
                </Button>
              </div>
            </div>
          ) : (
            <>
              {missingListOpen && submissionIssues.length > 0 ? (
                <div className="rw-footer-missing-tray" role="region" aria-label={t("reviewWorkspace.readiness.missingItemsTitle", { count: submissionIssues.length })}>
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/60">
                    <span className="text-xs font-semibold text-foreground">
                      {t("reviewWorkspace.readiness.missingItemsTitle", { count: submissionIssues.length })}
                    </span>
                    <button
                      type="button"
                      className="rw-text-action"
                      onClick={() => setMissingListOpen(false)}
                    >
                      {t("reviewWorkspace.footer.hideMissing")}
                    </button>
                  </div>
                  <ul className="mt-1.5 space-y-1 max-h-40 overflow-y-auto">
                    {submissionIssues.map(issue => (
                      <li key={issue.id} className="rw-readiness-issue-row">
                        <span>{t(issue.labelKey, issue.labelValues)}</span>
                        <button
                          type="button"
                          className="rw-readiness-jump-btn"
                          onClick={() => jumpToReadinessIssue(issue)}
                        >
                          {t("reviewWorkspace.readiness.goToFix")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="rw-footer-bar">
                <div className="rw-footer-progress">
                  {submissionIssues.length === 0 ? (
                    <span className="rw-ready-note inline-flex items-center gap-1.5">
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {t("reviewWorkspace.readiness.readyToSubmit")}
                    </span>
                  ) : (
                    <button type="button" className="rw-missing-toggle-btn" aria-expanded={missingListOpen}
                      onClick={() => setMissingListOpen(prev => !prev)}>
                      <span>{t("reviewWorkspace.readiness.notReady")}</span>
                      <span className="underline underline-offset-2">
                        {t(missingListOpen ? "reviewWorkspace.footer.hideMissing" : "reviewWorkspace.footer.showMissing")}
                      </span>
                    </button>
                  )}
                </div>

                <div className="rw-footer-actions">
                  <Button variant="outline" size="sm" onClick={saveNow} disabled={save.isPending}>
                    <Save className="h-4 w-4" aria-hidden="true" />
                    <span>{t("reviewWorkspace.saveDraft")}</span>
                  </Button>
                  <Button size="sm" onClick={requestOpenSubmit} disabled={submit.isPending || save.isPending}>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {effectiveFeedbackMode
                        ? t("reviewWorkspace.feedbackFirst.submitBtn")
                        : t("reviewWorkspace.submitReview")}
                    </span>
                  </Button>
                </div>
              </div>
            </>
          )}
        </footer>
      ) : (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          {t("reviewWorkspace.submittedBanner")}
        </div>
      )}

      {completed && isMentorGuidance && workspace.request ? (
        <NextMentorReview requestId={workspace.request.id} />
      ) : null}

      {/* Guidelines Dialog */}
      <Dialog open={guidelinesOpen} onOpenChange={setGuidelinesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("reviewWorkspace.guidelinesTitle")}</DialogTitle>
            <DialogDescription>{t("reviewWorkspace.guidelinesSubtitle")}</DialogDescription>
          </DialogHeader>
          <ul className="space-y-2.5 text-sm leading-6">
            {workspace.templateVersion?.guidelines.length ? (
              workspace.templateVersion.guidelines.map(item => (
                <li key={item} className="flex gap-2">
                  <span className="text-primary">•</span>
                  <span>{localizeSystemGuideline(item, language)}</span>
                </li>
              ))
            ) : (
              <li className="text-muted-foreground">{t("reviewWorkspace.noGuidelines")}</li>
            )}
          </ul>
          <DialogFooter>
            <Button onClick={() => setGuidelinesOpen(false)}>{t("reviewWorkspace.startReview")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Text Artifact Dialog */}
      <Dialog open={Boolean(artifactText) && artifactOpen} onOpenChange={setArtifactOpen}>
        <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("reviewWorkspace.submittedArtifact")}</DialogTitle>
            <DialogDescription>{t("reviewWorkspace.artifactSnapshot", { version: revisionNum })}</DialogDescription>
          </DialogHeader>
          <div className="whitespace-pre-wrap rounded-xl border bg-muted/20 p-5 text-sm leading-7">
            {artifactText}
          </div>
        </DialogContent>
      </Dialog>

      {/* Submit Confirmation Dialog */}
      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {effectiveFeedbackMode
                ? t("reviewWorkspace.feedbackFirst.submitDialogTitle")
                : t("reviewWorkspace.submitDialogTitle")}
            </DialogTitle>
            <DialogDescription>
              {effectiveFeedbackMode
                ? t("reviewWorkspace.feedbackFirst.submitDialogDesc")
                : t("reviewWorkspace.submitDialogDesc")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <p>
              {t("reviewWorkspace.submitSummaryAssessment")}{" "}
              <strong>{isMentorGuidance && mentorOutcome ? t("reviewWorkspace.outcome." + mentorOutcome)
                : t(internalAssessmentLabel(overallAssessment) || "Not selected")}</strong>
            </p>
            {isMentorGuidance && resubmission && (
              <p>{t(revisionSeverity === "MAJOR_REVISION" ? "reviewWorkspace.revisionSeverity.major" : "reviewWorkspace.revisionSeverity.minor")}</p>
            )}
            <p>{t("reviewWorkspace.submitDialog.feedbackCount", { count: nonEmptyIssues.length })}</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSubmitOpen(false)}>
              {t("reviewWorkspace.continueEditing")}
            </Button>
            <Button onClick={submitNow} disabled={submit.isPending || save.isPending}>
              {submit.isPending
                ? t("reviewWorkspace.submitting")
                : effectiveFeedbackMode
                  ? t("reviewWorkspace.feedbackFirst.confirmSubmit")
                  : t("reviewWorkspace.confirmSubmit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {workspace.templateSelection?.canChangeTemplate && workspace.request && !completed ? (
        <ReviewTemplateSelectorDialog
          open={templateSelectorOpen}
          onOpenChange={setTemplateSelectorOpen}
          requestId={workspace.request.id}
          artifactType={workspace.assignment.submissionId.submissionType}
          onChanged={() => {
            void query.refetch();
          }}
        />
      ) : null}
    </Container>
  );
}
