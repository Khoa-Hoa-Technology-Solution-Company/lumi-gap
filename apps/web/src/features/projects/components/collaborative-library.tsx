import { useI18n } from "@/i18n";
import { MentorPaperSharing, PaperMentorComments } from "./mentor-paper-sharing";
import { ResearchAttribution } from "./research-attribution";
import { ScreeningStatus } from "./screening-common";
import { useState, useEffect, useRef } from "react";
import { useLatest } from "@/hooks/use-latest";
import { Link, useSearchParams } from "react-router-dom";
import { BookOpen, Plus, Search, ArrowRight, SlidersHorizontal, ArrowUpDown, X, Filter, RotateCcw, LayoutGrid, List, ChevronRight, ChevronLeft, StickyNote, MessagesSquare } from "lucide-react";
import type { ScreeningPaperRow, ScreeningBoard, ScreeningClaimResult } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { canLeaveWorkspace, useUnsavedWorkspace, WorkspaceLoading } from "./workspace-common";
import { ScreeningError, ScreeningPager, screeningMetadataWarning, useScreeningCommand, choiceLabels } from "./screening-common";
import { ScreeningPaperDetail } from "./screening-round";
import { PaperNotesDialog } from "./paper-notes-dialog";
import { ProjectPdfUploadButton } from "./project-pdf-upload-button";
import { buildEvidenceParams, buildPaperEvidenceIntent, evidenceRedirectParams } from "../utils/literature-navigation";
import { useQuickChatStore } from "../stores/quick-chat-store";
import "../screening.css";
import "../collaborative-library.css";

const states: Record<string, string> = { WAITING_FULLTEXT: "Awaiting full text", NOT_REVIEWED: "Awaiting review", IN_REVIEW: "Under review", NEEDS_RESOLUTION: "Disagreement", NEEDS_MORE_INFO: "Needs further review", ADJUDICATING: "In adjudication", AWAITING_FINALIZATION: "Awaiting decision", INCLUDED: "Đã chọn", BACKGROUND: "Background material", EXCLUDED: "Excluded" };

function canClaimIndependentReview(paper: ScreeningPaperRow, readOnly: boolean) {
  const round = paper.round;
  return !readOnly && round?.canClaim === true && round.settings.reviewMode === "INDEPENDENT"
    && round.settings.requiredReviewers === 2 && round.active && !round.finalDecision
    && !round.legacyNeedsAudit && !round.reviewerIntakeClosed && !round.unblindedAt && !round.myAssignmentId
    && ["NOT_REVIEWED", "IN_REVIEW"].includes(round.status) && round.assigned < round.settings.requiredReviewers;
}

export function CollaborativeLibrary({ projectId, readOnly, onAdd }: { projectId: string; readOnly: boolean; onAdd?: () => void }) {
  const { t, language } = useI18n();
  const [params, setParams] = useSearchParams();
  const statusFromUrl = params.get("status") ?? "";
  const [search, setSearch] = useState(""), [status, setStatus] = useState(() => statusFromUrl), [proposer, setProposer] = useState(""), [tag, setTag] = useState(""), [sort, setSort] = useState("newest"), [page, setPage] = useState(1);
  useEffect(() => {
    if (!statusFromUrl) return;
    setStatus(prev => (prev === statusFromUrl ? prev : statusFromUrl));
    setPage(1);
  }, [statusFromUrl]);
  const [viewMode, setViewMode] = useState<"list" | "grid">(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("lumigap_papers_view");
      if (saved === "grid" || saved === "list") return saved;
    }
    return "list";
  });
  const changeViewMode = (mode: "list" | "grid") => {
    setViewMode(mode);
    if (typeof window !== "undefined") {
      localStorage.setItem("lumigap_papers_view", mode);
    }
  };
  const q = useDebouncedValue(search, 250);
  const [reviewer, setReviewer] = useState(""), [navigating, setNavigating] = useState(false);
  const [navigationError, setNavigationError] = useState<unknown>(null);
  const claimCommand = useScreeningCommand(projectId);
  const claimBusy = useRef(false);
  const [claimingRoundId, setClaimingRoundId] = useState<string | null>(null);
  useUnsavedWorkspace(claimCommand.isPending);
  const [notesPaper, setNotesPaper] = useState<ScreeningPaperRow | null>(null);
  const query = { q, pageSize: 12, sort, filter: "ALL" as const, ...(status ? { status } : {}), ...(proposer ? { proposerId: proposer } : {}), ...(reviewer ? { reviewerId: reviewer } : {}), ...(tag ? { tag } : {}) };
  const data = useResearchResource(projectId, ["library", q, status, proposer, reviewer, tag, sort, page], () => screeningApi.board(projectId, { ...query, page }), true, () => !readOnly, 15000);
  const latestBoardRef = useRef<ScreeningBoard | null>(null);
  if (data.data) {
    latestBoardRef.current = data.data;
  }
  const board = data.data ?? latestBoardRef.current;
  const progress = board?.progress;
  const summary = board?.librarySummary;
  const focusId = params.get("source"), local = board?.items.find(p => p.paperId === focusId);
  const focus = useResearchResource(projectId, ["library-source", focusId], () => screeningApi.board(projectId, { source: focusId!, page: 1, pageSize: 1 }), Boolean(focusId && board && !local));
  const focused = local ?? focus.data?.items[0];
  const position = board?.items.findIndex(p => p.paperId === focusId) ?? -1;

  const navigatePaper = async (direction: -1 | 1) => {
    if (!board || navigating || position < 0 || !(await canLeaveWorkspace())) return;
    const adjacent = board.items[position + direction];
    if (adjacent) { const next = new URLSearchParams(params); next.set("source", adjacent.paperId); next.delete("automaticTask"); next.delete("taskReturn"); setParams(next); return; }
    const nextPage = page + direction;
    if (nextPage < 1 || (direction === 1 && !board.hasNext)) return;
    setNavigating(true);
    setNavigationError(null);
    try {
      const result = await screeningApi.board(projectId, { ...query, page: nextPage });
      const target = direction === 1 ? result.items[0] : result.items[result.items.length - 1];
      if (target) { setPage(nextPage); const next = new URLSearchParams(params); next.set("source", target.paperId); next.delete("automaticTask"); next.delete("taskReturn"); setParams(next); }
    } catch (error) { setNavigationError(error); }
    finally { setNavigating(false); }
  };

  const navigatePaperRef = useLatest(navigatePaper);
  useEffect(() => {
    if (!focusId) return;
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
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        void navigatePaperRef.current(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        void navigatePaperRef.current(1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [focusId, navigatePaperRef]);

  const [showFilters, setShowFilters] = useState(false);
  const advancedFilterCount = (proposer ? 1 : 0) + (reviewer ? 1 : 0) + (tag ? 1 : 0);
  const isPillAll = !status && !proposer && !reviewer && !tag;
  const isPillIncluded = status === "INCLUDED";
  const isPillUndecided = status === "UNDECIDED" || status === "IN_REVIEW" || status === "NOT_REVIEWED";
  const isPillBackground = status === "BACKGROUND";
  const isPillExcluded = status === "EXCLUDED";
  const isPillDisagreement = status === "NEEDS_RESOLUTION";
  const isPillClosedUnresolved = status === "CLOSED_UNRESOLVED";
  const activeFilterCount = (status ? 1 : 0) + advancedFilterCount;
  const resetFilters = () => {
    setStatus("");
    setProposer("");
    setReviewer("");
    setTag("");
    setPage(1);
  };
  const [selected, setSelected] = useState<Map<string, string>>(new Map()), [makingSet, setMakingSet] = useState(false);
  const move = async (next: URLSearchParams) => { if (await canLeaveWorkspace()) setParams(next); };
  const open = (id: string | null) => { const next = new URLSearchParams(params); if (id) next.set("source", id); else next.delete("source"); next.delete("automaticTask"); next.delete("taskReturn"); void move(next); };
  const claimReview = async (paper: ScreeningPaperRow) => {
    if (claimBusy.current || !canClaimIndependentReview(paper, readOnly)) return;
    claimBusy.current = true;
    try {
      if (!(await canLeaveWorkspace())) return;
      const roundId = paper.round!.id;
      setClaimingRoundId(roundId);
      let claimed: ScreeningClaimResult | undefined;
      const ok = await claimCommand.run({ action: "claim", roundId }, async clientKey => {
        claimed = await screeningApi.claim(projectId, roundId, { clientKey });
        return claimed;
      });
      if (ok && claimed?.paperId && claimed.roundId) {
        const next = new URLSearchParams(params);
        next.delete("source");
        next.delete("automaticTask");
        next.delete("taskReturn");
        next.set("paper", claimed.paperId);
        next.set("round", claimed.roundId);
        next.set("section", "review");
        setParams(next);
      } else await data.refetch();
    } finally { claimBusy.current = false; setClaimingRoundId(null); }
  };
  const openEvidenceForPaper = (paperId: string, status?: "NOT_STARTED" | "AI_SUGGESTED" | "IN_PROGRESS" | "COMPLETED") => {
    const next = buildEvidenceParams(params, buildPaperEvidenceIntent(paperId, status, readOnly, "library"));
    void move(next);
  };
  const analyzeSet = (id: string, saved = false) => { const next = new URLSearchParams(params); next.set("tab", "gaps"); next.set("analysisSet", id); next.delete("source"); next.delete("view"); next.delete("automaticTask"); next.delete("taskReturn"); if (saved) setParams(next); else void move(next); };
  function toggle(p: ScreeningPaperRow) { setSelected(old => { const next = new Map(old); if (next.has(p.paperId)) next.delete(p.paperId); else if (next.size < 10) next.set(p.paperId, p.title); return next; }); }
  const change = (run: () => void) => { void canLeaveWorkspace().then(ok => { if (ok) { run(); setPage(1); } }); };

  return <section className="collaborative-library" aria-label={t("Shared research library")} aria-busy={data.isLoading}>
    <header className="library-heading pb-1 border-b border-border/40">
      <div className="flex items-center gap-2">
        <BookOpen size={16} className="text-primary shrink-0" />
        <h2 className="text-base sm:text-lg font-bold text-foreground">{t("Project library")}</h2>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => { const next = evidenceRedirectParams(params); next.delete("source"); void move(next); }}>{t("Bảng tổng hợp nghiên cứu")}</Button>
        {onAdd && !readOnly && (!progress || progress.total > 0) && (
          <Button size="sm" onClick={onAdd}>
            <Plus size={14} aria-hidden="true" />
            {t("Add paper")}
          </Button>
        )}
      </div>
    </header>
    <div className="library-tools" hidden={progress?.total === 0 && activeFilterCount === 0}>
      <div className="library-tools-header">
        <label className="library-search">
          <Search size={14} className="library-search-icon" aria-hidden="true" />
          <Input
            aria-label={t("Search the library")}
            placeholder={t("Title, author, DOI, or keyword…")}
            value={search}
            onChange={e => { const value = e.target.value; change(() => setSearch(value)); }}
          />
          {search && (
            <button
              type="button"
              className="library-search-clear"
              aria-label={t("Clear search")}
              onClick={() => change(() => setSearch(""))}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </label>

        <div className="library-tools-right">
          <div className="library-sort-wrap" title={t("Sort list")}>
            <ArrowUpDown size={13} className="library-sort-icon" aria-hidden="true" />
            <select
              aria-label={t("Sort library")}
              value={sort}
              onChange={e => { const value = e.target.value; change(() => setSort(value)); }}
            >
              <option value="newest">{t("Recently added")}</option>
              <option value="oldest">{t("Oldest added")}</option>
              <option value="title">{t("Title A–Z")}</option>
              <option value="year">{t("Publication year")}</option>
            </select>
          </div>

          <div className="library-view-switcher" role="group" aria-label={t("Library layout")}>
            <button
              type="button"
              className={"library-view-btn " + (viewMode === "list" ? "active" : "")}
              title={t("List view")}
              aria-pressed={viewMode === "list"}
              onClick={() => changeViewMode("list")}
            >
              <List size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={"library-view-btn " + (viewMode === "grid" ? "active" : "")}
              title={t("Grid view")}
              aria-pressed={viewMode === "grid"}
              onClick={() => changeViewMode("grid")}
            >
              <LayoutGrid size={14} aria-hidden="true" />
            </button>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={"library-filter-toggle " + (showFilters ? "active" : "")}
            aria-expanded={showFilters}
            aria-label={t("More filters")}
            title={t("Filter by proposer, reviewer, tag, or status")}
            onClick={() => setShowFilters(v => !v)}
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>{t("More filters")}</span>
            {advancedFilterCount > 0 && <span className="library-filter-badge">{advancedFilterCount}</span>}
          </Button>
        </div>
      </div>

      <div className="library-quick-pills-row" role="group" aria-label={t("Filter by screening result")}>
        <div className="library-quick-pills">
          <button
            type="button"
            className={`library-pill ${isPillAll ? "active" : ""}`}
            onClick={resetFilters}
          >
            <span>{t("Tất cả")}</span>
            {progress?.total !== undefined && (
              <span className="library-pill-count">{progress.total}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-included ${isPillIncluded ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillIncluded ? "" : "INCLUDED"))}
          >
            <span>{t("Đã chọn")}</span>
            {summary?.selected !== undefined && (
              <span className="library-pill-count">{summary.selected}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-in-review ${isPillUndecided ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillUndecided ? "" : "UNDECIDED"))}
          >
            <span>{t("Undecided")}</span>
            {summary?.attention !== undefined ? (
              <span className="library-pill-count">{summary.attention}</span>
            ) : progress ? (
              <span className="library-pill-count">{progress.total - progress.finalized}</span>
            ) : null}
          </button>
          <button
            type="button"
            className={`library-pill pill-excluded ${isPillExcluded ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillExcluded ? "" : "EXCLUDED"))}
          >
            <span>{t("Đã loại")}</span>
            {summary?.excluded !== undefined && (
              <span className="library-pill-count">{summary.excluded}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-needs-resolution ${isPillDisagreement ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillDisagreement ? "" : "NEEDS_RESOLUTION"))}
          >
            <span>{t("Needs consensus")}</span>
            {summary?.discussion !== undefined && (
              <span className="library-pill-count">{summary.discussion}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-background ${isPillBackground ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillBackground ? "" : "BACKGROUND"))}
          >
            <span>{t("Background material")}</span>
            {summary?.background !== undefined ? (
              <span className="library-pill-count">{summary.background}</span>
            ) : progress?.legacy ? (
              <span className="library-pill-count">{progress.legacy}</span>
            ) : null}
          </button>
          {(Boolean(summary?.unresolved) || isPillClosedUnresolved) && (
            <button
              type="button"
              className={`library-pill pill-unresolved ${isPillClosedUnresolved ? "active" : ""}`}
              onClick={() => change(() => setStatus(isPillClosedUnresolved ? "" : "CLOSED_UNRESOLVED"))}
            >
              <span>{t("No consensus")}</span>
              {summary?.unresolved !== undefined && (
                <span className="library-pill-count">{summary.unresolved}</span>
              )}
            </button>
          )}
        </div>

        {activeFilterCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="library-reset-filters-btn"
            onClick={resetFilters}
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>{t("Xóa bộ lọc")}</span>
          </Button>
        )}
      </div>

      <div className={"library-filters-tray " + (showFilters ? "expanded" : "collapsed")}>
        <div className="library-filters-row">
          <div className="library-filters-intro">
            <Filter size={12} className="text-primary shrink-0" aria-hidden="true" />
            <span>{t("Advanced filters")}</span>
          </div>

          <div className="library-filters-selects">
            <select
              aria-label={t("Detailed status")}
              className={status ? "is-filtered" : ""}
              value={status}
              onChange={e => { const value = e.target.value; change(() => setStatus(value)); }}
            >
              <option value="">{t("All statuses")}</option><option value="UNDECIDED">{t("Undecided")}</option><option value="CONFLICT">{t("Conflicting decisions")}</option><option value="NEEDS_CLARIFICATION">{t("Needs clarification")}</option><option value="NEEDS_MORE_INFORMATION">{t("Cần đọc thêm")}</option><option value="EXCLUSION_REASON_MISMATCH">{t("Exclusion reason needs agreement")}</option><option value="RESOLVED">{t("Resolved")}</option>
              {Object.entries(states).map(([value, label]) => (
                <option value={value} key={value}>{t(label)}</option>
              ))}
            </select>

            <select
              aria-label={t("Added by")}
              className={proposer ? "is-filtered" : ""}
              value={proposer}
              onChange={e => { const value = e.target.value; change(() => setProposer(value)); }}
            >
              <option value="">{t("Any proposer")}</option>
              {board?.filters.proposers.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>

            <select
              aria-label={t("Reviewer")}
              className={reviewer ? "is-filtered" : ""}
              value={reviewer}
              onChange={e => { const value = e.target.value; change(() => setReviewer(value)); }}
            >
              <option value="">{t("Any reviewer")}</option>
              {board?.filters.reviewers.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>

            {Boolean(board?.tags?.length) && (
              <select
                aria-label={t("Topics and tags")}
                className={tag ? "is-filtered" : ""}
                value={tag}
                onChange={e => { const value = e.target.value; change(() => setTag(value)); }}
              >
                <option value="">{t("Any topic or tag")}</option>
                {board?.tags?.map(t => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>
    </div>
    <ScreeningError error={claimCommand.error} retry={() => void data.refetch()} />
    {!board && data.isLoading ? <WorkspaceLoading /> : data.isError ? <ScreeningError error={data.error} retry={() => void data.refetch()} /> : board && <div className={`library-content-container ${data.isFetching ? "is-fetching" : ""}`}>
      {data.isFetching && (
        <div className="library-fetching-bar" aria-hidden="true">
          <div className="library-fetching-bar-indicator" />
        </div>
      )}
      {board.progress.legacy > 0 && (
        <div className="library-legacy-alert">
          <BookOpen size={14} className="shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <p>{t("Papers with historical results to check: {{count}}. These results do not count as new reviews.", { count: board.progress.legacy })}</p>
        </div>
      )}
      {!board.items.length && <div className="library-empty"><BookOpen size={24} /><h3>{board.progress.total ? t("No papers match these filters") : t("Start with the papers your team is reading")}</h3><p>{board.progress.total ? t("Change your search or filters to find papers.") : t("Add papers from saved items, OpenAlex, a DOI, BibTeX, or a project PDF.")}</p>{onAdd && !readOnly && !board.progress.total && <Button size="sm" onClick={onAdd}><Plus size={14} />{t("Add first paper")}</Button>}</div>}
      <div className={`library-list ${viewMode === "grid" ? "is-grid" : "is-list"}`}>
        {board.items.map(p => {
          const round = p.round, disagreement = round && !round.hiddenReviews && new Set(round.reviews.map(r => r.decision)).size > 1;
          const isSelectedPaper = Boolean(p.evidenceSummary?.eligible ?? (round && (round.status === "INCLUDED" || round.publishedResult?.status === "INCLUDED") && round.extractionReady !== false));
          const evStatus = p.evidenceSummary?.status ?? "NOT_STARTED";
          const evCount = p.evidenceSummary?.extractionCount ?? 0;
          const evVerified = p.evidenceSummary?.verifiedCount ?? 0;
          const showEvidenceProgress = isSelectedPaper || evCount > 0;
          const evidenceActionLabel = evStatus === "COMPLETED" ? t("Xem bằng chứng") : evStatus === "IN_PROGRESS" || evStatus === "AI_SUGGESTED" ? t("Continue analysis") : t("Analyze evidence");
          const sourceHref = p.paperLink || (p.doi && /^10\.\d{4,9}\/\S+$/i.test(p.doi) ? `https://doi.org/${encodeURIComponent(p.doi)}` : null);
          return (
            <article key={p.paperId} className="library-paper">
              <header className="library-paper-header">
                <div className="library-paper-header-left">
                  {!readOnly && (
                    <input
                      type="checkbox"
                      aria-label={t("Select for analysis: {{title}}", { title: p.title })}
                      checked={selected.has(p.paperId)}
                      disabled={selected.size >= 10 && !selected.has(p.paperId)}
                      onChange={() => toggle(p)}
                      className="library-paper-checkbox"
                    />
                  )}
                  <span className="library-paper-year">{p.publicationYear || t("Chưa rõ năm")}</span>
                  {p.journalName && (
                    <span className="library-paper-journal" title={p.journalName}>
                      {p.journalName}
                    </span>
                  )}
                  {p.doi && (
                    <span className="library-paper-doi-chip" title={`DOI: ${p.doi}`}>
                      DOI: {p.doi}
                    </span>
                  )}
                  {p.fullTextAvailable && (
                    <span className="library-paper-fulltext-chip" title={t("Có toàn văn")}>
                      {t("Có toàn văn")}
                    </span>
                  )}
                </div>

                <div className="library-paper-header-right">
                  {!readOnly && <Link className="text-xs text-muted-foreground hover:text-primary" to={`/projects/${projectId}?tab=chat&channel=team-chat&shareKind=PAPER&shareId=${p.paperId}`}>{t("Share with team")}</Link>}
                  {round?.rescreening && round.publishedResult && (
                    <span className="text-[11px] text-muted-foreground" title={t("The current result stays in effect until the new round ends.")}>
                      {t("Current result")} · {round.publishedResult.status === "INCLUDED" ? t("Đã chọn") : round.publishedResult.status === "EXCLUDED" ? t("Đã loại") : round.publishedResult.status === "CLOSED_UNRESOLVED" ? t("No consensus") : round.publishedResult.status}
                    </span>
                  )}
                  <ScreeningStatus className="library-selection-state" status={round?.status ?? "NOT_REVIEWED"} round={round} />
                </div>
              </header>

              <div className="library-paper-body">
                <h3 className="library-paper-title">
                  <button type="button" onClick={() => open(p.paperId)}>
                    {p.title}
                  </button>
                </h3>

                {Boolean(p.authors?.length) && (
                  <p className="library-authors" title={p.authors!.join(", ")}>
                    {p.authors!.join(", ")}
                  </p>
                )}

                {(showEvidenceProgress || (p.manuscriptCitationCount ?? 0) > 0 || (p.bibliographyManuscriptCount ?? 0) > 0) && (() => {
                  const citedBody = (p.citedInManuscripts ?? []).filter(m => m.citedInTex !== false);
                  const bibOnly = (p.citedInManuscripts ?? []).filter(m => m.citedInTex === false && m.inBib);
                  const citedCount = p.manuscriptCitationCount ?? citedBody.length;
                  const bibOnlyCount = p.bibliographyManuscriptCount ?? bibOnly.length;
                  return (
                  <div className="library-paper-workflow-row" aria-label={t("Evidence and citation progress")}>
                    {showEvidenceProgress && (
                      <span
                        className={`library-evidence-chip is-${evStatus.toLowerCase()}`}
                        data-evidence-status={evStatus}
                      >
                        {evStatus === "COMPLETED"
                          ? t("Verified evidence: {{verified}}/{{total}}", { verified: evVerified, total: evCount })
                          : evStatus === "AI_SUGGESTED"
                          ? t("AI suggestions to verify: {{count}}", { count: evCount })
                          : evStatus === "IN_PROGRESS"
                          ? t("Evidence drafts to verify: {{count}}", { count: evCount })
                          : t("No evidence extracted")}
                      </span>
                    )}
                    {citedCount > 0 && (
                      <Link
                        to={citedBody[0] ? `/projects/${projectId}/manuscripts/${citedBody[0].id}` : `/projects/${projectId}?tab=manuscripts`}
                        className="library-manuscript-chip"
                        data-manuscript-citations={citedCount}
                        title={citedBody.map(m => `${m.title} (\\cite{${m.citationKey}})`).join(", ")}
                      >
                        {t("Manuscripts citing this paper: {{count}}", { count: citedCount })}
                      </Link>
                    )}
                    {citedCount === 0 && bibOnlyCount > 0 && (
                      <Link
                        to={bibOnly[0] ? `/projects/${projectId}/manuscripts/${bibOnly[0].id}` : `/projects/${projectId}?tab=manuscripts`}
                        className="library-manuscript-chip"
                        title={t("This source is in the bibliography but is not cited in the manuscript text.")}
                      >
                        {t("Bibliographies with no in-text citation: {{count}}", { count: bibOnlyCount })}
                      </Link>
                    )}
                  </div>
                  );
                })()}

                {Boolean(p.tags?.length) && (
                  <div className="library-tags">
                    {p.tags!.map(t => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                )}

                {screeningMetadataWarning(p) && (
                  <p className="library-metadata-warning">{t("Check the metadata before using this paper.")}</p>
                )}
                {p.notes && <p className="library-note">{t("Ghi chú:")} {p.notes}</p>}
              </div>

              <footer className="library-paper-footer">
                <div className="library-paper-footer-left">
                  <span
                    className="library-paper-proposer"
                    title={t("Proposed on {{date}}", { date: new Date(p.proposedAt).toLocaleString(language) })}
                  >
                    {t("Added by")} {p.proposer?.name ?? t("No historical data")} · {new Date(p.proposedAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                  <span className="library-footer-dot" aria-hidden="true">·</span>
                  <div className="library-opinions">
                    {round?.hiddenReviews ? (
                      <span className="library-opinion-text">
                        {round.assignments.length > 0
                          ? t("Review slots claimed: {{count}}. Votes are hidden.", { count: round.assignments.length })
                          : t("Team votes are hidden")}
                      </span>
                    ) : round?.myReview ? (
                      <span className="library-opinion-text" data-choice={round.myReview.decision}>
                        {t("Your vote")}: <strong>{t(choiceLabels[round.myReview.decision])}</strong> · {t("Reviewers: {{count}}", { count: round.completed })}
                      </span>
                    ) : round?.reviews.length ? (
                      <span className="library-opinion-text">
                        {t("Reviewers: {{count}}", { count: round.completed })} · {t("You have not voted")}
                      </span>
                    ) : round?.assignments.length ? (
                      <span className="library-opinion-muted">
                        {t("Review slots claimed: {{count}}", { count: round.assignments.length })}
                      </span>
                    ) : (
                      <span className="library-opinion-muted">{t("No team reviews yet")}</span>
                    )}
                    {disagreement && (
                      <strong className="library-disagreement-warning">
                        {t("Reviewers disagree")}
                      </strong>
                    )}
                  </div>
                </div>

                <div className="library-paper-footer-right">
                  {canClaimIndependentReview(p, readOnly) && <Button type="button" size="sm" disabled={claimingRoundId !== null || claimCommand.isPending} onClick={() => void claimReview(p)}>
                    {claimingRoundId === round!.id ? t("Claiming…") : t("Claim for review")}<ArrowRight size={13} aria-hidden="true" />
                  </Button>}
                  {!readOnly && !p.fullTextAvailable && (
                    <ProjectPdfUploadButton
                      projectId={projectId}
                      paperId={p.paperId}
                      label={t("Add PDF")}
                      variant="outline"
                      size="sm"
                    />
                  )}
                  {sourceHref && (
                    <Button asChild variant="ghost" size="sm" className="library-source-btn">
                      <a href={sourceHref} target="_blank" rel="noopener noreferrer">
                        {p.fullTextAvailable ? t("Open PDF") : t("View source")}
                      </a>
                    </Button>
                  )}
                  {showEvidenceProgress && (
                    <Button
                      variant={isSelectedPaper ? "default" : "outline"}
                      size="sm"
                      className="library-evidence-btn"
                      onClick={() => openEvidenceForPaper(p.paperId, evStatus)}
                    >
                      <span>{evidenceActionLabel}</span>
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className="library-action-btn" onClick={() => open(p.paperId)}>
                    <span>{round?.myReview ? t("View and update") : isSelectedPaper ? t("Open details") : t("Read and review")}</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Button>
                </div>
              </footer>
            </article>
          );
        })}
      </div>
      {board && board.total > 0 && <ScreeningPager page={page} total={board.total} hasNext={board.hasNext} onPage={setPage} />}
    </div>}
    {selected.size > 0 && !readOnly && (
      <div className="library-selection-bar" role="region" aria-label={t("Selected papers")}>
        <span>{t("Papers selected: {{count}}/10", { count: selected.size })}</span>
        <Button variant="ghost" size="sm" onClick={() => setSelected(new Map())}>{t("Clear selection")}</Button>
        <Button disabled={selected.size < 2} onClick={() => setMakingSet(true)}>
          {t("Create analysis set")}<ArrowRight size={14} aria-hidden="true" />
        </Button>
        <small>{t("Select 2–10 papers. You can save a draft set before screening ends.")}</small>
      </div>
    )}
    {focusId && <Dialog open onOpenChange={v => { if (!v) open(null); }}><DialogContent closeLabel={t("Close")} className="screening-workspace library-paper-dialog" data-no-i18n onOpenAutoFocus={e => e.preventDefault()}>
      <div className="library-dialog-header">
        <DialogTitle className="line-clamp-2 pr-8 text-base font-semibold leading-snug">{focused?.title || t("Paper details")}</DialogTitle>
        <DialogDescription className="sr-only">{t("Read the paper, check the criteria, and follow the team’s screening decision.")}</DialogDescription>
      </div>
      {!focused ? focus.isError ? <ScreeningError error={focus.error} retry={() => void focus.refetch()} /> : focus.isLoading || data.isLoading ? <WorkspaceLoading /> : <p>{t("Paper not found. The library may have changed.")}</p> : <>
        <nav className="paper-reading-navigation" aria-label={t("Chuyển bài báo")}>
          <Button size="sm" variant="outline" disabled={navigating || position < 0 || (position === 0 && page === 1)} onClick={() => void navigatePaper(-1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /> {t("Previous paper")}</Button>
          <span className="paper-reading-counter">
            {position >= 0 ? `${(page - 1) * 12 + position + 1} / ${board?.total ?? 0} bài` : t("Bài đang mở")}
            <kbd className="paper-nav-hint" title={t("Dùng phím mũi tên Trái / Phải để chuyển bài nhanh")}>← / →</kbd>
          </span>
          <Button size="sm" variant="outline" disabled={navigating || position < 0 || (position === (board?.items.length ?? 0) - 1 && !board?.hasNext)} onClick={() => void navigatePaper(1)}>{t("Next paper")} <ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
        </nav>
        <ScreeningError error={navigationError} />
        <ScreeningPaperDetail
          settings={board?.settings}
          collaborative={board?.settings.reviewMode === "COLLABORATIVE"}
          key={`detail-${focused.paperId}`}
          projectId={projectId}
          paper={focused}
          people={board?.people ?? []}
          readOnly={readOnly}
          onOpenNotes={() => setNotesPaper(focused)}
        />
        <PaperMentorComments key={`mentor-comments-${focused.paperId}`} projectId={projectId} paperId={focused.paperId} />
        <ResearchAttribution projectId={projectId} kind="PAPER" resourceId={focused.paperId} />
        <footer className="library-dialog-footer">
          <div className="screening-actions">
            {!readOnly && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => {
                  const targetPaperId = focused.paperId;
                  open(null);
                  useQuickChatStore.getState().openChat(projectId, { kind: "PAPER", id: targetPaperId });
                }}
              >
                <MessagesSquare className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>Chia sẻ vào Trò chuyện nhóm</span>
              </Button>
            )}
            {!readOnly && <MentorPaperSharing projectId={projectId} paperId={focused.paperId} />}
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setNotesPaper(focused)}
            >
              <StickyNote size={14} className={focused.notes?.trim() ? "text-amber-600 dark:text-amber-400" : undefined} aria-hidden="true" />
              <span>{focused.notes?.trim() ? "Sửa ghi chú tài liệu" : "Ghi chú tài liệu"}</span>
              {focused.notes?.trim() && (
                <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
              )}
            </Button>
            {(focused.manuscriptCitationCount ?? 0) > 0 && (() => {
              const citedBody = (focused.citedInManuscripts ?? []).filter(m => m.citedInTex !== false);
              return citedBody[0] ? (
                <Button asChild size="sm" variant="ghost">
                  <Link to={`/projects/${projectId}/manuscripts/${citedBody[0].id}`}>
                    {t("Open citing manuscripts ({{count}})", { count: focused.manuscriptCitationCount ?? 0 })}
                  </Link>
                </Button>
              ) : null;
            })()}
            <Button
              size="sm"
              disabled={!focused.evidenceSummary?.eligible && (focused.round?.finalDecision?.decision !== "INCLUDED" || focused.round?.extractionReady === false) && (focused.evidenceSummary?.extractionCount ?? 0) === 0}
              variant={focused.round?.finalDecision?.decision === "INCLUDED" || focused.evidenceSummary?.eligible ? "default" : "outline"}
              onClick={() => openEvidenceForPaper(focused.paperId, focused.evidenceSummary?.status)}
            >
              {focused.evidenceSummary?.status === "COMPLETED"
                ? t("Xem bằng chứng")
                : focused.evidenceSummary?.status === "IN_PROGRESS" || focused.evidenceSummary?.status === "AI_SUGGESTED"
                ? t("Continue analysis")
                : t("Analyze evidence")}
            </Button>
          </div>
        </footer>
      </>}
    </DialogContent></Dialog>}
    {notesPaper && (() => {
      const liveNotesPaper =
        (focused?.paperId === notesPaper.paperId ? focused : board?.items.find(item => item.paperId === notesPaper.paperId)) ??
        notesPaper;
      return (
        <PaperNotesDialog
          projectId={projectId}
          paperId={liveNotesPaper.paperId}
          paperTitle={liveNotesPaper.title}
          initialNotes={liveNotesPaper.notes}
          updatedAt={liveNotesPaper.updatedAt}
          open={Boolean(notesPaper)}
          onClose={() => setNotesPaper(null)}
          readOnly={readOnly}
        />
      );
    })()}
    {makingSet && <CreateAnalysisSet projectId={projectId} selected={selected} canConfirm={Boolean(board?.canManage)} onClose={() => setMakingSet(false)} onCreated={id => { setMakingSet(false); setSelected(new Map()); analyzeSet(id, true); }} />}
  </section>;
}

function CreateAnalysisSet({ projectId, selected, canConfirm, onClose, onCreated }: { projectId: string; selected: Map<string, string>; canConfirm: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const [mode, setMode] = useState("DRAFT"), [topic, setTopic] = useState("");
  const command = useScreeningCommand(projectId); useUnsavedWorkspace(Boolean(topic) || command.isPending);
  return <Dialog open onOpenChange={async open => { if (!open && !command.isPending && await canLeaveWorkspace()) onClose(); }}><DialogContent className="screening-workspace" data-no-i18n><DialogTitle>{t("Create analysis set")}</DialogTitle><DialogDescription>{t("Save the current papers, decisions, and evidence versions. This step uses no AI credits.")}</DialogDescription><form className="screening-form" onSubmit={async e => { e.preventDefault(); let id = ""; const payload = { mode, topic: topic.trim(), paperIds: [...selected.keys()] }; if (await command.run(payload, async clientKey => { const result = await screeningApi.createSet(projectId, { ...payload, clientKey }); id = result.id; return result; })) { setTopic(""); onCreated(id); } }}>
    <fieldset disabled={command.isPending}><label>{t("Research question or analysis topic")}<Input value={topic} onChange={e => setTopic(e.target.value)} required minLength={3} maxLength={200} /></label><label>{t("Analysis set type")}<select value={mode} onChange={e => setMode(e.target.value)}><option value="DRAFT">{t("Draft for exploration and preliminary results")}</option>{canConfirm && <option value="OFFICIAL">{t("Official set of accepted papers")}</option>}</select></label><p>{mode === "DRAFT" ? t("Draft sets can include papers awaiting a decision. The team’s official screening decisions stay in place.") : t("The project owner confirms the set. Each paper needs a current inclusion decision. Historical classifications alone are insufficient.")}</p><ul>{[...selected].map(([id, title]) => <li key={id}>{title}</li>)}</ul></fieldset><ScreeningError error={command.error} /><div className="flex flex-wrap items-center gap-2"><Button disabled={command.isPending || topic.trim().length < 3}>{t("Save set and open analysis")}</Button>{topic.trim().length < 3 && <span className="text-xs text-muted-foreground">{t("Enter at least 3 characters to save the analysis set.")}</span>}</div>
  </form></DialogContent></Dialog>;
}
