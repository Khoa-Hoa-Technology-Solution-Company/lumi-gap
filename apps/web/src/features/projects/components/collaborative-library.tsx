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
import { useI18n } from "@/i18n";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { canLeaveWorkspace, useUnsavedWorkspace, WorkspaceLoading } from "./workspace-common";
import { ScreeningError, ScreeningPager, screeningMetadataWarning, useScreeningCommand, choiceLabels } from "./screening-common";
import { ScreeningPaperDetail } from "./screening-round";
import { PaperNotesDialog } from "./paper-notes-dialog";
import { ProjectPdfUploadButton } from "./project-pdf-upload-button";
import { buildEvidenceParams, buildPaperEvidenceIntent, isSelectedForPaperAnalysis, paperEvidenceAccess } from "../utils/literature-navigation";
import { useQuickChatStore } from "../stores/quick-chat-store";
import { safeDoiUrl, safeHttpUrl } from "../utils/safe-url";
import "../screening.css";
import "../collaborative-library.css";

const states: Record<string, string> = { WAITING_FULLTEXT: "Chờ toàn văn", NOT_REVIEWED: "Chờ đánh giá", IN_REVIEW: "Đang đánh giá", NEEDS_RESOLUTION: "Có bất đồng", NEEDS_MORE_INFO: "Cần xem xét thêm", ADJUDICATING: "Đang phân xử", AWAITING_FINALIZATION: "Chờ quyết định", INCLUDED: "Đã chọn", BACKGROUND: "Tài liệu nền", EXCLUDED: "Đã loại" };

function canClaimIndependentReview(paper: ScreeningPaperRow, readOnly: boolean) {
  const round = paper.round;
  return !readOnly && round?.canClaim === true && round.settings.reviewMode === "INDEPENDENT"
    && round.settings.requiredReviewers === 2 && round.active && !round.finalDecision
    && !round.legacyNeedsAudit && !round.reviewerIntakeClosed && !round.unblindedAt && !round.myAssignmentId
    && ["NOT_REVIEWED", "IN_REVIEW"].includes(round.status) && round.assigned < round.settings.requiredReviewers;
}

export function CollaborativeLibrary({ projectId, readOnly, onAdd, onOpenAnalysis }: { projectId: string; readOnly: boolean; onAdd?: () => void; onOpenAnalysis?: (paperId: string) => void }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const requestedStatus = params.get("status") ?? "";
  const status = Object.hasOwn(states, requestedStatus) || [
    "UNDECIDED", "CONSENSUS_REQUIRED", "CONSENSUS_IN_PROGRESS", "CONFLICT", "NEEDS_CLARIFICATION",
    "NEEDS_MORE_INFORMATION", "EXCLUSION_REASON_MISMATCH", "RESOLVED", "CLOSED_UNRESOLVED",
  ].includes(requestedStatus) ? requestedStatus : "";
  const requestedQuestionId = params.get("rq") ?? "";
  const questionId = requestedQuestionId === "NONE" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedQuestionId)
    ? requestedQuestionId
    : "";
  const [search, setSearch] = useState(""), [proposer, setProposer] = useState(""), [tag, setTag] = useState(""), [sort, setSort] = useState("newest"), [page, setPage] = useState(1);
  const setStatus = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set("status", value);
    else next.delete("status");
    setParams(next, { replace: true });
  };
  const setQuestionId = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set("rq", value);
    else next.delete("rq");
    setParams(next, { replace: true });
  };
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
  const q = useDebouncedValue(search.trim().slice(0, 200), 250);
  const [reviewer, setReviewer] = useState(""), [navigating, setNavigating] = useState(false);
  const [navigationError, setNavigationError] = useState<unknown>(null);
  const claimCommand = useScreeningCommand(projectId);
  const claimBusy = useRef(false);
  const [claimingRoundId, setClaimingRoundId] = useState<string | null>(null);
  useUnsavedWorkspace(claimCommand.isPending);
  const [notesPaper, setNotesPaper] = useState<ScreeningPaperRow | null>(null);
  const query = { q, pageSize: 12, sort, filter: "ALL" as const, ...(status ? { status } : {}), ...(proposer ? { proposerId: proposer } : {}), ...(reviewer ? { reviewerId: reviewer } : {}), ...(tag ? { tag } : {}), ...(questionId ? { questionId } : {}) };
  const data = useResearchResource(projectId, ["library", q, status, proposer, reviewer, tag, sort, page, ...(questionId ? [questionId] : [])], () => screeningApi.board(projectId, { ...query, page }), true, () => !readOnly, 15000);
  const latestBoardRef = useRef<ScreeningBoard | null>(null);
  if (data.data) {
    latestBoardRef.current = data.data;
  }
  const board = data.data ?? latestBoardRef.current;
  useEffect(() => {
    const current = data.data;
    if (current && current.page === page && !data.isFetching && current.pageSize > 0) {
      const lastPage = Math.max(1, Math.ceil(current.total / current.pageSize));
      if (page > lastPage) setPage(lastPage);
    }
  }, [data.data, data.isFetching, page]);
  const progress = board?.progress;
  const summary = board?.librarySummary;
  const focusId = params.get("source"), local = board?.items.find(p => p.paperId === focusId);
  const focus = useResearchResource(projectId, ["library-source", focusId], () => screeningApi.board(projectId, { source: focusId!, page: 1, pageSize: 1 }), Boolean(focusId && board && !local));
  const focused = local ?? focus.data?.items[0];
  const focusedAccess = focused && paperEvidenceAccess(focused, readOnly);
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
  const isPillAll = !status && !proposer && !reviewer && !tag && !questionId;
  const isPillIncluded = status === "INCLUDED";
  const isPillUndecided = status === "UNDECIDED" || status === "IN_REVIEW" || status === "NOT_REVIEWED";
  const isPillBackground = status === "BACKGROUND";
  const isPillExcluded = status === "EXCLUDED";
  const isPillDisagreement = status === "NEEDS_RESOLUTION";
  const isPillClosedUnresolved = status === "CLOSED_UNRESOLVED";
  const activeFilterCount = (status ? 1 : 0) + (questionId ? 1 : 0) + advancedFilterCount;
  const resetFilters = () => {
    const next = new URLSearchParams(params);
    next.delete("status");
    next.delete("rq");
    setParams(next, { replace: true });
    setProposer("");
    setReviewer("");
    setTag("");
    setPage(1);
  };
  const planQuestions = board?.settings.questionOptions ?? [];
  const questionIndexById = new Map(planQuestions.map((qItem, idx) => [qItem.id, idx + 1]));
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
  const openEvidenceForPaper = (paper: ScreeningPaperRow) => {
    const access = paperEvidenceAccess(paper, readOnly);
    if (!access.canView) return;
    const next = buildEvidenceParams(params, buildPaperEvidenceIntent(paper.paperId, paper.evidenceSummary?.status, !access.canExtract, "library"));
    void move(next);
  };
  const analyzeSet = (id: string, saved = false) => { const next = new URLSearchParams(params); next.set("tab", "gaps"); next.set("analysisSet", id); next.delete("source"); next.delete("view"); next.delete("automaticTask"); next.delete("taskReturn"); if (saved) setParams(next); else void move(next); };
  function toggle(p: ScreeningPaperRow) { setSelected(old => { const next = new Map(old); if (next.has(p.paperId)) next.delete(p.paperId); else if (next.size < 10) next.set(p.paperId, p.title); return next; }); }
  const change = (run: () => void) => { void canLeaveWorkspace().then(ok => { if (ok) { run(); setPage(1); } }); };

  return <section className="collaborative-library" aria-label="Thư viện nghiên cứu chung" aria-busy={data.isLoading}>
    <header className="library-heading pb-1 border-b border-border/40">
      <div className="flex items-center gap-2">
        <BookOpen size={16} className="text-primary shrink-0" />
        <h2 className="text-base sm:text-lg font-bold text-foreground">Kho tài liệu</h2>
        <span className="text-xs text-muted-foreground hidden sm:inline">· Toàn bộ tài liệu khoa học của đề tài</span>
      </div>
      {!readOnly && (
        <Button size="sm" onClick={onAdd} className="h-8 gap-1.5 font-semibold text-xs shadow-xs">
          <Plus size={14} />
          Thêm bài báo
        </Button>
      )}
    </header>
    <div className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
      <span className="text-muted-foreground">Sau sàng lọc: trích xuất và tổng hợp bằng chứng theo câu hỏi nghiên cứu.</span>
      <Button size="sm" variant="outline" onClick={() => { const next = new URLSearchParams(params); next.set("view", "evidence"); next.delete("source"); void move(next); }}>Bảng tổng hợp nghiên cứu</Button>
    </div>
    <div className="library-tools">
      <div className="library-tools-header">
        <label className="library-search">
          <Search size={14} className="library-search-icon" aria-hidden="true" />
          <Input
            aria-label="Tìm trong thư viện"
            maxLength={200}
            placeholder="Tiêu đề, tác giả, DOI, từ khóa…"
            value={search}
            onChange={e => { const value = e.target.value; change(() => setSearch(value)); }}
          />
          {search && (
            <button
              type="button"
              className="library-search-clear"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => change(() => setSearch(""))}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </label>

        <div className="library-tools-right">
          {planQuestions.length > 0 && (
            <div className={"library-sort-wrap library-rq-filter-wrap" + (questionId ? " is-filtered" : "")} title="Lọc theo câu hỏi nghiên cứu (RQ)">
              <Filter size={13} className="library-sort-icon" aria-hidden="true" />
              <select
                aria-label="Lọc theo câu hỏi nghiên cứu"
                className={questionId ? "is-filtered" : ""}
                value={questionId}
                onChange={e => { const value = e.target.value; change(() => setQuestionId(value)); }}
              >
                <option value="">Mọi câu hỏi (RQ)</option>
                {planQuestions.map((qItem, idx) => (
                  <option key={qItem.id} value={qItem.id}>
                    {`RQ${idx + 1} — ${qItem.text.length > 52 ? `${qItem.text.slice(0, 52)}…` : qItem.text}`}
                  </option>
                ))}
                <option value="NONE">Chưa gắn RQ</option>
              </select>
            </div>
          )}

          <div className="library-sort-wrap" title="Sắp xếp danh sách">
            <ArrowUpDown size={13} className="library-sort-icon" aria-hidden="true" />
            <select
              aria-label="Sắp xếp thư viện"
              value={sort}
              onChange={e => { const value = e.target.value; change(() => setSort(value)); }}
            >
              <option value="newest">Mới thêm</option>
              <option value="oldest">Thêm lâu nhất</option>
              <option value="title">Tiêu đề A–Z</option>
              <option value="year">Năm xuất bản</option>
            </select>
          </div>

          <div className="library-view-switcher" role="group" aria-label="Chế độ hiển thị danh sách">
            <button
              type="button"
              className={"library-view-btn " + (viewMode === "list" ? "active" : "")}
              title="Chế độ danh sách (Side-by-side)"
              aria-pressed={viewMode === "list"}
              onClick={() => changeViewMode("list")}
            >
              <List size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={"library-view-btn " + (viewMode === "grid" ? "active" : "")}
              title="Chế độ lưới 2 cột (Chống dài text)"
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
            aria-label="Lọc thêm"
            title="Bộ lọc nâng cao (người thêm, người đánh giá, nhãn, trạng thái chi tiết)"
            onClick={() => setShowFilters(v => !v)}
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            <span>Lọc thêm</span>
            {advancedFilterCount > 0 && <span className="library-filter-badge">{advancedFilterCount}</span>}
          </Button>
        </div>
      </div>

      <div className="library-quick-pills-row" role="group" aria-label="Bộ lọc kết quả đề tài">
        <div className="library-quick-pills">
          <button
            type="button"
            className={`library-pill ${isPillAll ? "active" : ""}`}
            onClick={resetFilters}
          >
            <span>Tất cả</span>
            {progress?.total !== undefined && (
              <span className="library-pill-count">{progress.total}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-included ${isPillIncluded ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillIncluded ? "" : "INCLUDED"))}
          >
            <span>Đã chọn</span>
            {summary?.selected !== undefined && (
              <span className="library-pill-count">{summary.selected}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-in-review ${isPillUndecided ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillUndecided ? "" : "UNDECIDED"))}
          >
            <span>Chưa quyết định</span>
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
            <span>Đã loại</span>
            {summary?.excluded !== undefined && (
              <span className="library-pill-count">{summary.excluded}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-needs-resolution ${isPillDisagreement ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillDisagreement ? "" : "NEEDS_RESOLUTION"))}
          >
            <span>Cần thống nhất</span>
            {summary?.discussion !== undefined && (
              <span className="library-pill-count">{summary.discussion}</span>
            )}
          </button>
          <button
            type="button"
            className={`library-pill pill-background ${isPillBackground ? "active" : ""}`}
            onClick={() => change(() => setStatus(isPillBackground ? "" : "BACKGROUND"))}
          >
            <span>Tài liệu nền</span>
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
              <span>Không đồng thuận</span>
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
            <span>Xóa bộ lọc</span>
          </Button>
        )}
      </div>

      <div className={"library-filters-tray " + (showFilters ? "expanded" : "collapsed")}>
        <div className="library-filters-row">
          <div className="library-filters-intro">
            <Filter size={12} className="text-primary shrink-0" aria-hidden="true" />
            <span>Bộ lọc nâng cao:</span>
          </div>

          <div className="library-filters-selects">
            <select
              aria-label="Trạng thái chi tiết"
              className={status ? "is-filtered" : ""}
              value={status}
              onChange={e => { const value = e.target.value; change(() => setStatus(value)); }}
            >
              <option value="">Tất cả trạng thái</option><option value="UNDECIDED">Chưa quyết định</option><option value="CONFLICT">Có bất đồng về kết luận</option><option value="NEEDS_CLARIFICATION">Cần làm rõ</option><option value="NEEDS_MORE_INFORMATION">Cần đọc thêm</option><option value="EXCLUSION_REASON_MISMATCH">Cần thống nhất lý do loại</option><option value="RESOLVED">Đã giải quyết</option>
              {Object.entries(states).map(([value, label]) => (
                <option value={value} key={value}>{label}</option>
              ))}
            </select>

            <select
              aria-label="Người thêm bài"
              className={proposer ? "is-filtered" : ""}
              value={proposer}
              onChange={e => { const value = e.target.value; change(() => setProposer(value)); }}
            >
              <option value="">Mọi người thêm bài</option>
              {board?.filters.proposers.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>

            <select
              aria-label="Người đánh giá"
              className={reviewer ? "is-filtered" : ""}
              value={reviewer}
              onChange={e => { const value = e.target.value; change(() => setReviewer(value)); }}
            >
              <option value="">Mọi người đánh giá</option>
              {board?.filters.reviewers.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>

            {Boolean(board?.tags?.length) && (
              <select
                aria-label="Chủ đề và nhãn"
                className={tag ? "is-filtered" : ""}
                value={tag}
                onChange={e => { const value = e.target.value; change(() => setTag(value)); }}
              >
                <option value="">Mọi chủ đề / nhãn</option>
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
          <p>Có {board.progress.legacy} bài mang phân loại từ quy trình cũ. Nhóm vẫn đọc được tài liệu; phân loại cũ không được tính là đánh giá hoặc quyết định chọn mới.</p>
        </div>
      )}
      {!board.items.length && <div className="library-empty"><BookOpen size={24} /><h3>{board.progress.total ? "Không có bài khớp bộ lọc" : "Bắt đầu từ những bài nhóm đang đọc"}</h3><p>{board.progress.total ? "Thử đổi từ khóa hoặc bộ lọc để tìm lại tài liệu." : "Thêm từ kho bài, OpenAlex, DOI, BibTeX hoặc PDF riêng của dự án."}</p>{!readOnly && !board.progress.total && <Button size="sm" onClick={onAdd}><Plus size={14} />Thêm bài đầu tiên</Button>}</div>}
      <div className={`library-list ${viewMode === "grid" ? "is-grid" : "is-list"}`}>
        {board.items.map(p => {
          const round = p.round, disagreement = round && !round.hiddenReviews && new Set(round.reviews.map(r => r.decision)).size > 1;
          const { eligible: isSelectedPaper, canView: showEvidenceProgress, canExtract } = paperEvidenceAccess(p, readOnly);
          const evStatus = p.evidenceSummary?.status ?? "NOT_STARTED";
          const evCount = p.evidenceSummary?.extractionCount ?? 0;
          const evVerified = p.evidenceSummary?.verifiedCount ?? 0;
          const evidenceActionLabel = !canExtract || evStatus === "COMPLETED" ? "Xem bằng chứng" : evStatus === "IN_PROGRESS" || evStatus === "AI_SUGGESTED" ? "Tiếp tục phân tích" : "Phân tích bằng chứng";
          const sourceHref = safeHttpUrl(p.paperLink) ?? safeDoiUrl(p.doi);
          return (
            <article key={p.paperId} className="library-paper">
              <header className="library-paper-header">
                <div className="library-paper-header-left">
                  {!readOnly && (
                    <input
                      type="checkbox"
                      aria-label={`Đưa vào bộ phân tích: ${p.title}`}
                      checked={selected.has(p.paperId)}
                      disabled={selected.size >= 10 && !selected.has(p.paperId)}
                      onChange={() => toggle(p)}
                      className="library-paper-checkbox"
                    />
                  )}
                  <span className="library-paper-year">{p.publicationYear || "Chưa rõ năm"}</span>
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
                    <span className="library-paper-fulltext-chip" title="Có nguồn toàn văn">
                      Có toàn văn
                    </span>
                  )}
                </div>

                <div className="library-paper-header-right">
                  {!readOnly && <Link className="text-xs text-muted-foreground hover:text-primary" to={`/projects/${projectId}?tab=chat&channel=team-chat&shareKind=PAPER&shareId=${p.paperId}`}>Chia sẻ với nhóm</Link>}
                  {round?.rescreening && round.publishedResult && (
                    <span className="text-[11px] text-muted-foreground" title="Kết quả đã chốt vẫn có hiệu lực đến khi vòng mới hoàn tất">
                      Hiện hành: {round.publishedResult.status === "INCLUDED" ? "Đã chọn" : round.publishedResult.status === "EXCLUDED" ? "Đã loại" : round.publishedResult.status === "CLOSED_UNRESOLVED" ? "Không đồng thuận" : round.publishedResult.status}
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

                {(showEvidenceProgress || Boolean(p.linkedResearchQuestions?.length) || (p.manuscriptCitationCount ?? 0) > 0 || (p.bibliographyManuscriptCount ?? 0) > 0) && (() => {
                  const citedBody = (p.citedInManuscripts ?? []).filter(m => m.citedInTex !== false);
                  const bibOnly = (p.citedInManuscripts ?? []).filter(m => m.citedInTex === false && m.inBib);
                  const citedCount = p.manuscriptCitationCount ?? citedBody.length;
                  const bibOnlyCount = p.bibliographyManuscriptCount ?? bibOnly.length;
                  const linkedRqs = p.linkedResearchQuestions ?? [];
                  return (
                  <div className="library-paper-workflow-row" aria-label="Tiến độ bằng chứng, câu hỏi nghiên cứu và trích dẫn">
                    {linkedRqs.map(rq => {
                      const rqIndex = questionIndexById.get(rq.id);
                      const rqCode = rqIndex ? `RQ${rqIndex}` : "RQ";
                      const isActiveRq = questionId === rq.id;
                      const isFilterable = Boolean(rqIndex);
                      return isFilterable ? (
                        <button
                          key={rq.id}
                          type="button"
                          className={`library-rq-chip ${isActiveRq ? "is-active" : ""}`}
                          title={`${rqCode}: ${rq.text}`}
                          aria-pressed={isActiveRq}
                          onClick={() => change(() => setQuestionId(isActiveRq ? "" : rq.id))}
                        >
                          <span className="library-rq-chip-code">{rqCode}</span>
                        </button>
                      ) : (
                        <span key={rq.id} className="library-rq-chip is-archived" title={`Câu hỏi đã lưu: ${rq.text}`}>
                          <span className="library-rq-chip-code">{rqCode}</span>
                        </span>
                      );
                    })}
                    {showEvidenceProgress && (
                      <span
                        className={`library-evidence-chip is-${evStatus.toLowerCase()}`}
                        data-evidence-status={evStatus}
                      >
                        {evStatus === "COMPLETED"
                          ? `Bằng chứng: Đã đối chiếu (${evVerified}/${evCount})`
                          : evStatus === "AI_SUGGESTED"
                          ? `Bằng chứng: AI gợi ý · Cần kiểm chứng (${evCount})`
                          : evStatus === "IN_PROGRESS"
                          ? `Bằng chứng: Đang phân tích (${evCount})`
                          : "Bằng chứng: Chưa phân tích"}
                      </span>
                    )}
                    {citedCount > 0 && (
                      <Link
                        to={citedBody[0] ? `/projects/${projectId}/manuscripts/${citedBody[0].id}` : `/projects/${projectId}?tab=manuscripts`}
                        className="library-manuscript-chip"
                        data-manuscript-citations={citedCount}
                        title={citedBody.map(m => `${m.title} (\\cite{${m.citationKey}})`).join(", ")}
                      >
                        Đã trích dẫn trong {citedCount} bản thảo
                      </Link>
                    )}
                    {citedCount === 0 && bibOnlyCount > 0 && (
                      <Link
                        to={bibOnly[0] ? `/projects/${projectId}/manuscripts/${bibOnly[0].id}` : `/projects/${projectId}?tab=manuscripts`}
                        className="library-manuscript-chip"
                        title="Tài liệu mới có trong tệp .bib, chưa xuất hiện lệnh trích dẫn trong nội dung .tex"
                      >
                        Trong .bib ({bibOnlyCount} bản thảo) · Chưa trích dẫn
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
                  <p className="library-metadata-warning">Cần kiểm tra metadata trước khi sử dụng.</p>
                )}
                {p.notes && <p className="library-note">Ghi chú: {p.notes}</p>}
              </div>

              <footer className="library-paper-footer">
                <div className="library-paper-footer-left">
                  <span
                    className="library-paper-proposer"
                    title={`Thời điểm thêm: ${new Date(p.proposedAt).toLocaleString("vi-VN")}`}
                  >
                    Thêm bởi {p.proposer?.name ?? "Không có dữ liệu lịch sử"} · {new Date(p.proposedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} {new Date(p.proposedAt).toLocaleDateString("vi-VN")}
                  </span>
                  <span className="library-footer-dot" aria-hidden="true">·</span>
                  <div className="library-opinions">
                    {round?.hiddenReviews ? (
                      <span className="library-opinion-text">
                        {round.assignments.length > 0
                          ? `${round.assignments.length} thành viên đã nhận đánh giá · Ý kiến đang ẩn`
                          : "Ý kiến nhóm đang được ẩn"}
                      </span>
                    ) : round?.myReview ? (
                      <span className="library-opinion-text" data-choice={round.myReview.decision}>
                        Tôi: <strong>{choiceLabels[round.myReview.decision]}</strong> · {round.completed} người đánh giá
                      </span>
                    ) : round?.reviews.length ? (
                      <span className="library-opinion-text">
                        {round.completed} người đánh giá · Tôi chưa đánh giá
                      </span>
                    ) : round?.assignments.length ? (
                      <span className="library-opinion-muted">
                        {(() => {
                          const pendingNames = round.assignments
                            .filter(a => !a.completed)
                            .map(a => a.name)
                            .filter(Boolean);
                          if (pendingNames.length > 0) {
                            return `Đang đánh giá: ${pendingNames.join(", ")}`;
                          }
                          return `${round.assignments.length} thành viên đã nhận đánh giá`;
                        })()}
                      </span>
                    ) : (
                      <span className="library-opinion-muted">Chưa có đánh giá của nhóm</span>
                    )}
                    {disagreement && (
                      <strong className="library-disagreement-warning">
                        Có ý kiến khác nhau
                      </strong>
                    )}
                  </div>
                </div>

                <div className="library-paper-footer-right">
                  {canClaimIndependentReview(p, readOnly) && <Button type="button" size="sm" disabled={claimingRoundId !== null || claimCommand.isPending} onClick={() => void claimReview(p)}>
                    {claimingRoundId === round!.id ? "Đang nhận…" : "Nhận đánh giá"}<ArrowRight size={13} aria-hidden="true" />
                  </Button>}
                  {!readOnly && !p.fullTextAvailable && (
                    <ProjectPdfUploadButton
                      projectId={projectId}
                      paperId={p.paperId}
                      label="Bổ sung PDF"
                      variant="outline"
                      size="sm"
                    />
                  )}
                  {sourceHref && (
                    <Button asChild variant="ghost" size="sm" className="library-source-btn">
                      <a href={sourceHref} target="_blank" rel="noopener noreferrer">
                        {p.fullTextAvailable ? "Mở PDF" : "Xem nguồn"}
                      </a>
                    </Button>
                  )}
                  {showEvidenceProgress && (
                    <Button
                      variant={isSelectedPaper ? "default" : "outline"}
                      size="sm"
                      className="library-evidence-btn"
                      onClick={() => openEvidenceForPaper(p)}
                    >
                      <span>{evidenceActionLabel}</span>
                    </Button>
                  )}
                  {onOpenAnalysis && isSelectedForPaperAnalysis(p) && (
                    <Button type="button" size="sm" variant="outline" onClick={() => onOpenAnalysis(p.paperId)}>
                      {t("projectLiterature.openDeepAnalysis")}
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className="library-action-btn" onClick={() => open(p.paperId)}>
                    <span>{round?.myReview ? "Xem & cập nhật" : isSelectedPaper ? "Mở chi tiết" : "Đọc & đánh giá"}</span>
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
    {selected.size > 0 && !readOnly && <div className="library-selection-bar" role="region" aria-label="Bộ bài đang chọn"><span><strong>{selected.size}/10</strong> bài trong bộ phân tích</span><Button variant="ghost" size="sm" onClick={() => setSelected(new Map())}>Bỏ chọn</Button><Button disabled={selected.size < 2} onClick={() => setMakingSet(true)}>Đưa vào phân tích<ArrowRight size={14} /></Button><small>Cần 2–10 bài. Có thể tạo bộ nháp trước khi chốt.</small></div>}
    {focusId && <Dialog open onOpenChange={v => { if (!v) open(null); }}><DialogContent closeLabel="Đóng" className="screening-workspace library-paper-dialog" data-no-i18n onOpenAutoFocus={e => e.preventDefault()}>
      <div className="library-dialog-header">
        <DialogTitle className="line-clamp-2 pr-8 text-base font-semibold leading-snug">{focused?.title || "Chi tiết bài báo"}</DialogTitle>
        <DialogDescription className="sr-only">Đọc tài liệu, đối chiếu tiêu chí và theo dõi quyết định sàng lọc của nhóm.</DialogDescription>
      </div>
      {!focused ? focus.isError ? <ScreeningError error={focus.error} retry={() => void focus.refetch()} /> : focus.isLoading || data.isLoading ? <WorkspaceLoading /> : <p>Không tìm thấy bài trong dự án. Thư viện có thể vừa thay đổi.</p> : <>
        <nav className="paper-reading-navigation" aria-label="Chuyển bài báo">
          <Button size="sm" variant="outline" disabled={navigating || position < 0 || (position === 0 && page === 1)} onClick={() => void navigatePaper(-1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /> Bài trước</Button>
          <span className="paper-reading-counter">
            {position >= 0 ? `${(page - 1) * 12 + position + 1} / ${board?.total ?? 0} bài` : "Bài đang mở"}
            <kbd className="paper-nav-hint" title="Dùng phím mũi tên Trái / Phải để chuyển bài nhanh">← / →</kbd>
          </span>
          <Button size="sm" variant="outline" disabled={navigating || position < 0 || (position === (board?.items.length ?? 0) - 1 && !board?.hasNext)} onClick={() => void navigatePaper(1)}>Bài tiếp <ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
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
                    Mở bản thảo đã trích dẫn ({focused.manuscriptCitationCount})
                  </Link>
                </Button>
              ) : null;
            })()}
            <Button
              size="sm"
              disabled={!focusedAccess?.canView}
              variant={focusedAccess?.canExtract ? "default" : "outline"}
              onClick={() => openEvidenceForPaper(focused)}
            >
              {!focusedAccess?.canExtract || focused.evidenceSummary?.status === "COMPLETED"
                ? "Xem bằng chứng"
                : focused.evidenceSummary?.status === "IN_PROGRESS" || focused.evidenceSummary?.status === "AI_SUGGESTED"
                ? "Tiếp tục phân tích"
                : "Phân tích bằng chứng"}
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
  const [mode, setMode] = useState("DRAFT"), [topic, setTopic] = useState("");
  const command = useScreeningCommand(projectId); useUnsavedWorkspace(Boolean(topic) || command.isPending);
  return <Dialog open onOpenChange={async open => { if (!open && !command.isPending && await canLeaveWorkspace()) onClose(); }}><DialogContent className="screening-workspace" data-no-i18n><DialogTitle>Tạo bộ bài phân tích</DialogTitle><DialogDescription>Lưu đúng tài liệu, quyết định và phiên bản minh chứng tại thời điểm này. Chưa chạy AI hoặc sử dụng credit ở bước này.</DialogDescription><form className="screening-form" onSubmit={async e => { e.preventDefault(); let id = ""; const payload = { mode, topic: topic.trim(), paperIds: [...selected.keys()] }; if (await command.run(payload, async clientKey => { const result = await screeningApi.createSet(projectId, { ...payload, clientKey }); id = result.id; return result; })) { setTopic(""); onCreated(id); } }}>
    <fieldset disabled={command.isPending}><label>Câu hỏi / hướng phân tích<Input value={topic} onChange={e => setTopic(e.target.value)} required minLength={3} maxLength={200} /></label><label>Loại bộ bài<select value={mode} onChange={e => setMode(e.target.value)}><option value="DRAFT">Nháp — khám phá, kết quả sơ bộ</option>{canConfirm && <option value="OFFICIAL">Chính thức — chỉ bài đã được chọn</option>}</select></label><p>{mode === "DRAFT" ? "Có thể dùng bài chưa chốt. Không thay đổi quyết định chính thức của nhóm." : "Chủ dự án xác nhận bộ bài. Mỗi bài phải có quyết định chọn hiện hành; phân loại lịch sử chưa đủ điều kiện."}</p><ul>{[...selected].map(([id, title]) => <li key={id}>{title}</li>)}</ul></fieldset><ScreeningError error={command.error} /><div className="flex flex-wrap items-center gap-2"><Button disabled={command.isPending || topic.trim().length < 3}>Lưu bộ bài & mở phân tích</Button>{topic.trim().length < 3 && <span className="text-xs text-muted-foreground">Nhập câu hỏi / hướng phân tích (tối thiểu 3 ký tự) để lưu.</span>}</div>
  </form></DialogContent></Dialog>;
}
