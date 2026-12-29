import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  GitBranch,
  HelpCircle,
  Info,
  ListChecks,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type { ScreeningPhase, ScreeningSettings } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { WorkspaceLoading, canLeaveWorkspace } from "./workspace-common";
import { ScreeningError, ScreeningPager, ScreeningStatus, screeningProgressLabel, useScreeningCommand } from "./screening-common";
import { LegacyScreeningRepair } from "./screening-legacy-repair";
import { ScreeningSettingsForm, screeningWorkflow, screeningWorkflowLabels } from "./screening-management";
import { ScreeningAnalytics } from "./screening-analytics";
import "../screening.css";

type GuideTab = "compare" | "two-reviewer" | "rules";
type WorkspaceSubTab = "papers" | "settings" | "analytics";

function ScreeningGuideDialog({
  open,
  onOpenChange,
  activeWorkflow,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeWorkflow: ReturnType<typeof screeningWorkflow>;
}) {
  const [tab, setTab] = useState<GuideTab>("compare");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85dvh] flex flex-col gap-0 p-0 overflow-hidden" data-no-i18n>
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <HelpCircle className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Hướng dẫn chọn quy trình &amp; các trường hợp đánh giá</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Cách hệ thống tự động cấu hình theo quy mô nhóm (1, 2 hay ≥ 3 người), xử lý bất đồng, thời hạn và mở đánh giá lại.
          </DialogDescription>
        </DialogHeader>

        <div className="border-b border-border bg-muted/20 px-5 py-2.5">
          <div
            role="tablist"
            aria-label="Mục hướng dẫn quy trình sàng lọc"
            className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
          >
            {[
              { id: "compare" as const, label: "Team 1, 2 hay ≥ 3 người?", icon: Users },
              { id: "two-reviewer" as const, label: "Các trường hợp khi 2 người chấm", icon: GitBranch },
              { id: "rules" as const, label: "Thời hạn, gia hạn & mở lại", icon: Clock },
            ].map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-card text-foreground shadow-2xs border border-border"
                      : "text-muted-foreground hover:text-foreground border border-transparent"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === "compare" && (
            <div className="space-y-3.5">
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/25 px-3.5 py-2.5 text-xs text-muted-foreground">
                <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden="true" />
                <div className="space-y-1 leading-relaxed">
                  <p>
                    <strong className="font-semibold text-foreground">Hệ thống tự động cấu hình thế nào?</strong>{" "}
                    Khi dự án chưa lưu cấu hình thủ công, ở lần sàng lọc đầu tiên hệ thống tự chọn theo số thành viên hiện có: <strong>1 người → 1 người đánh giá</strong>; <strong>từ 2 người trở lên → 2 người đánh giá độc lập</strong> (chấm mù, hạn thảo luận tham khảo 48 giờ).
                  </p>
                  <p>
                    Nếu sau đó nhóm thêm hoặc bớt thành viên, hệ thống <strong>không tự ghi đè</strong> cấu hình đã lưu mà hiện cảnh báo kèm nút đề xuất để Chủ dự án xác nhận. Khi đổi chế độ, bài chưa ai nhận tự chuyển ngay; bài đang có người giữ chỗ hoặc đã có phiếu được giữ nguyên (và tự chuyển sang chế độ mới nếu người cuối cùng bấm <em>Trả suất</em>).
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  {
                    id: "team-1",
                    title: "Team 1 người",
                    badge: "Mặc định: 1 người đánh giá",
                    isCurrent: activeWorkflow === "SIMPLE",
                    who: "Bạn vừa đề xuất bài vừa tự mở đánh giá trực tiếp.",
                    flow: "1 phiếu chốt kết quả ngay (Phù hợp / Loại). Bài đạt vào Đã chọn để đọc sâu và trích xuất minh chứng.",
                    note: "Không chấm mù; không tính tỷ lệ đồng thuận hay Cohen’s Kappa.",
                  },
                  {
                    id: "team-2",
                    title: "Team 2 người",
                    badge: "Mặc định: 2 người độc lập",
                    isCurrent: activeWorkflow !== "SIMPLE",
                    who: "Vì nhóm chỉ có 2 người, người đề xuất bài vẫn được nhận 1 suất cùng người còn lại chấm đủ 2 phiếu mù.",
                    flow: "Trùng kết luận → tự chốt. Bất đồng → hai người thảo luận và tự cập nhật phiếu (hoặc cùng xác nhận Không đạt đồng thuận).",
                    note: "Có thống kê tỷ lệ đồng thuận và Cohen’s Kappa.",
                  },
                  {
                    id: "team-3",
                    title: "Team ≥ 3 người",
                    badge: "Mặc định: 2 người độc lập",
                    isCurrent: activeWorkflow !== "SIMPLE",
                    who: "Tự động chống thiên lệch: bài ai đề xuất sẽ dành cho 2 thành viên khác chấm (trừ khi Chủ dự án cấp ngoại lệ có lý do).",
                    flow: "Trùng kết luận → tự chốt. Bất đồng → hai reviewer đã chấm tự thảo luận cập nhật phiếu hoặc cùng xác nhận Không đạt đồng thuận.",
                    note: "Đầy đủ đồng thuận, chống thiên lệch người đề xuất và chia đều khối lượng theo hàng đợi.",
                  },
                ].map(item => (
                  <div
                    key={item.id}
                    className={`rounded-lg border p-3.5 bg-card space-y-2 ${
                      item.isCurrent ? "border-primary/50" : "border-border"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground rounded bg-muted px-2 py-0.5">
                        {item.badge}
                      </span>
                    </div>
                    <h4 className="!m-0 text-sm font-semibold text-foreground">{item.title}</h4>
                    <p className="text-xs text-foreground/90 leading-relaxed">
                      <strong className="font-medium text-foreground">Phân công chấm:</strong> {item.who}
                    </p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      <strong className="font-medium text-foreground/80">Chốt &amp; bất đồng:</strong> {item.flow}
                    </p>
                    <p className="text-[11px] text-muted-foreground border-t border-border/70 pt-2">
                      {item.note}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "two-reviewer" && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/25 px-3.5 py-2.5 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  <strong className="font-semibold text-foreground">Nguyên tắc chấm mù (Blind review):</strong>{" "}
                  Khi chỉ mới có 1 người nộp phiếu, kết quả và nhận xét bị <strong>ẩn hoàn toàn</strong> với người thứ hai. Người nộp trước vẫn có thể sửa phiếu của mình trước khi người thứ hai nộp.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />
                    <span>Trường hợp 1: Cả 2 cùng chọn Phù hợp</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Nếu đủ căn cứ, bài được chọn sau giai đoạn cuối. Với quy trình hai giai đoạn, bài qua vòng tiêu đề và tóm tắt vẫn cần đánh giá toàn văn.
                  </p>
                </div>

                <div className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <span className="h-2 w-2 rounded-full bg-rose-600 shrink-0" />
                    <span>Trường hợp 2: Cả 2 cùng chọn Loại</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Bài được loại khi hai phiếu có đủ căn cứ theo tiêu chí của giai đoạn. Lý do loại được lưu lại để thống kê.
                  </p>
                </div>

                <div className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />
                    <span>Trường hợp 3: Bất đồng (1 Phù hợp / 1 Không phù hợp)</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Mở phiếu của cả hai bên và kích hoạt <strong>Thảo luận đồng thuận</strong> (thời hạn tham khảo mặc định 48 giờ, không tự loại bài). Hai người trao đổi căn cứ và có thể tự cập nhật lại phiếu để thống nhất.
                  </p>
                </div>

                <div className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <span className="h-2 w-2 rounded-full bg-primary shrink-0" />
                    <span>Trường hợp 4: Không tự thống nhất sau thảo luận</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Một trong hai reviewer gửi <strong>Đề nghị kết thúc chưa đạt đồng thuận</strong> kèm lý do; khi người còn lại xác nhận, vòng đóng ở trạng thái <strong>Không đạt đồng thuận</strong> (tách biệt với <em>Loại theo tiêu chí</em>).
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === "rules" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
                <h4 className="!m-0 text-xs font-semibold text-foreground">Thời hạn nhận bài &amp; Gia hạn</h4>
                <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4 leading-relaxed">
                  <li>Nhận bài từ hàng đợi có hạn chuẩn <strong>24 giờ</strong> + <strong>12 giờ gia ân</strong> (tổng 36 giờ trước khi tự trả về hàng đợi).</li>
                  <li>Gia hạn tối đa <strong>1 lần (+24 giờ)</strong> cho mỗi lượt nhận bài.</li>
                  <li>Giữ tối đa <strong>5 bài chưa nộp phiếu</strong> từ hàng đợi cùng lúc trong một dự án (không tính bài đã nộp hoặc đang thảo luận bất đồng).</li>
                  <li>Chỉ <strong>Chủ dự án (Leader)</strong> mới có quyền phân công bài sàng lọc cho thành viên khác; phân công không đặt hạn sẽ <strong>không tự hết hạn</strong>.</li>
                </ul>
              </div>

              <div className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
                <h4 className="!m-0 text-xs font-semibold text-foreground">Mở đánh giá lại &amp; Chống thiên lệch</h4>
                <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4 leading-relaxed">
                  <li><strong>Thành viên được phân công:</strong> Tự mở lại trực tiếp trong <strong>48 giờ</strong> sau khi chốt vòng #1 (nếu chưa từng mở lại và chưa dùng ở Evidence, Gap, Matrix hoặc Bản thảo). Quá hạn gửi <strong>Đề xuất đánh giá lại</strong> chờ Leader duyệt.</li>
                  <li><strong>Leader:</strong> Luôn mở lại trực tiếp, duyệt đề xuất hoặc mở vòng phục hồi khi thiếu người. Mọi phiếu cũ đều được lưu nguyên trong lịch sử.</li>
                  <li><strong>Chống thiên lệch đề xuất:</strong> Nhóm ≥ <strong>3 thành viên</strong> sẽ ưu tiên 2 người khác chấm bài bạn đề xuất.</li>
                </ul>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border bg-muted/20 px-5 py-3">
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Đã hiểu
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CriteriaPreviewDialog({
  open,
  onOpenChange,
  settings,
  canManage,
  onEdit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ScreeningSettings;
  canManage: boolean;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  const questions = [...new Set([...(settings.questionOptions ?? []).map(q => q.text), ...settings.researchQuestions])];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[82dvh] flex flex-col gap-0 p-0 overflow-hidden" data-no-i18n>
        <DialogHeader className="border-b border-border px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Tiêu chí &amp; câu hỏi đang áp dụng</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            {settings.version > 0 ? t("Saved version {{version}}", { version: settings.version }) : t("Default settings")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="space-y-1.5">
            <h4 className="!m-0 text-xs font-semibold text-foreground flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />
              <span>{t("Inclusion criteria")} ({settings.inclusionCriteria.length})</span>
            </h4>
            {settings.inclusionCriteria.length > 0 ? (
              <ul className="space-y-1 pl-3 border-l-2 border-emerald-500/50 text-sm text-foreground/90">
                {[...new Set(settings.inclusionCriteria)].map(item => <li key={item}>{item}</li>)}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground italic">{t("None specified")}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <h4 className="!m-0 text-xs font-semibold text-foreground flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-600 shrink-0" />
              <span>{t("Exclusion criteria")} ({settings.exclusionCriteria.length})</span>
            </h4>
            {settings.exclusionCriteria.length > 0 ? (
              <ul className="space-y-1 pl-3 border-l-2 border-rose-500/50 text-sm text-foreground/90">
                {[...new Set(settings.exclusionCriteria)].map(item => <li key={item}>{item}</li>)}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground italic">{t("None specified")}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <h4 className="!m-0 text-xs font-semibold text-foreground">
              {t("Research questions")} ({questions.length})
            </h4>
            {questions.length > 0 ? (
              <ul className="space-y-1 pl-3 border-l-2 border-border text-sm text-muted-foreground">
                {questions.map(item => <li key={item}>{item}</li>)}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground italic">{t("None specified")}</p>
            )}
          </div>
        </div>

        <DialogFooter className="border-t border-border bg-muted/20 px-5 py-3 flex items-center justify-between sm:justify-between gap-2">
          {canManage ? (
            <button
              type="button"
              className="text-xs font-medium text-primary hover:underline"
              onClick={() => {
                onOpenChange(false);
                onEdit();
              }}
            >
              Chỉnh sửa trong Cấu hình
            </button>
          ) : <span />}
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ScreeningWorkflowOverview({
  settings,
  progress,
  canManage,
  onOpenCriteria,
  onOpenSettings,
}: {
  settings: ScreeningSettings;
  progress: { total: number; reviewed: number; finalized: number };
  canManage: boolean;
  onOpenCriteria: () => void;
  onOpenSettings: () => void;
}) {
  const { t } = useI18n();
  const workflow = screeningWorkflow(settings);
  const questions = [...new Set([...(settings.questionOptions ?? []).map(question => question.text), ...settings.researchQuestions])];
  const criteriaSummaryParts = [
    settings.inclusionCriteria.length > 0 ? `${settings.inclusionCriteria.length} đưa vào` : null,
    settings.exclusionCriteria.length > 0 ? `${settings.exclusionCriteria.length} loại` : null,
    questions.length > 0 ? `${questions.length} câu hỏi` : null,
  ].filter(Boolean);
  const hasAnyCriteria = criteriaSummaryParts.length > 0;
  const reviewedPct = progress.total > 0 ? Math.round((progress.reviewed / progress.total) * 100) : 0;
  const finalizedPct = progress.total > 0 ? Math.round((progress.finalized / progress.total) * 100) : 0;

  return (
    <section
      aria-labelledby="screening-workflow-overview"
      className="rounded-lg border border-border bg-muted/25 overflow-hidden"
    >
      <h3 id="screening-workflow-overview" className="sr-only">
        {t("How new rounds work")}
      </h3>

      {/* 3-step horizontal flow inside one quiet strip */}
      <ol className="grid divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
        {[
          {
            step: 1,
            title: t("Read against the criteria"),
            desc: t(
              workflow === "TWO_STAGE"
                ? "Start with the title and abstract. If the paper advances, review the full text in a second round."
                : settings.stages?.[0] === "FULL_TEXT"
                  ? "Read the full text and check the inclusion and exclusion criteria."
                  : "Read the title and abstract and check the inclusion and exclusion criteria.",
            ),
          },
          {
            step: 2,
            title: t("Submit a review"),
            desc: t(
              workflow === "SIMPLE"
                ? "One person opens the paper and submits a review directly."
                : workflow === "COLLABORATIVE"
                  ? "Team members record their assessments and discuss the evidence."
                  : "Each person submits their own review. Both reviews stay hidden until both are submitted.",
            ),
          },
          {
            step: 3,
            title: t("Record the outcome"),
            desc: t(
              workflow === "SIMPLE"
                ? "The submitted review determines the outcome when the evidence is sufficient."
                : workflow === "COLLABORATIVE"
                  ? "The designated person records the decision and explains it."
                  : "Matching reviews with sufficient evidence decide the stage. If they disagree, the reviewers discuss and can revise their own reviews.",
            ),
          },
        ].map(({ step, title, desc }) => (
          <li key={step} className="min-w-0 px-4 py-3 flex items-start gap-2.5">
            <span
              className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-card border border-border text-[11px] font-semibold text-foreground tabular-nums"
              aria-hidden="true"
            >
              {step}
            </span>
            <div className="min-w-0">
              <strong className="block text-[13px] font-semibold text-foreground leading-snug">{title}</strong>
              <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{desc}</p>
            </div>
          </li>
        ))}
      </ol>

      {workflow === "TWO_STAGE" && (
        <div className="flex items-center gap-2 border-t border-border bg-card/60 px-4 py-2 text-xs text-muted-foreground">
          <Info className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <p>{t("Papers wait for a full-text source before round two. Final inclusion is decided after the full-text review.")}</p>
        </div>
      )}

      {/* Bottom slim footer bar: Progress + Criteria pop-up trigger */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-t border-border bg-card px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2" aria-label="Tiến độ đánh giá dự án">
          <div className="flex items-center gap-2.5">
            <span className="text-muted-foreground">
              Có ít nhất một phiếu đã gửi:{" "}
              <strong className="font-semibold text-foreground tabular-nums">
                {progress.reviewed}/{progress.total}
              </strong>
            </span>
            <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden" aria-hidden="true">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${reviewedPct}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-muted-foreground">
              Đã có kết quả giai đoạn hiện tại:{" "}
              <strong className="font-semibold text-foreground tabular-nums">
                {progress.finalized}/{progress.total}
              </strong>
            </span>
            <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden" aria-hidden="true">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all"
                style={{ width: `${finalizedPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasAnyCriteria ? (
            <button
              type="button"
              onClick={onOpenCriteria}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/35 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted/70"
            >
              <ListChecks className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span className="text-muted-foreground tabular-nums">{criteriaSummaryParts.join(" · ")}</span>
              <span className="font-medium text-primary inline-flex items-center gap-0.5">
                <Eye className="h-3 w-3" aria-hidden="true" />
                Xem tiêu chí
              </span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 text-muted-foreground">
              <span>Tiêu chí: {t("None specified")}</span>
              {canManage && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="font-medium text-primary hover:underline"
                >
                  Thiết lập
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Accessible summary of current criteria for screen readers */}
      <div className="sr-only">
        {settings.inclusionCriteria.join(" ")} {settings.exclusionCriteria.join(" ")} {questions.join(" ")}
      </div>
    </section>
  );
}

/** Protocol and oversight only. Personal reviews use the shared paper reading workspace. */
export function ScreeningWorkspace({
  projectId,
  readOnly,
  embedded = false,
}: {
  projectId: string;
  readOnly: boolean;
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const returnPaperId = params.get("returnPaper");
  const returnView = params.get("returnView") || "queue";
  const focusCriteria = params.get("focus") === "criteria" || Boolean(returnPaperId);

  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<WorkspaceSubTab>(
    embedded || focusCriteria ? "settings" : "papers",
  );
  const [guideOpen, setGuideOpen] = useState(false);
  const [criteriaDialogOpen, setCriteriaDialogOpen] = useState(false);

  const bulkCommand = useScreeningCommand(projectId);
  const data = useResearchResource(projectId, ["screening-oversight", page], () => screeningApi.board(projectId, { page, pageSize: 20 }), true, () => !readOnly, 15000);
  const board = data.data;
  const canConfigure = Boolean(board?.canManage && !readOnly);

  useEffect(() => {
    if (focusCriteria && canConfigure) {
      setActiveTab("settings");
    } else if (!embedded && !canConfigure) {
      setActiveTab(current => current === "settings" ? "papers" : current);
    }
  }, [focusCriteria, canConfigure, embedded]);

  const switchSubTab = async (next: WorkspaceSubTab) => {
    if (next === activeTab) return;
    if (!(await canLeaveWorkspace())) return;
    setActiveTab(next);
  };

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

  const returnToReadingPaper = async () => {
    if (!returnPaperId) return;
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams(params);
    next.set("tab", "papers");
    next.set("view", returnView);
    next.set(returnView === "library" ? "source" : "paper", returnPaperId);
    next.delete("team");
    next.delete("section");
    next.delete("returnPaper");
    next.delete("returnView");
    next.delete("focus");
    setParams(next);
  };
  const openPaper = async (paperId: string) => {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params);
    next.set("tab", "papers");
    next.set("view", "library");
    next.set("source", paperId);
    next.delete("team");
    next.delete("section");
    next.delete("focus");
    next.delete("returnPaper");
    next.delete("returnView");
    next.delete("paper");
    setParams(next);
  };
  const openLibrary = async () => {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params);
    next.set("tab", "papers");
    next.set("view", "library");
    next.delete("team");
    next.delete("section");
    next.delete("focus");
    next.delete("returnPaper");
    next.delete("returnView");
    next.delete("source");
    next.delete("paper");
    setParams(next);
  };

  const currentWorkflow = board ? screeningWorkflow(board.settings) : "SIMPLE";

  const papersSection = board ? (
    <section className="space-y-4" aria-label="Theo dõi các giai đoạn">
      {embedded && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
          <div>
            <h2 className="!text-base !font-semibold text-foreground">Theo dõi bài báo</h2>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              Đã có phiếu: <strong className="font-medium text-foreground">{board.progress.reviewed}/{board.progress.total}</strong>
              {" · "}
              Đã chốt giai đoạn: <strong className="font-medium text-foreground">{board.progress.finalized}/{board.progress.total}</strong>
            </p>
          </div>
          {board.total === 0 && (
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => void openLibrary()}>
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Mở thư viện
            </Button>
          )}
        </div>
      )}

      {board.progress.legacy > 0 && (
        <p role="status" className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-foreground">
          {board.progress.legacy} bài có dữ liệu lịch sử cần đối chiếu, chưa được coi là kết quả mới.
        </p>
      )}

      {canConfigure && replaceableItems.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/[0.04] px-3.5 py-2.5 text-xs"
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

      {!board.items.length ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-6 py-10 text-center">
          <CheckCircle2 className="h-6 w-6 text-muted-foreground/70 mb-2" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">Chưa có bài trong dự án.</p>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            Thêm bài báo vào Thư viện hoặc Đề xuất bài báo mới để bắt đầu quy trình sàng lọc theo cấu hình đã chọn.
          </p>
          <Button type="button" size="sm" variant="outline" className="mt-4 h-8 text-xs gap-1.5" onClick={() => void openLibrary()}>
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Mở thư viện tài liệu
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-border border-b border-border">
          {board.items.map(p => (
            <article
              key={p.paperId}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <strong className="block text-sm font-medium text-foreground leading-snug">
                  {p.title}
                </strong>
                {p.round ? (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                    <span>{p.round.phase === "FULL_TEXT" ? "Toàn văn" : "Tiêu đề và tóm tắt"} · {screeningProgressLabel(p.round)}</span>
                    <ScreeningStatus status={p.round.status} round={p.round} />
                    {p.round.finalizerAssigned && <span>Người phân xử: {p.round.finalizer.name}</span>}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {p.legacyProvenance ? "Phân loại lịch sử, chưa có vòng hiện tại" : "Chưa bắt đầu"}
                  </p>
                )}
                {p.round?.legacyOutcome && (
                  <p className="text-xs text-muted-foreground">Kết quả lịch sử theo quy tắc của vòng cũ.</p>
                )}
                {p.round?.roundRecovery?.canReplaceUnsubmitted && p.round.completed === 0 && (
                  <p className="text-xs text-muted-foreground">
                    Đang dùng cấu hình cũ ({p.round.settings.requiredReviewers} reviewer) · chưa có phiếu gửi.
                  </p>
                )}
                {p.round?.legacyNeedsAudit && (
                  <LegacyScreeningRepair
                    projectId={projectId}
                    paperId={p.paperId}
                    phase={board.settings.stages?.[0] ?? "TITLE_ABSTRACT"}
                    canManage={canConfigure}
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canConfigure && p.round?.roundRecovery?.canReplaceUnsubmitted && p.round.completed === 0 && (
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
                <Button size="sm" variant="outline" onClick={() => void openPaper(p.paperId)}>
                  Mở bài trong Thư viện
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {board.total > 0 && (
        <ScreeningPager page={page} total={board.total} hasNext={board.hasNext} onPage={setPage} />
      )}
    </section>
  ) : null;

  /* Embedded inside Team & Settings: mirrors Project Settings' clean 216px left-nav + single right panel */
  if (embedded) {
    const embeddedTab: "settings" | "analytics" = activeTab === "analytics" ? "analytics" : "settings";
    const embeddedNav: Array<{
      id: "settings" | "analytics";
      label: string;
      icon: typeof Settings2;
      badge?: string;
      warn?: boolean;
    }> = [
      {
        id: "settings",
        label: canConfigure ? "Cấu hình quy trình" : "Quy trình hiện hành",
        icon: Settings2,
        badge: board?.settings.version ? `v${board.settings.version}` : undefined,
        warn: Boolean(canConfigure && board?.teamGuidance?.mismatchKind),
      },
      {
        id: "analytics",
        label: "Thống kê sàng lọc",
        icon: BarChart3,
      },
    ];

    return (
      <section className="screening-workspace min-w-0" data-no-i18n>
        {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}
        {data.isLoading ? <WorkspaceLoading /> : board && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-[216px_minmax(0,1fr)] gap-6 items-start">
              <nav
                aria-label="Mục quy trình sàng lọc"
                className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0 lg:sticky lg:top-20"
              >
                {embeddedNav.map(item => {
                  const Icon = item.icon;
                  const active = embeddedTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => void switchSubTab(item.id)}
                      className={`flex shrink-0 items-center justify-between gap-2 rounded-[7px] px-3 py-1.5 text-[13.5px] font-medium transition-colors whitespace-nowrap text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? "bg-muted text-foreground font-semibold"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        {item.warn && (
                          <span className="h-2 w-2 rounded-full bg-amber-500" title="Cấu hình chưa khớp quy mô nhóm" />
                        )}
                        {item.badge && (
                          <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                            {item.badge}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}

                <div className="hidden lg:block my-2 border-t border-border" />

                <button
                  type="button"
                  onClick={() => setGuideOpen(true)}
                  className="flex shrink-0 items-center gap-2.5 rounded-[7px] px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors whitespace-nowrap text-left"
                >
                  <HelpCircle className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>Hướng dẫn quy trình</span>
                </button>
              </nav>

              <div className="min-w-0 space-y-5">
                {embeddedTab === "settings" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border">
                      <div className="min-w-0">
                        <h2 className="!text-base !font-semibold text-foreground">
                          {canConfigure ? "Cấu hình quy trình sàng lọc" : "Quy trình sàng lọc đang áp dụng"}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          {canConfigure
                            ? "Áp dụng cho vòng mới · Vòng đã có phiếu giữ nguyên quy tắc và lịch sử."
                            : readOnly
                              ? "Dự án đang ở chế độ chỉ đọc (đã hoàn thành hoặc đã lưu trữ). Mở lại dự án nếu cần thay đổi quy trình sàng lọc."
                              : "Chỉ chủ dự án mới có thể thay đổi quy trình sàng lọc."}
                        </p>
                      </div>
                      {returnPaperId && (
                        <Button type="button" size="sm" variant="outline" className="h-8 text-xs shrink-0" onClick={() => void returnToReadingPaper()}>
                          ← Quay lại bài đang đọc
                        </Button>
                      )}
                    </div>

                    {canConfigure && replaceableItems.length > 0 && (
                      <div
                        role="status"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/[0.04] px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <Info size={15} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                          <p className="text-foreground leading-relaxed">
                            Có <strong>{replaceableItems.length} bài</strong> chưa có phiếu đánh giá đang dùng cấu hình cũ. Bạn có thể cập nhật đồng loạt sang cấu hình hiện tại (v{board.settings.version}).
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

                    {canConfigure ? (
                      <section className="screening-settings" aria-label={t("Configure new rounds")}>
                        <ScreeningSettingsForm
                          projectId={projectId}
                          settings={board.settings}
                          teamGuidance={board.teamGuidance}
                          adjudicatorOptions={board.adjudicatorOptions}
                          defaultOpenCriteria={focusCriteria}
                          hideIntro
                          onReturnToPaper={returnPaperId ? () => void returnToReadingPaper() : undefined}
                        />
                      </section>
                    ) : (
                      <ScreeningWorkflowOverview
                        settings={board.settings}
                        progress={board.progress}
                        canManage={false}
                        onOpenCriteria={() => setCriteriaDialogOpen(true)}
                        onOpenSettings={() => undefined}
                      />
                    )}
                  </div>
                )}

                {embeddedTab === "analytics" && (
                  <section aria-label="Thống kê độ đồng ý">
                    <ScreeningAnalytics projectId={projectId} />
                  </section>
                )}
              </div>
            </div>

            <ScreeningGuideDialog
              open={guideOpen}
              onOpenChange={setGuideOpen}
              activeWorkflow={currentWorkflow}
            />

            <CriteriaPreviewDialog
              open={criteriaDialogOpen}
              onOpenChange={setCriteriaDialogOpen}
              settings={board.settings}
              canManage={canConfigure}
              onEdit={() => void switchSubTab("settings")}
            />
          </>
        )}
      </section>
    );
  }

  return <section className="screening-workspace space-y-5" data-no-i18n>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="!m-0">{t("Paper review workflow")}</h2>
          {board && (
            <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/[0.06] px-2.5 py-0.5 text-xs font-medium text-primary">
              {t(screeningWorkflowLabels[currentWorkflow])}
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {t("See how papers are reviewed, which rules apply to new rounds, and where each paper stands.")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {board && (
          <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={() => setGuideOpen(true)}>
            <HelpCircle className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Hướng dẫn quy trình
          </Button>
        )}
        {returnPaperId && (
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => void returnToReadingPaper()}>
            ← Quay lại bài đang đọc
          </Button>
        )}
      </div>
    </header>

    {data.isError && <ScreeningError error={data.error} retry={() => void data.refetch()} />}
    {data.isLoading ? <WorkspaceLoading /> : board && <>
      <ScreeningWorkflowOverview
        settings={board.settings}
        progress={board.progress}
        canManage={canConfigure}
        onOpenCriteria={() => setCriteriaDialogOpen(true)}
        onOpenSettings={() => void switchSubTab("settings")}
      />

      {board.progress.legacy > 0 && (
        <p role="status" className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-foreground">
          {board.progress.legacy} bài có dữ liệu lịch sử cần đối chiếu, chưa được coi là kết quả mới.
        </p>
      )}

      <div className="border-b border-border flex flex-wrap items-center gap-1" role="tablist" aria-label="Khu vực quy trình đánh giá">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "papers"}
          onClick={() => void switchSubTab("papers")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors -mb-px ${
            activeTab === "papers"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Theo dõi bài báo</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
            {board.total}
          </span>
        </button>

        {canConfigure && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "settings"}
            onClick={() => void switchSubTab("settings")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors -mb-px ${
              activeTab === "settings"
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("Configure new rounds")}</span>
            <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
              {board.settings.version > 0 ? `v${board.settings.version}` : "Mặc định"}
            </span>
            {board.teamGuidance?.mismatchKind && (
              <span className="h-2 w-2 rounded-full bg-amber-500" title="Cấu hình chưa khớp số lượng thành viên" />
            )}
          </button>
        )}

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "analytics"}
          onClick={() => void switchSubTab("analytics")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition-colors -mb-px ${
            activeTab === "analytics"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Thống kê sàng lọc</span>
        </button>
      </div>

      {activeTab === "papers" && papersSection}

      {activeTab === "settings" && canConfigure && (
        <section className="screening-settings pt-1" aria-label={t("Configure new rounds")}>
          <ScreeningSettingsForm
            projectId={projectId}
            settings={board.settings}
            teamGuidance={board.teamGuidance}
            adjudicatorOptions={board.adjudicatorOptions}
            defaultOpenCriteria={focusCriteria}
            onReturnToPaper={returnPaperId ? () => void returnToReadingPaper() : undefined}
          />
        </section>
      )}

      {activeTab === "analytics" && (
        <section aria-label="Thống kê độ đồng ý">
          <ScreeningAnalytics projectId={projectId} />
        </section>
      )}

      <ScreeningGuideDialog
        open={guideOpen}
        onOpenChange={setGuideOpen}
        activeWorkflow={currentWorkflow}
      />

      <CriteriaPreviewDialog
        open={criteriaDialogOpen}
        onOpenChange={setCriteriaDialogOpen}
        settings={board.settings}
        canManage={canConfigure}
        onEdit={() => void switchSubTab("settings")}
      />
    </>}
  </section>;
}
