import type {
  AccountInvitationDeliveryStatus,
  AccountInvitationStatus,
  AccountStatus,
  AdminAcademicRole,
  AdminLogicalSessionStatus,
  AdminUserActivationState,
  SystemRole,
} from "@trend/shared-types";
import type { AxiosError } from "axios";

export function apiErrorMessage(err: unknown, fallback: string): string {
  const ax = err as AxiosError<{ error?: { message?: string } }>;
  return ax?.response?.data?.error?.message ?? fallback;
}

export function formatAdminDate(value: string | undefined, isVi: boolean, emptyLabel?: string): string {
  if (!value) return emptyLabel ?? (isVi ? "Chưa có" : "Not yet");
  return new Intl.DateTimeFormat(isVi ? "vi-VN" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function systemRoleLabel(role: SystemRole, isVi: boolean): string {
  return role === "ADMIN" ? (isVi ? "Quản trị viên" : "Administrator") : isVi ? "Người dùng" : "User";
}

export function academicRoleLabel(role: AdminAcademicRole | "UNSPECIFIED" | undefined, isVi: boolean): string {
  switch (role) {
    case "STUDENT":
      return isVi ? "Sinh viên" : "Student";
    case "LECTURER":
      return isVi ? "Giảng viên" : "Lecturer";
    case "RESEARCHER":
      return isVi ? "Nhà nghiên cứu" : "Researcher";
    default:
      return isVi ? "Chưa khai báo" : "Unspecified";
  }
}

export function accountStatusLabel(status: AccountStatus, isVi: boolean): string {
  switch (status) {
    case "ACTIVE":
      return isVi ? "Đang hoạt động" : "Active";
    case "SUSPENDED":
      return isVi ? "Tạm khóa" : "Suspended";
    case "DISABLED":
      return isVi ? "Vô hiệu hóa" : "Disabled";
  }
}

export function verificationStatusLabel(status: string | undefined, isVi: boolean): string {
  switch (status) {
    case "VERIFIED":
      return isVi ? "Đã xác minh" : "Verified";
    case "PENDING":
      return isVi ? "Đang chờ duyệt" : "Pending review";
    case "NEEDS_MORE_INFORMATION":
      return isVi ? "Cần bổ sung" : "Needs info";
    case "REJECTED":
      return isVi ? "Chưa chấp nhận" : "Rejected";
    case "SELF_DECLARED":
      return isVi ? "Tự khai báo" : "Self-declared";
    case "EXPIRED":
      return isVi ? "Hết hạn" : "Expired";
    case "INVALIDATED":
      return isVi ? "Không còn hiệu lực" : "Invalidated";
    case "NOT_SUBMITTED":
    case "UNVERIFIED":
    default:
      return isVi ? "Chưa gửi" : "Not submitted";
  }
}

export function activationStateLabel(state: AdminUserActivationState | undefined, isVi: boolean): string {
  switch (state) {
    case "ACTIVATED":
      return isVi ? "Đã kích hoạt" : "Activated";
    case "INVITED_PENDING":
      return isVi ? "Chờ kích hoạt" : "Pending activation";
    case "AWAITING_ADMIN_CONFIRMATION":
      return isVi ? "Chờ xác nhận nâng quyền" : "Awaiting admin confirmation";
    case "INVITATION_EXPIRED":
      return isVi ? "Lời mời hết hạn" : "Invitation expired";
    case "INVITATION_REVOKED":
      return isVi ? "Lời mời đã thu hồi" : "Invitation revoked";
    default:
      return isVi ? "Chưa gửi lời mời" : "Not invited";
  }
}

export function invitationStatusLabel(status: AccountInvitationStatus | undefined, isVi: boolean): string {
  switch (status) {
    case "PENDING":
      return isVi ? "Đang chờ chấp nhận" : "Pending acceptance";
    case "AWAITING_ADMIN_CONFIRMATION":
      return isVi ? "Đã kích hoạt · Chờ xác nhận quyền" : "Activated · Awaiting confirmation";
    case "COMPLETED":
      return isVi ? "Đã hoàn tất" : "Completed";
    case "EXPIRED":
      return isVi ? "Hết hạn" : "Expired";
    case "REVOKED":
      return isVi ? "Đã thu hồi" : "Revoked";
    default:
      return isVi ? "Không có" : "None";
  }
}

export function deliveryStatusLabel(status: AccountInvitationDeliveryStatus | "PENDING" | undefined, isVi: boolean): string {
  switch (status) {
    case "SENT":
      return isVi ? "Nhà cung cấp email đã tiếp nhận gửi" : "Accepted by mail relay";
    case "FAILED":
      return isVi ? "Gửi email thất bại" : "Email delivery failed";
    case "DISABLED":
      return isVi ? "Chế độ gửi email đang tắt" : "Email delivery disabled";
    case "PENDING":
      return isVi ? "Đang chờ gửi" : "Queued";
    case "NOT_SENT":
    default:
      return isVi ? "Chưa gửi email" : "Not sent";
  }
}

export function sessionStatusLabel(status: AdminLogicalSessionStatus, isVi: boolean): string {
  switch (status) {
    case "ACTIVE":
      return isVi ? "Còn hiệu lực" : "Active";
    case "LOGGED_OUT":
      return isVi ? "Đã đăng xuất" : "Signed out";
    case "EXPIRED":
      return isVi ? "Đã hết hạn" : "Expired";
    case "REVOKED_BY_ADMIN":
      return isVi ? "Quản trị viên thu hồi" : "Revoked by admin";
    case "TERMINATED_SECURITY":
      return isVi ? "Chấm dứt vì bảo mật" : "Ended for security";
  }
}

export function revocationReasonLabel(reason: string | undefined, isVi: boolean): string | undefined {
  if (!reason) return undefined;
  const map: Record<string, [string, string]> = {
    LOGOUT: ["Người dùng đăng xuất", "User signed out"],
    ADMIN_REVOKED: ["Quản trị viên thu hồi toàn bộ phiên", "Admin revoked all sessions"],
    ADMIN_SESSION_REVOKED: ["Quản trị viên thu hồi phiên", "Admin revoked session"],
    SYSTEM_ROLE_CHANGED: ["Thay đổi vai trò hệ thống", "System role changed"],
    EMAIL_CHANGED_BY_ADMIN: ["Cập nhật địa chỉ email chính", "Primary email changed"],
    PASSWORD_RESET: ["Đặt lại mật khẩu", "Password reset"],
    PASSWORD_CHANGED: ["Đổi mật khẩu", "Password changed"],
    REUSE_DETECTED: ["Phát hiện tái sử dụng refresh token", "Refresh token reuse detected"],
    SUSPENDED: ["Tài khoản bị tạm khóa", "Account suspended"],
    DISABLED: ["Tài khoản bị vô hiệu hóa", "Account disabled"],
    ACCOUNT_ACTIVATED: ["Hoàn tất kích hoạt tài khoản", "Account activated"],
    UNTRUSTED_PRE_VERIFICATION_REVOKED: ["Thu hồi phiên trước khi xác minh", "Pre-verification session revoked"],
  };
  const pair = map[reason];
  return pair ? (isVi ? pair[0] : pair[1]) : reason;
}

export function capabilityLabel(cap: string, isVi: boolean): string {
  const map: Record<string, [string, string]> = {
    BASIC_RESEARCH: ["Nghiên cứu cơ bản", "Basic research"],
    RESEARCH_SUPPORT: ["Hỗ trợ nghiên cứu", "Research support"],
    STRUCTURED_REVIEW: ["Phản biện có cấu trúc", "Structured review"],
    GAP_VALIDATION: ["Thẩm định khoảng trống", "Gap validation"],
    CREATE_RESEARCH_PROJECT: ["Tạo dự án nghiên cứu", "Create research project"],
    APPROVE_ACADEMIC_CONTRIBUTION: ["Xác nhận đóng góp học thuật", "Approve academic contribution"],
    MENTOR_PROJECT: ["Hướng dẫn dự án", "Mentor project"],
    REVIEW_ARTIFACT: ["Phản biện học thuật", "Review artifact"],
    MANAGE_SYSTEM: ["Quản trị hệ thống", "System administration"],
  };
  const pair = map[cap];
  return pair ? (isVi ? pair[0] : pair[1]) : cap;
}

export function auditActionLabel(actionName: string, isVi: boolean): string {
  const map: Record<string, [string, string]> = {
    "admin.user.created": ["Tạo tài khoản mới", "Account created by admin"],
    ADMIN_INVITATION_CREATED: ["Gửi lời mời quản trị viên", "Administrator invitation created"],
    ADMIN_INVITATION_REVOKED: ["Thu hồi lời mời quản trị viên", "Administrator invitation revoked"],
    "admin.invitation.resent": ["Gửi lại lời mời kích hoạt", "Activation invitation resent"],
    "admin.invitation.revoked": ["Thu hồi lời mời kích hoạt", "Activation invitation revoked"],
    ACCOUNT_ACTIVATED: ["Người dùng hoàn tất kích hoạt tài khoản", "Account activated by user"],
    ACCOUNT_CREATED: ["Đăng ký tài khoản", "Account registered"],
    ADMIN_ROLE_GRANTED: ["Cấp quyền quản trị viên", "Administrator role granted"],
    ADMIN_ROLE_REVOKED: ["Thu hồi quyền quản trị viên", "Administrator role revoked"],
    "admin.system_role.updated": ["Cập nhật vai trò hệ thống", "System role updated"],
    "admin.user.suspended": ["Tạm khóa tài khoản", "Account suspended"],
    "admin.user.disabled": ["Vô hiệu hóa tài khoản", "Account disabled"],
    "admin.user.restored": ["Khôi phục tài khoản", "Account restored"],
    "admin.account_status.updated": ["Cập nhật trạng thái tài khoản", "Account status updated"],
    "admin.user.updated": ["Cập nhật thông tin tài khoản", "Account details updated"],
    "admin.user.email_change_requested": ["Yêu cầu thay đổi email chính", "Primary email change requested"],
    EMAIL_CHANGED_VERIFIED: ["Xác nhận thay đổi email chính", "Primary email change verified"],
    "admin.user.password_reset_sent": ["Gửi email đặt lại mật khẩu", "Password reset email triggered"],
    "admin.user.email_verification_sent": ["Gửi lại email xác minh", "Verification email triggered"],
    "admin.session.revoked": ["Thu hồi một phiên đăng nhập", "Single session revoked"],
    "admin.sessions.revoked": ["Thu hồi toàn bộ phiên đăng nhập", "All sessions revoked"],
    "auth.password_reset.requested": ["Yêu cầu đặt lại mật khẩu", "Password reset requested"],
    "auth.password_reset.completed": ["Hoàn tất đặt lại mật khẩu", "Password reset completed"],
    "auth.password.changed": ["Người dùng đổi mật khẩu", "Password changed"],
    "auth.password.set": ["Người dùng thiết lập mật khẩu", "Password set"],
    "auth.refresh.reuse_detected": ["Cảnh báo tái sử dụng refresh token", "Refresh token reuse detected"],
    EMAIL_VERIFIED: ["Xác minh địa chỉ email", "Email verified"],
    IDENTITY_LINKED: ["Liên kết đăng nhập Google", "Google identity linked"],
    "academic_profile.cover.updated": ["Cập nhật ảnh bìa hồ sơ học thuật", "Academic profile cover updated"],
    "academic_profile.cover.removed": ["Xóa ảnh bìa hồ sơ học thuật", "Academic profile cover removed"],
    "academic_profile.avatar.updated": ["Cập nhật ảnh đại diện học thuật", "Academic profile avatar updated"],
    "academic_profile.avatar.removed": ["Xóa ảnh đại diện học thuật", "Academic profile avatar removed"],
    "academic_profile.updated": ["Cập nhật hồ sơ học thuật", "Academic profile updated"],
  };
  const pair = map[actionName];
  if (pair) return isVi ? pair[0] : pair[1];
  const humanized = actionName
    .replace(/[._-]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return humanized ? humanized.charAt(0).toUpperCase() + humanized.slice(1).toLowerCase() : actionName;
}
