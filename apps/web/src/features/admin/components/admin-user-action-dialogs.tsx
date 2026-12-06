import { useEffect, useState } from "react";
import type { AccountStatus, AdminUserItem, AdminUserSession, SystemRole } from "@trend/shared-types";
import { ShieldAlert } from "lucide-react";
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
import { PasswordInput } from "@/features/auth/components/password-input";
import { systemRoleLabel } from "./admin-user-labels";

export type AdminUserActionState =
  | { kind: "role"; user: AdminUserItem; value: SystemRole }
  | { kind: "confirmAdmin"; user: AdminUserItem }
  | { kind: "status"; user: AdminUserItem; value: AccountStatus }
  | { kind: "revokeAllSessions"; user: AdminUserItem }
  | { kind: "revokeSingleSession"; user: AdminUserItem; session: AdminUserSession }
  | { kind: "revokeInvitation"; user: AdminUserItem }
  | { kind: "emailChange"; user: AdminUserItem }
  | { kind: "sendPasswordReset"; user: AdminUserItem }
  | { kind: "sendEmailVerification"; user: AdminUserItem };

export interface ActionSubmitPayload {
  reason: string;
  confirmPassword?: string;
  confirmEmail?: string;
  newEmail?: string;
}

export function AdminUserActionDialog({
  action,
  actorEmail,
  actorHasPassword,
  pending,
  onClose,
  onSubmit,
  isVi,
}: {
  action?: AdminUserActionState;
  actorEmail?: string;
  actorHasPassword: boolean;
  pending: boolean;
  onClose: () => void;
  onSubmit: (payload: ActionSubmitPayload) => Promise<void>;
  isVi: boolean;
}) {
  const [reason, setReason] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [newEmail, setNewEmail] = useState("");

  useEffect(() => {
    setReason("");
    setConfirmPassword("");
    setConfirmEmail("");
    setNewEmail("");
  }, [action]);

  if (!action) return null;

  const needsReauth = action.kind === "role" || action.kind === "confirmAdmin";
  const needsNewEmail = action.kind === "emailChange";

  const copy = (() => {
    switch (action.kind) {
      case "role":
        return {
          title: isVi ? "Xác nhận thay đổi vai trò hệ thống" : "Confirm system role change",
          description: isVi
            ? `Chuyển ${action.user.fullName} sang ${systemRoleLabel(action.value, true)}. Toàn bộ phiên hiện tại của tài khoản này sẽ bị thu hồi và yêu cầu đăng nhập lại.`
            : `Change ${action.user.fullName} to ${systemRoleLabel(action.value, false)}. Existing sessions will be revoked immediately and require re-sign-in.`,
          cta: isVi ? "Xác nhận đổi vai trò" : "Confirm role change",
          destructive: action.value === "USER",
          impacts: isVi
            ? [
                "Vai trò hệ thống được cập nhật ngay và ghi nhận bắt buộc vào Nhật ký kiểm toán.",
                "Không tự động thay đổi xác minh giảng viên hoặc dữ liệu nghiên cứu.",
              ]
            : [
                "Role changes immediately and is recorded in the mandatory audit log.",
                "Does not alter academic verification or research contributions.",
              ],
        };
      case "confirmAdmin":
        return {
          title: isVi ? "Xác nhận cấp quyền quản trị viên" : "Confirm administrator elevation",
          description: isVi
            ? `${action.user.fullName} đã xác minh email và thiết lập thông tin đăng nhập. Xác nhận hoàn tất cấp quyền Quản trị viên?`
            : `${action.user.fullName} has verified their email and configured sign-in credentials. Confirm granting Administrator role?`,
          cta: isVi ? "Xác nhận cấp quyền ADMIN" : "Grant ADMIN role",
          destructive: false,
          impacts: isVi
            ? [
                "Tài khoản sẽ được nâng lên vai trò ADMIN và ghi nhận ADMIN_ROLE_GRANTED.",
                "Mọi phiên cũ sẽ bị thu hồi để yêu cầu đăng nhập lại với phiên quản trị mới.",
              ]
            : [
                "Account will be promoted to ADMIN with a mandatory ADMIN_ROLE_GRANTED audit entry.",
                "Existing sessions will be revoked so the user must sign in fresh.",
              ],
        };
      case "status":
        if (action.value === "ACTIVE") {
          return {
            title: isVi ? "Khôi phục tài khoản" : "Restore account",
            description: isVi
              ? `Khôi phục quyền đăng nhập cho ${action.user.fullName}.`
              : `Restore sign-in access for ${action.user.fullName}.`,
            cta: isVi ? "Khôi phục tài khoản" : "Restore account",
            destructive: false,
            impacts: isVi
              ? [
                  "Các phiên đã thu hồi trước đó sẽ không tự động mở lại; người dùng phải đăng nhập mới.",
                  "Các quyền/capability bị thu hồi độc lập sẽ không tự cấp lại ngoài chính sách.",
                ]
              : [
                  "Previously revoked sessions stay revoked; the user must sign in again.",
                  "Independently revoked capabilities are not automatically reinstated.",
                ],
          };
        }
        if (action.value === "SUSPENDED") {
          return {
            title: isVi ? "Tạm khóa tài khoản" : "Suspend account",
            description: isVi
              ? `Tạm chặn ${action.user.fullName} truy cập nền tảng.`
              : `Temporarily block ${action.user.fullName} from signing in.`,
            cta: isVi ? "Tạm khóa tài khoản" : "Suspend account",
            destructive: true,
            impacts: isVi
              ? [
                  "Người dùng không thể đăng nhập và toàn bộ phiên đang hiệu lực bị thu hồi ngay.",
                  "Dự án, tài liệu, bản thảo, phản biện và lịch sử đóng góp nghiên cứu được giữ nguyên.",
                ]
              : [
                  "Sign-in is blocked and all active sessions are revoked immediately.",
                  "Projects, manuscripts, reviews, and research contributions remain intact.",
                ],
          };
        }
        return {
          title: isVi ? "Vô hiệu hóa tài khoản" : "Disable account",
          description: isVi
            ? `Vô hiệu hóa tài khoản ${action.user.fullName} cho tới khi quản trị viên chủ động khôi phục.`
            : `Deactivate ${action.user.fullName}'s account until an administrator explicitly restores it.`,
          cta: isVi ? "Vô hiệu hóa tài khoản" : "Disable account",
          destructive: true,
          impacts: isVi
            ? [
                "Thu hồi toàn bộ phiên đăng nhập và chặn đăng nhập mới.",
                "Không xóa dự án, bản thảo, vai trò tác giả, phản biện, tin nhắn hay nhật ký kiểm toán.",
              ]
            : [
                "Revokes all active sessions and blocks future sign-ins.",
                "Preserves projects, authorship, manuscripts, reviews, messages, and audit logs.",
              ],
        };
      case "revokeSingleSession":
        return {
          title: isVi ? "Thu hồi phiên đăng nhập này" : "Revoke this session",
          description: isVi
            ? `Chấm dứt phiên ${action.session.browser || ""} trên ${action.session.os || ""} (${action.session.ipAddress || "—"}) của ${action.user.fullName}. Các phiên khác vẫn hoạt động bình thường.`
            : `Terminate the ${action.session.browser || ""} session on ${action.session.os || ""} (${action.session.ipAddress || "—"}) for ${action.user.fullName}. Other sessions stay active.`,
          cta: isVi ? "Thu hồi phiên" : "Revoke session",
          destructive: true,
          impacts: [],
        };
      case "revokeAllSessions":
        return {
          title: isVi ? "Thu hồi toàn bộ phiên đăng nhập" : "Revoke all active sessions",
          description: isVi
            ? `Đăng xuất ${action.user.fullName} khỏi mọi thiết bị đang còn hiệu lực.`
            : `Sign ${action.user.fullName} out of every active device immediately.`,
          cta: isVi ? "Thu hồi tất cả" : "Revoke all sessions",
          destructive: true,
          impacts: [],
        };
      case "revokeInvitation":
        return {
          title: isVi ? "Thu hồi lời mời tài khoản" : "Revoke account invitation",
          description: isVi
            ? `Vô hiệu hóa liên kết kích hoạt đang mở của ${action.user.fullName}. Liên kết cũ sẽ không thể sử dụng nữa.`
            : `Invalidate the active invitation link for ${action.user.fullName}. Old links will immediately stop working.`,
          cta: isVi ? "Thu hồi lời mời" : "Revoke invitation",
          destructive: true,
          impacts: [],
        };
      case "emailChange":
        return {
          title: isVi ? "Yêu cầu thay đổi địa chỉ email chính" : "Request verified primary email change",
          description: isVi
            ? `Hệ thống sẽ gửi liên kết xác nhận quyền sở hữu tới email mới của ${action.user.fullName}. Email chính chỉ thay đổi và đồng bộ sau khi chủ hộp thư xác nhận.`
            : `A verification link will be sent to the new address for ${action.user.fullName}. The primary email only changes after mailbox ownership is confirmed.`,
          cta: isVi ? "Gửi yêu cầu đổi email" : "Send email change verification",
          destructive: false,
          impacts: isVi
            ? [
                "Không âm thầm ghi đè hay tự xác minh email mới.",
                "Khi xác nhận thành công, đồng bộ cả User và UserEmail, thu hồi phiên cũ và vô hiệu hóa token cũ.",
              ]
            : [
                "Never silently overwrites or auto-verifies the new address.",
                "On confirmation, syncs User and UserEmail atomically, revokes active sessions, and invalidates old tokens.",
              ],
        };
      case "sendPasswordReset":
        return {
          title: isVi ? "Gửi email đặt lại mật khẩu" : "Send password reset email",
          description: isVi
            ? `Gửi liên kết đặt lại mật khẩu một lần (hiệu lực 30 phút) tới ${action.user.email}. Quản trị viên không nhìn thấy mật khẩu hay token.`
            : `Send a single-use password reset link (valid for 30 minutes) to ${action.user.email}. Admins never see passwords or tokens.`,
          cta: isVi ? "Gửi email đặt lại mật khẩu" : "Send reset email",
          destructive: false,
          impacts: [],
        };
      case "sendEmailVerification":
        return {
          title: isVi ? "Gửi lại email xác minh" : "Send verification email",
          description: isVi
            ? `Gửi liên kết xác minh quyền sở hữu hộp thư tới ${action.user.email}.`
            : `Send a mailbox ownership verification link to ${action.user.email}.`,
          cta: isVi ? "Gửi email xác minh" : "Send verification email",
          destructive: false,
          impacts: [],
        };
    }
  })();

  const reauthReady = !needsReauth
    || (actorHasPassword
      ? confirmPassword.length > 0
      : confirmEmail.trim().toLowerCase() === (actorEmail ?? "").trim().toLowerCase());

  const emailReady = !needsNewEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim());
  const canSubmit = !pending && reason.trim().length >= 3 && reauthReady && emailReady;

  return (
    <Dialog open onOpenChange={(nextOpen) => { if (!nextOpen && !pending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription className="leading-5">
            {copy.description}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {copy.impacts.length > 0 && (
            <ul className="space-y-1.5 rounded-lg border bg-muted/25 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground">
              {copy.impacts.map((line) => (
                <li key={line} className="flex gap-2">
                  <span aria-hidden="true">•</span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}

          {needsNewEmail && (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">
                {isVi ? "Địa chỉ email chính mới" : "New primary email address"} <span className="text-destructive">*</span>
              </span>
              <Input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="new.email@university.edu.vn"
                maxLength={320}
                autoFocus
              />
            </label>
          )}

          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">
              {isVi ? "Lý do thực hiện" : "Reason"} <span className="text-destructive">*</span>
            </span>
            <textarea
              className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              placeholder={isVi ? "Nêu rõ lý do thao tác…" : "Explain why this action is needed"}
              autoFocus={!needsNewEmail}
            />
            <span className="block text-[11px] text-muted-foreground">
              {isVi ? "Tối thiểu 3 ký tự. Được lưu bắt buộc trong Audit Log." : "Minimum 3 characters. Stored in the audit log."}
            </span>
          </label>

          {needsReauth && (
            <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/8 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{isVi ? "Xác thực lại quản trị viên" : "Administrator re-authentication"}</span>
              </div>
              {actorHasPassword ? (
                <label className="block space-y-1 text-xs">
                  <span className="text-muted-foreground">
                    {isVi ? "Nhập mật khẩu quản trị viên hiện tại của bạn để xác nhận:" : "Enter your current administrator password to confirm:"}
                  </span>
                  <PasswordInput
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="current-password"
                    maxLength={128}
                  />
                </label>
              ) : (
                <label className="block space-y-1 text-xs">
                  <span className="text-muted-foreground">
                    {isVi
                      ? `Tài khoản quản trị của bạn đăng nhập bằng Google. Nhập lại email (${actorEmail ?? ""}) để xác nhận thao tác nhạy cảm:`
                      : `Your admin account uses Google sign-in. Re-type your email (${actorEmail ?? ""}) to confirm this sensitive action:`}
                  </span>
                  <Input
                    type="email"
                    value={confirmEmail}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                    placeholder={actorEmail ?? ""}
                  />
                </label>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            {isVi ? "Hủy" : "Cancel"}
          </Button>
          <Button
            type="button"
            variant={copy.destructive ? "destructive" : "default"}
            disabled={!canSubmit}
            onClick={() =>
              void onSubmit({
                reason: reason.trim(),
                ...(needsReauth && actorHasPassword ? { confirmPassword } : {}),
                ...(needsReauth && !actorHasPassword ? { confirmEmail: confirmEmail.trim().toLowerCase() } : {}),
                ...(needsNewEmail ? { newEmail: newEmail.trim().toLowerCase() } : {}),
              })
            }
          >
            {pending ? (isVi ? "Đang xử lý…" : "Applying…") : copy.cta}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
