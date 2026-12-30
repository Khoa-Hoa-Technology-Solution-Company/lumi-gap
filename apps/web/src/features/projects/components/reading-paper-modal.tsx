import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  History,
  Quote,
  StickyNote,
  Table2,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useSearchParams } from "react-router-dom";
import { useResearchResource } from "../hooks/use-project-research";
import { screeningApi } from "../api/screening.api";
import { ScreeningPaperDetail, type ScreeningFooterControl } from "./screening-round";
import { ScreeningError } from "./screening-common";
import { canLeaveWorkspace, WorkspaceLoading } from "./workspace-common";
import { PaperNotesDialog } from "./paper-notes-dialog";
import { ProjectPdfUploadButton } from "./project-pdf-upload-button";
import { buildEvidenceParams, buildPaperEvidenceIntent, isSelectedForPaperAnalysis, paperEvidenceAccess } from "../utils/literature-navigation";
import { safeDoiUrl, safeHttpUrl } from "../utils/safe-url";
import { cn } from "@/utils/cn";

export function ReadingPaperModal({
  projectId,
  paperId,
  readOnly,
  onClose,
  backLabel,
  fromView,
  paperIds,
  onSelectPaper,
  onOpenAnalysis,
}: {
  projectId: string;
  paperId: string | null;
  readOnly: boolean;
  onClose: () => void;
  backLabel?: string;
  fromView?: string;
  paperIds?: string[];
  onSelectPaper?: (paperId: string) => void;
  onOpenAnalysis?: (paperId: string) => void;
}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const [showNotes, setShowNotes] = useState(false);
  const [mobilePane, setMobilePane] = useState<"reading" | "assessment">("reading");
  const [copiedCitation, setCopiedCitation] = useState(false);
  const [showAllAuthors, setShowAllAuthors] = useState(false);
  const [footerControl, setFooterControl] = useState<ScreeningFooterControl | null>(null);
  const [historyMeta, setHistoryMeta] = useState<{ count: number; open: () => void } | null>(null);
  const roundId = params.get("round");
  const section = params.get("section");
  const contentRef = useRef<HTMLDivElement>(null);

  const focusQuery = useResearchResource(
    projectId,
    ["paper-reading-modal", paperId, roundId],
    async () => {
      if (!paperId) return null;
      const result = await screeningApi.board(projectId, { source: paperId, filter: "ALL", pageSize: 1 });
      const found = result.items.find(i => i.paperId === paperId) ?? null;
      const requestedRound = roundId ? await screeningApi.detail(projectId, roundId) : null;
      if (requestedRound && requestedRound.paperId !== paperId) throw new Error("Vòng đánh giá không thuộc bài báo đang mở.");
      return {
        paper: found && requestedRound ? { ...found, round: requestedRound } : found,
        settings: result.settings,
        people: result.people,
      };
    },
    Boolean(paperId)
  );

  // Reset author expansion & footer control on paper change
  useEffect(() => {
    setShowAllAuthors(false);
    setFooterControl(null);
  }, [paperId]);

  // Switch mobile pane automatically if deep-linked to review/discussion/history
  useEffect(() => {
    if (["review", "discussion", "history"].includes(section ?? "")) {
      setMobilePane("assessment");
    } else {
      setMobilePane("reading");
    }
  }, [paperId, section]);

  const hasFocusData = Boolean(focusQuery.data), focusRoundId = focusQuery.data?.paper?.round?.id;
  useEffect(() => {
    if (!hasFocusData || !["review", "discussion", "history"].includes(section ?? "")) return;
    const selector =
      section === "history"
        ? ".paper-reading-assessment"
        : section === "discussion"
          ? '[data-screening-section="discussion"], .paper-discussion'
          : '[data-screening-section="review"]';
    const timer = window.setTimeout(() => {
      const target = contentRef.current?.querySelector<HTMLElement>(selector);
      if (section === "discussion") {
        target?.scrollIntoView?.({ block: "nearest" });
      }
      if (section !== "history") {
        target
          ?.querySelector<HTMLElement>("textarea:not(:disabled), input:not(:disabled), select:not(:disabled), button:not(:disabled)")
          ?.focus({ preventScroll: true });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hasFocusData, focusRoundId, section]);

  const currentIndex = paperIds && paperId ? paperIds.indexOf(paperId) : -1;
  const hasPrevPaper = Boolean(paperIds?.length && onSelectPaper && currentIndex > 0);
  const hasNextPaper = Boolean(paperIds?.length && onSelectPaper && currentIndex >= 0 && currentIndex < paperIds.length - 1);

  const navigateToPaper = async (nextPaperId: string | undefined) => {
    if (!nextPaperId || !onSelectPaper) return;
    if (!(await canLeaveWorkspace())) return;
    onSelectPaper(nextPaperId);
  };

  const handleClose = useCallback(async () => {
    if (await canLeaveWorkspace()) onClose();
  }, [onClose]);

  useEffect(() => {
    if (!paperIds?.length || !onSelectPaper || currentIndex < 0) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && currentIndex > 0) {
        e.preventDefault();
        const prevId = paperIds[currentIndex - 1];
        if (prevId) void canLeaveWorkspace().then(ok => { if (ok) onSelectPaper(prevId); });
      } else if (e.key === "ArrowRight" && currentIndex < paperIds.length - 1) {
        e.preventDefault();
        const nextId = paperIds[currentIndex + 1];
        if (nextId) void canLeaveWorkspace().then(ok => { if (ok) onSelectPaper(nextId); });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [paperIds, currentIndex, onSelectPaper]);

  if (!paperId) return null;

  const data = focusQuery.data;
  const focused = data?.paper;
  const settings = data?.settings;
  const people = data?.people ?? [];

  const evidenceAccess = focused && paperEvidenceAccess(focused, readOnly);
  const evStatus = focused?.evidenceSummary?.status;
  const evidenceButtonLabel =
    !evidenceAccess?.canExtract || evStatus === "COMPLETED"
      ? "Xem minh chứng"
      : evStatus === "IN_PROGRESS" || evStatus === "AI_SUGGESTED"
        ? "Tiếp tục phân tích"
        : "Trích xuất minh chứng";

  const formatApaCitation = () => {
    if (!focused) return "";
    const authorStr = focused.authors?.length
      ? focused.authors.length > 3
        ? `${focused.authors[0]} et al.`
        : focused.authors.join(", ")
      : "Không rõ tác giả";
    const yearStr = focused.publicationYear ? ` (${focused.publicationYear})` : "";
    const titleStr = focused.title ? ` ${focused.title.replace(/\.$/, "")}.` : "";
    const journalStr = focused.journalName ? ` ${focused.journalName}.` : "";
    const doiStr = focused.doi ? ` https://doi.org/${focused.doi}` : "";
    return `${authorStr}${yearStr}.${titleStr}${journalStr}${doiStr}`.trim();
  };

  const handleCopyCitation = async () => {
    const apa = formatApaCitation();
    if (!apa) return;
    try {
      await navigator.clipboard.writeText(apa);
      setCopiedCitation(true);
      toast.success("Đã sao chép trích dẫn chuẩn APA.");
      window.setTimeout(() => setCopiedCitation(false), 2000);
    } catch {
      toast.error("Không thể sao chép trích dẫn.");
    }
  };

  const validDoi = focused?.doi && /^10\.\d{4,9}\/\S+$/i.test(focused.doi) ? focused.doi : null;
  const externalPdfOrSourceHref = safeHttpUrl(focused?.paperLink) ?? safeDoiUrl(validDoi);

  const externalActionLabel =
    focused?.fullTextStatus === "EXTERNAL_PDF_LINK" || focused?.fullTextStatus === "AUTHORIZED_PROJECT_PDF" || focused?.fullTextStatus === "AUTHORIZED_CORPUS_PDF"
      ? "Mở PDF"
      : validDoi && !focused?.paperLink
        ? "Mở DOI"
        : "Mở nguồn";

  const advanceToNextAfterSubmit = hasNextPaper && onSelectPaper
    ? () => {
      const nextId = paperIds![currentIndex + 1];
      if (nextId) onSelectPaper(nextId);
    }
    : undefined;

  const authors = focused?.authors ?? [];
  const authorSummary = authors.length
    ? showAllAuthors || authors.length <= 3
      ? authors.join(", ")
      : `${authors.slice(0, 3).join(", ")} et al.`
    : null;

  return (
    <>
      <Dialog open onOpenChange={async open => { if (!open && await canLeaveWorkspace()) onClose(); }}>
        <DialogContent
          ref={contentRef}
          closeLabel="Đóng"
          className="screening-workspace library-paper-dialog"
          overlayClassName="bg-slate-950/45 backdrop-blur-[2px]"
          data-no-i18n
          onOpenAutoFocus={e => { if (section === "review" || section === "discussion") e.preventDefault(); }}
        >
          {/* 1. SINGLE MINIMAL ACADEMIC HEADER */}
          <header className="library-dialog-header space-y-2">
            {/* Top Utility Row: Back to queue + Prev/Next + Secondary Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pr-9">
              <div className="flex items-center gap-1.5 min-w-0">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 -ml-2 px-2 text-xs font-medium text-muted-foreground hover:text-foreground gap-1.5"
                  onClick={() => void handleClose()}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>{backLabel ?? "Quay lại hàng đợi"}</span>
                </Button>

                {paperIds && paperIds.length > 1 && onSelectPaper && (
                  <nav
                    className="inline-flex items-center gap-0.5 pl-2 ml-1 border-l border-border/70"
                    aria-label="Chuyển bài báo trong hàng đợi"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                      disabled={!hasPrevPaper}
                      title="Bài trước (←)"
                      aria-label="Bài trước"
                      onClick={() => void navigateToPaper(paperIds[currentIndex - 1])}
                    >
                      <ChevronLeft size={15} aria-hidden="true" />
                    </Button>
                    <span className="px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                      {currentIndex >= 0 ? `${currentIndex + 1} / ${paperIds.length}` : "—"}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                      disabled={!hasNextPaper}
                      title="Bài tiếp theo (→)"
                      aria-label="Bài tiếp theo"
                      onClick={() => void navigateToPaper(paperIds[currentIndex + 1])}
                    >
                      <ChevronRight size={15} aria-hidden="true" />
                    </Button>
                  </nav>
                )}
              </div>

              {focused && (
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    title="Sao chép trích dẫn chuẩn APA"
                    onClick={() => void handleCopyCitation()}
                  >
                    {copiedCitation ? <Check size={14} className="text-emerald-600" /> : <Quote size={14} />}
                    <span>{copiedCitation ? "Đã chép" : "Trích dẫn"}</span>
                  </Button>
                  {!readOnly && !focused.fullTextAvailable && (
                    <ProjectPdfUploadButton
                      projectId={projectId}
                      paperId={focused.paperId}
                      label="Bổ sung PDF"
                      variant="outline"
                      size="sm"
                    />
                  )}
                  {externalPdfOrSourceHref && (
                    <Button asChild size="sm" variant="ghost" className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground">
                      <a href={externalPdfOrSourceHref} target="_blank" rel="noopener noreferrer">
                        <FileText size={14} aria-hidden="true" />
                        <span>{externalActionLabel}</span>
                      </a>
                    </Button>
                  )}
                  <Button asChild size="sm" variant="ghost" className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground">
                    <a href={`/papers/${encodeURIComponent(focused.paperId)}`} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={14} aria-hidden="true" />
                      <span>Hồ sơ bài báo</span>
                    </a>
                  </Button>
                </div>
              )}
            </div>

            {/* Paper Title (20-22px) + Single Metadata Line (12-13px) */}
            <div className="min-w-0 space-y-1">
              <DialogTitle className="text-[20px] lg:text-[22px] font-semibold leading-snug tracking-tight text-foreground line-clamp-2">
                {focused?.title || "Đọc và đánh giá tài liệu"}
              </DialogTitle>
              <DialogDescription className="sr-only">
                Không gian đọc và đánh giá tài liệu nghiên cứu.
              </DialogDescription>

              {focused && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
                  {authorSummary && (
                    <span>
                      {authorSummary}
                      {authors.length > 3 && (
                        <button
                          type="button"
                          className="ml-1 text-xs font-medium text-primary hover:underline"
                          onClick={() => setShowAllAuthors(v => !v)}
                        >
                          {showAllAuthors ? "(Thu gọn)" : `(+${authors.length - 3})`}
                        </button>
                      )}
                    </span>
                  )}
                  {focused.publicationYear ? (
                    <>
                      {authorSummary && <span aria-hidden="true">·</span>}
                      <span className="tabular-nums font-medium text-foreground/85">{focused.publicationYear}</span>
                    </>
                  ) : null}
                  {focused.journalName ? (
                    <>
                      {(authorSummary || focused.publicationYear) && <span aria-hidden="true">·</span>}
                      <span className="truncate max-w-[38ch]" title={focused.journalName}>{focused.journalName}</span>
                    </>
                  ) : null}
                  {validDoi ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <a
                        href={`https://doi.org/${encodeURIComponent(validDoi)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        DOI: {validDoi}
                      </a>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          </header>

          {/* Mobile 2-Pane Switcher */}
          {focused && (
            <div className="paper-mobile-pane-switcher" role="tablist" aria-label="Chuyển vùng làm việc">
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === "reading"}
                className={cn("paper-mobile-pane-btn", mobilePane === "reading" && "is-active")}
                onClick={() => setMobilePane("reading")}
              >
                Đọc tài liệu
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === "assessment"}
                className={cn("paper-mobile-pane-btn", mobilePane === "assessment" && "is-active")}
                onClick={() => setMobilePane("assessment")}
              >
                Đánh giá
              </button>
            </div>
          )}

          {focusQuery.isLoading ? (
            <div className="flex-1 p-6"><WorkspaceLoading /></div>
          ) : focusQuery.isError ? (
            <div className="flex-1 p-6"><ScreeningError error={focusQuery.error} retry={() => void focusQuery.refetch()} /></div>
          ) : !focused ? (
            <p className="flex-1 p-6 text-sm text-muted-foreground">
              Không tìm thấy thông tin bài báo trong dự án này.
            </p>
          ) : (
            <>
              <ScreeningPaperDetail
                onBack={onClose}
                settings={settings}
                collaborative={settings?.reviewMode === "COLLABORATIVE"}
                key={`modal-detail-${focused.paperId}`}
                projectId={projectId}
                paper={focused}
                people={people}
                readOnly={readOnly}
                discussionRequested={section === "discussion"}
                hideTitleInLeft
                hideBylineInLeft
                mobilePane={mobilePane}
                onSwitchMobilePane={setMobilePane}
                onSubmittedAdvance={advanceToNextAfterSubmit}
                onFooterControlChange={setFooterControl}
                onHistoryTriggerChange={setHistoryMeta}
                onOpenNotes={() => setShowNotes(true)}
                hideInlineSubmitFooter
              />

              {/* 4. UNIFIED STICKY FOOTER */}
              <footer className="library-dialog-footer">
                <div className="flex flex-wrap items-center gap-2">
                  {historyMeta && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-9 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                      onClick={() => historyMeta.open()}
                    >
                      <History size={14} aria-hidden="true" />
                      <span>Lịch sử{historyMeta.count > 1 ? ` (${historyMeta.count})` : ""}</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-9 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => setShowNotes(true)}
                  >
                    <StickyNote size={14} className={focused.notes?.trim() ? "text-amber-600 dark:text-amber-400" : undefined} aria-hidden="true" />
                    <span>{focused.notes?.trim() ? "Sửa ghi chú tài liệu" : "Ghi chú tài liệu"}</span>
                    {focused.notes?.trim() && (
                      <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                    )}
                  </Button>
                  {onOpenAnalysis && isSelectedForPaperAnalysis(focused) && (
                    <Button type="button" size="sm" variant="outline" onClick={() => onOpenAnalysis(focused.paperId)}>
                      {t("projectLiterature.openDeepAnalysis")}
                    </Button>
                  )}
                  {evidenceAccess?.canView && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 gap-1.5 px-3 text-xs"
                      onClick={() => {
                        const next = buildEvidenceParams(
                          params,
                          buildPaperEvidenceIntent(focused.paperId, evStatus, !evidenceAccess.canExtract, fromView ?? params.get("view") ?? "my-work"),
                        );
                        void canLeaveWorkspace().then(ok => { if (ok) setParams(next); });
                      }}
                    >
                      <Table2 size={14} aria-hidden="true" />
                      <span>{evidenceButtonLabel}</span>
                    </Button>
                  )}
                </div>

                {footerControl && (
                  <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                    {!footerControl.canSubmit && !footerControl.isPending && footerControl.disabledReason && (
                      <span className="text-xs text-muted-foreground mr-1">{footerControl.disabledReason}</span>
                    )}
                    {footerControl.cancelEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-10 px-3 text-sm"
                        disabled={footerControl.isPending}
                        onClick={() => footerControl.cancelEdit?.()}
                      >
                        Hủy
                      </Button>
                    )}
                    {hasNextPaper && !footerControl.isEditing ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 px-4 text-sm"
                          disabled={!footerControl.canSubmit || footerControl.isPending}
                          onClick={() => footerControl.submitOnly()}
                        >
                          {footerControl.isPending ? "Đang lưu…" : "Lưu đánh giá"}
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          className="h-10 px-4 text-sm"
                          disabled={!footerControl.canSubmit || footerControl.isPending}
                          onClick={() => footerControl.submitAndNext()}
                        >
                          {footerControl.isPending ? "Đang lưu…" : "Lưu đánh giá và đọc bài tiếp theo"}
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="default"
                        className="h-10 px-4 text-sm"
                        disabled={!footerControl.canSubmit || footerControl.isPending}
                        onClick={() => footerControl.submitOnly()}
                      >
                        {footerControl.isPending
                          ? "Đang lưu…"
                          : footerControl.isEditing
                            ? "Cập nhật đánh giá"
                            : "Lưu đánh giá"}
                      </Button>
                    )}
                  </div>
                )}
              </footer>
            </>
          )}
        </DialogContent>
      </Dialog>

      {showNotes && focused && (
        <PaperNotesDialog
          projectId={projectId}
          paperId={focused.paperId}
          paperTitle={focused.title}
          initialNotes={focused.notes}
          updatedAt={focused.updatedAt}
          open={showNotes}
          onClose={() => setShowNotes(false)}
          readOnly={readOnly}
        />
      )}
    </>
  );
}
