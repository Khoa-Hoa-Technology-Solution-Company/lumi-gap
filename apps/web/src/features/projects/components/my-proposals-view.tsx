import { useI18n } from "@/i18n";
import { ScreeningStatusBadge } from "./screening-status-badge";
import { ScreeningStatus } from "./screening-common";
import { useState } from "react";
import {
  Search,
  Pencil,
  ArrowRight,
  Plus,
  BookOpen,
  Info,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useResearchResource } from "../hooks/use-project-research";
import { screeningApi } from "../api/screening.api";
import { useScreeningCommand, ScreeningError, ScreeningPager } from "./screening-common";
import { WorkspaceLoading } from "./workspace-common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

type ProposalFilter = "ALL" | "NOT_REVIEWED" | "IN_REVIEW" | "INCLUDED" | "EXCLUDED" | "CLOSED_UNRESOLVED" | "NEEDS_RESOLUTION" | "NEEDS_MORE_INFO";

export function MyProposalsView({
  projectId,
  readOnly,
  onOpenPaper,
  onAddPaper,
}: {
  projectId: string;
  readOnly: boolean;
  onOpenPaper: (paperId: string) => void;
  onAddPaper?: () => void;
}) {
  const { t, language } = useI18n();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<ProposalFilter>("ALL");
  const [search, setSearch] = useState("");
  const filtered = Boolean(search) || filter !== "ALL";

  // Edit proposal reason modal
  const [editingPaper, setEditingPaper] = useState<{
    paperId: string;
    title: string;
    reason: string;
    updatedAt: string;
  } | null>(null);
  const [editReasonText, setEditReasonText] = useState("");

  const command = useScreeningCommand(projectId);
  const queryParams: Record<string, string | number> = {
    filter: "PROPOSED_BY_ME",
    page,
    pageSize: 12,
    q: search,
  };
  if (filter !== "ALL") {
    queryParams.status = filter;
  }

  const boardQuery = useResearchResource(
    projectId,
    ["my-proposals", page, filter, search],
    () => screeningApi.board(projectId, queryParams)
  );

  const board = boardQuery.data;
  const canSaveReason = !readOnly && !!board?.items.find(p => p.paperId === editingPaper?.paperId)?.canEditProposal;

  const handleSaveReason = async () => {
    if (!editingPaper || !canSaveReason || command.isPending) return;
    try {
      const ok = await command.run(
        { paperId: editingPaper.paperId, reason: editReasonText.trim() },
        async clientKey => {
          return await screeningApi.proposal(projectId, editingPaper.paperId, {
            reason: editReasonText.trim(),
            expectedUpdatedAt: editingPaper.updatedAt,
            clientKey,
          });
        }
      );
      if (ok) {
        toast.success(t("Proposal reason updated."));
        setEditingPaper(null);
        void boardQuery.refetch();
      } else {
        toast.error(t("Could not save the proposal reason."));
        void boardQuery.refetch();
      }
    } catch {
      toast.error(t("Could not save the proposal reason."));
    }
  };

  return (
    <div className="my-proposals-container">
      {/* Header */}
      <div className="my-proposals-header">
        <div className="my-proposals-header-left">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">{t("Đề xuất của tôi")}</h2>
            {board && (
              <span className="my-proposals-count-badge">
                {t("Papers contributed: {{count}}", { count: board.total })}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {t("Every proposal counts as a contribution, including papers excluded during screening.")}
          </p>
        </div>

        {onAddPaper && !readOnly && (!board || board.total > 0 || filtered) && (
          <div className="my-proposals-header-right">
            <Button onClick={onAddPaper} className="my-proposals-add-btn">
              <Plus size={14} className="mr-1.5" />
              {t("Đề xuất bài báo mới")}
            </Button>
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="my-proposals-filter-bar">
        <div className="my-proposals-tabs" role="tablist" aria-label={t("Bộ lọc trạng thái đề xuất")}>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "ALL"}
            className={`proposals-tab ${filter === "ALL" ? "active" : ""}`}
            onClick={() => {
              setFilter("ALL");
              setPage(1);
            }}
          >
            {t("Tất cả")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "NOT_REVIEWED"}
            className={`proposals-tab ${filter === "NOT_REVIEWED" ? "active" : ""}`}
            onClick={() => {
              setFilter("NOT_REVIEWED");
              setPage(1);
            }}
          >
            {t("Chưa được nhận")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "IN_REVIEW"}
            className={`proposals-tab ${filter === "IN_REVIEW" ? "active" : ""}`}
            onClick={() => {
              setFilter("IN_REVIEW");
              setPage(1);
            }}
          >
            {t("Đang đánh giá")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "INCLUDED"}
            className={`proposals-tab ${filter === "INCLUDED" ? "active" : ""}`}
            onClick={() => {
              setFilter("INCLUDED");
              setPage(1);
            }}
          >
            {t("Qua sàng lọc")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "NEEDS_RESOLUTION"}
            className={`proposals-tab ${filter === "NEEDS_RESOLUTION" ? "active" : ""}`}
            onClick={() => {
              setFilter("NEEDS_RESOLUTION");
              setPage(1);
            }}
          >
            {t("Có bất đồng")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "EXCLUDED"}
            className={`proposals-tab ${filter === "EXCLUDED" ? "active" : ""}`}
            onClick={() => {
              setFilter("EXCLUDED");
              setPage(1);
            }}
          >
            {t("Đã loại")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "CLOSED_UNRESOLVED"}
            className={`proposals-tab ${filter === "CLOSED_UNRESOLVED" ? "active" : ""}`}
            onClick={() => {
              setFilter("CLOSED_UNRESOLVED");
              setPage(1);
            }}
          >
            Không đồng thuận
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "NEEDS_MORE_INFO"}
            className={`proposals-tab ${filter === "NEEDS_MORE_INFO" ? "active" : ""}`}
            onClick={() => {
              setFilter("NEEDS_MORE_INFO");
              setPage(1);
            }}
          >
            {t("Cần đọc thêm")}
          </button>
        </div>

        <div className="my-proposals-search-wrap">
          <Search size={13} className="my-proposals-search-icon" />
          <Input
            placeholder={t("Tìm trong danh sách đã đề xuất…")}
            value={search}
            onChange={e => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="my-proposals-search-input"
          />
        </div>
      </div>

      {/* Main Content */}
      {boardQuery.isLoading ? (
        <WorkspaceLoading />
      ) : boardQuery.isError ? (
        <ScreeningError error={boardQuery.error} retry={() => void boardQuery.refetch()} />
      ) : board && board.items.length > 0 ? (
        <>
          <div className="my-proposals-list">
            {board.items.map(p => {
              const round = p.round;
              const completedCount = round?.completed ?? 0;
              const requiredCount = round?.settings.requiredReviewers ?? 2;
              const status = round?.status ?? "NOT_REVIEWED";
              const isExcluded = status === "EXCLUDED" || round?.finalDecision?.decision === "EXCLUDED";

              return (
                <article key={p.paperId} className="my-proposal-card">
                  <header className="my-proposal-card-header">
                    <div className="proposal-meta-left">
                      <span className="proposal-year">{p.publicationYear || t("Chưa rõ năm")}</span>
                      {p.journalName && (
                        <span className="proposal-journal" title={p.journalName}>
                          · {p.journalName}
                        </span>
                      )}
                      {p.fullTextAvailable && (
                        <span className="proposal-fulltext-chip">{t("Có toàn văn")}</span>
                      )}
                    </div>

                    <div className="proposal-status-wrap">
                      {!round && p.legacyProvenance
                        ? <ScreeningStatusBadge tone="neutral">{t("Phân loại lịch sử, chưa xác nhận theo vòng mới")}</ScreeningStatusBadge>
                        : round?.legacyNeedsAudit
                          ? <ScreeningStatusBadge tone="warning">{t("Cần rà soát dữ liệu cũ")}</ScreeningStatusBadge>
                          : <ScreeningStatus status={status} round={round} />}
                    </div>
                  </header>

                  <div className="my-proposal-card-body">
                    <h3 className="proposal-paper-title">
                      <button type="button" onClick={() => onOpenPaper(p.paperId)}>
                        {p.title}
                      </button>
                    </h3>

                    {Boolean(p.authors?.length) && (
                      <p className="proposal-authors" title={p.authors!.join(", ")}>
                        {p.authors!.join(", ")}
                      </p>
                    )}

                    {round && (
                      <div className="proposal-screening-info text-xs text-muted-foreground my-2 space-y-1">
                        <div className="flex items-center gap-1.5 font-medium">
                          <Users size={12} className="text-primary shrink-0" />
                          <span>
                            {t("Tiến độ đánh giá:")} {round.assigned ?? 0}/{requiredCount} người nhận · {completedCount}/{requiredCount} phiếu đã gửi
                          </span>
                        </div>
                        {round.proposerExcluded && (
                          <p className="text-[11.5px] text-blue-700 dark:text-blue-300">
                            {t("Bài bạn đề xuất · Dành cho 2 thành viên khác đánh giá độc lập.")}
                          </p>
                        )}
                        {round.proposerExceptionGranted && (
                          <p className="text-[11.5px] text-amber-700 dark:text-amber-300">
                            {t("Đã được cấp ngoại lệ cho phép bạn tham gia đánh giá.")}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Proposal Reason Section */}
                    <div className="proposal-reason-box">
                      <div className="flex items-center justify-between">
                        <span className="proposal-reason-label">{t("Lý do đề xuất của bạn:")}</span>
                        {p.canEditProposal && !readOnly && (
                          <button
                            type="button"
                            className="proposal-edit-reason-btn"
                            onClick={() => {
                              setEditingPaper({
                                paperId: p.paperId,
                                title: p.title,
                                reason: p.proposalReason,
                                updatedAt: p.updatedAt,
                              });
                              setEditReasonText(p.proposalReason);
                            }}
                          >
                            <Pencil size={11} className="inline mr-1" />
                            {t("Sửa lý do")}
                          </button>
                        )}
                      </div>
                      <p className="proposal-reason-text">
                        {p.proposalReason || t("Chưa ghi lý do đề xuất.")}
                      </p>
                    </div>

                    {/* Scientific Exclusion Note */}
                    {isExcluded && (
                      <div className="proposal-exclusion-notice">
                        <Info size={14} className="shrink-0 text-amber-600 mt-0.5" />
                        <div>
                          <p className="text-xs text-foreground font-medium">
                            {round?.finalDecision?.reason
                              ? t("Exclusion reason: {{reason}}", { reason: round.finalDecision.reason })
                              : t("Bài báo không đáp ứng tiêu chuẩn đưa vào của nghiên cứu này.")}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {t("Trong nghiên cứu tổng quan (Systematic Review), việc phát hiện và loại trừ tài liệu không phù hợp tiêu chí là đóng góp quan trọng để làm rõ ranh giới nghiên cứu.")}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  <footer className="my-proposal-card-footer">
                    <div className="proposal-footer-left">
                      <span className="proposal-time-text" title={t("Proposed on {{date}}", { date: new Date(p.proposedAt).toLocaleString(language) })}>
                        {t("Proposed on {{date}}", { date: new Date(p.proposedAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" }) })}
                      </span>
                      <span className="proposal-footer-sep">·</span>
                      <span className="proposal-review-progress">
                        {t("Tiến độ đánh giá:")} <strong>{round?.legacyNeedsAudit ? t("Cần rà soát dữ liệu cũ")
                          : round?.settings.reviewMode === "COLLABORATIVE" ? t("Legacy reviews: {{count}}", { count: completedCount })
                          : t("Votes submitted: {{count}}/{{total}}", { count: completedCount, total: requiredCount })}</strong>
                        {round?.assignments && round.assignments.some(a => !a.completed && a.active && (!a.dueAt || new Date(a.dueAt) > new Date())) && (
                          <span className="ml-1 text-primary">· {t("Review slot claimed")}</span>
                        )}
                      </span>
                    </div>

                    <div className="proposal-footer-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenPaper(p.paperId)}
                      >
                        <span>{t("Chi tiết & Lịch sử")}</span>
                        <ArrowRight size={13} className="ml-1" />
                      </Button>
                    </div>
                  </footer>
                </article>
              );
            })}
          </div>

          {(board.total > 12 || page > 1) && (
            <div className="mt-4">
              <ScreeningPager
                page={page}
                total={board.total}
                hasNext={board.hasNext}
                onPage={setPage}
              />
            </div>
          )}
        </>
      ) : (
        <div className="my-proposals-empty">
          <div className="my-proposals-empty-icon">
            <BookOpen size={32} className="text-muted-foreground" />
          </div>
          <h3 className="text-sm font-semibold text-foreground mt-2">
            {filtered
              ? t("Không tìm thấy bài báo nào khớp với bộ lọc")
              : t("Bạn chưa đề xuất bài báo nào vào dự án này")}
          </h3>
          <p className="text-xs text-muted-foreground mt-1 max-w-md text-center">
            {filtered
              ? t("Thử đổi từ khóa hoặc chọn tab 'Tất cả' để xem toàn bộ đóng góp của bạn.")
              : t("Tìm kiếm các nghiên cứu liên quan từ OpenAlex, DOI hoặc tải lên PDF để bắt đầu đóng góp tài liệu cho nhóm.")}
          </p>
          {onAddPaper && !readOnly && !filtered && (
            <Button size="sm" onClick={onAddPaper} className="mt-3">
              <Plus size={14} className="mr-1.5" />
              {t("Đề xuất bài báo đầu tiên")}
            </Button>
          )}
        </div>
      )}

      {/* Edit Proposal Reason Dialog */}
      {editingPaper && (
        <Dialog open onOpenChange={open => !open && setEditingPaper(null)}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>{t("Sửa lý do đề xuất bài báo")}</DialogTitle>
              <DialogDescription className="line-clamp-2">
                {editingPaper.title}
              </DialogDescription>
            </DialogHeader>

            <div className="py-2">
              <label className="text-xs font-medium text-foreground block mb-1.5">
                {t("Lý do đề xuất bài này cho đề tài (tối thiểu 3 ký tự)")}
              </label>
              <textarea
                value={editReasonText}
                onChange={e => setEditReasonText(e.target.value)}
                rows={4}
                className="w-full rounded-md border border-input bg-background p-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                placeholder={t("Giải thích vì sao bài báo này quan trọng đối với câu hỏi nghiên cứu của nhóm…")}
              />
            </div>

            {!canSaveReason && <p role="status" className="text-sm text-muted-foreground">{t("Lý do đề xuất không còn được phép sửa. Bản nháp vẫn được giữ để bạn sao chép.")}</p>}
            <ScreeningError error={command.error} />
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditingPaper(null)}>
                {t("Hủy bỏ")}
              </Button>
              <Button
                onClick={() => void handleSaveReason()}
                disabled={command.isPending || !canSaveReason || editReasonText.trim().length < 3}
              >
                {t("Lưu lý do đề xuất")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
