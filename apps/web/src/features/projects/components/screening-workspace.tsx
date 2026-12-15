import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Info, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { ScreeningPhase } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { WorkspaceLoading, canLeaveWorkspace } from "./workspace-common";
import { ScreeningError, ScreeningPager, ScreeningStatus, screeningProgressLabel, useScreeningCommand } from "./screening-common";
import { LegacyScreeningRepair } from "./screening-legacy-repair";
import { ScreeningSettingsForm } from "./screening-management";
import { ScreeningAnalytics } from "./screening-analytics";
import "../screening.css";

/** Protocol and oversight only. Personal reviews use the shared paper reading workspace. */
export function ScreeningWorkspace({ projectId, readOnly }: { projectId: string; readOnly: boolean }) {
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1), [showAnalytics, setShowAnalytics] = useState(false);
  const bulkCommand = useScreeningCommand(projectId);
  const data = useResearchResource(projectId, ["screening-oversight", page], () => screeningApi.board(projectId, { page, pageSize: 20 }), true, () => !readOnly, 15000);
  const board = data.data;
  const replaceableItems = (board?.items ?? []).filter(
    p => p.round?.roundRecovery?.canReplaceUnsubmitted && p.round.completed === 0,
  );
  const replaceUnsubmittedRounds = async (items: typeof replaceableItems) => {
    if (!items.length || bulkCommand.isPending) return;
    const byPhase = new Map<ScreeningPhase, string[]>();
    for (const item of items) {
      if (!item.round) continue;
      const list = byPhase.get(item.round.phase) ?? [];
      list.push(item.paperId);
      byPhase.set(item.round.phase, list);
    }
    const entries = [...byPhase.entries()];
    const ok = await bulkCommand.run(
      { action: "replace-unsubmitted-bulk", paperIds: items.map(i => i.paperId) },
      async clientKey => {
        for (let i = 0; i < entries.length; i += 1) {
          const [phase, paperIds] = entries[i]!;
          await screeningApi.start(projectId, {
            paperIds,
            phase,
            confirmRescreen: true,
            clientKey: i === 0 ? clientKey : crypto.randomUUID(),
          });
        }
        return { count: items.length };
      },
    );
    if (ok) {
      toast.success(
        items.length === 1
          ? "Đã thay thế vòng chưa có phiếu theo cấu hình hiện tại."
          : `Đã cập nhật ${items.length} bài chưa có phiếu sang cấu hình hiện tại.`,
      );
      void data.refetch();
    }
  };
  const returnPaperId = params.get("returnPaper");
  const returnView = params.get("returnView") || "queue";
  const focusCriteria = params.get("focus") === "criteria" || Boolean(returnPaperId);
  const returnToReadingPaper = async () => {
    if (!returnPaperId) return;
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams(params);
    next.set("view", returnView);
    next.set("paper", returnPaperId);
    next.delete("returnPaper");
    next.delete("returnView");
    next.delete("focus");
    setParams(next);
  };
  const openPaper = async (paperId: string) => {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params); next.set("view", "library"); next.set("source", paperId); next.delete("paper"); setParams(next);
  };
  return <section className="screening-workspace" data-no-i18n>
    <header className="research-heading">
      <div><h2>Quy trình đánh giá</h2><p>Quy tắc áp dụng cho từng giai đoạn, tiến độ và các trường hợp cần xử lý.</p></div>
      {returnPaperId && (
        <Button type="button" size="sm" variant="outline" onClick={() => void returnToReadingPaper()}>
          ← Quay lại bài đang đọc
        </Button>
      )}
    </header>
    {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}
    {data.isLoading ? <WorkspaceLoading /> : board && <>
      <section aria-label="Quy tắc hiện tại" className="space-y-2 mb-6">
        <h3 className="font-semibold">{board.settings.reviewMode === "INDEPENDENT" ? "Hai đánh giá độc lập mỗi giai đoạn" : board.settings.reviewMode === "SIMPLE" ? "Đánh giá đơn lẻ: một người đánh giá" : "Quy trình cộng tác lịch sử"}</h3>
        {board.settings.reviewMode === "SIMPLE" ? (
          <>
            <p>Dự án đang áp dụng chế độ 1 reviewer cho các vòng mới. Người đánh giá có thể mở bài và gửi phiếu trực tiếp mà không cần bước nhận lượt thủ công.</p>
            <p>Kết quả đánh giá đơn lẻ được phản ánh trong thư viện, Ma trận minh chứng và tổng hợp PRISMA, nhưng không tính vào tỷ lệ đồng thuận độc lập hoặc Cohen’s Kappa.</p>
          </>
        ) : (
          <>
            <p>Nhận bài là giữ chỗ, chưa phải gửi phiếu. Hai chỗ đã có người nhận thì bài rời hàng đợi, vẫn có trong Thư viện.</p>
            <p>Mốc thời gian 24 giờ chỉ mang tính theo dõi tiến độ; quá hạn vẫn có thể hoàn tất. Phiếu được ẩn đến khi đủ hai người gửi.</p>
            <p>Hai phiếu thống nhất tự áp dụng kết quả của giai đoạn. Khi bất đồng, hai reviewer trao đổi và tự cập nhật phiếu có lưu lịch sử hoặc cùng xác nhận kết thúc nếu không đạt đồng thuận.</p>
          </>
        )}
        <p>Qua vòng tóm tắt chưa đồng nghĩa được chọn toàn văn nếu quy trình là Tổng quan hệ thống hai giai đoạn.</p>
      </section>
      <div className="screening-progress" aria-label="Tiến độ đánh giá dự án">
        <label>Có ít nhất một phiếu đã gửi: {board.progress.reviewed}/{board.progress.total}<progress value={board.progress.reviewed} max={Math.max(1, board.progress.total)} /></label>
        <label>Đã có kết quả giai đoạn hiện tại: {board.progress.finalized}/{board.progress.total}<progress value={board.progress.finalized} max={Math.max(1, board.progress.total)} /></label>
      </div>
      {board.progress.legacy > 0 && <p role="status">{board.progress.legacy} bài có dữ liệu lịch sử cần đối chiếu, chưa được coi là kết quả mới.</p>}
      {board.canManage && !readOnly && (
        <details className="screening-settings" open={Boolean(board.teamGuidance?.mismatchKind) || focusCriteria}>
          <summary>Cấu hình cho vòng mới · v{board.settings.version}{board.teamGuidance?.mismatchKind ? " · Cần xác nhận theo quy mô nhóm" : ""}</summary>
          <ScreeningSettingsForm
            projectId={projectId}
            settings={board.settings}
            teamGuidance={board.teamGuidance}
            adjudicatorOptions={board.adjudicatorOptions}
            defaultOpenCriteria={focusCriteria}
            onReturnToPaper={returnPaperId ? () => void returnToReadingPaper() : undefined}
          />
        </details>
      )}
      <details className="mt-4" onToggle={e => setShowAnalytics(e.currentTarget.open)}><summary>Thống kê độ đồng ý</summary>{showAnalytics && <ScreeningAnalytics projectId={projectId} />}</details>
      <section className="mt-6" aria-label="Theo dõi các giai đoạn">
        <h3 className="font-semibold mb-3">Theo dõi bài báo</h3>
        {board.canManage && !readOnly && replaceableItems.length > 0 && (
          <div
            role="status"
            className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/[0.04] px-3.5 py-2.5 text-xs"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Info size={15} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
              <p className="text-foreground leading-relaxed">
                Có <strong>{replaceableItems.length} bài</strong> chưa có phiếu đánh giá đang dùng cấu hình cũ. Bạn có thể thay thế đồng loạt sang cấu hình hiện tại (v{board.settings.version}) có lưu lịch sử kiểm toán.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5 shrink-0"
              disabled={bulkCommand.isPending}
              onClick={() => void replaceUnsubmittedRounds(replaceableItems)}
            >
              <RotateCcw size={13} aria-hidden="true" />
              {bulkCommand.isPending
                ? "Đang cập nhật…"
                : replaceableItems.length === 1
                  ? "Thay thế vòng theo cấu hình mới"
                  : `Cập nhật ${replaceableItems.length} bài theo cấu hình mới`}
            </Button>
          </div>
        )}
        <ScreeningError error={bulkCommand.error} />
        {!board.items.length && <p>Chưa có bài trong dự án.</p>}
        {board.items.map(p => <article key={p.paperId} className="screening-paper flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1"><strong>{p.title}</strong>
            {p.round ? <><p>{p.round.phase === "FULL_TEXT" ? "Toàn văn" : "Tiêu đề và tóm tắt"} · {screeningProgressLabel(p.round)}</p><ScreeningStatus status={p.round.status} round={p.round} />{p.round.finalizerAssigned && <p>Người phân xử: {p.round.finalizer.name}</p>}</> : <p>{p.legacyProvenance ? "Phân loại lịch sử, chưa có vòng hiện tại" : "Chưa bắt đầu"}</p>}
            {p.round?.legacyOutcome && <p>Kết quả lịch sử theo quy tắc của vòng cũ.</p>}
            {p.round?.roundRecovery?.canReplaceUnsubmitted && p.round.completed === 0 && (
              <p className="text-xs text-muted-foreground">Đang dùng cấu hình cũ ({p.round.settings.requiredReviewers} reviewer) · chưa có phiếu gửi.</p>
            )}
            {p.round?.legacyNeedsAudit && <LegacyScreeningRepair projectId={projectId} paperId={p.paperId} phase={board.settings.stages?.[0] ?? "TITLE_ABSTRACT"} canManage={board.canManage && !readOnly} />}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {board.canManage && !readOnly && p.round?.roundRecovery?.canReplaceUnsubmitted && p.round.completed === 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkCommand.isPending}
                onClick={() => void replaceUnsubmittedRounds([p])}
              >
                Thay thế vòng theo cấu hình mới
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => void openPaper(p.paperId)}>Mở bài trong Thư viện</Button>
          </div>
        </article>)}
        <ScreeningPager page={page} total={board.total} hasNext={board.hasNext} onPage={setPage} />
      </section>
    </>}
  </section>;
}
