import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLatest } from "@/hooks/use-latest";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { manuscriptReviewSections, parseMentorReviewPages, type MentorReviewScope, type MentorReviewSection, type MentorManuscriptSendInput, type MentorManuscriptSendResult } from "@trend/shared-types";
import {
  MANUSCRIPT_DOCUMENT_TYPES,
  MANUSCRIPT_PDF_MAX_BYTES,
  MANUSCRIPT_PDF_MAX_MB,
  MANUSCRIPT_PDF_RECOMMENDED_BYTES,
  MANUSCRIPT_PDF_RECOMMENDED_MB,
} from "@trend/shared-types";
import { BookOpen, Check, CheckCircle2, FileText, Loader2, Plus, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormRequiredLegend, RequiredMark } from "@/components/ui/required-mark";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useProject } from "@/features/projects/hooks/use-projects";
import { manuscriptsApi } from "@/features/manuscripts/manuscripts.api";
import { refreshMentorReviewQueries } from "@/features/reviews/hooks/use-reviews";
import { submissionsApi } from "../api/submissions.api";
import { useRevisionResponseDrafts } from "../revision-response-drafts";
import { MentorReviewSectionPicker, mentorReviewSectionKey } from "./mentor-review-section-picker";
import "@/features/manuscripts/manuscripts.css";
import "../mentor-manuscript.css";

const PdfPreview = lazy(() => import("@/features/academic-profile/components/private-evidence-pdf-preview"));

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectTitle?: string;
  manuscriptId?: string;
  submissionId?: string;
  initialMentorId?: string;
  initialReviewScope?: MentorReviewScope;
  initialSection?: { filePath: string; fromLine: number };
  prepareSnapshot?: () => Promise<{ id: string; sourceVersion: number }>;
  onSent: (result: MentorManuscriptSendResult) => void;
  onSentMeta?: (meta: { mentorName?: string; responseCount: number }) => void;
}

const PDF_ERROR_TRANSLATIONS: Record<string, string> = {
  PDF_EMPTY: "Tệp PDF không có dữ liệu.",
  PDF_TOO_LARGE: `Bản PDF vượt giới hạn dung lượng cho phép (${MANUSCRIPT_PDF_MAX_MB} MB).`,
  PDF_INVALID_FORMAT: "Tệp được chọn không phải tài liệu PDF hợp lệ.",
  PDF_PASSWORD_PROTECTED: "Bản PDF được bảo vệ bằng mật khẩu. Vui lòng sử dụng bản không yêu cầu mật khẩu.",
  PDF_CORRUPTED: "Không thể đọc cấu trúc của bản PDF này. Hãy xuất lại tài liệu thành PDF và thử lại.",
  PDF_PAGE_LIMIT_EXCEEDED: "Bản PDF vượt quá số trang tối đa được hỗ trợ.",
  PDF_VALIDATION_TIMEOUT: "Quá trình kiểm tra PDF mất nhiều thời gian hơn dự kiến. Bạn có thể thử lại.",
  PDF_VALIDATION_RESOURCE_LIMIT: "Bản PDF có cấu trúc phức tạp hoặc vượt khả năng xử lý hiện tại.",
  PDF_VALIDATION_UNAVAILABLE: "Dịch vụ kiểm tra PDF tạm thời chưa khả dụng. Vui lòng thử lại sau.",
};

function formatUploadError(error: unknown, fallback: string, t: (k: string) => string): string {
  const errObj = error as { response?: { data?: { error?: { code?: string; message?: string } } } };
  const code = errObj?.response?.data?.error?.code;
  const serverMessage = errObj?.response?.data?.error?.message;
  if (serverMessage) return t(serverMessage);
  if (code && PDF_ERROR_TRANSLATIONS[code]) return t(PDF_ERROR_TRANSLATIONS[code]!);
  return fallback;
}

const KNOWN_PREVIEW_ERRORS = new Set([
  "Selected pages are outside the compiled PDF.",
  "Type3 fonts are not supported for safe excerpts. Send the full PDF instead.",
  "Encoded images with embedded metadata are not supported for safe excerpts.",
  "Unsupported PDF compression for safe excerpts. Send the full PDF instead.",
  "This PDF uses an unsupported content operator. Send the full PDF instead.",
  "PDF extraction timed out. Your manuscript is retained.",
  "PDF extraction is busy. Try again shortly.",
  "Compiled PDF exceeds the excerpt processing limit.",
  "Extracted PDF exceeds its size limit",
]);

function extractOutOfRangePageCount(error: unknown): number | null {
  const raw =
    (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message
    ?? (error instanceof Error ? error.message : "");
  const match = /^Selected pages are outside the compiled PDF \(1–(\d+)\)\.$/.exec(raw);
  return match?.[1] ? Number(match[1]) : null;
}

function formatPreviewError(
  error: unknown,
  t: (k: string, params?: Record<string, string | number>) => string,
): string {
  const count = extractOutOfRangePageCount(error);
  if (count !== null) {
    return t("Selected pages are outside the compiled PDF (1–{{count}}).", { count });
  }
  const raw =
    (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message
    ?? (error instanceof Error ? error.message : "");
  if (raw && KNOWN_PREVIEW_ERRORS.has(raw)) return t(raw);
  if (raw && !/^Request failed with status code |^Network Error$|^timeout of /i.test(raw) && raw.length <= 200) {
    return t(raw);
  }
  return t("Could not prepare the exact PDF preview. Check the selected pages or retry.");
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const MAX_PAGE_CHIPS = 24;

interface SavedManuscript {
  snapshotId: string;
  version: number;
  manuscriptId: string;
}

function formatPageRanges(pages: number[]): string {
  if (!pages.length) return "";
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0]!;
  let end = start;
  for (let index = 1; index < sorted.length; index++) {
    const current = sorted[index]!;
    if (current === end + 1) {
      end = current;
    } else {
      ranges.push(start === end ? `${start}` : `${start}-${end}`);
      start = current;
      end = current;
    }
  }
  ranges.push(start === end ? `${start}` : `${start}-${end}`);
  return ranges.join(", ");
}

export function MentorManuscriptDialog(props: Props) {
  const userId = useAuthStore((state) => state.user?.id);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open ? (
        <MentorManuscriptForm
          key={`${userId}:${props.projectId}:${props.manuscriptId ?? ""}:${props.submissionId ?? ""}:${props.initialMentorId ?? ""}`}
          {...props}
        />
      ) : null}
    </Dialog>
  );
}

function MentorManuscriptForm(props: Props) {
  const { t } = useI18n(),
    client = useQueryClient(),
    userId = useAuthStore((state) => state.user?.id);
  const { projectId } = props;
  const project = useProject(projectId);
  const manuscripts = useQuery({
    queryKey: ["manuscripts", userId, projectId],
    queryFn: () => manuscriptsApi.list(projectId),
  });
  const mentors = useQuery({
    queryKey: ["submissions", "active-mentors", userId, projectId],
    queryFn: () => submissionsApi.activeMentors(projectId),
    retry: false,
  });
  const [source, setSource] = useState<"SNAPSHOT" | "PDF">(
    "SNAPSHOT",
  );
  const [choice, setChoice] = useState(props.manuscriptId ?? "");
  const manuscriptId = choice || manuscripts.data?.[0]?.id || "";
  const manuscript = manuscripts.data?.find((item) => item.id === manuscriptId);
  const [selectedMentor, setSelectedMentor] = useState(props.initialMentorId ?? "");
  const matchedInitialMentor = selectedMentor
    ? mentors.data?.find((item) => item.canonicalId === selectedMentor || item.id === selectedMentor)
    : undefined;
  const mentorId =
    (matchedInitialMentor?.canonicalId ?? matchedInitialMentor?.id ?? selectedMentor) ||
    (mentors.data?.length === 1 ? (mentors.data[0]!.canonicalId ?? mentors.data[0]!.id) : "");
  const mentorObj = mentors.data?.find((item) => (item.canonicalId ?? item.id) === mentorId);


  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [prepared, setPrepared] = useState<SavedManuscript & { compilationId: string }>();
  const [savedManuscript, setSavedManuscript] = useState<SavedManuscript>();
  const [mode, setMode] = useState<MentorReviewScope["mode"]>(props.initialReviewScope?.mode ?? (props.initialSection ? "EXCERPT" : "FULL"));
  const [formalReviewRequired, setFormalReviewRequired] = useState(false);
  const [threadMode, setThreadMode] = useState(props.initialReviewScope?.mode);
  const matchingThread = !threadMode || (threadMode === "EXCERPT") === (mode === "EXCERPT");
  const threadSubmissionId = matchingThread ? props.submissionId : undefined;
  const [pageInput, setPageInput] = useState(props.initialReviewScope?.pages?.join(", ") ?? "");
  const [locator, setLocator] = useState(props.initialReviewScope?.locator ?? "");
  const [sectionKeys, setSectionKeys] = useState<string[]>(props.initialSection ? [`${props.initialSection.filePath}:${props.initialSection.fromLine}`] : props.initialReviewScope?.sections?.map(section => `${section.filePath}:${section.fromLine}`) ?? []);
  const [appliedScope, setAppliedScope] = useState("");
  const [pageInputTouched, setPageInputTouched] = useState(false);
  const [compiledPageCount, setCompiledPageCount] = useState<number | null>(null);
  const [lastClickedPage, setLastClickedPage] = useState<number | null>(null);
  const [fullPreviewCache, setFullPreviewCache] = useState<{ compilationId: string; blob: Blob } | null>(null);
  const [referenceModeRequested, setReferenceModeRequested] = useState(false);
  const [referencePage, setReferencePage] = useState(1);
  const [showFocusPages, setShowFocusPages] = useState(false);
  const [excerptBySection, setExcerptBySection] = useState(Boolean(props.initialSection || (props.initialReviewScope?.mode === "EXCERPT" && props.initialReviewScope.sections?.length)));
  const focusPreviewRef = useRef<HTMLDetailsElement>(null);
  const sourceTouched = useRef(false), scopeInitialized = useRef(Boolean(props.initialReviewScope || props.initialSection));
  const sectionSnapshot = savedManuscript?.manuscriptId === manuscriptId ? savedManuscript : undefined;
  const savedSnapshot = useQuery({
    queryKey: ["mentor-send-sections", userId, projectId, sectionSnapshot?.manuscriptId, sectionSnapshot?.snapshotId],
    queryFn: ({ signal }) => manuscriptsApi.viewSnapshot(projectId, sectionSnapshot!.manuscriptId, sectionSnapshot!.snapshotId, signal),
    enabled: Boolean(sectionSnapshot && mode !== "FULL" && source === "SNAPSHOT"),
    retry: false,
  });
  const manifest = savedSnapshot.data?.manifest;
  const availableSections = useMemo(() => manifest ? manuscriptReviewSections(manifest) : [], [manifest]);
  const selectedSections = availableSections.filter(section => sectionKeys.includes(mentorReviewSectionKey(section)));
  const sectionExcerpt = mode === "EXCERPT" && excerptBySection;
  const documentSnapshot = sectionExcerpt ? sectionSnapshot : prepared;
  let pages: number[] = [], pageError = "", pageErrorText = "";
  if (mode === "EXCERPT" && !sectionExcerpt) {
    try {
      pages = parseMentorReviewPages(pageInput);
      if (compiledPageCount && pages.some((page) => page > compiledPageCount)) {
        pageError = "Selected pages are outside the compiled PDF (1–{{count}}).";
        pageErrorText = t("Selected pages are outside the compiled PDF (1–{{count}}).", { count: compiledPageCount });
      }
    } catch (failure) {
      pageError = failure instanceof Error ? failure.message : "Choose valid PDF pages.";
      pageErrorText = t(pageError);
    }
  }
  const reviewScope: MentorReviewScope = mode === "EXCERPT" ? sectionExcerpt ? { mode, sections: selectedSections } : { mode, pages } : mode === "FOCUSED" ? { mode, sections: source === "SNAPSHOT" ? selectedSections : [], ...(locator.trim() ? { locator: locator.trim() } : {}) } : { mode };
  const scopeSignature = JSON.stringify(reviewScope);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const [validatedBlob, setValidatedBlob] = useState<Blob>();
  const [timedOut, setTimedOut] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submitting = useRef(false);
  const generation = useRef(0);
  const preparingRef = useRef(false);
  const autoPrepared = useRef(false);
  const autoPreviewRevision = useRef(true);
  const retry = useRef({ signature: "", key: crypto.randomUUID() });

  useEffect(() => () => {
    generation.current++;
    preparingRef.current = false;
    autoPrepared.current = false;
    setPreparing(false);
  }, []);
  const preparedId = prepared?.compilationId;
  useEffect(() => {
    setTimedOut(false);
    if (!preparedId) return;
    const timer = setTimeout(() => setTimedOut(true), 95000);
    return () => clearTimeout(timer);
  }, [preparedId]);

  const compilation = useQuery({
    queryKey: ["mentor-send-compile", userId, projectId, prepared?.manuscriptId, prepared?.snapshotId, prepared?.compilationId],
    queryFn: () => manuscriptsApi.compilations(projectId, prepared!.manuscriptId, prepared!.snapshotId, prepared!.compilationId),
    enabled: Boolean(prepared && source === "SNAPSHOT"),
    retry: false,
    refetchInterval: (query) =>
      !timedOut && (!query.state.data?.latest || ["QUEUED", "COMPILING"].includes(query.state.data.latest.status)) ? 1200 : false,
  });
  const successful = prepared && compilation.data?.successful?.id === prepared.compilationId ? compilation.data.successful : null;
  const compilationFailed = Boolean(
    prepared && (
      (timedOut && !successful) ||
      ["FAILED", "TIMED_OUT", "BLOCKED"].includes(compilation.data?.latest?.status ?? "")
    ),
  );
  const isCompiling = Boolean(prepared && !successful && !compilationFailed);
  const focusKey = `${preparedId}:${JSON.stringify(selectedSections)}`;
  const syncLocations = useMutation({
    mutationFn: async ({ key, compilationId, manuscriptId, sections, pageCount }: {
      key: string; compilationId: string; manuscriptId: string; sections: MentorReviewSection[]; pageCount: number;
    }) => {
      const currentGeneration = generation.current;
      const pageFor = new Map<string, Promise<number | undefined>>();
      function locate(path: string, line: number) {
        const key = `${path}:${line}`;
        const cached = pageFor.get(key);
        if (cached) return cached;
        const result = manuscriptsApi.syncTex(projectId, manuscriptId, compilationId, { direction: "forward", path, line }).then(locations => {
          const pages = [...new Set(locations.map(location => location.page).filter((page): page is number => Number.isInteger(page) && Number(page) >= 1 && Number(page) <= pageCount))];
          return pages.length === 1 ? pages[0] : undefined;
        }).catch(() => undefined);
        pageFor.set(key, result);
        return result;
      }
      const matches = new Set<number>();
      const incomplete: string[] = [];
      for (let index = 0; index < sections.length && currentGeneration === generation.current; index += 2) {
        await Promise.all(sections.slice(index, index + 2).map(async section => {
          const [start, end] = await Promise.all([locate(section.filePath, section.fromLine), locate(section.filePath, section.toLine)]);
          if (!start || !end || start > end) {
            if (start) matches.add(start);
            incomplete.push(section.title);
            return;
          }
          for (let page = start; page <= end; page++) matches.add(page);
        }));
      }
      return { key, pages: [...matches].sort((a, b) => a - b), incomplete };
    },
  });
  const focusResult = mode === "FOCUSED" && syncLocations.data?.key === focusKey ? syncLocations.data : undefined;
  const focusPages = showFocusPages && focusResult?.pages.length ? focusResult.pages : undefined;
  useEffect(() => {
    const preview = focusPreviewRef.current;
    if (focusPages && preview) {
      preview.open = true;
      preview.querySelector("summary")?.focus({ preventScroll: true });
      preview.scrollIntoView?.({ block: "nearest" });
    }
  }, [focusPages]);
  const validScope = mode === "FULL" || mode === "EXCERPT" && source === "SNAPSHOT" && (sectionExcerpt ? selectedSections.length > 0 : !pageError) || mode === "FOCUSED" && Boolean(reviewScope.sections?.length || reviewScope.locator);
  // Full and focused reviews send the same PDF bytes. Section selections are validated when sending.
  const isExcerpt = mode === "EXCERPT";
  const pdf = useQuery({
    queryKey: ["mentor-send-pdf", userId, projectId, documentSnapshot?.manuscriptId, documentSnapshot?.snapshotId, sectionExcerpt ? null : prepared?.compilationId, isExcerpt ? scopeSignature : "FULL"],
    queryFn: () => submissionsApi.previewMentorArtifact({ projectId, manuscriptSnapshotId: documentSnapshot!.snapshotId, ...(sectionExcerpt ? {} : { compilationId: prepared!.compilationId }), reviewScope: isExcerpt ? reviewScope : { mode: "FULL" } }),
    enabled: Boolean((sectionExcerpt ? sectionSnapshot : successful) && source === "SNAPSHOT" && (!isExcerpt || validScope && appliedScope === scopeSignature)), retry: false, gcTime: 0,
  });
  const sectionScopeKey = sectionExcerpt && appliedScope === scopeSignature ? pdf.data?.sectionScopeKey : undefined;
  const context = useQuery({
    queryKey: ["mentor-send-context", userId, projectId, source === "SNAPSHOT" ? manuscriptId : "", threadSubmissionId, mode, prepared?.compilationId, appliedScope, sectionScopeKey],
    queryFn: () =>
      submissionsApi.mentorFeedbackContext({
        projectId,
        scope: mode,
        ...(sectionScopeKey ? { sectionScopeKey } : {}),
        ...(mode === "EXCERPT" && !sectionExcerpt && prepared && !pageError && appliedScope === scopeSignature
          ? { snapshotId: prepared.snapshotId, compilationId: prepared.compilationId, pages: pageInput }
          : {}),
        ...(threadSubmissionId ? { submissionId: threadSubmissionId } : source === "SNAPSHOT" ? { manuscriptId } : {}),
      }),
    enabled: Boolean(threadSubmissionId || (source === "SNAPSHOT" && manuscriptId)),
    retry: false,
  });

  useEffect(() => {
    const current = context.data?.submission;
    if (!threadSubmissionId || !current) return;
    setThreadMode(current.reviewScope?.mode ?? "FULL");
    if (sourceTouched.current || file) return;
    if (current.sourceManuscriptId) { setSource("SNAPSHOT"); setChoice(current.sourceManuscriptId); }
    else setSource("PDF");
    if (!scopeInitialized.current && current.reviewScope) {
      scopeInitialized.current = true;
      setMode(current.reviewScope.mode);
      if (current.reviewScope.mode === "EXCERPT") setFormalReviewRequired(false);
      setExcerptBySection(current.reviewScope.mode === "EXCERPT" && Boolean(current.reviewScope.sections?.length));
      setPageInput(current.reviewScope.pages?.join(", ") ?? "");
      setLocator(current.reviewScope.locator ?? "");
      setSectionKeys(current.reviewScope.sections?.map(mentorReviewSectionKey) ?? []);
    }
  }, [context.data, file, threadSubmissionId]);
  const hasCachedFullPreview = Boolean(prepared && fullPreviewCache?.compilationId === prepared.compilationId);
  const referencePdf = useQuery({
    queryKey: ["mentor-send-reference-pdf", userId, projectId, prepared?.manuscriptId, prepared?.compilationId],
    queryFn: () => submissionsApi.previewMentorArtifact({ projectId, manuscriptSnapshotId: prepared!.snapshotId, compilationId: prepared!.compilationId, reviewScope: { mode: "FULL" } }),
    enabled: Boolean(successful && source === "SNAPSHOT" && mode === "EXCERPT" && !sectionExcerpt && referenceModeRequested && !hasCachedFullPreview),
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (preparedId && source === "SNAPSHOT" && mode !== "EXCERPT" && pdf.data?.blob) {
      setFullPreviewCache({ compilationId: preparedId, blob: pdf.data.blob });
    }
  }, [preparedId, source, mode, pdf.data?.blob]);
  useEffect(() => {
    if (preparedId && referencePdf.data?.blob) {
      setFullPreviewCache({ compilationId: preparedId, blob: referencePdf.data.blob });
    }
  }, [preparedId, referencePdf.data?.blob]);
  const referenceBlob = hasCachedFullPreview ? fullPreviewCache!.blob : referencePdf.data?.blob;
  const blob = source === "PDF" ? file : pdf.data?.blob;
  const pdfValid = Boolean(blob && validatedBlob === blob);
  const validatePreview = useCallback((valid: boolean) => setValidatedBlob(valid ? blob : undefined), [blob]);
  const handlePreviewPageCount = useCallback((count: number) => {
    if (source === "SNAPSHOT" && mode !== "EXCERPT") setCompiledPageCount(count);
  }, [source, mode]);
  const handleReferencePageCount = useCallback((count: number) => {
    setCompiledPageCount(count);
  }, []);
  useEffect(() => {
    const count = extractOutOfRangePageCount(pdf.error);
    if (count !== null) setCompiledPageCount(count);
  }, [pdf.error]);

  const request = context.data?.requests.find((item) => item.mentorId === mentorId);
  const waiting = request && ["REQUESTED", "ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(request.status);
  const canChoosePurpose = !waiting && request?.status !== "REVISION_REQUESTED";
  const items = request?.status === "REVISION_REQUESTED" ? request.items : [];
  const mandatoryItems = items.filter((item) => !item.optional && item.priority?.toUpperCase() !== "SUGGESTION");
  const title =
    source === "SNAPSHOT"
      ? manuscript?.title
      : context.data?.submission?.title ?? file?.name.replace(/\.pdf$/i, "") ?? "";

  // Shared scoped draft persistence synced with SubmissionFeedbackPanel
  const effectiveSubmissionId = context.data?.submission?.id ?? threadSubmissionId;
  const { drafts: responses, setDraft, clearDrafts } = useRevisionResponseDrafts({
    userId,
    projectId,
    submissionId: effectiveSubmissionId,
    requestId: request?.id,
  });

  const missingMandatoryItems = mandatoryItems.filter((item) => !responses[item.id]?.trim());
  const answeredMandatoryCount = mandatoryItems.length - missingMandatoryItems.length;
  const answeredTotalCount = items.filter((item) => Boolean(responses[item.id]?.trim())).length;

  const send = useMutation({
    mutationFn: ({ input, upload }: { input: MentorManuscriptSendInput; upload?: File }) =>
      submissionsApi.sendMentorFeedback(input, upload, {
        onUploadProgress: upload ? (pct) => setUploadPercent(pct) : undefined,
      }),
    onSuccess: (result, variables) => {
      setUploadPercent(null);
      if (items.length) {
        clearDrafts(items.map((item) => item.id));
      }
      void Promise.all([
        refreshMentorReviewQueries(client),
        client.invalidateQueries({ queryKey: ["mentor-send-context"] }),
        client.invalidateQueries({ queryKey: ["manuscripts"] }),
      ]);
      props.onSentMeta?.({
        mentorName: mentorObj?.fullName,
        responseCount: variables.input.responses?.length ?? 0,
      });
      props.onSent(result);
    },
    onError: () => {
      setUploadPercent(null);
    },
  });

  const sending = send.isPending;
  const editingLocked = sending;

  async function prepare(kind: "pdf" | "sections" = "pdf") {
    if (preparingRef.current || !manuscriptId) return false;
    const previousSnapshotId = sectionSnapshot?.snapshotId;
    const current = ++generation.current;
    preparingRef.current = true;
    setPreparing(true);
    setError("");
    if (kind === "pdf") {
      setPrepared(undefined);
      setValidatedBlob(undefined);
      setCompiledPageCount(null);
      setFullPreviewCache(null);
      setShowFocusPages(false);
    }
    try {
      const [detail, snapshot] = await Promise.all([
        kind === "pdf" ? manuscriptsApi.detail(projectId, manuscriptId) : undefined,
        props.prepareSnapshot && manuscriptId === props.manuscriptId
          ? props.prepareSnapshot()
          : manuscriptsApi.snapshot(projectId, manuscriptId, {
            label: t("Mentor feedback snapshot"),
            clientKey: crypto.randomUUID(),
            minimumSequences: {},
            reuseUnchanged: true,
          }),
      ]);
      if (current !== generation.current) return false;
      if (previousSnapshotId && previousSnapshotId !== snapshot.id) {
        setSectionKeys([]);
        setAppliedScope("");
      }
      const saved = { snapshotId: snapshot.id, version: snapshot.sourceVersion, manuscriptId };
      setSavedManuscript(saved);
      if (!detail) return true;
      const availableVersions = detail.compiler?.versions ?? [];
      const preferredRelease = detail.compilerSettings?.texLiveVersion;
      const texLiveVersion =
        preferredRelease && (!availableVersions.length || availableVersions.includes(preferredRelease))
          ? preferredRelease
          : availableVersions[0] ?? preferredRelease ?? "2022";
      const job = await manuscriptsApi.compile(
        projectId,
        manuscriptId,
        snapshot.id,
        detail.compilerSettings?.engine ?? "pdflatex",
        texLiveVersion,
      );
      if (current === generation.current)
        setPrepared({ ...saved, compilationId: job.id });
      return current === generation.current;
    } catch (failure) {
      if (current === generation.current)
        setError(
          formatUploadError(
            failure,
            failure instanceof Error ? failure.message : t(kind === "sections" ? "Could not load saved sections." : "Could not prepare the PDF. Your manuscript is retained."),
            t,
          ),
        );
      return false;
    } finally {
      if (current === generation.current) {
        preparingRef.current = false;
        setPreparing(false);
      }
    }
  }

  const prepareRef = useLatest(prepare);
  const previousScope = context.data?.submission?.reviewScope ?? props.initialReviewScope;
  const isRevisionFlow = request?.status === "REVISION_REQUESTED";
  const revisionManuscriptId = isRevisionFlow && threadSubmissionId ? context.data?.submission?.sourceManuscriptId : undefined;
  useEffect(() => {
    const target = revisionManuscriptId ?? props.manuscriptId;
    if (source !== "SNAPSHOT" || !target || manuscript?.id !== target || autoPrepared.current) return;
    if (threadSubmissionId && !context.data?.submission) return;
    autoPrepared.current = true;
    const previousSectionExcerpt = autoPreviewRevision.current && previousScope?.mode === "EXCERPT" && previousScope.sections?.length;
    void prepareRef.current(sectionExcerpt || previousSectionExcerpt ? "sections" : "pdf");
  }, [source, props.manuscriptId, revisionManuscriptId, sectionExcerpt, manuscript?.id, prepareRef, threadSubmissionId, context.data?.submission, previousScope]);

  useEffect(() => {
    if (!autoPreviewRevision.current || !threadSubmissionId || !isRevisionFlow || source !== "SNAPSHOT" ||
      mode !== "EXCERPT" || previousScope?.mode !== "EXCERPT") return;
    if (sectionExcerpt) {
      if (!manifest || !sectionSnapshot) return;
      autoPreviewRevision.current = false;
      // Re-read ranges from the current snapshot because edited text can move a heading.
      const sections = (previousScope.sections ?? []).map(previous => {
        const matches = availableSections.filter(section =>
          section.filePath === previous.filePath && section.title === previous.title,
        );
        return matches.length === 1 ? matches[0] : undefined;
      });
      if (sections.length === 0 || sections.some(section => !section)) {
        setSectionKeys([]);
        return;
      }
      const matchedSections = availableSections.filter(section => sections.includes(section));
      setSectionKeys(matchedSections.map(mentorReviewSectionKey));
      setAppliedScope(JSON.stringify({ mode: "EXCERPT", sections: matchedSections }));
    } else if (previousScope.pages?.length && validScope) {
      autoPreviewRevision.current = false;
      setAppliedScope(scopeSignature);
    }
  }, [availableSections, isRevisionFlow, manifest, mode, previousScope, scopeSignature, sectionExcerpt, sectionSnapshot, source, threadSubmissionId, validScope]);

  function reset() {
    autoPreviewRevision.current = false;
    generation.current++;
    preparingRef.current = false;
    setPrepared(undefined);
    setSavedManuscript(undefined);
    setValidatedBlob(undefined);
    setAppliedScope("");
    setCompiledPageCount(null);
    setLastClickedPage(null);
    setFullPreviewCache(null);
    setReferenceModeRequested(false);
    setReferencePage(1);
    setShowFocusPages(false);
    setPageInputTouched(false);
    setError("");
    setFileError("");
    setPreparing(false);
  }

  const selectedPageSet = new Set(pages);

  function startSectionExcerpt() {
    if (!sectionSnapshot || !selectedSections.length || editingLocked || pdf.isFetching) return;
    autoPreviewRevision.current = false;
    scopeInitialized.current = true;
    setError("");
    const requestedScope = JSON.stringify({ mode: "EXCERPT", sections: selectedSections });
    if (sectionExcerpt && appliedScope === requestedScope) {
      void pdf.refetch();
      return;
    }
    setMode("EXCERPT");
    setFormalReviewRequired(false);
    setExcerptBySection(true);
    setShowFocusPages(false);
    setAppliedScope(requestedScope);
  }

  function applyPageSelection(nextPages: number[]) {
    autoPreviewRevision.current = false;
    setPageInputTouched(true);
    const clamped = compiledPageCount
      ? nextPages.filter((page) => page >= 1 && page <= compiledPageCount)
      : nextPages.filter((page) => page >= 1);
    const limited = [...new Set(clamped)].sort((a, b) => a - b).slice(0, 100);
    setPageInput(formatPageRanges(limited));
  }

  function togglePage(pageNumber: number, shiftKey = false) {
    const next = new Set(selectedPageSet);
    if (shiftKey && lastClickedPage !== null) {
      const from = Math.min(lastClickedPage, pageNumber);
      const to = Math.max(lastClickedPage, pageNumber);
      for (let page = from; page <= to; page++) next.add(page);
    } else if (next.has(pageNumber)) {
      next.delete(pageNumber);
    } else {
      next.add(pageNumber);
    }
    setLastClickedPage(pageNumber);
    applyPageSelection([...next]);
  }

  function openReferencePdf() {
    if (!manuscript || preparing || isCompiling) return;
    autoPreviewRevision.current = false;
    setError("");
    setReferenceModeRequested(true);
    setAppliedScope("");
    if (!successful) {
      void prepare();
    } else if (referencePdf.isError) {
      void referencePdf.refetch();
    }
  }

  function previewSelectedPages() {
    autoPreviewRevision.current = false;
    setPageInputTouched(true);
    if (!manuscript || pageError || preparing || isCompiling || pdf.isFetching) return;
    setError("");
    if (!successful) {
      setAppliedScope(scopeSignature);
      void prepare();
      return;
    }
    if (appliedScope === scopeSignature) {
      void pdf.refetch();
    } else {
      setAppliedScope(scopeSignature);
    }
  }

  function handleSelectedFile(next: File | undefined) {
    reset();
    retry.current = { signature: "", key: crypto.randomUUID() };
    if (!next) {
      setFile(undefined);
      return;
    }
    sourceTouched.current = true;
    if (next.size <= 0) {
      const msg = t("Tệp PDF không có dữ liệu.");
      setFileError(msg);
      setError(msg);
      setFile(undefined);
      return;
    }
    if (next.size > MANUSCRIPT_PDF_MAX_BYTES) {
      const msg = t(`Use a PDF no larger than ${MANUSCRIPT_PDF_MAX_MB} MB`);
      setFileError(msg);
      setError(msg);
      setFile(undefined);
      return;
    }
    if (!next.name.toLowerCase().endsWith(".pdf") || (next.type && next.type !== "application/pdf" && next.type !== "application/octet-stream")) {
      const msg = t("Tệp được chọn không phải tài liệu PDF hợp lệ.");
      setFileError(msg);
      setError(msg);
      setFile(undefined);
      return;
    }
    setFileError("");
    setFile(next);
  }

  const missingMandatory = missingMandatoryItems.length > 0;
  const sectionPreviewReady = Boolean(pdf.data?.previewProof && sectionScopeKey);

  // Explicit submit readiness reasons (Section 10: never silently disable submit!)
  const readinessReasons: string[] = [];
  if (source === "PDF") {
    if (!file) readinessReasons.push(t("Chưa chọn tệp PDF bản thảo."));
    else if (!pdfValid) readinessReasons.push(t("Bản PDF chưa hoàn tất kiểm tra xem trước."));
  } else {
    if (!manuscriptId) readinessReasons.push(t("Chưa chọn bản thảo LaTeX."));
    else if (!sectionExcerpt && !successful) readinessReasons.push(t("Bản LaTeX chưa được biên dịch thành công."));
    else if (validScope && (!pdf.data || sectionExcerpt && !sectionPreviewReady)) readinessReasons.push(t("Preview the exact PDF for this scope before sending."));
    else if (!pdfValid) readinessReasons.push(t("Bản PDF biên dịch chưa hoàn tất kiểm tra xem trước."));
  }
  if (!validScope) readinessReasons.push(mode === "EXCERPT" && !sectionExcerpt ? pageErrorText : t(sectionExcerpt ? "Choose sections" : "Choose a section or describe the feedback focus."));
  if (canChoosePurpose && formalReviewRequired && mode === "EXCERPT") readinessReasons.push(t("reviewWorkspace.purpose.fullRequired"));
  if (!mentorId) readinessReasons.push(t("Chưa chọn giảng viên nhận bản thảo."));
  if (waiting) readinessReasons.push(t("Giảng viên đang đánh giá phiên bản hiện tại."));
  if (missingMandatoryItems.length > 0) {
    readinessReasons.push(
      t("Còn {{count}} yêu cầu chỉnh sửa bắt buộc chưa có phản hồi.", { count: missingMandatoryItems.length }),
    );
  }
  if (context.error || mentors.error) {
    readinessReasons.push(t("Chưa thể tải đầy đủ thông tin giảng viên hoặc lịch sử yêu cầu."));
  }

  const submitDisabled =
    editingLocked ||
    preparing ||
    pdf.isFetching ||
    !mentorId ||
    Boolean(waiting) ||
    !pdfValid ||
    !blob || !validScope ||
    (sectionExcerpt && !sectionPreviewReady) ||
    context.isFetching ||
    Boolean(context.error || mentors.error) ||
    missingMandatory;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setAttemptedSubmit(true);
    if (missingMandatoryItems.length > 0) {
      const firstId = missingMandatoryItems[0]!.id;
      document.getElementById(`revision-response-${firstId}`)?.focus();
      return;
    }
    if (submitting.current || submitDisabled) return;

    submitting.current = true;
    if (source === "SNAPSHOT" && documentSnapshot && props.prepareSnapshot && manuscriptId === props.manuscriptId) {
      setPreparing(true);
      try {
        const current = await props.prepareSnapshot();
        if (current.id !== documentSnapshot.snapshotId) { setPrepared(undefined); setSavedManuscript(undefined); setAppliedScope(""); setError(t("The manuscript changed after preview. Prepare and preview the current version again.")); submitting.current = false; return; }
      } catch (failure) { setError(failure instanceof Error ? failure.message : t("Could not save the latest edits.")); submitting.current = false; return; } finally { setPreparing(false); }
    }
    const preparedResponses = items
      .map((item) => ({
        revisionItemId: item.id,
        responseText: responses[item.id]?.trim() ?? "",
        optional: Boolean(item.optional || item.priority?.toUpperCase() === "SUGGESTION"),
      }))
      .filter((item) => !item.optional || item.responseText.length > 0)
      .map(({ revisionItemId, responseText }) => ({ revisionItemId, responseText }));

    const values: Omit<MentorManuscriptSendInput, "clientKey"> = {
      projectId,
      mentorId,
      formalReviewRequired: canChoosePurpose && formalReviewRequired ? true : undefined,
      source, reviewScope, ...(source === "SNAPSHOT" ? { previewChecksum: pdf.data?.checksum, previewProof: sectionExcerpt ? pdf.data?.previewProof : undefined } : {}),
      message: message.trim() || undefined,
      ...(context.data?.submission
        ? { submissionId: context.data.submission.id, expectedRevisionNumber: context.data.submission.currentRevisionNumber }
        : {}),
      ...(source === "SNAPSHOT" && documentSnapshot
        ? { manuscriptSnapshotId: documentSnapshot.snapshotId, compilationId: sectionExcerpt ? undefined : prepared?.compilationId }
        : { title: (title && title.trim().length >= 2 ? title : file!.name).slice(0, 300) }),
      ...(preparedResponses.length ? { responses: preparedResponses } : {}),
    };
    const signature = JSON.stringify({ values, name: file?.name, size: file?.size, modified: file?.lastModified });
    if (retry.current.signature && retry.current.signature !== signature) retry.current.key = crypto.randomUUID();
    retry.current.signature = signature;
    submitting.current = true;
    setError("");
    setUploadPercent(source === "PDF" ? 0 : null);
    try {
      await send.mutateAsync({
        input: { ...values, clientKey: retry.current.key },
        upload: sectionExcerpt ? new File([blob!], "manuscript-section-excerpt.pdf", { type: "application/pdf" }) : source === "PDF" ? file : undefined,
      });
    } catch (failure) {
      setError(
        formatUploadError(
          failure,
          t("Could not send. Your selected PDF and message are retained; try again."),
          t,
        ),
      );
    } finally {
      submitting.current = false;
    }
  }

  return (
    <DialogContent
      className="mentor-manuscript-dialog"
      data-no-i18n
      showClose={!sending}
      closeLabel={t("Close")}
      onInteractOutside={(event) => event.preventDefault()}
      onEscapeKeyDown={(event) => {
        if (sending) event.preventDefault();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {isRevisionFlow ? t("Gửi phiên bản mới để góp ý") : t("Send manuscript for feedback")}
        </DialogTitle>
        <DialogDescription>
          {isRevisionFlow
            ? t("Chuẩn bị bản chỉnh sửa và phản hồi các yêu cầu của giảng viên.")
            : `${props.projectTitle ?? project.data?.title ?? t("Research project")} · ${t("Internal mentor review")}`}
        </DialogDescription>
      </DialogHeader>

      <FormRequiredLegend className="-mt-1" />

      <form onSubmit={submit} aria-busy={editingLocked} className="mentor-send-form" noValidate>
        <fieldset disabled={editingLocked}>
          {title ? (
            <div className="mentor-send-metadata">
              <strong>{title}</strong>
              <span>
                {source === "SNAPSHOT" && manuscript ? t(MANUSCRIPT_DOCUMENT_TYPES[manuscript.documentType].label) : "PDF"} ·{" "}
                {t("Information from the selected manuscript")}
              </span>
            </div>
          ) : null}

          {/* Group 1: Manuscript Source */}
          <fieldset className="mentor-send-source">
            <legend>
              {t("Choose content to send")}
              <RequiredMark />
            </legend>
            <label>
              <input
                type="radio"
                name="mentor-send-source"
                checked={source === "SNAPSHOT"}
                onChange={() => {
                  reset();
                  sourceTouched.current = true; setSource("SNAPSHOT");
                }}
              />
              {t("Manuscript written on LumiGap (recommended)")}
            </label>
            <label>
              <input
                type="radio"
                name="mentor-send-source"
                checked={source === "PDF"}
                onChange={() => {
                  reset();
                  sourceTouched.current = true; setMode("FULL"); setSectionKeys([]); setSource("PDF");
                }}
              />
              {t("Upload a PDF from your computer")}
            </label>
          </fieldset>

          {source === "SNAPSHOT" ? (
            <div className="mentor-send-snapshot">
              {!props.manuscriptId ? (
                <label>
                  <span>
                    {t("Manuscript")}
                    <RequiredMark />
                  </span>
                  <select
                    required
                    aria-required="true"
                    aria-label={t("Manuscript")}
                    value={manuscriptId}
                    onChange={(event) => {
                      reset();
                      setSectionKeys([]);
                      setChoice(event.target.value);
                    }}
                  >
                    <option value="">{t("Select a manuscript")}</option>
                    {manuscripts.data?.map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {manuscripts.isLoading ? (
                <p role="status">{t("Loading manuscripts…")}</p>
              ) : manuscripts.error ? (
                <p role="alert">
                  {t("Could not load manuscripts.")}{" "}
                  <button type="button" onClick={() => void manuscripts.refetch()}>
                    {t("Retry")}
                  </button>
                </p>
              ) : !manuscripts.data?.length ? (
                <p>{t("No LumiGap manuscript yet. Upload a PDF or start writing in Manuscripts.")}</p>
              ) : null}
              <p className="mentor-send-hint">
                {t("A fixed saved version is sent. Your team can continue editing the working draft.")}
              </p>
              {prepared ? (
                <p className="text-xs font-medium text-foreground">
                  {t("Source revision")} {prepared.version} · LaTeX Snapshot
                </p>
              ) : null}
              {!sectionExcerpt && <Button type="button" variant="outline" disabled={!manuscript || preparing} onClick={() => void prepare()}>
                {t(preparing ? "Saving snapshot…" : prepared ? "Prepare PDF again" : "Save snapshot and preview PDF")}
              </Button>}
              {prepared &&
                !successful &&
                !timedOut &&
                !["FAILED", "TIMED_OUT", "BLOCKED"].includes(compilation.data?.latest?.status ?? "") ? (
                <p role="status" aria-busy={compilation.isFetching}>
                  {t("Compiling the selected snapshot…")}
                </p>
              ) : null}
              {prepared &&
                ((timedOut && !successful) ||
                  ["FAILED", "TIMED_OUT", "BLOCKED"].includes(compilation.data?.latest?.status ?? "")) ? (
                <div role="alert">
                  <p>{t("The snapshot did not compile. Your source is retained; fix it and prepare the PDF again.")}</p>
                  {compilation.data?.latest?.diagnostics ? (
                    <details>
                      <summary>{t("Compiler log")}</summary>
                      <pre>{compilation.data.latest.diagnostics}</pre>
                    </details>
                  ) : null}
                </div>
              ) : null}
              {compilation.error ? (
                <p role="alert">
                  {t("Could not load the prepared PDF. Try again.")}{" "}
                  <button type="button" onClick={() => void compilation.refetch()}>
                    {t("Retry")}
                  </button>
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              <label className="mentor-send-upload" htmlFor="mentor-pdf-upload-input">
                <span>
                  {t("Choose PDF manuscript")}
                  <RequiredMark />
                </span>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    handleSelectedFile(e.dataTransfer.files?.[0]);
                  }}
                  className={`rounded-lg border border-dashed p-3.5 transition-colors ${isDragging
                    ? "border-primary bg-primary/5"
                    : fileError
                      ? "border-destructive/60 bg-destructive/5"
                      : "border-border bg-muted/15"
                    }`}
                >
                  <input
                    ref={fileInputRef}
                    id="mentor-pdf-upload-input"
                    type="file"
                    accept="application/pdf,.pdf"
                    aria-required="true"
                    aria-invalid={Boolean(fileError)}
                    aria-describedby="mentor-pdf-upload-hint"
                    className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary-foreground hover:file:bg-primary/90"
                    onChange={(event) => handleSelectedFile(event.target.files?.[0])}
                  />
                  {!file ? (
                    <p id="mentor-pdf-upload-hint" className="mt-2 flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                      <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {t("Chọn hoặc kéo thả bản PDF vào đây.")}{" "}
                        {t("PDF · tối đa {{max}} MB (khuyến nghị dưới {{rec}} MB)", {
                          max: MANUSCRIPT_PDF_MAX_MB,
                          rec: MANUSCRIPT_PDF_RECOMMENDED_MB,
                        })}
                      </span>
                    </p>
                  ) : (
                    <div id="mentor-pdf-upload-hint" className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground" title={file.name}>
                            {file.name}
                          </p>
                          <p className="text-[11px] font-normal text-muted-foreground">
                            {formatFileSize(file.size)} ·{" "}
                            {pdfValid ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                {t("Đã kiểm tra hợp lệ")}
                              </span>
                            ) : (
                              <span>{t("Đang kiểm tra bản xem trước…")}</span>
                            )}
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          if (fileInputRef.current) fileInputRef.current.value = "";
                          handleSelectedFile(undefined);
                        }}
                      >
                        <X className="mr-1 h-3 w-3" aria-hidden="true" />
                        {t("Xóa tệp")}
                      </Button>
                    </div>
                  )}
                </div>
              </label>

              {file && file.size > MANUSCRIPT_PDF_RECOMMENDED_BYTES && (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  {t("Tài liệu có dung lượng lớn. Bạn có thể tối ưu hình ảnh hoặc xuất lại PDF để tải nhanh hơn.")}
                </p>
              )}
              {fileError && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {fileError}
                </p>
              )}
              {source === "PDF" && blob ? (
                <details className="mentor-send-preview" ref={focusPreviewRef} open>
                  <summary className="flex flex-wrap items-center gap-2">
                    <span>{t("Preview PDF to be shared")}</span>
                    {file?.name ? (
                      <Badge variant="outline" className="max-w-[260px] truncate text-[11px] font-normal">
                        {file.name}
                      </Badge>
                    ) : null}
                  </summary>
                  <Suspense fallback={<p role="status">{t("Loading private PDF…")}</p>}>
                    <PdfPreview blob={blob} compact zoomable onValidation={validatePreview} onPageCount={handlePreviewPageCount} />
                  </Suspense>
                </details>
              ) : null}
            </div>
          )}

          <section className="mentor-send-review-scope" aria-label={t("Review scope")}>
            <label><span>{t("Review scope")}</span><select value={mode} onChange={event => { const nextMode = event.target.value as MentorReviewScope["mode"]; autoPreviewRevision.current = false; scopeInitialized.current = true; setMode(nextMode); if (nextMode === "EXCERPT") { setFormalReviewRequired(false); setPageInputTouched(false); } }}>
              <option value="FULL">{t("Entire manuscript")}</option><option value="FOCUSED">{t("Full manuscript, selected feedback focus")}</option>
              {source === "SNAPSHOT" && <option value="EXCERPT">{t("Share a PDF excerpt")}</option>}
            </select></label>
            {mode === "FOCUSED" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
                <span>{t("The lecturer receives the full PDF. Selected sections indicate feedback focus only.")}</span>
                {source === "SNAPSHOT" && (
                  <button
                    type="button"
                    className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
                    onClick={() => {
                      autoPreviewRevision.current = false;
                      scopeInitialized.current = true;
                      setMode("EXCERPT");
                      setFormalReviewRequired(false);
                      setPageInputTouched(false);
                    }}
                  >
                    {t("Share a PDF excerpt")}
                  </button>
                )}
              </div>
            )}
            {source === "SNAPSHOT" && mode !== "FULL" && <>
              {!sectionSnapshot && manuscript && (
                <Button type="button" variant="outline" size="sm" disabled={preparing} onClick={() => void prepare("sections")}>
                  {t(preparing ? "Loading manuscript sections…" : "Load manuscript sections")}
                </Button>
              )}
              {savedSnapshot.isFetching && <p role="status" className="mentor-send-hint">{t("Loading manuscript sections…")}</p>}
              {availableSections.length > 0 && <MentorReviewSectionPicker
                key={sectionSnapshot?.snapshotId} sections={availableSections} selected={sectionKeys}
                onToggle={key => {
                  autoPreviewRevision.current = false;
                  setShowFocusPages(false);
                  setSectionKeys(keys => keys.includes(key) ? keys.filter(item => item !== key) : keys.length < 20 ? [...keys, key] : keys);
                  if (mode === "EXCERPT") {
                    setPageInput("");
                    setPageInputTouched(false);
                    setAppliedScope("");
                  }
                }}
              />}
              {selectedSections.length > 0 && (
                <div className="mentor-focus-actions">
                  <Button type="button" size="sm" variant={mode === "EXCERPT" ? "default" : "outline"} disabled={syncLocations.isPending || pdf.isFetching} onClick={startSectionExcerpt}>
                    {t("Build PDF excerpt from selected sections")}
                  </Button>
                  {sectionExcerpt && pdf.isFetching && <p role="status" className="mentor-send-hint">{t("Building selected sections…")}</p>}
                </div>
              )}
              {savedSnapshot.isError && <p role="alert">{t("Could not load saved sections.")}{" "}
                <button type="button" className="underline" onClick={() => void savedSnapshot.refetch()}>{t("Retry")}</button>
              </p>}
              {savedSnapshot.isSuccess && availableSections.length === 0 && (
                <p className="mentor-send-hint">{t(mode === "EXCERPT" ? "No sections found. Choose PDF pages below." : "No sections found. Enter a feedback locator below.")}</p>
              )}
            </>}
            {mode === "FOCUSED" && <>
              {successful && prepared && Boolean(reviewScope.sections?.length) && <div className="mentor-focus-actions">
                <Button type="button" variant="outline" size="sm" disabled={syncLocations.isPending || !pdfValid || !compiledPageCount} onClick={() => {
                  if (!compiledPageCount) return;
                  setShowFocusPages(true);
                  if (!focusResult?.pages.length || focusResult.incomplete.length) {
                    syncLocations.mutate({ key: focusKey, compilationId: prepared.compilationId, manuscriptId: prepared.manuscriptId, sections: reviewScope.sections ?? [], pageCount: compiledPageCount });
                  } else if (focusPages) {
                    focusPreviewRef.current?.querySelector("summary")?.focus();
                  }
                }}>
                  {t(syncLocations.isPending ? "Finding focus pages…" : "Preview selected sections in PDF")}
                </Button>
                {focusResult && !focusResult.pages.length && <p role="status" className="mentor-send-hint">{t("Reliable PDF locations are unavailable. Use the preview and a manual locator.")}</p>}
                {focusResult && focusResult.pages.length > 0 && focusResult.incomplete.length > 0 && <p role="status" className="mentor-send-hint">
                  {t("Could not locate the full page range for {{sections}}.", { sections: focusResult.incomplete.join(", ") })}
                </p>}
              </div>}
              <label><span>{t("Additional section or page locator")}</span><input value={locator} maxLength={500} onChange={event => setLocator(event.target.value)} placeholder={t("For example: Methods, pages 4–6")} /></label>
            </>}
            {mode === "EXCERPT" && props.submissionId && !threadSubmissionId && <p className="mentor-send-hint">{t("This PDF excerpt will have its own feedback request.")}</p>}
            {sectionExcerpt && (
              <Button type="button" size="sm" variant="ghost" onClick={() => { autoPreviewRevision.current = false; setExcerptBySection(false); setAppliedScope(""); }}>
                {t("Pick PDF pages instead")}
              </Button>
            )}
            {mode === "EXCERPT" && !sectionExcerpt && <>
              <div className="space-y-3 rounded-xl border border-border bg-muted/15 p-3.5">
                <label>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span>{t("Original PDF pages")}</span>
                    <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
                      {pages.length > 0 ? (
                        <span className="font-medium text-foreground">
                          {compiledPageCount
                            ? t("Selected {{count}}/{{total}} pages", { count: pages.length, total: compiledPageCount })
                            : t("Selected {{count}} pages", { count: pages.length })}
                        </span>
                      ) : compiledPageCount ? (
                        <span>{t("Total {{count}} pages", { count: compiledPageCount })}</span>
                      ) : null}
                    </span>
                  </span>
                  <input
                    value={pageInput}
                    maxLength={500}
                    placeholder="1, 3-5"
                    aria-invalid={Boolean(pageError && (pageInputTouched || pageInput.trim().length > 0))}
                    onChange={event => {
                      setPageInputTouched(true);
                      autoPreviewRevision.current = false;
                      setPageInput(event.target.value);
                    }}
                    onBlur={() => {
                      if (pageInput.trim().length > 0) setPageInputTouched(true);
                    }}
                    onKeyDown={event => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        previewSelectedPages();
                      }
                    }}
                  />
                </label>

                {compiledPageCount && compiledPageCount <= MAX_PAGE_CHIPS ? (
                  <div className="space-y-2" data-testid="excerpt-page-picker">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{t("Click pages to toggle (Shift+click for a range)")}</span>
                      <div className="flex items-center gap-2">
                        {pages.length < compiledPageCount ? (
                          <button
                            type="button"
                            className="font-medium text-primary hover:underline"
                            onClick={() => applyPageSelection(Array.from({ length: compiledPageCount }, (_, index) => index + 1))}
                          >
                            {t("Select all")}
                          </button>
                        ) : null}
                        {pages.length > 0 ? (
                          <button
                            type="button"
                            className="font-medium text-muted-foreground hover:text-foreground hover:underline"
                            onClick={() => {
                              setLastClickedPage(null);
                              applyPageSelection([]);
                            }}
                          >
                            {t("Clear selection")}
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Quick page selection")}>
                      {Array.from({ length: compiledPageCount }, (_, index) => {
                        const pageNumber = index + 1;
                        const selected = selectedPageSet.has(pageNumber);
                        return (
                          <button
                            key={pageNumber}
                            type="button"
                            aria-pressed={selected}
                            onClick={event => togglePage(pageNumber, event.shiftKey)}
                            className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-semibold tabular-nums transition-colors ${selected
                              ? "border-primary bg-primary text-primary-foreground shadow-xs"
                              : "border-border bg-background text-foreground hover:border-primary/60 hover:bg-primary/5"
                              }`}
                          >
                            {pageNumber}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : compiledPageCount && compiledPageCount > MAX_PAGE_CHIPS && pages.length > 0 ? (
                  <div className="flex justify-end text-xs">
                    <button
                      type="button"
                      className="font-medium text-muted-foreground hover:text-foreground hover:underline"
                      onClick={() => {
                        setLastClickedPage(null);
                        applyPageSelection([]);
                      }}
                    >
                      {t("Clear selection")}
                    </button>
                  </div>
                ) : null}

                <p className="mentor-send-hint">{t("Only these PDF pages will be shared. A page may contain adjacent sections; check the exact preview. This does not certify the full manuscript.")}</p>

                {pageError && (pageInputTouched || pageInput.trim().length > 0) ? (
                  <p role="status" className="text-xs font-medium text-destructive">{pageErrorText}</p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!manuscript || Boolean(pageError) || preparing || isCompiling || pdf.isFetching}
                    onClick={previewSelectedPages}
                  >
                    {preparing || isCompiling ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                        {t("Compiling manuscript…")}
                      </>
                    ) : pdf.isFetching ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                        {t("Preparing preview…")}
                      </>
                    ) : (
                      t("Preview selected pages")
                    )}
                  </Button>
                  {!referenceBlob && !blob ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!manuscript || preparing || isCompiling || referencePdf.isFetching}
                      onClick={openReferencePdf}
                    >
                      {referencePdf.isFetching ? (
                        <>
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          {t("Loading original PDF…")}
                        </>
                      ) : (
                        <>
                          <BookOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t("Browse original PDF to pick pages")}
                        </>
                      )}
                    </Button>
                  ) : null}
                  {blob && referenceBlob ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setAppliedScope("")}
                    >
                      <BookOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {t("Browse original PDF to adjust pages")}
                    </Button>
                  ) : null}
                </div>
                {!pageError && successful && appliedScope !== scopeSignature ? (
                  <p className="text-xs text-muted-foreground">
                    {t('Click "Preview selected pages" to load the selected pages.')}
                  </p>
                ) : null}
              </div>
            </>}
          </section>
          {referencePdf.error && mode === "EXCERPT" && !sectionExcerpt && !referenceBlob ? (
            <p role="alert" className="text-destructive">
              {formatPreviewError(referencePdf.error, t)}{" "}
              <button type="button" className="underline" onClick={() => void referencePdf.refetch()}>
                {t("Retry")}
              </button>
            </p>
          ) : null}
          {pdf.error ? (
            <p role="alert" className="text-destructive">
              {formatPreviewError(pdf.error, t)}{" "}
              <button type="button" className="underline" onClick={() => void pdf.refetch()}>
                {t("Retry")}
              </button>
            </p>
          ) : null}
          {mode === "EXCERPT" && !sectionExcerpt && !blob && referenceBlob ? (
            <div className="space-y-2.5 rounded-xl border border-dashed border-border bg-muted/10 p-3" data-testid="excerpt-reference-preview">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">{t("Original PDF (for page picking only)")}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {t('Flip pages below to pick what to include, then click "Preview selected pages" to verify the exact file to be sent.')}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={selectedPageSet.has(referencePage) ? "default" : "outline"}
                  onClick={() => togglePage(referencePage)}
                >
                  {selectedPageSet.has(referencePage) ? (
                    <>
                      <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {t("Page {{page}} selected", { page: referencePage })}
                    </>
                  ) : (
                    <>
                      <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {t("Select page {{page}}", { page: referencePage })}
                    </>
                  )}
                </Button>
              </div>
              <Suspense fallback={<p role="status">{t("Loading private PDF…")}</p>}>
                <PdfPreview
                  blob={referenceBlob}
                  compact
                  zoomable
                  onPageCount={handleReferencePageCount}
                  onPageChange={setReferencePage}
                />
              </Suspense>
            </div>
          ) : null}
          {source === "SNAPSHOT" && blob ? (
            <details className="mentor-send-preview" ref={focusPreviewRef} open>
              <summary className="flex flex-wrap items-center gap-2">
                <span>{t(focusPages ? "Preview focus pages" : "Preview PDF to be shared")}</span>
                {sectionExcerpt && <Badge variant="outline">{t("Selected sections only")}</Badge>}
                {mode === "EXCERPT" && pages.length > 0 ? (
                  <Badge variant="outline" className="border-emerald-300/80 bg-emerald-500/10 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                    {t("Pages {{pages}}", { pages: formatPageRanges(pages) })}
                  </Badge>
                ) : null}
              </summary>
              {mode === "FOCUSED" && Boolean(focusResult?.pages.length) && <div className="mentor-focus-preview-tools">
                <div>
                  <p className="mentor-send-hint">{t("Focus pages in the original PDF: {{pages}}", { pages: formatPageRanges(focusResult!.pages) })}</p>
                  {focusPages && <p className="mentor-send-hint">{t("Whole pages are shown and may include nearby text.")}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setShowFocusPages(value => !value)}>
                    {t(focusPages ? "Show full PDF" : "Show focus pages")}
                  </Button>
                </div>
              </div>}
              <Suspense fallback={<p role="status">{t("Loading private PDF…")}</p>}>
                <PdfPreview blob={blob} compact zoomable pageNumbers={focusPages} onValidation={validatePreview} onPageCount={handlePreviewPageCount} />
              </Suspense>
            </details>
          ) : null}

          {/* Group 2: Lecturer Recipient */}
          <label>
            <span>
              {t("Send to lecturer")}
              <RequiredMark />
            </span>
            <select
              required
              aria-required="true"
              aria-invalid={attemptedSubmit && !mentorId}
              value={mentorId}
              onChange={(event) => {
                setSelectedMentor(event.target.value);
              }}
            >
              <option value="">{t("Select an accepted mentor")}</option>
              {mentors.data?.map((item) => (
                <option key={item.id} value={item.canonicalId ?? item.id}>
                  {item.fullName}
                </option>
              ))}
            </select>
          </label>
          {mentors.isLoading ? (
            <p role="status">{t("Loading mentors…")}</p>
          ) : mentors.error ? (
            <p role="alert">
              {t("Could not load mentors.")}{" "}
              <button type="button" onClick={() => void mentors.refetch()}>
                {t("Retry")}
              </button>
            </p>
          ) : !mentors.data?.length ? (
            <p>
              {t("No accepted mentor with valid access is available.")}{" "}
              <Link to={`/projects/${projectId}?tab=support`}>{t("Find an advisor")}</Link>
            </p>
          ) : (
            <p className="mentor-send-hint">{t("Only accepted mentors with valid access can receive this version.")}</p>
          )}
          {canChoosePurpose ? (
            <div className="space-y-1">
              <label className="block space-y-1 text-sm font-medium">
                <span>{t("reviewWorkspace.purpose.label")}</span>
                <select
                  className="block w-full rounded-md border bg-background px-3 py-2 text-sm"
                  value={formalReviewRequired && mode !== "EXCERPT" ? "assessment" : "feedback"}
                  onChange={event => setFormalReviewRequired(event.target.value === "assessment")}
                  disabled={editingLocked}
                >
                  <option value="feedback">{t("reviewWorkspace.modeTab.feedback")}</option>
                  <option value="assessment" disabled={mode === "EXCERPT"}>{t("reviewWorkspace.modeTab.academic")}</option>
                </select>
              </label>
              <p className="mentor-send-hint">
                {mode === "EXCERPT"
                  ? t("reviewWorkspace.purpose.fullRequired")
                  : formalReviewRequired
                    ? t("reviewWorkspace.purpose.academicHint")
                    : t("reviewWorkspace.purpose.feedbackHint")}
              </p>
            </div>
          ) : null}
          {context.error ? (
            <p role="alert">
              {t("Could not load review history.")}{" "}
              <button type="button" onClick={() => void context.refetch()}>
                {t("Retry")}
              </button>
            </p>
          ) : null}

          {waiting ? (
            <div
              role="status"
              className="rounded-lg border border-amber-300/80 bg-amber-50/70 p-3 text-xs leading-5 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <p className="font-medium">
                {t("Giảng viên này đang đánh giá phiên bản v")}{context.data?.submission?.currentRevisionNumber ?? 1}.
              </p>
              <p className="mt-1">
                {t("Bản đã gửi sẽ không bị thay đổi hay tự hủy. Vui lòng chờ giảng viên hoàn tất góp ý trước khi gửi phiên bản mới cho giảng viên này, hoặc chọn cố vấn khác nếu nhóm có nhiều giảng viên hướng dẫn.")}{" "}
                {context.data?.submission?.id && (
                  <Link
                    className="font-medium underline"
                    to={`/projects/${projectId}?tab=submissions&submission=${context.data.submission.id}`}
                  >
                    {t("Open submitted version")}
                  </Link>
                )}
              </p>
            </div>
          ) : null}

          {/* Group 3: Numbered Revision Response Fields */}
          {items.length ? (
            <fieldset className="space-y-3">
              <legend className="text-xs font-semibold text-foreground">
                {t("Respond to requested changes")}{" "}
                <span className="font-normal text-muted-foreground">
                  ({answeredMandatoryCount}/{mandatoryItems.length} {t("yêu cầu bắt buộc")})
                </span>
              </legend>
              {items.map((item, idx) => {
                const isOptional = Boolean(item.optional || item.priority?.toUpperCase() === "SUGGESTION");
                const value = responses[item.id] ?? "";
                const missingThis = attemptedSubmit && !isOptional && !value.trim();
                const fieldId = `revision-response-${item.id}`;
                const errId = `revision-error-${item.id}`;
                return (
                  <div key={item.id} className="space-y-2 rounded-lg border border-border bg-muted/15 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-foreground">
                        {t("Yêu cầu chỉnh sửa")} {idx + 1}
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          isOptional
                            ? "border-sky-300/70 bg-sky-500/10 text-[10.5px] text-sky-800 dark:text-sky-300"
                            : item.priority === "MAJOR"
                              ? "border-amber-300/80 bg-amber-500/12 text-[10.5px] text-amber-900 dark:text-amber-200"
                              : "text-[10.5px]"
                        }
                      >
                        {isOptional ? t("Gợi ý · Không bắt buộc") : item.priority === "MAJOR" ? t("Chỉnh sửa lớn") : t("Chỉnh sửa nhỏ")}
                      </Badge>
                    </div>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">{item.description}</p>
                    {item.locator && (
                      <p className="text-[11px] text-muted-foreground">
                        {t("Vị trí:")} {item.locator}
                      </p>
                    )}
                    <label htmlFor={fieldId} className="pt-1">
                      <span>
                        {t("Phản hồi của nhóm")}
                        {isOptional ? (
                          <span className="ml-1 font-normal text-muted-foreground">({t("Không bắt buộc")})</span>
                        ) : (
                          <RequiredMark />
                        )}
                      </span>
                      <textarea
                        id={fieldId}
                        required={!isOptional}
                        aria-required={!isOptional}
                        aria-invalid={missingThis}
                        aria-describedby={missingThis ? errId : undefined}
                        maxLength={10000}
                        rows={2}
                        value={value}
                        placeholder={t("Mô tả vị trí đã chỉnh sửa hoặc giải trình phương án của nhóm...")}
                        onChange={(event) => setDraft(item.id, event.target.value)}
                      />
                    </label>
                    {missingThis && (
                      <p id={errId} role="alert" className="text-xs font-medium text-destructive">
                        {t("Vui lòng nhập phản hồi cho yêu cầu chỉnh sửa này.")}
                      </p>
                    )}
                  </div>
                );
              })}
            </fieldset>
          ) : null}

          {/* Group 4: Optional Note */}
          <label>
            <span>{t("What would your team like feedback on? (optional)")}</span>
            <textarea rows={3} maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} />
          </label>

          {/* Compact Confirmation Summary */}
          {mentorId && blob && !waiting && (
            <div className="rounded-lg border border-border/80 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">{t("Tóm tắt trước khi gửi")}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                {mentorObj && (
                  <span>
                    {t("Người nhận:")} <strong className="text-foreground">{mentorObj.fullName}</strong>
                  </span>
                )}
                <span>
                  {t("Nguồn:")}{" "}
                  <strong className="text-foreground">
                    {source === "SNAPSHOT"
                      ? `LaTeX Snapshot${prepared ? ` (v${prepared.version})` : ""}`
                      : file?.name ?? "PDF"}
                  </strong>
                </span>
                {items.length > 0 && (
                  <span>
                    {t("Phản hồi kèm theo:")}{" "}
                    <strong className="text-foreground">
                      {answeredTotalCount}/{items.length}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Honest Upload & Server Processing Stage */}
          {send.isPending && (
            <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs" role="status" aria-live="polite">
              <div className="flex items-center gap-2 font-medium text-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                <span>
                  {source === "PDF" && uploadPercent !== null && uploadPercent < 100
                    ? t("Đang tải bản PDF lên ({{percent}}%)…", { percent: uploadPercent })
                    : t("Đã tải tệp lên. Máy chủ đang kiểm tra bản thảo và lưu phiên bản…")}
                </span>
              </div>
              {source === "PDF" && uploadPercent !== null && uploadPercent < 100 && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${uploadPercent}%` }}
                  />
                </div>
              )}
            </div>
          )}

        </fieldset>

        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}

        <footer>
          {!submitDisabled && !send.isPending && (
            <div className="basis-full text-xs text-muted-foreground" role="status">
              <span className="font-medium text-foreground">
                {source === "PDF" && file
                  ? t("reviewWorkspace.sendSummary.pdf", { name: file.name })
                  : manuscript?.title
                    ? t("reviewWorkspace.sendSummary.latex", { name: manuscript.title })
                    : null}
              </span>
            </div>
          )}
          {submitDisabled && !send.isPending && (
            <div className="basis-full text-xs text-muted-foreground" role="status">
              {sectionExcerpt && (preparing || savedSnapshot.isFetching) ? t("Loading manuscript sections…")
                : sectionExcerpt && pdf.isFetching ? t("Building selected sections…")
                  : preparing || isCompiling || pdf.isFetching ? t("Preparing preview…")
                    : context.isFetching ? t("Loading…")
                      : readinessReasons.length > 0 && (
                        <><span className="font-medium text-foreground">{t("Chưa thể gửi:")} </span>{readinessReasons.join(" · ")}</>
                      )}
            </div>
          )}
          <Button type="button" variant="outline" disabled={sending} onClick={() => { reset(); props.onOpenChange(false); }}>
            {t("Cancel")}
          </Button>
          <Button type="submit" disabled={submitDisabled}>
            {t(send.isPending ? "Sending…" : mode === "FOCUSED" ? "Send full PDF" : mode === "EXCERPT" ? "Send PDF excerpt" : "Send for mentor feedback")}
          </Button>
        </footer>
      </form>
    </DialogContent>
  );
}
