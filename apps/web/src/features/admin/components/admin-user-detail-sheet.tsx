import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { SystemRole } from "@trend/shared-types";
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Ban,
  CircleOff,
  Clock3,
  Edit3,
  ExternalLink,
  GraduationCap,
  KeyRound,
  Laptop2,
  Mail,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { combineAcademicBio } from "@/features/academic-profile/utils/academic-bio";
import {
  useAdminUser,
  useAdminUserAuditLogs,
  useAdminUserSessions,
  useResendUserInvitation,
  useUpdateAdminUser,
} from "../hooks/use-admin-users";
import { AdminEmptyPanel, AdminErrorPanel, AdminPaginationBar } from "./admin-state-panels";
import { AdminStatusBadge } from "./admin-status-badge";
import type { AdminUserActionState } from "./admin-user-action-dialogs";
import {
  academicRoleLabel,
  accountStatusLabel,
  activationStateLabel,
  apiErrorMessage,
  auditActionLabel,
  capabilityLabel,
  deliveryStatusLabel,
  formatAdminDate,
  invitationStatusLabel,
  revocationReasonLabel,
  sessionStatusLabel,
  systemRoleLabel,
  verificationStatusLabel,
} from "./admin-user-labels";

export type UserDetailTab = "overview" | "academic" | "security" | "sessions" | "audit";

export function isValidUserDetailTab(value: string | null): value is UserDetailTab {
  return value === "overview" || value === "academic" || value === "security" || value === "sessions" || value === "audit";
}

const SELECT_CLASS =
  "h-9 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function AdminUserDetailSheet({
  userId,
  open,
  activeTab,
  onTabChange,
  onOpenChange,
  actorId,
  actorRole,
  onAction,
  isVi,
}: {
  userId?: string;
  open: boolean;
  activeTab: UserDetailTab;
  onTabChange: (tab: UserDetailTab) => void;
  onOpenChange: (open: boolean) => void;
  actorId?: string;
  actorRole?: SystemRole;
  onAction: (action: AdminUserActionState) => void;
  isVi: boolean;
}) {
  const { data: user, isLoading, isError, refetch } = useAdminUser(userId);
  const updateUser = useUpdateAdminUser();
  const resendInvitation = useResendUserInvitation();

  const [editing, setEditing] = useState(false);
  const [nextRole, setNextRole] = useState<SystemRole>("USER");
  const [sessionScope, setSessionScope] = useState<"active" | "history" | "all">("active");
  const [sessionPage, setSessionPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);

  const sessionsQuery = useAdminUserSessions(
    userId,
    { scope: sessionScope, page: sessionPage, pageSize: 10 },
    open && activeTab === "sessions",
  );
  const auditQuery = useAdminUserAuditLogs(
    userId,
    { page: auditPage, pageSize: 15 },
    open && activeTab === "audit",
  );

  useEffect(() => {
    setEditing(false);
    setSessionScope("active");
    setSessionPage(1);
    setAuditPage(1);
  }, [userId]);

  useEffect(() => {
    if (user) setNextRole(user.role);
  }, [user]);

  const canManage = user ? user.id !== actorId && actorRole === "ADMIN" : false;
  const academicBio = combineAcademicBio(user?.academicProfile?.headline, user?.academicProfile?.biography);
  const locale: "vi" | "en" = isVi ? "vi" : "en";

  const handleEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;
    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("fullName") || "").trim();
    const institutionRaw = String(form.get("institution") || "").trim();
    const institution = institutionRaw || null;

    const patch: { fullName?: string; institution?: string | null } = {};
    if (fullName !== user.fullName) patch.fullName = fullName;
    if ((institution ?? null) !== (user.institution ?? null)) patch.institution = institution;

    if (Object.keys(patch).length === 0) {
      setEditing(false);
      return;
    }

    try {
      await updateUser.mutateAsync({ id: user.id, input: patch });
      toast.success(isVi ? "Đã cập nhật thông tin tài khoản." : "Account details updated.");
      setEditing(false);
    } catch (error) {
      toast.error(apiErrorMessage(error, isVi ? "Cập nhật thất bại." : "Failed to update account."));
    }
  };

  const handleResendInvitation = async () => {
    if (!user || resendInvitation.isPending) return;
    try {
      const result = await resendInvitation.mutateAsync({ id: user.id, locale });
      if (result.deliveryStatus === "SENT") {
        toast.success(
          isVi
            ? "Nhà cung cấp email đã tiếp nhận lời mời kích hoạt mới."
            : "New activation invitation accepted by the mail relay.",
        );
      } else if (result.deliveryStatus === "DISABLED") {
        toast.warning(isVi ? "Chế độ gửi email đang tắt nên thư mời chưa được gửi." : "Email delivery is disabled.");
      } else {
        toast.error(
          isVi
            ? `Gửi lại lời mời thất bại: ${result.lastDeliveryError || "lỗi vận chuyển email"}`
            : `Failed to resend invitation: ${result.lastDeliveryError || "mail delivery error"}`,
        );
      }
    } catch (error) {
      toast.error(apiErrorMessage(error, isVi ? "Không thể gửi lại lời mời." : "Unable to resend invitation."));
    }
  };

  const tabs: Array<{ id: UserDetailTab; label: string; icon: typeof UserIcon; badge?: number }> = [
    { id: "overview", label: isVi ? "Tổng quan" : "Overview", icon: UserIcon },
    { id: "academic", label: isVi ? "Hồ sơ học thuật" : "Academic profile", icon: GraduationCap },
    { id: "security", label: isVi ? "Quyền & bảo mật" : "Access & security", icon: Shield },
    {
      id: "sessions",
      label: isVi ? "Phiên đăng nhập" : "Sessions",
      icon: Laptop2,
      badge: user?.sessionSummary?.activeSessionCount,
    },
    { id: "audit", label: isVi ? "Nhật ký" : "Audit log", icon: Activity },
  ];

  const authMethods = user?.authenticationMethods ?? [];
  const isActivated = authMethods.length > 0;
  const hasOpenInvitation = Boolean(
    user?.invitation && (user.invitation.status === "PENDING" || user.invitation.status === "AWAITING_ADMIN_CONFIRMATION"),
  );
  const awaitingAdminConfirmation = user?.invitation?.status === "AWAITING_ADMIN_CONFIRMATION"
    && user.invitation.intendedRole === "ADMIN"
    && user.role !== "ADMIN";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-3xl">
        {isLoading ? (
          <div className="space-y-5 p-6">
            <SheetTitle className="sr-only">{isVi ? "Chi tiết người dùng" : "User details"}</SheetTitle>
            <SheetDescription className="sr-only">{isVi ? "Đang tải hồ sơ tài khoản." : "Loading account details."}</SheetDescription>
            <Skeleton className="h-14 w-72" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        ) : isError || !user ? (
          <div className="p-6">
            <SheetTitle className="sr-only">{isVi ? "Chi tiết người dùng" : "User details"}</SheetTitle>
            <SheetDescription className="sr-only">{isVi ? "Lỗi tải hồ sơ tài khoản." : "Error loading account details."}</SheetDescription>
            <AdminErrorPanel
              title={isVi ? "Không thể tải chi tiết người dùng" : "Unable to load user details"}
              onRetry={() => void refetch()}
            />
          </div>
        ) : (
          <>
            <header className="shrink-0 border-b px-6 pt-5 pr-14">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {user.fullName.trim().charAt(0).toUpperCase() || "U"}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <SheetTitle className="truncate">{user.fullName}</SheetTitle>
                    <AdminStatusBadge status={user.accountStatus} />
                    <Badge variant="secondary">{systemRoleLabel(user.role, isVi)}</Badge>
                    {awaitingAdminConfirmation && (
                      <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200">
                        {isVi ? "Chờ xác nhận ADMIN" : "Awaiting ADMIN confirmation"}
                      </Badge>
                    )}
                  </div>
                  <SheetDescription className="mt-1 truncate">{user.email}</SheetDescription>
                </div>
              </div>

              <nav
                role="tablist"
                aria-label={isVi ? "Các mục chi tiết tài khoản" : "Account detail sections"}
                className="mt-4 -mb-px flex gap-1 overflow-x-auto"
              >
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onTabChange(tab.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tab.label}</span>
                      {typeof tab.badge === "number" && (
                        <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-foreground">
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6">
              {activeTab === "overview" && (
                <div className="space-y-6">
                  {awaitingAdminConfirmation && canManage && (
                    <div className="flex flex-col gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                          <ShieldCheck className="h-4 w-4" />
                          <span>{isVi ? "Lời mời quản trị viên đang chờ xác nhận nâng quyền" : "Administrator invitation ready for confirmation"}</span>
                        </div>
                        <p className="leading-5 text-amber-900/90 dark:text-amber-200/90">
                          {isVi
                            ? "Người được mời đã xác minh email và thiết lập mật khẩu. Xác nhận nâng quyền để kích hoạt vai trò Quản trị viên."
                            : "The invitee has verified their email and set credentials. Confirm elevation to grant Administrator privileges."}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button size="sm" onClick={() => onAction({ kind: "confirmAdmin", user })}>
                          {isVi ? "Xác nhận cấp quyền" : "Confirm promotion"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => onAction({ kind: "revokeInvitation", user })}>
                          {isVi ? "Thu hồi lời mời" : "Revoke"}
                        </Button>
                      </div>
                    </div>
                  )}

                  {user.invitation && !awaitingAdminConfirmation && user.invitation.status !== "COMPLETED" && (
                    <div className="rounded-xl border bg-muted/20 p-4 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                            <Mail className="h-4 w-4 text-muted-foreground" />
                            <span>
                              {user.invitation.intendedRole === "ADMIN"
                                ? isVi ? "Lời mời quản trị viên" : "Administrator invitation"
                                : isVi ? "Lời mời kích hoạt tài khoản" : "Account activation invitation"}
                            </span>
                            <Badge variant="outline">{invitationStatusLabel(user.invitation.status, isVi)}</Badge>
                          </div>
                          <p className="text-muted-foreground">
                            {isVi ? "Trạng thái gửi email:" : "Email delivery:"}{" "}
                            <strong className="font-medium text-foreground">
                              {deliveryStatusLabel(user.invitation.deliveryStatus, isVi)}
                            </strong>
                            {user.invitation.lastSentAt
                              ? ` · ${formatAdminDate(user.invitation.lastSentAt, isVi)}`
                              : ""}
                          </p>
                          {user.invitation.expiresAt && user.invitation.status === "PENDING" && (
                            <p className="text-muted-foreground">
                              {isVi ? "Hết hạn:" : "Expires:"} {formatAdminDate(user.invitation.expiresAt, isVi)}
                            </p>
                          )}
                          {user.invitation.lastDeliveryError && (
                            <p className="mt-1 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-amber-900 dark:text-amber-200">
                              {user.invitation.lastDeliveryError}
                            </p>
                          )}
                        </div>
                        {canManage && !isActivated && user.accountStatus === "ACTIVE" && (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={resendInvitation.isPending}
                              onClick={() => void handleResendInvitation()}
                            >
                              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${resendInvitation.isPending ? "animate-spin" : ""}`} />
                              {isVi ? "Gửi lại lời mời" : "Resend invite"}
                            </Button>
                            {hasOpenInvitation && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={() => onAction({ kind: "revokeInvitation", user })}
                              >
                                {isVi ? "Thu hồi" : "Revoke"}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {user.pendingEmailChange && (
                    <div className="rounded-xl border border-blue-500/30 bg-blue-500/8 p-4 text-xs">
                      <div className="font-semibold text-blue-900 dark:text-blue-200">
                        {isVi ? "Đang chờ xác minh thay đổi email chính" : "Pending primary email change verification"}
                      </div>
                      <p className="mt-1 text-blue-900/85 dark:text-blue-200/85">
                        {isVi ? "Email mới:" : "Pending email:"}{" "}
                        <span className="font-mono font-medium">{user.pendingEmailChange.pendingEmail}</span> ·{" "}
                        {deliveryStatusLabel(user.pendingEmailChange.deliveryStatus, isVi)} ·{" "}
                        {isVi ? "Hết hạn:" : "Expires:"} {formatAdminDate(user.pendingEmailChange.expiresAt, isVi)}
                      </p>
                    </div>
                  )}

                  <section className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold">{isVi ? "Thông tin định danh" : "Identity & account"}</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {isVi ? "Quản lý họ tên, đơn vị và các trạng thái kích hoạt." : "Core account identity and lifecycle summary."}
                        </p>
                      </div>
                      {canManage && !editing && (
                        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                          <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                          {isVi ? "Chỉnh sửa" : "Edit"}
                        </Button>
                      )}
                    </div>

                    {editing ? (
                      <form className="space-y-3 rounded-xl border bg-muted/20 p-4" onSubmit={handleEdit}>
                        <label className="block space-y-1.5 text-sm">
                          <span>{isVi ? "Họ và tên" : "Full name"}</span>
                          <Input name="fullName" defaultValue={user.fullName} required maxLength={120} />
                        </label>
                        <label className="block space-y-1.5 text-sm">
                          <span>{isVi ? "Trường / Viện / Đơn vị" : "Institution"}</span>
                          <Input name="institution" defaultValue={user.institution ?? ""} maxLength={300} />
                        </label>
                        <p className="text-xs text-muted-foreground">
                          {isVi
                            ? "Để đổi địa chỉ email chính an toàn qua xác minh chủ sở hữu, hãy dùng mục Quyền & bảo mật → Yêu cầu đổi email."
                            : "To change the primary email safely with mailbox verification, use Access & security → Request email change."}
                        </p>
                        <div className="flex justify-end gap-2 pt-1">
                          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                            {isVi ? "Hủy" : "Cancel"}
                          </Button>
                          <Button type="submit" disabled={updateUser.isPending}>
                            {updateUser.isPending ? (isVi ? "Đang lưu…" : "Saving…") : isVi ? "Lưu thay đổi" : "Save changes"}
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-xl border p-4 text-sm sm:grid-cols-2">
                        <Detail label={isVi ? "Email chính" : "Primary email"} value={user.email} />
                        <Detail label={isVi ? "Mã tài khoản" : "User ID"} value={user.id} mono />
                        <Detail label={isVi ? "Đơn vị" : "Institution"} value={user.institution || (isVi ? "Chưa cung cấp" : "Not provided")} />
                        <Detail label={isVi ? "Trạng thái kích hoạt" : "Activation state"} value={activationStateLabel(user.activationState, isVi)} />
                        <Detail
                          label={isVi ? "Xác minh email" : "Email verification"}
                          value={
                            user.emailVerifiedAt
                              ? `${isVi ? "Đã xác minh" : "Verified"} (${formatAdminDate(user.emailVerifiedAt, isVi)})`
                              : isVi ? "Chưa xác minh" : "Unverified"
                          }
                        />
                        <Detail
                          label={isVi ? "Phương thức đăng nhập" : "Sign-in methods"}
                          value={
                            user.authenticationMethods.length
                              ? user.authenticationMethods
                                  .map((m) => (m === "GOOGLE" ? "Google" : isVi ? "Mật khẩu" : "Password"))
                                  .join(" · ")
                              : isVi ? "Chưa thiết lập (chưa thể đăng nhập)" : "Not configured (cannot sign in)"
                          }
                        />
                        <Detail label={isVi ? "Ngày tạo" : "Created"} value={formatAdminDate(user.createdAt, isVi)} />
                        <Detail
                          label={isVi ? "Đăng nhập gần nhất" : "Last login"}
                          value={formatAdminDate(user.lastLoginAt, isVi, isVi ? "Chưa từng đăng nhập" : "Never signed in")}
                        />
                      </dl>
                    )}
                  </section>

                  {user.researchActivity && (
                    <section className="space-y-3">
                      <div>
                        <h3 className="text-sm font-semibold">
                          {isVi ? "Tổng hợp hoạt động nghiên cứu (chỉ siêu dữ liệu)" : "Research activity summary (metadata only)"}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {isVi
                            ? "Các dữ liệu nghiên cứu luôn được bảo toàn khi khóa, vô hiệu hóa hoặc thay đổi vai trò."
                            : "Research artifacts and authorship are preserved across suspension, deactivation, and role changes."}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 text-center sm:grid-cols-3">
                        <CompactMetric label={isVi ? "Dự án làm trưởng nhóm" : "Owned projects"} value={user.researchActivity.ownedProjects} />
                        <CompactMetric label={isVi ? "Dự án tham gia" : "Member projects"} value={user.researchActivity.memberProjects} />
                        <CompactMetric label={isVi ? "Hướng dẫn đang mở" : "Active mentorships"} value={user.researchActivity.activeMentorships} />
                        <CompactMetric label={isVi ? "Phân công phản biện" : "Review assignments"} value={user.researchActivity.reviewAssignments} />
                        <CompactMetric label={isVi ? "Lượt chạy AI" : "AI runs"} value={user.researchActivity.aiRuns} />
                        <CompactMetric label={isVi ? "Lượt AI lỗi" : "Failed AI runs"} value={user.researchActivity.failedAiRuns} />
                      </div>
                    </section>
                  )}
                </div>
              )}

              {activeTab === "academic" && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">
                        {isVi ? "Hồ sơ học thuật & xác minh" : "Academic profile & verification"}
                      </h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {isVi
                          ? "Phân biệt rõ thông tin tự khai báo và trạng thái đã xác minh. Xét duyệt giảng viên được thực hiện tại Hàng đợi xác minh."
                          : "Self-declared claims are separated from verified statuses. Formal lecturer review stays in the Academic Verification Queue."}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/academics/${user.id}`} target="_blank" rel="noopener noreferrer">
                          {isVi ? "Hồ sơ công khai" : "Public profile"}
                          <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                        </Link>
                      </Button>
                      <Button variant="outline" size="sm" asChild>
                        <Link to="/admin/academic-verifications">
                          {isVi ? "Hàng đợi xác minh" : "Verification queue"}
                          <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    </div>
                  </div>

                  <dl className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-xl border p-4 text-sm sm:grid-cols-2">
                    <Detail
                      label={isVi ? "Vai trò học thuật (khai báo)" : "Academic role (declared)"}
                      value={academicRoleLabel(user.academicProfile?.academicRole ?? user.academicRole, isVi)}
                    />
                    <Detail
                      label={isVi ? "Chức danh" : "Position"}
                      value={user.academicProfile?.positionTitle || user.primaryPosition || (isVi ? "Chưa cung cấp" : "Not provided")}
                    />
                    <Detail label={isVi ? "Đơn vị" : "Institution"} value={user.institution || (isVi ? "Chưa cung cấp" : "Not provided")} />
                    <Detail label={isVi ? "Khoa / Bộ môn" : "Department"} value={user.academicProfile?.department || (isVi ? "Chưa cung cấp" : "Not provided")} />
                    <Detail
                      label={isVi ? "Trạng thái xác minh hồ sơ" : "Overall verification"}
                      value={verificationStatusLabel(user.academicProfile?.verificationStatus, isVi)}
                    />
                    <Detail
                      label={isVi ? "Xác minh đơn vị" : "Affiliation verification"}
                      value={verificationStatusLabel(user.academicProfile?.affiliationStatus, isVi)}
                    />
                    <Detail
                      label={isVi ? "Xác minh chức danh" : "Position verification"}
                      value={verificationStatusLabel(user.academicProfile?.positionStatus, isVi)}
                    />
                    <Detail
                      label="ORCID"
                      value={verificationStatusLabel(user.academicProfile?.orcidStatus, isVi)}
                    />
                    <Detail
                      label={isVi ? "Email tổ chức" : "Institutional email"}
                      value={user.academicProfile?.institutionalEmail || (isVi ? "Chưa cung cấp" : "Not provided")}
                      hint={user.academicProfile?.institutionalEmailVerifiedAt ? (isVi ? "Đã xác minh" : "Verified") : undefined}
                    />
                    <Detail
                      label={isVi ? "Handle công khai" : "Public handle"}
                      value={user.academicProfile?.publicHandle ? `@${user.academicProfile.publicHandle}` : (isVi ? "Chưa tạo" : "Not created")}
                    />
                  </dl>

                  <section className="space-y-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {isVi ? "Quyền học thuật hiện hiệu lực (Capabilities)" : "Active platform capabilities"}
                    </h4>
                    {user.capabilities.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {user.capabilities.map((cap) => (
                          <Badge key={cap} variant="secondary" className="font-normal">
                            {capabilityLabel(cap, isVi)}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {isVi ? "Chưa có capability đang hiệu lực." : "No active capabilities."}
                      </p>
                    )}
                  </section>

                  {academicBio && (
                    <div className="rounded-xl bg-muted/40 px-4 py-3 text-sm">
                      <div className="text-xs text-muted-foreground">{isVi ? "Tiểu sử học thuật" : "Academic bio"}</div>
                      <p className="mt-1 whitespace-pre-wrap leading-6">{academicBio}</p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "security" && (
                <div className="space-y-6">
                  {/* System Role Management */}
                  <section className="space-y-3 rounded-xl border p-4">
                    <div>
                      <h3 className="text-sm font-semibold">{isVi ? "Vai trò hệ thống" : "System role"}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {isVi
                          ? "Thay đổi vai trò yêu cầu lý do kiểm toán, xác thực lại quản trị viên và sẽ thu hồi toàn bộ phiên cũ."
                          : "Role changes require an audit reason, administrator re-authentication, and immediately revoke active sessions."}
                      </p>
                    </div>

                    {awaitingAdminConfirmation && canManage ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                        <span className="font-medium text-amber-900 dark:text-amber-200">
                          {isVi ? "Lời mời quản trị viên đã sẵn sàng xác nhận nâng quyền." : "Invited administrator has completed activation and awaits confirmation."}
                        </span>
                        <Button size="sm" onClick={() => onAction({ kind: "confirmAdmin", user })}>
                          <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                          {isVi ? "Xác nhận cấp quyền ADMIN" : "Confirm ADMIN promotion"}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <label className="min-w-0 flex-1 space-y-1.5 text-xs font-medium">
                          <span>{isVi ? "Vai trò hệ thống" : "System role"}</span>
                          <select
                            className={`${SELECT_CLASS} w-full`}
                            value={nextRole}
                            onChange={(e) => setNextRole(e.target.value as SystemRole)}
                            disabled={!canManage}
                          >
                            <option value="USER">{systemRoleLabel("USER", isVi)}</option>
                            <option value="ADMIN">{systemRoleLabel("ADMIN", isVi)}</option>
                          </select>
                        </label>
                        {canManage && (
                          <Button
                            variant="outline"
                            disabled={
                              nextRole === user.role
                              || (nextRole === "ADMIN" && (user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt || !isActivated))
                            }
                            onClick={() => onAction({ kind: "role", user, value: nextRole })}
                          >
                            {nextRole === user.role
                              ? isVi ? "Cập nhật vai trò" : "Update role"
                              : nextRole === "ADMIN"
                                ? isVi ? "Cấp quyền quản trị" : "Grant admin role"
                                : isVi ? "Thu hồi quyền quản trị" : "Revoke admin role"}
                          </Button>
                        )}
                      </div>
                    )}

                    {canManage && nextRole === "ADMIN" && user.role !== "ADMIN" && (!user.emailVerifiedAt || !isActivated || user.accountStatus !== "ACTIVE") && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        {isVi
                          ? "Chỉ có thể cấp quyền Quản trị viên khi tài khoản đang hoạt động, đã xác minh email và đã thiết lập phương thức đăng nhập."
                          : "Admin privileges require an active account with verified primary email and configured sign-in credentials."}
                      </p>
                    )}

                    {!canManage && (
                      <p className="text-xs text-muted-foreground">
                        {isVi ? "Không thể tự thay đổi vai trò của chính mình." : "You cannot change your own system role."}
                      </p>
                    )}
                  </section>

                  {/* Account Recovery & Email Actions */}
                  <section className="space-y-3 rounded-xl border p-4">
                    <div>
                      <h3 className="text-sm font-semibold">
                        {isVi ? "Khôi phục tài khoản & quản lý email" : "Account recovery & email identity"}
                      </h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {isVi
                          ? "Quản trị viên không thể xem mật khẩu hoặc token. Mọi thay đổi email và mật khẩu đều xác minh qua hộp thư chủ tài khoản."
                          : "Admins never view passwords or raw tokens. Email and password changes always verify mailbox ownership."}
                      </p>
                    </div>

                    {user.emails?.length > 0 && (
                      <div className="space-y-1.5 rounded-lg bg-muted/25 p-3 text-xs">
                        <div className="font-medium text-muted-foreground">
                          {isVi ? "Địa chỉ email liên kết (UserEmail)" : "Linked email identities"}
                        </div>
                        {user.emails.map((item) => (
                          <div key={item.email} className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-foreground">{item.email}</span>
                            <div className="flex items-center gap-1.5">
                              {item.isPrimary && <Badge variant="secondary" className="text-[10px]">{isVi ? "Chính" : "Primary"}</Badge>}
                              <Badge variant="outline" className="text-[10px]">
                                {item.verifiedAt ? (isVi ? "Đã xác minh" : "Verified") : (isVi ? "Chưa xác minh" : "Unverified")}
                              </Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {canManage && user.accountStatus === "ACTIVE" ? (
                      <div className="flex flex-wrap gap-2">
                        {!isActivated && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={resendInvitation.isPending}
                            onClick={() => void handleResendInvitation()}
                          >
                            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${resendInvitation.isPending ? "animate-spin" : ""}`} />
                            {isVi ? "Gửi lại lời mời kích hoạt" : "Resend activation invite"}
                          </Button>
                        )}
                        {isActivated && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onAction({ kind: "sendPasswordReset", user })}
                          >
                            <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                            {isVi ? "Gửi yêu cầu đặt lại mật khẩu" : "Send password reset"}
                          </Button>
                        )}
                        {isActivated && !user.emailVerifiedAt && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onAction({ kind: "sendEmailVerification", user })}
                          >
                            <Mail className="mr-1.5 h-3.5 w-3.5" />
                            {isVi ? "Gửi lại email xác minh" : "Send email verification"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onAction({ kind: "emailChange", user })}
                        >
                          <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                          {isVi ? "Yêu cầu thay đổi email" : "Request email change"}
                        </Button>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {isVi
                          ? "Các thao tác khôi phục chỉ khả dụng với tài khoản khác đang ở trạng thái hoạt động."
                          : "Recovery actions apply to other active accounts."}
                      </p>
                    )}
                  </section>

                  {/* Account Lifecycle Controls */}
                  <section className="space-y-3 rounded-xl border bg-muted/15 p-4">
                    <div className="flex items-start gap-3">
                      <div className="rounded-md bg-background p-2 text-muted-foreground shadow-sm ring-1 ring-border">
                        {user.accountStatus === "ACTIVE" ? <BadgeCheck className="h-4 w-4 text-emerald-600" /> : <Ban className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold">{isVi ? "Vòng đời tài khoản" : "Account lifecycle"}</h3>
                          <AdminStatusBadge status={user.accountStatus} />
                        </div>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                          {user.accountStatus === "ACTIVE"
                            ? isVi
                              ? "Tài khoản đang hoạt động. Khóa hoặc vô hiệu hóa sẽ thu hồi phiên ngay nhưng giữ nguyên toàn bộ dữ liệu học thuật."
                              : "Account is active. Suspending or disabling revokes sessions while preserving all academic records."
                            : user.accountStatus === "SUSPENDED"
                              ? isVi
                                ? "Tài khoản đang bị tạm khóa đăng nhập; mọi phiên trước đó đã bị thu hồi."
                                : "Sign-in is temporarily suspended and prior sessions have been revoked."
                              : isVi
                                ? "Tài khoản đang bị vô hiệu hóa; dữ liệu nghiên cứu và lịch sử đóng góp vẫn được bảo toàn."
                                : "Account is disabled; research artifacts and contribution history remain preserved."}
                        </p>
                      </div>
                    </div>

                    {user.statusReason && (
                      <div className="rounded-lg bg-background px-3 py-2 text-xs ring-1 ring-border">
                        <span className="font-medium">{isVi ? "Lý do gần nhất:" : "Latest reason:"}</span> {user.statusReason}
                        {user.statusChangedAt && (
                          <div className="mt-1 text-muted-foreground">
                            {formatAdminDate(user.statusChangedAt, isVi)}
                            {user.statusChangedBy ? ` · ${user.statusChangedBy.fullName}` : ""}
                          </div>
                        )}
                      </div>
                    )}

                    {canManage ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {user.accountStatus !== "ACTIVE" && (
                          <Button size="sm" onClick={() => onAction({ kind: "status", user, value: "ACTIVE" })}>
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                            {isVi ? "Khôi phục tài khoản" : "Restore account"}
                          </Button>
                        )}
                        {user.accountStatus !== "SUSPENDED" && (
                          <Button variant="outline" size="sm" onClick={() => onAction({ kind: "status", user, value: "SUSPENDED" })}>
                            <Clock3 className="mr-1.5 h-3.5 w-3.5" />
                            {isVi ? "Tạm khóa" : "Suspend"}
                          </Button>
                        )}
                        {user.accountStatus !== "DISABLED" && (
                          <Button variant="destructive" size="sm" onClick={() => onAction({ kind: "status", user, value: "DISABLED" })}>
                            <CircleOff className="mr-1.5 h-3.5 w-3.5" />
                            {isVi ? "Vô hiệu hóa" : "Disable account"}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {isVi ? "Không thể tự thay đổi trạng thái tài khoản của chính mình." : "You cannot change your own account status."}
                      </p>
                    )}
                  </section>
                </div>
              )}

              {activeTab === "sessions" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <CompactMetric
                      label={isVi ? "Phiên còn hiệu lực" : "Active sessions"}
                      value={sessionsQuery.data?.summary.activeSessionCount ?? user.sessionSummary.activeSessionCount}
                    />
                    <CompactMetric
                      label={isVi ? "Tổng lịch sử phiên" : "Tracked sessions"}
                      value={sessionsQuery.data?.summary.totalSessionCount ?? user.sessionSummary.totalSessionCount}
                    />
                    <div className="col-span-2 rounded-md bg-muted/60 px-3 py-2 text-left sm:col-span-1">
                      <div className="text-[11px] text-muted-foreground">{isVi ? "Đăng nhập gần nhất" : "Last login"}</div>
                      <div className="mt-0.5 truncate text-xs font-semibold">
                        {formatAdminDate(
                          sessionsQuery.data?.summary.lastLoginAt ?? user.lastLoginAt,
                          isVi,
                          isVi ? "Chưa từng đăng nhập" : "Never signed in",
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border bg-muted/25 p-0.5 text-xs">
                      {(["active", "history", "all"] as const).map((scope) => (
                        <button
                          key={scope}
                          type="button"
                          onClick={() => {
                            setSessionScope(scope);
                            setSessionPage(1);
                          }}
                          className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                            sessionScope === scope
                              ? "bg-background text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {scope === "active"
                            ? isVi ? "Còn hiệu lực" : "Active"
                            : scope === "history"
                              ? isVi ? "Lịch sử phiên" : "History"
                              : isVi ? "Tất cả" : "All"}
                        </button>
                      ))}
                    </div>

                    {canManage && (sessionsQuery.data?.summary.activeSessionCount ?? user.sessionSummary.activeSessionCount) > 0 && (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => onAction({ kind: "revokeAllSessions", user })}
                      >
                        <KeyRound className="mr-1.5 h-3.5 w-3.5" />
                        {isVi ? "Thu hồi tất cả phiên" : "Revoke all sessions"}
                      </Button>
                    )}
                  </div>

                  <p className="text-[11.5px] text-muted-foreground">
                    {isVi
                      ? "Mỗi dòng là một phiên đăng nhập (session family); các lượt làm mới token (rotation) được gộp vào cùng phiên. “Còn hiệu lực” nghĩa là phiên chưa hết hạn hoặc thu hồi, không đồng nghĩa đang trực tuyến."
                      : "Each entry is one logical session family; token rotations stay grouped together. “Active” means the session token is valid, not live online presence."}
                  </p>

                  {sessionsQuery.isLoading ? (
                    <div className="space-y-2.5">
                      <Skeleton className="h-20 w-full rounded-xl" />
                      <Skeleton className="h-20 w-full rounded-xl" />
                    </div>
                  ) : sessionsQuery.isError ? (
                    <AdminErrorPanel
                      title={isVi ? "Không thể tải danh sách phiên đăng nhập" : "Unable to load login sessions"}
                      onRetry={() => void sessionsQuery.refetch()}
                      retrying={sessionsQuery.isFetching}
                    />
                  ) : sessionsQuery.data?.data.length ? (
                    <>
                      <div className="divide-y rounded-xl border">
                        {sessionsQuery.data.data.map((session) => (
                          <div key={session.id} className="flex flex-col gap-3 p-3.5 text-sm sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-foreground">
                                  {[session.browser, session.os].filter(Boolean).join(" · ") || (isVi ? "Thiết bị không xác định" : "Unknown device")}
                                </span>
                                {session.device && (
                                  <Badge variant="outline" className="text-[10.5px] font-normal">
                                    {session.device}
                                  </Badge>
                                )}
                                <Badge
                                  variant={session.status === "ACTIVE" ? "default" : "secondary"}
                                  className="text-[10.5px]"
                                >
                                  {sessionStatusLabel(session.status, isVi)}
                                </Badge>
                              </div>

                              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                <span>IP: {session.ipAddress || (isVi ? "Không xác định" : "Unknown")}</span>
                                <span>{isVi ? "Bắt đầu:" : "Started:"} {formatAdminDate(session.startedAt, isVi)}</span>
                                <span>
                                  {isVi ? "Refresh gần nhất:" : "Last token refresh:"}{" "}
                                  {formatAdminDate(session.lastUsedAt, isVi)}
                                </span>
                                {session.status === "ACTIVE" ? (
                                  <span>{isVi ? "Hết hạn:" : "Expires:"} {formatAdminDate(session.expiresAt, isVi)}</span>
                                ) : session.endedAt ? (
                                  <span>{isVi ? "Kết thúc:" : "Ended:"} {formatAdminDate(session.endedAt, isVi)}</span>
                                ) : null}
                                {session.rotationCount > 0 && (
                                  <span className="tabular-nums">
                                    {isVi ? `${session.rotationCount} lượt làm mới token` : `${session.rotationCount} token rotations`}
                                  </span>
                                )}
                              </div>

                              {session.revocationReason && session.status !== "ACTIVE" && (
                                <div className="text-[11.5px] text-muted-foreground">
                                  {isVi ? "Nguyên nhân:" : "Reason:"} {revocationReasonLabel(session.revocationReason, isVi)}
                                </div>
                              )}
                            </div>

                            {canManage && session.status === "ACTIVE" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="shrink-0 text-destructive hover:text-destructive"
                                onClick={() => onAction({ kind: "revokeSingleSession", user, session })}
                              >
                                {isVi ? "Thu hồi phiên" : "Revoke"}
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>

                      {sessionsQuery.data.meta.totalPages > 1 && (
                        <AdminPaginationBar
                          page={sessionsQuery.data.meta.page}
                          totalPages={sessionsQuery.data.meta.totalPages}
                          total={sessionsQuery.data.meta.total}
                          pageSize={sessionsQuery.data.meta.pageSize}
                          onPageChange={setSessionPage}
                          isFetching={sessionsQuery.isFetching}
                          noun={isVi ? "phiên" : "sessions"}
                        />
                      )}
                    </>
                  ) : (
                    <AdminEmptyPanel
                      title={
                        sessionScope === "active"
                          ? isVi
                            ? "Hiện không có phiên đăng nhập còn hiệu lực."
                            : "No active login sessions right now."
                          : isVi
                            ? "Chưa có lịch sử phiên đăng nhập được lưu giữ."
                            : "No session history recorded."
                      }
                      description={
                        sessionScope === "active" && user.lastLoginAt
                          ? isVi
                            ? `Tài khoản đã đăng nhập gần nhất lúc ${formatAdminDate(user.lastLoginAt, isVi)}. Chuyển sang “Lịch sử phiên” để xem các phiên đã đăng xuất, hết hạn hoặc bị thu hồi.`
                            : `Last signed in at ${formatAdminDate(user.lastLoginAt, isVi)}. Switch to “History” to inspect signed-out, expired, or revoked sessions.`
                          : undefined
                      }
                    />
                  )}
                </div>
              )}

              {activeTab === "audit" && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold">
                      {isVi ? "Nhật ký quản trị & sự kiện bảo mật" : "Administrative & security audit log"}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {isVi
                        ? "Ghi nhận các thao tác quản trị và sự kiện bảo mật thực tế của tài khoản. Không hiển thị mật khẩu hay token."
                        : "Recorded administrative and security events for this account. Passwords and tokens are never shown."}
                    </p>
                  </div>

                  {auditQuery.isLoading ? (
                    <div className="space-y-2.5">
                      <Skeleton className="h-16 w-full rounded-xl" />
                      <Skeleton className="h-16 w-full rounded-xl" />
                    </div>
                  ) : auditQuery.isError ? (
                    <AdminErrorPanel
                      title={isVi ? "Không thể tải nhật ký tài khoản" : "Unable to load audit log"}
                      onRetry={() => void auditQuery.refetch()}
                      retrying={auditQuery.isFetching}
                    />
                  ) : auditQuery.data?.data.length ? (
                    <>
                      <div className="divide-y rounded-xl border">
                        {auditQuery.data.data.map((entry) => {
                          const details = (entry.details && typeof entry.details === "object" && !Array.isArray(entry.details))
                            ? (entry.details as Record<string, unknown>)
                            : null;
                          const reasonText = typeof details?.reason === "string" ? details.reason : undefined;
                          const actorIsTarget = entry.user?.id === user.id;
                          const actorKind = !entry.user
                            ? isVi ? "Hệ thống" : "System"
                            : actorIsTarget
                              ? isVi ? "Người dùng" : "User"
                              : isVi ? "Quản trị viên" : "Admin";
                          return (
                            <div key={entry.id} className="space-y-1 p-3.5 text-sm">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium text-foreground">
                                      {auditActionLabel(entry.actionName, isVi)}
                                    </span>
                                    <Badge variant="outline" className="text-[10px] font-normal">
                                      {actorKind}
                                    </Badge>
                                  </div>
                                  <div className="mt-0.5 text-xs text-muted-foreground">
                                    {entry.user
                                      ? `${entry.user.fullName} (${entry.user.email})`
                                      : isVi ? "Hệ thống tự động" : "Automated system"}
                                  </div>
                                </div>
                                <time className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                                  {formatAdminDate(entry.createdAt, isVi)}
                                </time>
                              </div>
                              {reasonText && (
                                <p className="rounded bg-muted/40 px-2.5 py-1.5 text-xs text-foreground/90">
                                  <span className="font-medium text-muted-foreground">{isVi ? "Lý do:" : "Reason:"}</span>{" "}
                                  {reasonText}
                                </p>
                              )}
                              {typeof details?.previous === "string" && typeof details?.next === "string" && (
                                <p className="text-xs text-muted-foreground">
                                  {details.previous} → {details.next}
                                </p>
                              )}
                              {typeof details?.pendingEmail === "string" && (
                                <p className="text-xs text-muted-foreground">
                                  {isVi ? "Email đích:" : "Target email:"} <span className="font-mono">{details.pendingEmail}</span>
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {auditQuery.data.meta.totalPages > 1 && (
                        <AdminPaginationBar
                          page={auditQuery.data.meta.page}
                          totalPages={auditQuery.data.meta.totalPages}
                          total={auditQuery.data.meta.total}
                          pageSize={auditQuery.data.meta.pageSize}
                          onPageChange={setAuditPage}
                          isFetching={auditQuery.isFetching}
                          noun={isVi ? "sự kiện" : "events"}
                        />
                      )}
                    </>
                  ) : (
                    <AdminEmptyPanel
                      title={isVi ? "Chưa có sự kiện nhật ký nào." : "No audit events recorded."}
                    />
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Detail({ label, value, hint, mono = false }: { label: string; value: string; hint?: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`mt-1 break-words font-medium ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
      {hint ? <div className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-400">{hint}</div> : null}
    </div>
  );
}

function CompactMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md bg-muted/60 px-2.5 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-semibold tabular-nums">{value}</div>
    </div>
  );
}

export { AlertTriangle, accountStatusLabel };
