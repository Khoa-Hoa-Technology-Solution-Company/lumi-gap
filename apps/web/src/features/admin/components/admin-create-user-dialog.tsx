import { useState, type FormEvent } from "react";
import type { CreateAdminUserResponse } from "@trend/shared-types";
import { AlertTriangle, CheckCircle2, Mail, RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  useCreateAdminUser,
  useInviteAdminUser,
  useResendUserInvitation,
} from "../hooks/use-admin-users";
import { apiErrorMessage, deliveryStatusLabel } from "./admin-user-labels";

type CreationMode = "USER" | "ADMIN";

export function AdminCreateUserDialog({
  open,
  onOpenChange,
  onCreatedSelectUser,
  isVi,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreatedSelectUser?: (userId: string) => void;
  isVi: boolean;
}) {
  const createUser = useCreateAdminUser();
  const inviteAdmin = useInviteAdminUser();
  const resendInvitation = useResendUserInvitation();

  const [mode, setMode] = useState<CreationMode>("USER");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [institution, setInstitution] = useState("");
  const [reason, setReason] = useState("");
  const [sendInvite, setSendInvite] = useState(true);
  const [outcome, setOutcome] = useState<CreateAdminUserResponse | null>(null);

  const locale: "vi" | "en" = isVi ? "vi" : "en";
  const busy = createUser.isPending || inviteAdmin.isPending;

  const resetForm = () => {
    setMode("USER");
    setFullName("");
    setEmail("");
    setInstitution("");
    setReason("");
    setSendInvite(true);
    setOutcome(null);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanInstitution = institution.trim() || undefined;
    const cleanReason = reason.trim();

    try {
      let result: CreateAdminUserResponse;
      if (mode === "ADMIN") {
        result = await inviteAdmin.mutateAsync({
          fullName: cleanName,
          email: cleanEmail,
          institution: cleanInstitution,
          reason: cleanReason,
          locale,
        });
      } else {
        result = await createUser.mutateAsync({
          fullName: cleanName,
          email: cleanEmail,
          institution: cleanInstitution,
          role: "USER",
          sendInvite,
          locale,
        });
      }

      const delivery = result.invitation?.deliveryStatus;
      if (delivery === "FAILED") {
        toast.warning(
          isVi
            ? "Đã tạo tài khoản, nhưng gửi email lời mời thất bại. Bạn có thể gửi lại ngay mà không tạo trùng tài khoản."
            : "Account created, but sending the invitation email failed. You can resend it safely without creating a duplicate.",
        );
      } else if (delivery === "DISABLED") {
        toast.warning(
          isVi
            ? "Đã tạo tài khoản. Chế độ gửi email đang tắt nên thư mời chưa được gửi."
            : "Account created. Email delivery is disabled so no email was dispatched.",
        );
      } else if (delivery === "SENT") {
        toast.success(
          mode === "ADMIN"
            ? isVi
              ? "Đã tạo lời mời quản trị viên và chuyển thư mời tới nhà cung cấp email."
              : "Admin invitation created and accepted by the mail relay."
            : isVi
              ? "Đã tạo tài khoản và chuyển lời mời kích hoạt tới nhà cung cấp email."
              : "Account created and activation invitation accepted by the mail relay.",
        );
      } else {
        toast.success(
          isVi
            ? "Đã tạo tài khoản (chưa gửi email lời mời). Người dùng chưa thể đăng nhập cho đến khi kích hoạt."
            : "Account created without sending an invite. The user cannot sign in until activated.",
        );
      }
      setOutcome(result);
    } catch (error) {
      toast.error(apiErrorMessage(error, isVi ? "Không thể tạo tài khoản." : "Failed to create account."));
    }
  };

  const handleResendAfterFailure = async () => {
    if (!outcome || resendInvitation.isPending) return;
    try {
      const updatedInv = await resendInvitation.mutateAsync({ id: outcome.user.id, locale });
      setOutcome((prev) => (prev ? { ...prev, invitation: updatedInv } : prev));
      if (updatedInv.deliveryStatus === "SENT") {
        toast.success(isVi ? "Nhà cung cấp email đã tiếp nhận lời mời mới." : "New invitation accepted by mail relay.");
      } else if (updatedInv.deliveryStatus === "DISABLED") {
        toast.warning(isVi ? "Chế độ gửi email đang tắt." : "Email delivery is currently disabled.");
      } else {
        toast.error(isVi ? "Gửi lại email vẫn thất bại." : "Resending invitation email still failed.");
      }
    } catch (error) {
      toast.error(apiErrorMessage(error, isVi ? "Không thể gửi lại lời mời." : "Unable to resend invitation."));
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="border-b pb-3 text-left">
          <DialogTitle className="text-lg font-semibold">
            {outcome
              ? isVi ? "Kết quả tạo tài khoản & lời mời" : "Account & invitation status"
              : mode === "ADMIN"
                ? isVi ? "Mời quản trị viên mới" : "Invite new administrator"
                : isVi ? "Tạo tài khoản người dùng nghiên cứu" : "Create research user account"}
          </DialogTitle>
          <DialogDescription className="text-xs leading-5">
            {outcome
              ? isVi
                ? "Trạng thái thực tế của tài khoản và quá trình chuyển phát thư mời."
                : "Actual account creation and email delivery outcome."
              : isVi
                ? "LumiGap không tạo mật khẩu ngẫu nhiên ẩn và không gửi mật khẩu qua email. Người nhận sẽ tự xác minh email và thiết lập mật khẩu riêng."
                : "LumiGap never generates hidden passwords or emails plaintext passwords. Recipients verify their mailbox and set their own password."}
          </DialogDescription>
        </DialogHeader>

        {outcome ? (
          <div className="space-y-4 py-1">
            <div className="rounded-xl border bg-muted/20 p-4 text-sm">
              <div className="font-semibold text-foreground">{outcome.user.fullName}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">{outcome.user.email}</div>
              <div className="mt-3 flex items-center gap-2 text-xs">
                {outcome.invitation?.deliveryStatus === "SENT" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <span className="font-medium">
                  {deliveryStatusLabel(outcome.invitation?.deliveryStatus, isVi)}
                </span>
              </div>
              {outcome.invitation?.lastDeliveryError && (
                <p className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900 dark:text-amber-200">
                  {outcome.invitation.lastDeliveryError}
                </p>
              )}
              {outcome.invitation?.intendedRole === "ADMIN" && (
                <p className="mt-2.5 text-xs leading-5 text-muted-foreground">
                  {isVi
                    ? "Quyền quản trị chưa được kích hoạt ngay. Sau khi người được mời xác minh email và đặt mật khẩu, quản trị viên cần xác nhận nâng quyền lần cuối trong chi tiết tài khoản."
                    : "Admin access is not active yet. After the invitee verifies their email and sets a password, an admin must confirm elevation in the user detail panel."}
                </p>
              )}
            </div>

            <DialogFooter className="gap-2 border-t pt-4 sm:justify-between">
              <div className="flex flex-wrap gap-2">
                {outcome.invitation && outcome.invitation.deliveryStatus !== "SENT" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={resendInvitation.isPending}
                    onClick={() => void handleResendAfterFailure()}
                  >
                    <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${resendInvitation.isPending ? "animate-spin" : ""}`} />
                    {isVi ? "Gửi lại lời mời" : "Resend invitation"}
                  </Button>
                )}
                {onCreatedSelectUser && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const createdId = outcome.user.id;
                      handleClose(false);
                      onCreatedSelectUser(createdId);
                    }}
                  >
                    {isVi ? "Mở chi tiết tài khoản" : "Open user details"}
                  </Button>
                )}
              </div>
              <Button type="button" onClick={() => handleClose(false)}>
                {isVi ? "Đóng" : "Close"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/25 p-1" role="radiogroup" aria-label={isVi ? "Mục đích tạo tài khoản" : "Account purpose"}>
              <button
                type="button"
                role="radio"
                aria-checked={mode === "USER"}
                onClick={() => setMode("USER")}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === "USER"
                    ? "bg-background text-foreground shadow-sm ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{isVi ? "Người dùng nghiên cứu" : "Research user"}</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === "ADMIN"}
                onClick={() => setMode("ADMIN")}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === "ADMIN"
                    ? "bg-background text-foreground shadow-sm ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{isVi ? "Mời quản trị viên" : "Invite administrator"}</span>
              </button>
            </div>

            {mode === "ADMIN" ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs leading-5 text-amber-900 dark:text-amber-200">
                {isVi
                  ? "Quy trình bảo mật 2 bước: Người được mời sẽ nhận email xác minh & thiết lập mật khẩu trước. Quyền quản trị chỉ được cấp sau khi quản trị viên xác nhận nâng quyền và ghi nhật ký kiểm toán."
                  : "Two-step audited workflow: The invitee verifies their email and sets a password first. Admin access is granted only after an authorized administrator confirms elevation."}
              </div>
            ) : (
              <div className="rounded-lg border bg-muted/20 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground">
                {isVi
                  ? "Tài khoản mới không tự động xác minh hồ sơ học thuật hay quyền giảng viên. Người dùng sẽ nhận liên kết một lần để xác minh email và tự đặt mật khẩu."
                  : "New accounts are not automatically academically verified or granted mentor rights. The user receives a single-use link to verify email and set their password."}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="create-user-fullname" className="text-sm font-medium">
                {isVi ? "Họ và tên" : "Full name"} <span className="text-destructive">*</span>
              </label>
              <Input
                id="create-user-fullname"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nguyễn Văn A"
                required
                maxLength={120}
                autoComplete="name"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="create-user-email" className="text-sm font-medium">
                Email <span className="text-destructive">*</span>
              </label>
              <Input
                id="create-user-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nguyenvana@example.edu.vn"
                required
                maxLength={320}
                autoComplete="email"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="create-user-institution" className="text-sm font-medium">
                {isVi ? "Trường / Viện / Đơn vị" : "Institution / organization"}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  ({isVi ? "tùy chọn" : "optional"})
                </span>
              </label>
              <Input
                id="create-user-institution"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="FPT University"
                maxLength={300}
                autoComplete="organization"
              />
            </div>

            {mode === "ADMIN" ? (
              <div className="space-y-1.5">
                <label htmlFor="invite-admin-reason" className="text-sm font-medium">
                  {isVi ? "Lý do cấp quyền quản trị" : "Reason for administrator access"}{" "}
                  <span className="text-destructive">*</span>
                </label>
                <textarea
                  id="invite-admin-reason"
                  required
                  minLength={3}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    isVi
                      ? "Ví dụ: Phụ trách vận hành kiểm duyệt và xác minh hồ sơ giảng viên học kỳ Spring 2026"
                      : "e.g. Operations lead for academic verification and moderation"
                  }
                  className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
                <p className="text-[11px] text-muted-foreground">
                  {isVi ? "Tối thiểu 3 ký tự. Được lưu bắt buộc trong nhật ký kiểm toán." : "Minimum 3 characters. Required in audit log."}
                </p>
              </div>
            ) : (
              <label className="flex cursor-pointer select-none items-center gap-2.5 pt-1 text-sm font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={sendInvite}
                  onChange={(e) => setSendInvite(e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span>{isVi ? "Gửi email lời mời kích hoạt & thiết lập mật khẩu ngay" : "Send activation & password setup email now"}</span>
              </label>
            )}

            <DialogFooter className="gap-2 border-t pt-4 sm:justify-end">
              <Button type="button" variant="outline" onClick={() => handleClose(false)} disabled={busy}>
                {isVi ? "Hủy" : "Cancel"}
              </Button>
              <Button
                type="submit"
                disabled={busy || !fullName.trim() || !email.trim() || (mode === "ADMIN" && reason.trim().length < 3)}
              >
                {busy
                  ? isVi ? "Đang xử lý…" : "Submitting…"
                  : mode === "ADMIN"
                    ? isVi ? "Gửi lời mời quản trị viên" : "Send admin invitation"
                    : sendInvite
                      ? isVi ? "Tạo tài khoản và gửi lời mời" : "Create account & send invite"
                      : isVi ? "Tạo tài khoản (chưa gửi lời mời)" : "Create account without invite"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
