import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, FileText, Info } from "lucide-react";
import type { ScreeningPhase } from "@trend/shared-types";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { ScreeningError } from "./screening-common";
import { WorkspaceLoading } from "./workspace-common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const percent = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);
const kappaReasons = {
  NO_PAIRS: "Chưa có cặp phiếu độc lập.",
  MULTI_RATER: "Không áp dụng khi > 2 reviewer.",
  INCONSISTENT_PAIRS: "Các bài khác cặp reviewer.",
  DEGENERATE: "Phân bố phiếu không xác định κ.",
  OK: "Tính trên cùng một cặp reviewer độc lập.",
};

function ExclusionReasonRow({
  projectId,
  reason,
  count,
  totalCount,
  papers,
}: {
  projectId: string;
  reason: string;
  count: number;
  totalCount: number;
  papers?: Array<{ paperId: string; title: string; phase?: ScreeningPhase }>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showAllPapers, setShowAllPapers] = useState(false);
  const isLong = reason.length > 140;
  const sharePct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
  const paperList = papers ?? [];
  const visiblePapers = showAllPapers ? paperList : paperList.slice(0, 2);

  return (
    <div className="px-3.5 py-3 space-y-2 text-xs">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <p
            className={`text-foreground leading-relaxed break-words ${!expanded && isLong ? "line-clamp-2" : ""}`}
            title={isLong && !expanded ? reason : undefined}
          >
            {reason}
          </p>
          {isLong && (
            <button
              type="button"
              onClick={() => setExpanded(v => !v)}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              {expanded ? "Thu gọn" : "Xem đầy đủ"}
            </button>
          )}
        </div>
        <div className="shrink-0 text-right space-y-1 tabular-nums">
          <div className="inline-flex items-center gap-1.5">
            <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground">
              {count} bài
            </span>
            {totalCount > 0 && (
              <span className="text-[11px] text-muted-foreground w-8 text-right">{sharePct}%</span>
            )}
          </div>
          {totalCount > 0 && (
            <div className="h-1 w-20 ml-auto rounded-full bg-muted overflow-hidden" aria-hidden="true">
              <div className="h-full rounded-full bg-rose-500/75" style={{ width: `${sharePct}%` }} />
            </div>
          )}
        </div>
      </div>

      {paperList.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {visiblePapers.map(paper => (
            <Link
              key={`${paper.paperId}-${paper.phase ?? "TA"}`}
              to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&source=${encodeURIComponent(paper.paperId)}`}
              title={paper.title}
              className="group inline-flex items-center gap-1.5 max-w-full rounded-md border border-border bg-muted/25 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <FileText className="h-3 w-3 shrink-0 text-muted-foreground/70 group-hover:text-primary" aria-hidden="true" />
              <span className="truncate max-w-[320px] sm:max-w-[420px]">{paper.title}</span>
              {paper.phase === "FULL_TEXT" && (
                <span className="shrink-0 text-[10px] text-muted-foreground/80">· Toàn văn</span>
              )}
              <ArrowUpRight className="h-2.5 w-2.5 shrink-0 opacity-60 group-hover:text-primary group-hover:opacity-100" aria-hidden="true" />
            </Link>
          ))}
          {paperList.length > 2 && (
            <button
              type="button"
              onClick={() => setShowAllPapers(v => !v)}
              className="text-[11px] font-medium text-primary hover:underline px-1"
            >
              {showAllPapers ? "Ẩn bớt" : `+${paperList.length - 2} bài khác`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function ScreeningAnalytics({ projectId }: { projectId: string }) {
  const [notesOpen, setNotesOpen] = useState(false);
  const [showAllReasons, setShowAllReasons] = useState(false);
  const query = useResearchResource(projectId, ["screening-analytics"], () => screeningApi.analytics(projectId));
  if (query.isLoading) return <WorkspaceLoading />;
  if (query.isError) return <ScreeningError error={query.error} retry={() => void query.refetch()} />;
  const m = query.data;
  if (!m) return null;

  const totalReasonCount = m.exclusionReasons.reduce((sum, item) => sum + item.count, 0);
  const rescreeningCount = m.rescreeningPapers ?? m.prismaSummary?.rescreeningInProgress ?? 0;
  const hasPublishedByPhase = Boolean(
    m.publishedSelection &&
      (m.publishedSelection.TITLE_ABSTRACT.included > 0 ||
        m.publishedSelection.TITLE_ABSTRACT.excludedByCriteria > 0 ||
        m.publishedSelection.TITLE_ABSTRACT.closedUnresolved > 0 ||
        m.publishedSelection.FULL_TEXT.included > 0 ||
        m.publishedSelection.FULL_TEXT.excludedByCriteria > 0 ||
        m.publishedSelection.FULL_TEXT.closedUnresolved > 0),
  );

  return (
    <section className="screening-analytics space-y-5" data-no-i18n>
      {/* Flat Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <div className="min-w-0">
          <h3 className="!m-0 !text-base !font-semibold text-foreground">Thống kê tiến độ &amp; Độ tin cậy</h3>
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            <strong className="font-medium text-foreground">{m.evaluatedPapers}/{m.totalPapers}</strong> bài đã bắt đầu
            {" · "}
            <strong className="font-medium text-foreground">{m.finalizedPapers}</strong> bài đã chốt quyết định
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1.5"
          onClick={() => setNotesOpen(true)}
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Phương pháp tính</span>
        </Button>
      </div>

      {/* Unified 4-column Metric Strip (no heavy boxes-in-boxes) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border rounded-lg border border-border bg-card tabular-nums">
        <div className="px-3.5 py-3 space-y-0.5">
          <div className="text-[11.5px] font-medium text-muted-foreground">Hoàn thành phiếu</div>
          <div className="text-lg font-semibold text-foreground">{percent(m.completionRate)}</div>
          <div className="text-[11px] text-muted-foreground">
            {m.submittedReviews}/{m.assignedReviews} đã gửi · {m.pendingReviews} đang chờ
          </div>
        </div>

        <div className="px-3.5 py-3 space-y-0.5">
          <div className="text-[11.5px] font-medium text-muted-foreground">Tỷ lệ đồng thuận</div>
          <div className="text-lg font-semibold text-foreground">{percent(m.agreementRate)}</div>
          <div className="text-[11px] text-muted-foreground">
            {m.agreements}/{m.fullyReviewed} bài đủ 2 phiếu
          </div>
        </div>

        <div className="px-3.5 py-3 space-y-0.5">
          <div className="text-[11.5px] font-medium text-muted-foreground">Cần thống nhất</div>
          <div className="text-lg font-semibold text-foreground">{percent(m.conflictRate)}</div>
          <div className="text-[11px] text-muted-foreground">
            {m.unresolved} chưa xử lý · {m.resolved} đã thống nhất
          </div>
        </div>

        <div className="px-3.5 py-3 space-y-0.5">
          <div className="text-[11.5px] font-medium text-muted-foreground">Cohen’s Kappa (κ)</div>
          <div className="text-lg font-semibold text-foreground">
            {m.kappa.value === null ? "—" : m.kappa.value.toFixed(3)}
          </div>
          <div className="text-[11px] text-muted-foreground truncate" title={kappaReasons[m.kappa.reason]}>
            {kappaReasons[m.kappa.reason]}
          </div>
        </div>
      </div>

      {/* Unified PRISMA Section */}
      {m.prismaSummary && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="!m-0 text-xs font-semibold text-foreground">Tổng hợp PRISMA theo kết quả hiệu lực</h4>
              <p className="text-[11.5px] text-muted-foreground">
                Mỗi bài tính 1 lần theo kết quả chốt gần nhất, không đếm trùng qua các vòng đánh giá lại.
              </p>
            </div>
            {rescreeningCount > 0 && (
              <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px]">
                {rescreeningCount} bài đang đánh giá lại
              </Badge>
            )}
          </div>

          {rescreeningCount > 0 && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <p className="leading-relaxed">
                Có <strong>{rescreeningCount} bài</strong> đang đánh giá lại chưa xong; số liệu vẫn giữ kết quả chốt trước đó cho đến khi vòng mới hoàn tất.
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-border rounded-lg border border-border bg-card tabular-nums">
            <div className="px-3 py-2.5">
              <div className="text-[11px] text-muted-foreground">Nhận diện</div>
              <div className="text-base font-semibold text-foreground mt-0.5">{m.prismaSummary.identified}</div>
            </div>
            <div className="px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" />
                <span>Đã chọn</span>
              </div>
              <div className="text-base font-semibold text-foreground mt-0.5">{m.prismaSummary.included}</div>
            </div>
            <div className="px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-600 shrink-0" />
                <span>Đã loại</span>
              </div>
              <div className="text-base font-semibold text-foreground mt-0.5">{m.prismaSummary.excluded}</div>
              <div className="text-[10.5px] text-muted-foreground">
                Tóm tắt: {m.prismaSummary.excludedByStage.TITLE_ABSTRACT.count} · Toàn văn: {m.prismaSummary.excludedByStage.FULL_TEXT.count}
              </div>
            </div>
            <div className="px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />
                <span>Không đồng thuận</span>
              </div>
              <div className="text-base font-semibold text-foreground mt-0.5">{m.prismaSummary.closedUnresolved}</div>
              <div className="text-[10.5px] text-muted-foreground">Tách biệt với Loại theo tiêu chí</div>
            </div>
            <div className="px-3 py-2.5">
              <div className="text-[11px] text-muted-foreground">Đang xử lý</div>
              <div className="text-base font-semibold text-foreground mt-0.5">{m.prismaSummary.pending}</div>
            </div>
          </div>

          {hasPublishedByPhase && m.publishedSelection && (
            <div className="overflow-x-auto rounded-lg border border-border bg-card" aria-label="Kết quả sàng lọc đã công bố">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="bg-muted/35 text-muted-foreground">
                  <tr>
                    <th className="py-2 px-3 font-medium">Giai đoạn</th>
                    <th className="py-2 px-3 font-medium text-right">Đã chọn</th>
                    <th className="py-2 px-3 font-medium text-right">Loại theo tiêu chí</th>
                    <th className="py-2 px-3 font-medium text-right">Không đạt đồng thuận</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(["TITLE_ABSTRACT", "FULL_TEXT"] as const).map(phase => (
                    <tr key={phase}>
                      <th className="py-2 px-3 font-normal text-foreground">{phase === "FULL_TEXT" ? "Toàn văn" : "Tiêu đề và tóm tắt"}</th>
                      <td className="py-2 px-3 text-right">{m.publishedSelection![phase].included}</td>
                      <td className="py-2 px-3 text-right">{m.publishedSelection![phase].excludedByCriteria}</td>
                      <td className="py-2 px-3 text-right">{m.publishedSelection![phase].closedUnresolved}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Workload Table */}
      <div className="space-y-2">
        <h4 className="!m-0 text-xs font-semibold text-foreground">Khối lượng đánh giá theo thành viên</h4>
        {m.workload.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full text-xs text-left tabular-nums">
              <thead className="bg-muted/35 text-muted-foreground border-b border-border font-medium">
                <tr>
                  <th className="py-2 px-3">Thành viên</th>
                  <th className="py-2 px-3 text-right">Phân công</th>
                  <th className="py-2 px-3 text-right">Đã gửi</th>
                  <th className="py-2 px-3 text-right">Quá hạn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {m.workload.map(w => (
                  <tr key={w.reviewerId} className="hover:bg-muted/20 transition-colors">
                    <td className="py-2 px-3 font-medium text-foreground">{w.name}</td>
                    <td className="py-2 px-3 text-right text-muted-foreground">{w.assigned}</td>
                    <td className="py-2 px-3 text-right font-medium text-emerald-600 dark:text-emerald-400">{w.completed}</td>
                    <td className="py-2 px-3 text-right">
                      {w.overdue > 0 ? (
                        <span className="text-destructive font-semibold">{w.overdue}</span>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Chưa có phân công đánh giá nào.</p>
        )}
      </div>

      {/* Exclusion Reasons — detailed full-width list with share %, proportion bar, and clickable excluded papers */}
      <div className="space-y-2 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h4 className="!m-0 text-xs font-semibold text-foreground">
              Lý do loại đã ghi nhận{m.exclusionReasons.length > 0 ? ` (${m.exclusionReasons.length})` : ""}
            </h4>
            {totalReasonCount > 0 && (
              <span className="text-[11px] text-muted-foreground tabular-nums">
                · {totalReasonCount} bài đã loại
              </span>
            )}
          </div>
          {totalReasonCount > 0 && (
            <Link
              to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=library&status=EXCLUDED`}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <span>Xem tất cả bài đã loại</span>
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </div>
        {m.exclusionReasons.length > 0 ? (
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="divide-y divide-border">
              {(showAllReasons ? m.exclusionReasons : m.exclusionReasons.slice(0, 5)).map(r => (
                <ExclusionReasonRow
                  key={r.reason}
                  projectId={projectId}
                  reason={r.reason}
                  count={r.count}
                  totalCount={totalReasonCount}
                  papers={r.papers}
                />
              ))}
            </div>
            {m.exclusionReasons.length > 5 && (
              <div className="border-t border-border bg-muted/20 px-3.5 py-2">
                <button
                  type="button"
                  onClick={() => setShowAllReasons(v => !v)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  {showAllReasons ? "Thu gọn danh sách" : `Xem thêm ${m.exclusionReasons.length - 5} lý do khác`}
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Chưa có lý do loại nào trong các vòng đã hoàn thành.</p>
        )}
      </div>

      <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
        <DialogContent className="max-w-md" data-no-i18n>
          <DialogHeader>
            <DialogTitle className="text-base">Phương pháp tính &amp; Chuẩn khoa học</DialogTitle>
            <DialogDescription className="text-xs">
              Các chỉ số độ tin cậy sàng lọc học thuật áp dụng trên LumiGap.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs text-muted-foreground leading-relaxed">
            <p>
              <strong className="text-foreground">Tỷ lệ đồng thuận:</strong> Chỉ tính trên các vòng đã công bố có đủ 2 phiếu đánh giá độc lập (không tính đánh giá đơn lẻ 1 reviewer).
            </p>
            <p>
              <strong className="text-foreground">Cohen’s Kappa (κ):</strong> Đo mức đồng thuận loại trừ yếu tố ngẫu nhiên trên cùng một cặp reviewer độc lập:
            </p>
            <div className="rounded-md border border-border bg-muted/35 px-3 py-2 font-mono text-[11.5px] text-foreground">
              κ = (Po − Pe) / (1 − Pe)
            </div>
            <p>
              <strong className="text-foreground">Không đạt đồng thuận:</strong> Được tách biệt khỏi <em>Loại theo tiêu chí</em> để trình bày minh bạch trong lưu đồ PRISMA.
            </p>
          </div>
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={() => setNotesOpen(false)}>
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
