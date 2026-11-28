import type { AvailableMentor } from "@trend/shared-types";
import { BookOpen, FileSearch, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import {
  deduplicateStrings,
  formatNeedRelationship,
  formatSupportType,
  isDemoLecturer,
} from "./mentor-recommendation-helpers";

interface MentorComparisonDialogProps {
  mentors: AvailableMentor[];
  canInvite: boolean;
  onRemove: (mentorId: string) => void;
  onAssess: (mentor: AvailableMentor) => void;
  onInvite: (mentor: AvailableMentor) => void;
  onClose: () => void;
}

export function MentorComparisonDialog({
  mentors,
  canInvite,
  onRemove,
  onAssess,
  onInvite,
  onClose,
}: MentorComparisonDialogProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";

  const uniqueNeeds = new Map<string, { needId: string; needTitle: string }>();
  for (const m of mentors) {
    for (const n of m.recommendation?.needs ?? []) {
      if (!uniqueNeeds.has(n.needId)) {
        uniqueNeeds.set(n.needId, { needId: n.needId, needTitle: n.needTitle });
      }
    }
  }
  const needRows = Array.from(uniqueNeeds.values());

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="mentor-comparison-dialog max-h-[88dvh] overflow-hidden p-0" data-no-i18n>
        <DialogHeader className="px-6 py-4 border-b border-border/80 text-left">
          <DialogTitle className="text-lg font-semibold">
            {isVi ? `So sánh ứng viên cố vấn (${mentors.length})` : `Compare Lecturer Candidates (${mentors.length})`}
          </DialogTitle>
          <DialogDescription className="text-sm">
            {isVi
              ? "Đối chiếu song song theo nhu cầu nghiên cứu, căn cứ học thuật, trạng thái tiếp nhận và các điểm cần xác nhận."
              : "Side-by-side comparison across research needs, academic evidence, availability, and open uncertainties."}
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-auto p-6">
          <div className="min-w-[640px]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="w-[220px] py-3 pr-4 align-top text-xs font-semibold text-muted-foreground">
                    {isVi ? "Tiêu chí đối chiếu" : "Comparison dimension"}
                  </th>
                  {mentors.map(m => (
                    <th key={m._id} className="py-3 px-3 align-top min-w-[220px]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-foreground leading-snug">
                            {m.fullName}
                            {isDemoLecturer(m) && (
                              <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">({t("supervisor.demo")})</span>
                            )}
                          </p>
                          <p className="text-xs font-normal text-muted-foreground mt-0.5">
                            {[m.positionTitle, m.institutionName].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        {mentors.length > 2 && (
                          <button
                            type="button"
                            aria-label={isVi ? `Bỏ ${m.fullName} khỏi so sánh` : `Remove ${m.fullName}`}
                            className="p-1 text-muted-foreground hover:text-foreground shrink-0"
                            onClick={() => onRemove(m._id)}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                <tr>
                  <th className="py-3 pr-4 align-top text-xs font-semibold text-muted-foreground">
                    {isVi ? "Trạng thái tiếp nhận" : "Availability"}
                  </th>
                  {mentors.map(m => {
                    const full = Boolean(m.capacityReached || m.recommendation?.eligibility.currentAvailability === "CAPACITY_REACHED");
                    return (
                      <td key={m._id} className="py-3 px-3 align-top text-[13px]">
                        <span className={`mentor-availability-inline ${full ? "is-full" : "is-open"}`}>
                          <span className="mentor-avail-dot" aria-hidden="true" />
                          <span>
                            {full
                              ? (isVi ? "Đã đủ chỉ tiêu" : "Capacity reached")
                              : m.remainingSlots !== null && m.remainingSlots !== undefined
                                ? (isVi ? `Đang nhận nhóm · còn ${m.remainingSlots} suất` : `Accepting · ${m.remainingSlots} left`)
                                : (isVi ? "Đang nhận nhóm mới" : "Accepting new teams")}
                          </span>
                        </span>
                      </td>
                    );
                  })}
                </tr>

                {needRows.map(need => (
                  <tr key={need.needId}>
                    <th className="py-3 pr-4 align-top text-[13px] font-medium text-foreground leading-5">
                      {need.needTitle}
                    </th>
                    {mentors.map(m => {
                      const match = m.recommendation?.needs.find(n => n.needId === need.needId);
                      if (!match) {
                        return (
                          <td key={m._id} className="py-3 px-3 align-top text-xs text-muted-foreground">
                            —
                          </td>
                        );
                      }
                      const rel = formatNeedRelationship(match.relationship, isVi);
                      return (
                        <td key={m._id} className="py-3 px-3 align-top">
                          <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${rel.dotClass}`} aria-hidden="true" />
                            <span>{rel.label}</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}

                <tr>
                  <th className="py-3 pr-4 align-top text-xs font-semibold text-muted-foreground">
                    {isVi ? "Công trình liên quan" : "Academic evidence"}
                  </th>
                  {mentors.map(m => {
                    const pubs = m.representativePublications ?? [];
                    return (
                      <td key={m._id} className="py-3 px-3 align-top text-[13px]">
                        {pubs.length > 0 ? (
                          <ul className="space-y-1.5">
                            {pubs.slice(0, 2).map((pub, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span className="text-foreground/90 leading-5">
                                  {pub.title}
                                  {pub.year ? ` (${pub.year})` : ""}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-muted-foreground">
                            {isVi ? "Chưa có công trình liên kết" : "No linked publications"}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <th className="py-3 pr-4 align-top text-xs font-semibold text-muted-foreground">
                    {isVi ? "Phạm vi hỗ trợ khai báo" : "Declared support"}
                  </th>
                  {mentors.map(m => {
                    const labels = deduplicateStrings((m.supportTypes ?? []).map(st => formatSupportType(st, isVi)));
                    return (
                      <td key={m._id} className="py-3 px-3 align-top text-[13px] text-foreground/85">
                        {labels.length > 0 ? labels.join(", ") : (isVi ? "Chưa khai báo chi tiết" : "Not declared")}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <th className="py-3 pr-4 align-top text-xs font-semibold text-muted-foreground">
                    {isVi ? "Điểm cần xác nhận" : "Unresolved points"}
                  </th>
                  {mentors.map(m => {
                    const items = (m.recommendation?.uncertainties ?? []).slice(0, 2);
                    return (
                      <td key={m._id} className="py-3 px-3 align-top text-xs leading-5 text-muted-foreground">
                        {items.length > 0 ? (
                          <ul className="space-y-1 list-disc pl-4">
                            {items.map((u, idx) => (
                              <li key={idx}>{u.message}</li>
                            ))}
                          </ul>
                        ) : (
                          <span>{isVi ? "Cần xác nhận phạm vi & lịch trao đổi trực tiếp." : "Confirm scope & schedule directly."}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <th className="py-3 pr-4 align-top text-xs font-semibold text-muted-foreground">
                    {isVi ? "Hành động" : "Actions"}
                  </th>
                  {mentors.map(m => {
                    const canDirectlyInvite =
                      canInvite &&
                      !m.mentorshipStatus &&
                      !m.capacityReached &&
                      (m.recommendation ? m.recommendation.eligibility.canInvite : true);
                    return (
                      <td key={m._id} className="py-3 px-3 align-top">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => {
                              onClose();
                              onAssess(m);
                            }}
                          >
                            <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isVi ? "Đánh giá" : "Assess"}</span>
                          </Button>
                          {canDirectlyInvite && (
                            <Button
                              type="button"
                              size="sm"
                              className="h-8 gap-1.5 text-xs"
                              onClick={() => {
                                onClose();
                                onInvite(m);
                              }}
                            >
                              <Send className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t("supervisor.invite")}</span>
                            </Button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-border/80 px-6 py-3 bg-card">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t("Close")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
