import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AvailableMentor, MentorPlanCandidate, MentorPlanCommand, MentorRole } from "@trend/shared-types";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";

// Historical role values remain in contracts, never as a hierarchy in active workflows.
export const mentorRoleLabel = (_role: MentorRole) => "Mentor";
export function useMentorPlan(projectId: string, enabled = true) {
  const userId = useAuthStore(s => s.user?.id);
  return useQuery({ queryKey: ["academic-support", userId, "mentor-plan", projectId], queryFn: () => academicSupportApi.plan(projectId), enabled, staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 15_000 });
}
export function MentorRecruitmentPlan({ projectId, onSend }: { projectId: string; onSend: (candidate: MentorPlanCandidate, version: number) => void }) {
  const { language } = useI18n(), vi = language === "vi";
  const plan = useMentorPlan(projectId), cache = useQueryClient(), lock = useRef(false);
  const update = useMutation({ mutationFn: (input: MentorPlanCommand) => academicSupportApi.changePlan(projectId, input), onSettled: () => cache.invalidateQueries({ queryKey: ["academic-support"] }) });
  const change = async (input: MentorPlanCommand) => {
    if (lock.current) return;
    lock.current = true;
    try { await update.mutateAsync(input); } catch { /* Retain list and show the error. */ } finally { lock.current = false; }
  };
  if (plan.isLoading) return <p role="status" className="text-sm text-muted-foreground">{vi ? "Đang tải danh sách cân nhắc…" : "Loading shortlist…"}</p>;
  if (!plan.data) return <div role="alert" className="space-y-2 text-sm"><p>{vi ? "Chưa tải được danh sách cân nhắc." : "Could not load shortlist."}</p><Button variant="outline" size="sm" onClick={() => void plan.refetch()}>{vi ? "Thử lại" : "Try again"}</Button></div>;
  const data = plan.data, writable = data.canManage && !update.isPending && !plan.isFetching;
  const active = data.capacity?.active ?? data.currentMentors.length;
  const max = data.capacity?.maximum ?? 2;
  const remaining = data.capacity?.remaining ?? Math.max(0, max - active);
  const full = remaining <= 0;
  const unsent = data.candidates.filter(c => !c.requestId);
  const labels: Record<string, string> = vi
    ? { READY: "Có thể mời", PLANNED: "Đang cân nhắc", INELIGIBLE: "Hiện chưa thể nhận hướng dẫn", PENDING: "Đang chờ phản hồi", ACCEPTED: "Đã chấp nhận", DECLINED: "Đã từ chối", EXPIRED: "Hết hạn", CANCELLED: "Đã thu hồi", CANCELED_BY_PROJECT: "Đã thu hồi" }
    : { READY: "Available to invite", PLANNED: "Considering", INELIGIBLE: "Unavailable for mentoring", PENDING: "Awaiting response", ACCEPTED: "Accepted", DECLINED: "Declined", EXPIRED: "Expired", CANCELLED: "Withdrawn", CANCELED_BY_PROJECT: "Withdrawn" };
  return <section className="mb-6 min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5" aria-label={vi ? "Danh sách cân nhắc" : "Private shortlist"} data-no-i18n>
    <header className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-base font-semibold">{vi ? "Danh sách cân nhắc" : "Private shortlist"}</h3>
      <span className="text-xs text-muted-foreground">{data.candidates.length}/4 {vi ? "ứng viên" : "candidates"}</span>
    </header>
    <p className="mt-1 text-sm text-muted-foreground">{vi ? "Danh sách riêng, không giữ suất mời và không gửi thông báo cho ứng viên. Thứ tự chỉ để tham khảo." : "Private shortlist; does not reserve capacity or notify candidates. Order is informational."}</p>
    {full && <p role="status" className="mt-3 text-sm text-muted-foreground">{active >= max ? (vi ? "Đã đủ 2 người hướng dẫn đang hoạt động. Hãy kết thúc một quan hệ hướng dẫn trước khi mời thêm." : "Two mentors are active. End an active mentorship before sending another invitation.") : (vi ? "Đã dùng hết 2 suất (đang hướng dẫn và lời mời đang chờ). Hãy thu hồi lời mời đang chờ trước khi mời ứng viên khác." : "All 2 slots are used (active mentors and pending invitations). Withdraw a pending invitation before inviting another candidate.")}</p>}
    {!data.candidates.length ? <p className="mt-4 text-sm text-muted-foreground">{vi ? "Thêm giảng viên từ phần khám phá để cân nhắc cùng nhóm." : "Add lecturers from discovery to consider with your team."}</p> : <ol className="mt-3 divide-y divide-border">
      {data.candidates.map((c, index) => <li key={c.id} className="flex min-w-0 flex-wrap items-start gap-3 py-3">
        <span className="pt-1 text-xs tabular-nums text-muted-foreground" aria-hidden="true">{index + 1}</span>
        <div className="min-w-0 flex-1 basis-40">
          <a
            href={`/academics/${encodeURIComponent(c.mentorUserId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="break-words text-sm font-semibold hover:text-primary hover:underline"
          >
            {c.fullName}
          </a>
          <p className="mt-0.5 text-xs text-muted-foreground">{full && ["READY", "PLANNED"].includes(c.status) ? (vi ? "Chờ khi dự án còn chỗ" : "Waiting for project capacity") : (labels[c.status] ?? c.status)}</p>
          {c.unavailableReason && <p className="mt-1 text-xs text-muted-foreground">{c.unavailableReason}</p>}
          {c.canSend && !full && <Button size="sm" className="mt-2" disabled={!writable} onClick={() => onSend(c, data.version)}>{vi ? "Xem trước và gửi lời mời" : "Preview and invite"}</Button>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!c.requestId && <>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`${vi ? "Ưu tiên" : "Move up"} ${c.fullName}`} disabled={!writable || unsent[0]?.id === c.id} onClick={() => void change({ action: "move", expectedVersion: data.version, candidateId: c.id, offset: -1 })}><ArrowUp size={14} /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`${vi ? "Lùi ưu tiên" : "Move down"} ${c.fullName}`} disabled={!writable || unsent.at(-1)?.id === c.id} onClick={() => void change({ action: "move", expectedVersion: data.version, candidateId: c.id, offset: 1 })}><ArrowDown size={14} /></Button>
          </>}
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`${vi ? "Bỏ khỏi danh sách:" : "Remove from shortlist:"} ${c.fullName}`} disabled={!writable} onClick={() => void change({ action: "remove", expectedVersion: data.version, candidateId: c.id })}><Trash2 size={14} /></Button>
        </div>
      </li>)}
    </ol>}
    {(update.error || plan.isError) && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"><p>{update.error ? mentorshipError(update.error) : (vi ? "Danh sách có thể đã thay đổi." : "The shortlist may have changed.")}</p><Button size="sm" variant="outline" onClick={() => void plan.refetch()}>{vi ? "Tải lại" : "Reload"}</Button></div>}
  </section>;
}

export function AddMentorCandidate({ projectId, mentor, onClose }: { projectId: string; mentor: AvailableMentor; onClose: () => void }) {
  const { language } = useI18n(), vi = language === "vi";
  const plan = useMentorPlan(projectId), cache = useQueryClient(), lock = useRef(false);
  const save = useMutation({ mutationFn: () => academicSupportApi.changePlan(projectId, { action: "add", expectedVersion: plan.data!.version, mentorUserId: mentor._id }), onSuccess: () => { void cache.invalidateQueries({ queryKey: ["academic-support"] }); onClose(); }, onError: () => void plan.refetch() });
  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}><DialogContent data-no-i18n><DialogHeader><DialogTitle>{vi ? "Thêm vào danh sách cân nhắc" : "Add to shortlist"}</DialogTitle><DialogDescription>{vi ? `${mentor.fullName} chưa nhận lời mời, thông báo hay quyền truy cập. Bạn vẫn có thể mời trực tiếp từ hồ sơ.` : `${mentor.fullName} will not receive an invitation, notification or access. You can also invite directly from their profile.`}</DialogDescription></DialogHeader>
    {(save.error || plan.isError) && <p role="alert" className="text-sm text-destructive">{save.error ? mentorshipError(save.error) : "Chưa tải được kế hoạch. Hãy đóng và mở lại."}</p>}
    <div className="flex justify-end gap-2"><Button variant="ghost" disabled={save.isPending} onClick={onClose}>{vi ? "Quay lại" : "Back"}</Button><Button disabled={!plan.data?.canManage || plan.isFetching || save.isPending || (plan.data?.candidates.length ?? 0) >= 4} onClick={async () => { if (lock.current) return; lock.current = true; try { await save.mutateAsync(); } catch { /* Keep the selected lecturer for retry. */ } finally { lock.current = false; } }}>{vi ? "Thêm vào danh sách" : "Add to shortlist"}</Button></div>
  </DialogContent></Dialog>;
}
