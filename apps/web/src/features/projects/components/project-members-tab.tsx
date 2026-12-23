import { ProfileReportMenu } from "@/features/academic-profile/components/profile-report-menu";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { IProject, IProjectMember } from "@trend/shared-types";
import { ChevronDown, ChevronRight, History, Mail, MoreHorizontal, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import {
  useCancelProjectInvitation,
  useMemberOffboardingImpact,
  useProjectMemberHistory,
  useResendProjectInvitation,
  useRemoveMemberFromProject,
  useTransferProjectOwnership,
} from "../hooks/use-projects";

import { ProjectMemberInvite } from "./project-member-invite";

interface Props {
  projectId: string;
  projectTitle: string;
  members: IProjectMember[];
  pendingInvitations: IProject["pendingInvitations"];
  ownerId: string;
  currentUserId?: string;
  readOnly?: boolean;
  showInviteAction?: boolean;
}

export function ProjectMembersTab({ projectId, projectTitle, members, pendingInvitations, ownerId, currentUserId, readOnly = false, showInviteAction = true }: Props) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const isOwner = currentUserId === ownerId;
  const canManage = isOwner && !readOnly;
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [removeReason, setRemoveReason] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [transfer, setTransfer] = useState<{ id: string; name: string } | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const resend = useResendProjectInvitation(projectId);
  const memberImpact = useMemberOffboardingImpact(projectId, canManage ? removeId : null);
  const memberHistory = useProjectMemberHistory(projectId, showHistory);
  const hasActiveResendCooldown = Boolean(
    pendingInvitations?.some(
      (invitation) => invitation.resendAvailableAt && new Date(invitation.resendAvailableAt).getTime() > now,
    ),
  );
  useEffect(() => {
    if (!hasActiveResendCooldown) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveResendCooldown]);
  const cancel = useCancelProjectInvitation(projectId);
  const remove = useRemoveMemberFromProject(projectId);
  const transferOwnership = useTransferProjectOwnership(projectId);
  return <div className="project-members-card rounded-[10px] border border-border bg-[hsl(var(--content-bg))] p-5 space-y-5" data-no-i18n>
    <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
      <div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="text-base font-semibold text-foreground">{t("Project Members")}</h3>
          <Badge variant="secondary" className="font-medium text-xs py-0.5 px-2 bg-muted text-muted-foreground tabular-nums">
            {members.length}
          </Badge>
        </div>
        <p className="mt-1 text-xs sm:text-sm text-muted-foreground leading-relaxed">{t("Collaborators join only after accepting an invitation.")}</p>
        {!isOwner && <p className="mt-1 text-xs text-muted-foreground">{t("Only the project owner can invite members.")}</p>}
      </div>
      {canManage && showInviteAction && <ProjectMemberInvite projectId={projectId} projectTitle={projectTitle} ownerId={ownerId} members={members} />}
    </header>

    {isOwner && Boolean(pendingInvitations?.length) && <section className="space-y-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.04] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-2 w-2 rounded-full bg-amber-500" />
          <h4 className="text-sm font-semibold text-foreground">{t("Pending invitations")}</h4>
          <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs py-0 px-1.5">
            {pendingInvitations?.length}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">{t("Invitations expire automatically after 7 days.")}</p>
      </div>
      <div className="divide-y divide-amber-500/20 rounded-lg border border-amber-500/20 bg-card/60 overflow-hidden">
        {pendingInvitations?.map(invitation => <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 transition-colors hover:bg-muted/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 border border-amber-500/20">
              <Mail className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="break-all text-sm font-semibold text-foreground">{invitation.invitedUser?.fullName || invitation.email}</p>
              <p className="break-all text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                <span>{invitation.email}</span>
                <span>·</span>
                <span>{t("Invite expires")}: {new Date(invitation.expiresAt).toLocaleDateString(language)}</span>
              </p>
            </div>
          </div>
          {canManage ? <div className="flex shrink-0 items-center gap-2">
            {invitation.resendAvailableAt && new Date(invitation.resendAvailableAt).getTime() > now ? <span className="text-xs text-muted-foreground tabular-nums">{t("Resend in {{seconds}}s", { seconds: Math.ceil((new Date(invitation.resendAvailableAt).getTime() - now) / 1000) })}</span> : null}
            <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" className="h-8 w-8 rounded-lg" aria-label={t("Invitation actions for {{email}}", { email: invitation.email })}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
              <DropdownMenuItem disabled={resend.isPending || Boolean(invitation.resendAvailableAt && new Date(invitation.resendAvailableAt).getTime() > now)} onSelect={() => { void resend.mutateAsync(invitation.id).then(() => toast.success(t("Invitation resent"))).catch(() => toast.error(t("Could not resend invitation. Please wait and try again."))); }}>{t("Resend invitation")}</DropdownMenuItem>
              <DropdownMenuSeparator /><DropdownMenuItem className="text-destructive font-medium" onSelect={() => setCancelId(invitation.id)}>{t("Cancel invitation")}</DropdownMenuItem>
            </DropdownMenuContent></DropdownMenu>
          </div> : null}
        </div>)}
      </div>
    </section>}

    {!members.length ? <div className="rounded-lg border border-dashed border-border p-8 text-center bg-muted/15"><Users className="mx-auto h-7 w-7 text-muted-foreground/50 mb-2" /><p className="text-sm font-medium text-foreground">{t("No project members yet")}</p><p className="text-xs text-muted-foreground mt-1">{t("Invite researchers to collaborate on this project.")}</p></div> : <ul className="space-y-2" role="list">
      {members.map(member => {
        const user = typeof member.targetId === "string" ? null : member.targetId;
        const id = user?._id ?? String(member.targetId);
        const primaryOwner = id === ownerId;
        const name = user?.fullName || t("Unknown User");
        const initial = user?.fullName?.trim() ? getUserInitials(user.fullName) : "";
        return <li key={id} className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg border border-border/80 bg-[hsl(var(--content-bg))] hover:bg-muted/35 hover:border-border transition-colors">
          <div className="flex items-center gap-3 min-w-0">
            <div className={cn("relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-sm border", primaryOwner ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25" : "bg-muted text-foreground border-border")} aria-hidden="true">
              <AvatarImage src={user?.avatarUrl} fallback={initial || <Users className="h-4 w-4 text-muted-foreground" />} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Link to={id === currentUserId ? "/settings/profile" : `/academics/${encodeURIComponent(id)}`} className="text-sm font-semibold text-foreground hover:text-primary transition-colors hover:underline truncate">
                  {name}
                </Link>
                <Badge variant={primaryOwner ? "secondary" : "outline"} className={cn("font-medium text-[11px] py-0 px-2 rounded-md inline-flex items-center gap-1 shrink-0", primaryOwner ? "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300" : "border-border bg-muted/50 text-muted-foreground")}>
                  {t(primaryOwner ? "Project owner" : "Member")}
                </Badge>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-xs text-muted-foreground truncate">
                <Mail className="h-3 w-3 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                <span className="truncate">{user?.email}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-center">
            <Button asChild variant="ghost" size="sm" className="h-8 text-xs font-medium text-muted-foreground hover:text-foreground">
              <Link to={id === currentUserId ? "/settings/profile" : `/academics/${encodeURIComponent(id)}`}>
                {t(id === currentUserId ? "My profile" : "View profile")}
              </Link>
            </Button>
            <ProfileReportMenu targetUserId={id} targetName={name} />
            {canManage && !primaryOwner && <DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground" aria-label={t("Member actions for {{name}}", { name })}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem disabled={transferOwnership.isPending} onSelect={() => setTransfer({ id, name })}>{t("Transfer ownership")}</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive font-medium" onSelect={() => setRemoveId(id)}>{t("Remove member")}</DropdownMenuItem></DropdownMenuContent></DropdownMenu>}
          </div>
        </li>;
      })}
    </ul>}

    {/* Collapsible Historical Members Section — Strictly separated from Active Members */}
    <div className="pt-2 border-t border-border/70">
      <button
        type="button"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        aria-expanded={showHistory}
        onClick={() => setShowHistory(v => !v)}
      >
        {showHistory ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
        <History className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{language === "vi" ? "Lịch sử thành viên" : "Member history"}</span>
      </button>

      {showHistory && (
        <div className="mt-3 space-y-2" role="region" aria-label={language === "vi" ? "Lịch sử thành viên dự án" : "Project member history"}>
          {memberHistory.isLoading ? (
            <p className="text-xs text-muted-foreground">{language === "vi" ? "Đang tải lịch sử thành viên…" : "Loading member history…"}</p>
          ) : memberHistory.isError ? (
            <p className="text-xs text-muted-foreground">{language === "vi" ? "Không thể tải lịch sử thành viên lúc này." : "Could not load member history right now."}</p>
          ) : !memberHistory.data?.items.length ? (
            <p className="text-xs text-muted-foreground">{language === "vi" ? "Chưa có thành viên nào rời dự án hoặc kết thúc cộng tác." : "No former members recorded for this project."}</p>
          ) : (
            <ul className="space-y-2" role="list">
              {memberHistory.data.items.map(former => (
                <li key={former.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">{former.fullName}</span>
                      <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                        {former.status === "LEFT"
                          ? language === "vi" ? "Đã rời nhóm" : "Left project"
                          : language === "vi" ? "Đã kết thúc cộng tác" : "Collaboration ended"}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground tabular-nums">
                      {new Date(former.joinedAt).toLocaleDateString(language === "vi" ? "vi-VN" : "en-US")} – {new Date(former.endedAt).toLocaleDateString(language === "vi" ? "vi-VN" : "en-US")}
                    </p>
                  </div>
                  <Link
                    to={`/projects/${encodeURIComponent(projectId)}?tab=contributions`}
                    className="text-xs font-medium text-primary hover:underline shrink-0"
                  >
                    {language === "vi" ? "Xem đóng góp" : "View contributions"}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>

    <Dialog open={canManage && Boolean(cancelId)} onOpenChange={next => { if (!next && !cancel.isPending) setCancelId(null); }}><DialogContent closeLabel={t("Close")} data-no-i18n><DialogHeader><DialogTitle>{t("Cancel this invitation?")}</DialogTitle><DialogDescription>{t("The recipient will no longer be able to join with this invitation.")}</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" disabled={cancel.isPending} onClick={() => setCancelId(null)}>{t("Keep invitation")}</Button><Button type="button" variant="destructive" disabled={cancel.isPending} onClick={() => { if (cancelId) void cancel.mutateAsync(cancelId).then(() => { setCancelId(null); toast.success(t("Invitation cancelled")); }).catch(() => toast.error(t("Could not cancel invitation"))); }}>{t("Cancel invitation")}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={canManage && Boolean(removeId)} onOpenChange={next => { if (!next && !remove.isPending) { setRemoveId(null); setRemoveReason(""); } }}>
      <DialogContent closeLabel={t("Close")} data-no-i18n>
        <DialogHeader>
          <DialogTitle>
            {language === "vi" ? "Kết thúc cộng tác?" : "End collaboration?"}
          </DialogTitle>
          <DialogDescription>
            {language === "vi"
              ? "Thành viên này sẽ không còn quyền truy cập dự án. Những đóng góp trước đây vẫn được bảo toàn theo hồ sơ nghiên cứu."
              : "This member will lose access to the project workspace. Previously recorded contributions remain preserved."}
          </DialogDescription>
        </DialogHeader>

        {/* Live Offboarding Impact Summary (from real DB counts, non-blocking on load failure) */}
        <div className="rounded-lg border border-border/80 bg-muted/25 px-3.5 py-2.5 text-xs space-y-1.5" role="region" aria-label={language === "vi" ? "Tóm tắt ảnh hưởng" : "Impact summary"}>
          {memberImpact.isLoading ? (
            <p className="text-muted-foreground">{language === "vi" ? "Đang kiểm tra công việc và phân công liên quan…" : "Checking affected work and assignments…"}</p>
          ) : memberImpact.isError ? (
            <p className="text-muted-foreground">
              {language === "vi"
                ? "Không thể tải số liệu ảnh hưởng lúc này. Bạn vẫn có thể kết thúc cộng tác an toàn."
                : "Impact summary is temporarily unavailable. You can still end collaboration safely."}
            </p>
          ) : memberImpact.data ? (
            <ul className="space-y-1 text-muted-foreground list-disc pl-4">
              <li>
                {language === "vi"
                  ? `Công việc cần phân công lại: ${memberImpact.data.unfinishedTasks}`
                  : `Unfinished tasks to reassign: ${memberImpact.data.unfinishedTasks}`}
              </li>
              <li>
                {language === "vi"
                  ? `Phân công đánh giá tài liệu cần xử lý: ${memberImpact.data.activeScreeningAssignments}`
                  : `Active screening assignments to handle: ${memberImpact.data.activeScreeningAssignments}`}
              </li>
              <li>
                {language === "vi"
                  ? `Nội dung ghi nhận công lao & tác giả liên quan: ${memberImpact.data.pendingContributionAcknowledgements + memberImpact.data.manuscriptAttributions}`
                  : `Related contribution & authorship items: ${memberImpact.data.pendingContributionAcknowledgements + memberImpact.data.manuscriptAttributions}`}
              </li>
              {memberImpact.data.openDisputes > 0 ? (
                <li className="text-foreground font-medium">
                  {language === "vi"
                    ? `Tranh chấp đang mở (sẽ được giữ nguyên): ${memberImpact.data.openDisputes}`
                    : `Open disputes (will remain preserved): ${memberImpact.data.openDisputes}`}
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>

        <div className="space-y-1.5 py-1">
          <Label htmlFor="remove-member-reason" className="text-xs font-medium">
            {language === "vi" ? "Lý do kết thúc cộng tác (tùy chọn)" : "Reason for ending collaboration (optional)"}
          </Label>
          <Input
            id="remove-member-reason"
            placeholder={language === "vi" ? "VD: Thay đổi phân công nhóm hoặc thành viên chuyển hướng đề tài" : "e.g., Team scope change or member moved to another topic"}
            value={removeReason}
            onChange={e => setRemoveReason(e.target.value)}
            maxLength={500}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={remove.isPending} onClick={() => { setRemoveId(null); setRemoveReason(""); }}>
            {language === "vi" ? "Hủy" : t("Cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            onClick={async () => {
              if (!removeId) return;
              try {
                const res = await remove.mutateAsync({ memberId: removeId, reason: removeReason.trim() || undefined });
                const unassignedCount = res?.offboardingSummary?.unassignedTaskCount ?? 0;
                if (unassignedCount > 0) {
                  toast.success(
                    language === "vi"
                      ? `Đã kết thúc cộng tác. Có ${unassignedCount} công việc cần phân công lại.`
                      : `Collaboration ended. ${unassignedCount} task(s) need reassignment.`,
                    {
                      action: {
                        label: language === "vi" ? "Xem công việc" : "View tasks",
                        onClick: () => navigate(`/projects/${encodeURIComponent(projectId)}?tab=tasks&assignee=unassigned`),
                      },
                    },
                  );
                } else {
                  toast.success(
                    language === "vi"
                      ? "Đã kết thúc cộng tác. Lịch sử đóng góp vẫn được bảo toàn."
                      : "Collaboration ended. Contribution history is preserved.",
                  );
                }
                setRemoveId(null);
                setRemoveReason("");
              } catch {
                toast.error(t("Failed to remove member"));
              }
            }}
          >
            {remove.isPending
              ? language === "vi" ? "Đang xử lý…" : t("Removing...")
              : language === "vi" ? "Kết thúc cộng tác" : "End collaboration"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={canManage && Boolean(transfer)} onOpenChange={next => { if (!next && !transferOwnership.isPending) setTransfer(null); }}><DialogContent closeLabel={t("Close")} data-no-i18n><DialogHeader><DialogTitle>{t("Transfer project ownership?")}</DialogTitle><DialogDescription>{transfer ? t("{{name}} will become the project owner. You will become a regular member and lose owner-only controls.", { name: transfer.name }) : null}</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" disabled={transferOwnership.isPending} onClick={() => setTransfer(null)}>{t("Cancel")}</Button><Button type="button" disabled={transferOwnership.isPending} onClick={async () => { if (!transfer) return; try { await transferOwnership.mutateAsync(transfer.id); toast.success(t("Ownership transferred")); setTransfer(null); } catch { toast.error(t("Could not transfer ownership")); } }}>{t(transferOwnership.isPending ? "Transferring…" : "Transfer ownership")}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
