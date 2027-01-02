import { InvitationConversationShortcut } from "./invitation-conversation-shortcut";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  MentorCapacity,
  MentorshipEmailDeliveryStatus,
  MentorshipRequest,
  NeedScopeConfirmation,
} from "@trend/shared-types";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Loader2,
  Mail,
  MailX,
  MoreHorizontal,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { formatDateShort, personInitials } from "./mentorship-dossier-helpers";

export function formatEmailDeliveryMeta(
  status: MentorshipEmailDeliveryStatus | undefined,
  isVi: boolean,
): {
  label: string;
  tone: "sent" | "pending" | "failed" | "muted";
  icon: "mail" | "clock" | "alert" | "off";
} {
  switch (status) {
    case "SENT":
      return {
        label: isVi ? "Email đã gửi" : "Email sent",
        tone: "sent",
        icon: "mail",
      };
    case "PENDING":
    case "SENDING":
      return {
        label: isVi ? "Đang gửi email" : "Sending email",
        tone: "pending",
        icon: "clock",
      };
    case "FAILED":
    case "UNCERTAIN":
      return {
        label: isVi ? "Chưa gửi được email" : "Email not delivered",
        tone: "failed",
        icon: "alert",
      };
    case "SKIPPED":
    case "DISABLED":
    default:
      return {
        label: isVi ? "Không gửi email" : "Email not sent",
        tone: "muted",
        icon: "off",
      };
  }
}

export function EmailDeliveryStatusBadge({
  status,
}: {
  status?: MentorshipEmailDeliveryStatus;
}) {
  const { language } = useI18n();
  const isVi = language === "vi";
  const meta = formatEmailDeliveryMeta(status, isVi);

  const toneClass =
    meta.tone === "sent"
      ? "text-muted-foreground"
      : meta.tone === "pending"
        ? "text-amber-700 dark:text-amber-300"
        : meta.tone === "failed"
          ? "text-destructive"
          : "text-muted-foreground/80";

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[13px] ${toneClass}`}
      data-email-delivery-status={status ?? "NONE"}
    >
      {meta.icon === "mail" && <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {meta.icon === "clock" && <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {meta.icon === "alert" && <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {meta.icon === "off" && <MailX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{meta.label}</span>
    </span>
  );
}

export function MentorCapacityOverviewCard({
  capacity,
  canInvite = false,
  onInviteClick,
  showInviteButton = true,
  children,
}: {
  capacity: MentorCapacity;
  canInvite?: boolean;
  onInviteClick?: () => void;
  showInviteButton?: boolean;
  children?: React.ReactNode;
}) {
  const { language } = useI18n();
  const isVi = language === "vi";
  const max = Math.max(1, capacity.maximum || 2);
  const activePct = Math.min(100, (capacity.active / max) * 100);
  const pendingPct = Math.min(100 - activePct, (capacity.pendingOutgoing / max) * 100);
  const isFull = capacity.remaining <= 0;

  const fullReason = capacity.overCapacity
    ? isVi
      ? "Dự án hiện có các bản ghi cũ vượt giới hạn 2 suất. Dữ liệu hiện có vẫn được giữ nguyên; hãy thu hồi lời mời đang chờ hoặc kết thúc hướng dẫn trước khi mời thêm."
      : "Existing legacy records exceed the 2-slot limit and are preserved safely. Withdraw a pending invitation or end an active mentorship before inviting another lecturer."
    : capacity.active >= max
      ? isVi
        ? "Đã đủ 2 giảng viên đang hướng dẫn. Kết thúc một quan hệ hướng dẫn hiện tại nếu muốn mời thêm."
        : "Two active mentors are assigned. End a current mentorship before sending another invitation."
      : isVi
        ? "Đã dùng hết 2 suất (đang hướng dẫn và chờ phản hồi). Thu hồi lời mời đang chờ hoặc chờ phản hồi trước khi mời thêm."
        : "All 2 mentorship slots are in use (active and pending). Withdraw a pending invitation or wait for a response before inviting another lecturer.";

  return (
    <section
      aria-label={isVi ? "Người hướng dẫn" : "Supervisors"}
      className="rounded-2xl border border-border/80 bg-card px-5 py-5 sm:px-6"
      data-testid="mentor-capacity-card"
      data-no-i18n
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[17px] font-semibold tracking-tight text-foreground">
          {isVi ? "Người hướng dẫn" : "Supervisors"}
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] text-muted-foreground">
            {isVi ? `Tối đa ${max} người` : `Up to ${max} mentors`}
          </span>
          {showInviteButton && canInvite && onInviteClick ? (
            <Button
              type="button"
              size="sm"
              variant={isFull ? "secondary" : "default"}
              disabled={isFull}
              title={isFull ? fullReason : undefined}
              onClick={onInviteClick}
              className="h-8 gap-1.5 text-xs"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isVi ? "Mời giảng viên" : "Invite lecturer"}</span>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-4">
        <div className="min-w-0">
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground" data-testid="capacity-active-value">
            {capacity.active}/{max}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {isVi ? "Đang hướng dẫn" : "Active"}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground" data-testid="capacity-pending-value">
            {capacity.pendingOutgoing}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {isVi ? "Chờ phản hồi" : "Pending"}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground" data-testid="capacity-remaining-value">
            {capacity.remaining}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {isVi ? "Còn có thể mời" : "Available to invite"}
          </p>
        </div>
      </div>

      <div
        className="mt-4 flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={isVi ? "Sức chứa người hướng dẫn" : "Mentor capacity"}
        aria-valuenow={Math.min(max, capacity.used)}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        {activePct > 0 ? (
          <div
            className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
            style={{ width: `${activePct}%` }}
          />
        ) : null}
        {pendingPct > 0 ? (
          <div
            className="h-full bg-amber-600 dark:bg-amber-500 transition-all duration-300"
            style={{ width: `${pendingPct}%` }}
          />
        ) : null}
      </div>

      {isFull ? (
        <p role="status" className="mt-3 text-xs leading-5 text-muted-foreground">
          {fullReason}
        </p>
      ) : null}

      {children ? <div className="mt-5 border-t border-border/60 pt-5">{children}</div> : null}
    </section>
  );
}

export function PendingInvitationCard({
  item,
  onView,
  onConversation,
  onWithdraw,
}: {
  item: MentorshipRequest;
  onView: (item: MentorshipRequest) => void;
  onConversation?: (item: MentorshipRequest) => void;
  onWithdraw?: (item: MentorshipRequest) => void;
}) {
  const { language } = useI18n();
  const isVi = language === "vi";
  const sentDate = formatDateShort(item.createdAt);
  const deadlineDate = item.expiresAt ? formatDateShort(item.expiresAt) : null;
  const institutionLine = item.mentorUser.institutionName || item.mentorUser.positionTitle || "";

  return (
    <article
      className="rounded-2xl border border-border/80 bg-card px-5 py-4 transition-colors hover:border-border"
      data-testid={`pending-invitation-card-${item.id}`}
      data-no-i18n
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted/80 text-[13px] font-semibold text-foreground/80"
            aria-hidden="true"
          >
            <AvatarImage src={item.mentorUser.avatarUrl} fallback={personInitials(item.mentorUser.fullName)} />
          </div>

          <div className="min-w-0 flex-1">
            <Link
              target="_blank"
              rel="noopener noreferrer"
              to={`/academics/${encodeURIComponent(item.mentorUser._id)}`}
              className="block break-words text-[15px] font-semibold leading-snug text-foreground hover:text-primary hover:underline"
            >
              {item.mentorUser.fullName}
            </Link>
            {institutionLine ? (
              <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                {institutionLine}
              </p>
            ) : null}
            <p className="mt-1 text-[12.5px] font-medium text-amber-700 dark:text-amber-400">
              {isVi ? "Chờ giảng viên phản hồi" : "Awaiting lecturer response"}
            </p>
          </div>
        </div>

        {item.actions.cancel && onWithdraw ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={
                  isVi
                    ? `Thao tác lời mời gửi ${item.mentorUser.fullName}`
                    : `Actions for invitation to ${item.mentorUser.fullName}`
                }
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => onWithdraw(item)}
              >
                {isVi ? "Thu hồi lời mời" : "Withdraw invitation"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <dl className="mt-3.5 space-y-1.5 text-[13px]">
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{isVi ? "Ngày gửi" : "Sent on"}</dt>
          <dd className="font-medium tabular-nums text-foreground">{sentDate}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{isVi ? "Hạn phản hồi" : "Response deadline"}</dt>
          <dd className="font-medium tabular-nums text-foreground">
            {deadlineDate ?? (isVi ? "Không đặt hạn" : "No deadline")}
          </dd>
        </div>
      </dl>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
        {item.emailDelivery ? (
          <EmailDeliveryStatusBadge status={item.emailDelivery.status} />
        ) : (
          <span className="text-xs text-muted-foreground">
            {isVi ? "Lời mời chính thức" : "Official invitation"}
          </span>
        )}

        <button
          type="button"
          onClick={() => onView(item)}
          className="text-[13.5px] font-semibold text-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded"
        >
          {isVi ? "Xem lời mời" : "View invitation"}
        </button>
      </div>
      {onConversation && <InvitationConversationShortcut item={item} onOpen={() => onConversation(item)} />}
    </article>
  );
}

export function WithdrawInvitationDialog({
  item,
  open,
  onOpenChange,
  onWithdrawn,
}: {
  item: MentorshipRequest | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onWithdrawn?: (updated: MentorshipRequest) => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const userId = useAuthStore(s => s.user?.id);
  const cache = useQueryClient();
  const [note, setNote] = useState("");

  const isLecturerProposal = item?.direction === "LECTURER_TO_PROJECT";
  const emailAlreadySent =
    item?.emailDelivery?.status === "SENT" ||
    item?.emailDelivery?.status === "SENDING" ||
    item?.emailDelivery?.status === "UNCERTAIN";

  const mutation = useMutation({
    mutationFn: async () => {
      if (!item || useAuthStore.getState().user?.id !== userId) {
        throw new Error("Your account changed. Reopen the invitation before continuing.");
      }
      return academicSupportApi.respond(item, "cancel", note.trim());
    },
    onSuccess: async (updated: MentorshipRequest) => {
      if (useAuthStore.getState().user?.id !== userId) return;
      setNote("");
      await Promise.all(
        ["academic-support", "mentor-workspace", "notifications", "projects", "home-research"].map(
          group => cache.invalidateQueries({ queryKey: [group] }),
        ),
      );
      toast.success(
        isLecturerProposal
          ? isVi
            ? "Đã rút đề nghị hướng dẫn."
            : "Mentorship proposal withdrawn."
          : isVi
            ? "Đã thu hồi lời mời hướng dẫn."
            : "Mentorship invitation withdrawn.",
      );
      onWithdrawn?.(updated);
      onOpenChange(false);
    },
  });

  if (!item) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!mutation.isPending) {
          if (!next) {
            setNote("");
            mutation.reset();
          }
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-no-i18n>
        <DialogHeader className="text-left space-y-1.5">
          <DialogTitle className="text-base font-semibold">
            {isLecturerProposal
              ? isVi
                ? "Rút đề nghị hướng dẫn?"
                : "Withdraw mentorship proposal?"
              : t("supervisor.withdrawConfirmTitle")}
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-5">
            {isLecturerProposal
              ? isVi
                ? "Nhóm nghiên cứu sẽ không thể chấp nhận đề nghị này nữa. Đề nghị vẫn được lưu trong lịch sử."
                : "The research team will no longer be able to accept this proposal. The record will remain in history."
              : isVi
                ? `${item.mentorUser.fullName} sẽ không thể chấp nhận lời mời này nữa. Hệ thống sẽ gửi thông báo cho giảng viên${emailAlreadySent ? " kèm email ngắn" : ""}, bản ghi vẫn được giữ trong lịch sử và suất mời được giải phóng ngay.`
                : `${item.mentorUser.fullName} will no longer be able to accept this invitation. They will be notified${emailAlreadySent ? " with a brief email" : ""}, the record stays in project history, and the slot is released immediately.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 pt-1">
          <label
            htmlFor="withdraw-invitation-note"
            className="block text-xs font-medium text-foreground"
          >
            {isVi
              ? "Lời nhắn cho giảng viên (không bắt buộc)"
              : "Message for the lecturer (optional)"}
          </label>
          <textarea
            id="withdraw-invitation-note"
            rows={3}
            maxLength={1000}
            disabled={mutation.isPending}
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={
              isVi
                ? "Ví dụ: Nhóm đang điều chỉnh lại phạm vi đề tài và sẽ liên hệ lại sau..."
                : "Optional note (e.g., adjusting project scope before re-inviting)..."
            }
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-5 placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {mutation.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {t(mentorshipError(mutation.error))}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={mutation.isPending}
            onClick={() => onOpenChange(false)}
          >
            {isLecturerProposal
              ? isVi
                ? "Giữ đề nghị"
                : "Keep proposal"
              : t("supervisor.withdrawKeep")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {t("supervisor.withdrawConfirm")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DeclineInvitationDialog({
  item,
  open,
  onOpenChange,
  onDeclined,
}: {
  item: MentorshipRequest | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeclined?: (updated: MentorshipRequest) => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const userId = useAuthStore(s => s.user?.id);
  const cache = useQueryClient();
  const [note, setNote] = useState("");

  const isLecturerProposal = item?.direction === "LECTURER_TO_PROJECT";
  const projectTitle =
    item?.dossier?.project.details?.discoveryTitle ||
    item?.dossier?.project.title ||
    item?.project?.discoveryTitle ||
    item?.project?.title ||
    (isVi ? "dự án này" : "this project");

  const mutation = useMutation({
    mutationFn: async () => {
      if (!item || useAuthStore.getState().user?.id !== userId) {
        throw new Error("Your account changed. Reopen the invitation before continuing.");
      }
      return academicSupportApi.respond(item, "decline", note.trim());
    },
    onSuccess: async (updated: MentorshipRequest) => {
      if (useAuthStore.getState().user?.id !== userId) return;
      setNote("");
      await Promise.all(
        ["academic-support", "mentor-workspace", "notifications", "projects", "home-research"].map(
          group => cache.invalidateQueries({ queryKey: [group] }),
        ),
      );
      toast.success(
        isLecturerProposal
          ? isVi
            ? "Đã từ chối đề nghị hướng dẫn."
            : "Mentorship proposal declined."
          : isVi
            ? "Đã từ chối lời mời hướng dẫn."
            : "Mentorship invitation declined.",
      );
      onDeclined?.(updated);
      onOpenChange(false);
    },
  });

  if (!item) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!mutation.isPending) {
          if (!next) {
            setNote("");
            mutation.reset();
          }
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-no-i18n>
        <DialogHeader className="text-left space-y-1.5">
          <DialogTitle className="text-base font-semibold">
            {isLecturerProposal
              ? isVi
                ? "Từ chối đề nghị hướng dẫn?"
                : "Decline mentorship proposal?"
              : isVi
                ? "Từ chối lời mời hướng dẫn?"
                : "Decline mentorship invitation?"}
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-5">
            {isLecturerProposal
              ? isVi
                ? `Đề nghị hướng dẫn từ ${item.mentorUser.fullName} sẽ được đóng và giảng viên sẽ nhận thông báo. Bản ghi này vẫn được lưu trong lịch sử dự án.`
                : `The mentorship proposal from ${item.mentorUser.fullName} will be closed and the lecturer will be notified. This record remains in project history.`
              : isVi
                ? `Lời mời từ nhóm "${projectTitle}" sẽ được đóng và hệ thống gửi thông báo cho nhóm. Suất mời của nhóm được giải phóng ngay, còn bản ghi này vẫn lưu trong lịch sử.`
                : `The invitation from "${projectTitle}" will be closed and the team will be notified. Their invitation slot is released immediately while this record remains in history.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 pt-1">
          <label
            htmlFor="decline-invitation-note"
            className="block text-xs font-medium text-foreground"
          >
            {isLecturerProposal
              ? isVi
                ? "Lời nhắn cho giảng viên (không bắt buộc)"
                : "Note for the lecturer (optional)"
              : isVi
                ? "Lời nhắn cho nhóm nghiên cứu (không bắt buộc)"
                : "Note for the research team (optional)"}
          </label>
          <textarea
            id="decline-invitation-note"
            rows={3}
            maxLength={1000}
            disabled={mutation.isPending}
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={
              isLecturerProposal
                ? isVi
                  ? "Ví dụ: Nhóm đã có cố vấn phụ trách hướng này trong học kỳ hiện tại..."
                  : "Optional note (e.g., we already have an advisor covering this area)..."
                : isVi
                  ? "Ví dụ: Hiện tại tôi đã kín lịch hướng dẫn trong học kỳ này..."
                  : "Optional note (e.g., currently at mentoring capacity this term)..."
            }
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-5 placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {mutation.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {t(mentorshipError(mutation.error))}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={mutation.isPending}
            onClick={() => onOpenChange(false)}
          >
            {isVi ? "Quay lại" : "Cancel"}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {isVi ? "Xác nhận từ chối" : "Confirm decline"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AcceptInvitationDialog({
  item,
  open,
  onOpenChange,
  onConflict,
  onReturnToScope,
  needConfirmations = [],
  totalScopeTopics = 0,
  onAccepted,
}: {
  item: MentorshipRequest | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConflict: () => void;
  onReturnToScope?: () => void;
  needConfirmations?: NeedScopeConfirmation[];
  totalScopeTopics?: number;
  onAccepted?: (updated: MentorshipRequest) => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const userId = useAuthStore(s => s.user?.id);
  const cache = useQueryClient();
  const [note, setNote] = useState("");
  const lock = useRef(false);

  const isLecturerProposal = item?.direction === "LECTURER_TO_PROJECT";
  const projectTitle =
    item?.dossier?.project.details?.discoveryTitle ||
    item?.dossier?.project.title ||
    item?.project?.discoveryTitle ||
    item?.project?.title ||
    (isVi ? "dự án này" : "this project");

  const canSupportCount = needConfirmations.filter(c => c.response === "CAN_SUPPORT").length;
  const needsDiscussionCount = needConfirmations.filter(c => c.response === "NEEDS_DISCUSSION").length;
  const outsideScopeCount = needConfirmations.filter(c => c.response === "OUTSIDE_SCOPE").length;
  const answeredCount = needConfirmations.length;
  const unansweredCount = Math.max(0, totalScopeTopics - answeredCount);
  const requiresScopeSelection = !isLecturerProposal && totalScopeTopics > 0;
  const missingScopeSelection = requiresScopeSelection && unansweredCount > 0;
  const allOutsideScope =
    requiresScopeSelection &&
    unansweredCount === 0 &&
    canSupportCount === 0 &&
    needsDiscussionCount === 0 &&
    outsideScopeCount > 0;
  const acceptBlocked = missingScopeSelection || allOutsideScope;

  const mutation = useMutation({
    mutationFn: async () => {
      if (!item || useAuthStore.getState().user?.id !== userId) {
        throw new Error("Your account changed. Reopen the invitation before continuing.");
      }
      return needConfirmations.length
        ? academicSupportApi.respond(item, "accept", note.trim(), needConfirmations)
        : academicSupportApi.respond(item, "accept", note.trim());
    },
    onError: error => {
      if (useAuthStore.getState().user?.id !== userId) return;
      if ((error as { response?: { status?: number } })?.response?.status === 409) {
        // The viewer will show the refreshed terms. Keep the draft note for the next confirmation.
        mutation.reset();
        onConflict();
      }
    },
    onSuccess: async (updated: MentorshipRequest) => {
      if (useAuthStore.getState().user?.id !== userId) return;
      setNote("");
      await Promise.all(
        ["academic-support", "mentor-workspace", "notifications", "projects", "home-research"].map(
          group => cache.invalidateQueries({ queryKey: [group] }),
        ),
      );
      toast.success(
        isLecturerProposal
          ? isVi
            ? "Đã chấp nhận đề nghị hướng dẫn."
            : "Mentorship proposal accepted."
          : isVi
            ? "Đã xác nhận nhận hướng dẫn dự án."
            : "Supervision accepted.",
      );
      onAccepted?.(updated);
      onOpenChange(false);
    },
    onSettled: () => {
      lock.current = false;
    },
  });

  const handleConfirm = () => {
    if (lock.current || mutation.isPending || acceptBlocked) return;
    lock.current = true;
    mutation.mutate();
  };

  if (!item) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!mutation.isPending && !lock.current) {
          if (!next) {
            setNote("");
            mutation.reset();
          }
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-no-i18n>
        <DialogHeader className="text-left space-y-1.5">
          <DialogTitle className="text-base font-semibold">
            {isLecturerProposal
              ? isVi
                ? "Chấp nhận đề nghị hướng dẫn?"
                : "Accept mentorship proposal?"
              : isVi
                ? "Xác nhận nhận hướng dẫn?"
                : "Confirm supervision acceptance?"}
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-5">
            {isLecturerProposal
              ? isVi
                ? `${item.mentorUser.fullName} sẽ trở thành cố vấn của dự án theo phạm vi đã nêu và chính sách quyền truy cập hiện tại.`
                : `${item.mentorUser.fullName} will join your project as a mentor under the stated support scope and access policy.`
              : isVi
                ? `Bạn sẽ tham gia dự án "${projectTitle}" với vai trò cố vấn, có kênh trao đổi riêng với nhóm và nhận yêu cầu góp ý bản thảo.`
                : `You will join "${projectTitle}" as an advisor with a dedicated mentoring channel and receive feedback requests.`}
          </DialogDescription>
        </DialogHeader>

        {requiresScopeSelection ? (
          missingScopeSelection ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <p>
                {answeredCount === 0
                  ? t("supervisor.scopeNoneSelected", { total: totalScopeTopics })
                  : t("supervisor.scopeIncomplete", { answered: answeredCount, total: totalScopeTopics, remaining: unansweredCount })}
              </p>
            </div>
          ) : allOutsideScope ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <p>
                {t("supervisor.scopeAllOutside", { total: totalScopeTopics })}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5 rounded-lg border border-border/80 bg-muted/35 px-3 py-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>
                  {isVi
                    ? `Phạm vi hỗ trợ đã chọn (${answeredCount}/${totalScopeTopics})`
                    : `Selected support scope (${answeredCount}/${totalScopeTopics})`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {canSupportCount > 0 ? (
                  <span className="inline-flex items-center rounded-md bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    {isVi ? `Có thể hỗ trợ: ${canSupportCount}` : `Can support: ${canSupportCount}`}
                  </span>
                ) : null}
                {needsDiscussionCount > 0 ? (
                  <span className="inline-flex items-center rounded-md bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    {isVi ? `Cần trao đổi: ${needsDiscussionCount}` : `Needs discussion: ${needsDiscussionCount}`}
                  </span>
                ) : null}
                {outsideScopeCount > 0 ? (
                  <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {isVi ? `Ngoài phạm vi: ${outsideScopeCount}` : `Outside scope: ${outsideScopeCount}`}
                  </span>
                ) : null}
              </div>
            </div>
          )
        ) : null}

        {!acceptBlocked ? (
          <div className="space-y-2 pt-1">
            <label
              htmlFor="accept-invitation-note"
              className="block text-xs font-medium text-foreground"
            >
              {isLecturerProposal
                ? isVi
                  ? "Lời nhắn cho giảng viên (không bắt buộc)"
                  : "Note for the lecturer (optional)"
                : isVi
                  ? "Lời nhắn chào nhóm (không bắt buộc)"
                  : "Welcome note for the team (optional)"}
            </label>
            <textarea
              id="accept-invitation-note"
              rows={2}
              maxLength={1000}
              disabled={mutation.isPending}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder={
                isLecturerProposal
                  ? isVi
                    ? "Ví dụ: Cảm ơn thầy/cô đã đồng hành cùng nhóm..."
                    : "Optional note (e.g., thank you for mentoring our team)..."
                  : isVi
                    ? "Ví dụ: Nhóm gửi trước đề cương chi tiết trong kênh trao đổi nhé..."
                    : "Optional note (e.g., please share your outline in our mentoring chat)..."
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-5 placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {mutation.isError ? (
              <p role="alert" className="text-xs text-destructive">
                {t(mentorshipError(mutation.error))}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button
            type="button"
            variant={acceptBlocked ? "default" : "outline"}
            size="sm"
            disabled={mutation.isPending}
            onClick={() => {
              if (acceptBlocked && onReturnToScope) {
                onReturnToScope();
              } else {
                onOpenChange(false);
              }
            }}
          >
            {acceptBlocked
              ? t("supervisor.scopeGoBack")
              : isVi
                ? "Quay lại"
                : "Cancel"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={acceptBlocked ? "outline" : "default"}
            disabled={mutation.isPending || acceptBlocked}
            onClick={handleConfirm}
          >
            {mutation.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {isLecturerProposal
              ? isVi
                ? "Xác nhận chấp nhận"
                : "Confirm acceptance"
              : isVi
                ? "Xác nhận nhận hướng dẫn"
                : "Confirm acceptance"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
