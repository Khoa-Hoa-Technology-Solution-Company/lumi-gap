import { useDeferredValue, useEffect, useState } from "react";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { Link, useSearchParams } from "react-router-dom";
import {
  isAdminSystemRole,
  type AccountStatus,
  type AdminAcademicRole,
  type AdminInvitationFilter,
  type AdminVerificationStatusFilter,
  type SystemRole,
} from "@trend/shared-types";
import {
  ArrowDownUp,
  CheckCircle2,
  CircleOff,
  ExternalLink,
  Eye,
  GraduationCap,
  LockKeyhole,
  MailCheck,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AdminEmptyPanel,
  AdminErrorPanel,
  AdminPaginationBar,
  AdminStatusBadge,
  useAdminUsers,
  useAdminUsersSummary,
  useConfirmAdminInvitation,
  useRequestAdminEmailChange,
  useRevokeSingleUserSession,
  useRevokeUserInvitation,
  useRevokeUserSessions,
  useSendAdminEmailVerification,
  useSendAdminPasswordReset,
  useUpdateUserRole,
  useUpdateUserStatus,
} from "@/features/admin";
import { AdminCreateUserDialog } from "@/features/admin/components/admin-create-user-dialog";
import {
  AdminUserActionDialog,
  type ActionSubmitPayload,
  type AdminUserActionState,
} from "@/features/admin/components/admin-user-action-dialogs";
import {
  AdminUserDetailSheet,
  isValidUserDetailTab,
  type UserDetailTab,
} from "@/features/admin/components/admin-user-detail-sheet";
import {
  academicRoleLabel,
  accountStatusLabel,
  activationStateLabel,
  apiErrorMessage,
  formatAdminDate,
  systemRoleLabel,
  verificationStatusLabel,
} from "@/features/admin/components/admin-user-labels";
import { useCurrentUser } from "@/features/auth";
import { useI18n } from "@/i18n";

const ROLES: SystemRole[] = ["USER", "ADMIN"];
const STATUSES: AccountStatus[] = ["ACTIVE", "SUSPENDED", "DISABLED"];
const ACADEMIC_ROLES: AdminAcademicRole[] = ["STUDENT", "LECTURER", "RESEARCHER"];
const VERIFICATION_STATUSES: AdminVerificationStatusFilter[] = [
  "PENDING",
  "NEEDS_MORE_INFORMATION",
  "VERIFIED",
  "SELF_DECLARED",
  "REJECTED",
];
const INVITATION_FILTERS: AdminInvitationFilter[] = [
  "AWAITING_ADMIN_CONFIRMATION",
  "PENDING",
  "FAILED",
  "EXPIRED",
  "REVOKED",
];

const SELECT_CLASS =
  "h-9 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

function invitationFilterLabel(value: AdminInvitationFilter, isVi: boolean): string {
  switch (value) {
    case "AWAITING_ADMIN_CONFIRMATION":
      return isVi ? "Chờ xác nhận nâng quyền quản trị" : "Awaiting admin confirmation";
    case "PENDING":
      return isVi ? "Lời mời đang chờ kích hoạt" : "Invitation pending";
    case "FAILED":
      return isVi ? "Gửi email lời mời thất bại" : "Invitation delivery failed";
    case "EXPIRED":
      return isVi ? "Lời mời hết hạn" : "Invitation expired";
    case "REVOKED":
      return isVi ? "Lời mời đã thu hồi" : "Invitation revoked";
  }
}

export function AdminUsersPage() {
  const { language } = useI18n();
  const isVi = language === "vi";
  const locale: "vi" | "en" = isVi ? "vi" : "en";
  const { data: me } = useCurrentUser();
  const myRole = me?.user?.systemRole;
  const myId = me?.user?.id;
  const myEmail = me?.user?.email;
  const myHasPassword = me?.user?.authProviders?.password !== false;
  const isAdmin = isAdminSystemRole(myRole);

  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("userId") ?? undefined;
  const rawTab = searchParams.get("tab");
  const activeDetailTab: UserDetailTab = isValidUserDetailTab(rawTab) ? rawTab : "overview";

  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [institutionFilter, setInstitutionFilter] = useState("");
  const deferredInstitution = useDeferredValue(institutionFilter.trim());
  const [roleFilter, setRoleFilter] = useState<SystemRole | "all">("all");
  const [academicRoleFilter, setAcademicRoleFilter] = useState<AdminAcademicRole | "all">("all");
  const [statusFilter, setStatusFilter] = useState<AccountStatus | "all">("all");
  const [verificationFilter, setVerificationFilter] = useState<AdminVerificationStatusFilter | "all">("all");
  const [emailFilter, setEmailFilter] = useState<"all" | "verified" | "unverified">("all");
  const [invitationFilter, setInvitationFilter] = useState<AdminInvitationFilter | "all">("all");
  const [sort, setSort] = useState<"createdAt" | "lastLoginAt" | "fullName" | "email">("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [action, setAction] = useState<AdminUserActionState>();

  useEffect(() => {
    setPage(1);
  }, [
    deferredSearch,
    deferredInstitution,
    roleFilter,
    academicRoleFilter,
    statusFilter,
    verificationFilter,
    emailFilter,
    invitationFilter,
    sort,
    sortOrder,
    pageSize,
  ]);

  const openUserDetail = (userId: string, tab: UserDetailTab = "overview") => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("userId", userId);
      next.set("tab", tab);
      return next;
    });
  };

  const closeUserDetail = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("userId");
      next.delete("tab");
      return next;
    });
  };

  const setDetailTab = (tab: UserDetailTab) => {
    if (!selectedId) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("userId", selectedId);
        next.set("tab", tab);
        return next;
      },
      { replace: true },
    );
  };

  const query = {
    page,
    pageSize,
    sortBy: sort,
    sortOrder,
    ...(deferredSearch ? { search: deferredSearch } : {}),
    ...(deferredInstitution ? { institution: deferredInstitution } : {}),
    ...(roleFilter !== "all" ? { role: roleFilter } : {}),
    ...(academicRoleFilter !== "all" ? { academicRole: academicRoleFilter } : {}),
    ...(statusFilter !== "all" ? { accountStatus: statusFilter } : {}),
    ...(verificationFilter !== "all" ? { verificationStatus: verificationFilter } : {}),
    ...(emailFilter !== "all" ? { emailVerified: emailFilter === "verified" } : {}),
    ...(invitationFilter !== "all" ? { invitationStatus: invitationFilter } : {}),
  };

  const { data, isLoading, isFetching, isError, refetch } = useAdminUsers(query, isAdmin);
  const { data: summary, isLoading: summaryLoading, isError: summaryError } = useAdminUsersSummary(isAdmin);

  const updateRole = useUpdateUserRole();
  const confirmAdmin = useConfirmAdminInvitation();
  const updateStatus = useUpdateUserStatus();
  const revokeAllSessions = useRevokeUserSessions();
  const revokeSingleSession = useRevokeSingleUserSession();
  const revokeInvitation = useRevokeUserInvitation();
  const requestEmailChange = useRequestAdminEmailChange();
  const sendPasswordReset = useSendAdminPasswordReset();
  const sendEmailVerification = useSendAdminEmailVerification();

  if (!isAdmin) {
    return (
      <main className="space-y-3 py-16 text-center">
        <ShieldAlert className="mx-auto h-12 w-12 text-rose-500/80" />
        <h1 className="text-2xl font-bold">{isVi ? "Không có quyền truy cập" : "Access denied"}</h1>
        <p className="text-muted-foreground">
          {isVi ? "Chỉ quản trị viên mới có thể xem trang này." : "Only admins can view this page."}
        </p>
      </main>
    );
  }

  const submitAction = async (payload: ActionSubmitPayload) => {
    if (!action) return;
    try {
      switch (action.kind) {
        case "role":
          await updateRole.mutateAsync({
            id: action.user.id,
            role: action.value,
            reason: payload.reason,
            confirmPassword: payload.confirmPassword,
            confirmEmail: payload.confirmEmail,
          });
          toast.success(
            isVi
              ? "Đã cập nhật vai trò hệ thống, ghi audit log và thu hồi toàn bộ phiên cũ."
              : "Role updated, audited, and all existing sessions revoked.",
          );
          break;
        case "confirmAdmin":
          await confirmAdmin.mutateAsync({
            id: action.user.id,
            reason: payload.reason,
            confirmPassword: payload.confirmPassword,
            confirmEmail: payload.confirmEmail,
          });
          toast.success(
            isVi
              ? "Đã xác nhận cấp quyền Quản trị viên và thu hồi phiên cũ."
              : "Administrator role confirmed and prior sessions revoked.",
          );
          break;
        case "status":
          await updateStatus.mutateAsync({
            id: action.user.id,
            accountStatus: action.value,
            reason: payload.reason,
          });
          toast.success(
            action.value === "ACTIVE"
              ? isVi ? "Đã khôi phục tài khoản." : "Account restored."
              : action.value === "SUSPENDED"
                ? isVi ? "Đã tạm khóa tài khoản và thu hồi mọi phiên đăng nhập." : "Account suspended and active sessions revoked."
                : isVi ? "Đã vô hiệu hóa tài khoản và thu hồi mọi phiên đăng nhập." : "Account disabled and active sessions revoked.",
          );
          break;
        case "revokeSingleSession":
          await revokeSingleSession.mutateAsync({
            id: action.user.id,
            sessionId: action.session.id,
            reason: payload.reason,
          });
          toast.success(isVi ? "Đã thu hồi phiên đăng nhập đã chọn." : "Selected session revoked.");
          break;
        case "revokeAllSessions": {
          const result = await revokeAllSessions.mutateAsync({
            id: action.user.id,
            reason: payload.reason,
          });
          toast.success(
            isVi
              ? `Đã thu hồi ${result.revokedSessions} phiên đăng nhập (${result.revokedTokens} token).`
              : `Revoked ${result.revokedSessions} logical sessions (${result.revokedTokens} tokens).`,
          );
          break;
        }
        case "revokeInvitation":
          await revokeInvitation.mutateAsync({
            id: action.user.id,
            reason: payload.reason,
          });
          toast.success(isVi ? "Đã thu hồi lời mời tài khoản." : "Account invitation revoked.");
          break;
        case "emailChange": {
          if (!payload.newEmail) return;
          const result = await requestEmailChange.mutateAsync({
            id: action.user.id,
            newEmail: payload.newEmail,
            reason: payload.reason,
            locale,
          });
          if (result.delivery === "SENT") {
            toast.success(
              isVi
                ? `Đã gửi email xác nhận đổi địa chỉ chính tới ${result.pendingEmail}.`
                : `Verification email for primary email change accepted for ${result.pendingEmail}.`,
            );
          } else if (result.delivery === "DISABLED") {
            toast.warning(isVi ? "Đã ghi nhận yêu cầu đổi email nhưng chế độ gửi email đang tắt." : "Email change recorded, but email delivery is disabled.");
          } else {
            toast.error(isVi ? "Đã ghi nhận yêu cầu đổi email nhưng gửi email xác nhận thất bại." : "Email change recorded, but sending the verification email failed.");
          }
          break;
        }
        case "sendPasswordReset": {
          const result = await sendPasswordReset.mutateAsync({
            id: action.user.id,
            reason: payload.reason,
            locale,
          });
          if (result.delivery === "SENT") {
            toast.success(
              isVi
                ? "Nhà cung cấp email đã tiếp nhận liên kết đặt lại mật khẩu."
                : "Password reset email accepted by mail relay.",
            );
          } else if (result.delivery === "DISABLED") {
            toast.warning(isVi ? "Chế độ gửi email đang tắt nên thư đặt lại mật khẩu chưa được gửi." : "Email delivery is disabled.");
          } else {
            toast.error(isVi ? "Gửi email đặt lại mật khẩu thất bại." : "Failed to send password reset email.");
          }
          break;
        }
        case "sendEmailVerification": {
          const result = await sendEmailVerification.mutateAsync({
            id: action.user.id,
            reason: payload.reason,
            locale,
          });
          if (result.delivery === "SENT") {
            toast.success(
              isVi
                ? "Nhà cung cấp email đã tiếp nhận thư xác minh mới."
                : "Verification email accepted by mail relay.",
            );
          } else if (result.delivery === "DISABLED") {
            toast.warning(isVi ? "Chế độ gửi email đang tắt." : "Email delivery is disabled.");
          } else {
            toast.error(isVi ? "Gửi lại email xác minh thất bại." : "Failed to send verification email.");
          }
          break;
        }
      }
      setAction(undefined);
    } catch (error) {
      toast.error(apiErrorMessage(error, isVi ? "Thao tác thất bại." : "Action failed."));
    }
  };

  const actionPending =
    updateRole.isPending
    || confirmAdmin.isPending
    || updateStatus.isPending
    || revokeAllSessions.isPending
    || revokeSingleSession.isPending
    || revokeInvitation.isPending
    || requestEmailChange.isPending
    || sendPasswordReset.isPending
    || sendEmailVerification.isPending;

  const meta = data?.meta;
  const filtersActive =
    roleFilter !== "all"
    || academicRoleFilter !== "all"
    || statusFilter !== "all"
    || verificationFilter !== "all"
    || emailFilter !== "all"
    || invitationFilter !== "all"
    || Boolean(search)
    || Boolean(institutionFilter);

  const clearFilters = () => {
    setSearch("");
    setInstitutionFilter("");
    setRoleFilter("all");
    setAcademicRoleFilter("all");
    setStatusFilter("all");
    setVerificationFilter("all");
    setEmailFilter("all");
    setInvitationFilter("all");
  };

  return (
    <main className="space-y-5">
      <PageHeader
        title={isVi ? "Quản lý tài khoản người dùng" : "User Management"}
        description={
          isVi
            ? "Quản trị tài khoản nghiên cứu, lời mời kích hoạt, vai trò hệ thống, phiên đăng nhập và nhật ký kiểm toán."
            : "Manage research accounts, activation invitations, system roles, logical sessions, and audit logs."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/admin/academic-verifications">
                <GraduationCap className="mr-1.5 h-4 w-4" />
                {isVi ? "Hàng đợi xác minh" : "Verification Queue"}
              </Link>
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <UserPlus className="mr-1.5 h-4 w-4" />
              {isVi ? "Thêm / Mời tài khoản" : "Add / Invite user"}
            </Button>
          </div>
        }
      />

      {summary && (summary.pendingAdminConfirmations ?? 0) > 0 && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2 font-medium text-amber-950 dark:text-amber-200">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {isVi
                ? `Có ${summary.pendingAdminConfirmations} lời mời quản trị viên đã kích hoạt và đang chờ xác nhận nâng quyền.`
                : `${summary.pendingAdminConfirmations} invited administrator account(s) completed activation and await role confirmation.`}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-8 shrink-0 bg-background text-xs"
            onClick={() => setInvitationFilter("AWAITING_ADMIN_CONFIRMATION")}
          >
            {isVi ? "Xem danh sách chờ xác nhận" : "Filter awaiting confirmation"}
          </Button>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label={isVi ? "Tổng quan tài khoản" : "User account summary"}>
        <SummaryCard label={isVi ? "Tổng tài khoản" : "Total users"} value={summary?.total} icon={Users} loading={summaryLoading} error={summaryError} />
        <SummaryCard label={isVi ? "Đang hoạt động" : "Active"} value={summary?.active} icon={CheckCircle2} loading={summaryLoading} error={summaryError} tone="emerald" />
        <SummaryCard label={isVi ? "Tạm khóa" : "Suspended"} value={summary?.suspended} icon={LockKeyhole} loading={summaryLoading} error={summaryError} tone="amber" />
        <SummaryCard label={isVi ? "Vô hiệu hóa" : "Disabled"} value={summary?.disabled} icon={CircleOff} loading={summaryLoading} error={summaryError} tone="rose" />
        <SummaryCard label={isVi ? "Email chưa xác minh" : "Email unverified"} value={summary?.unverifiedEmail} icon={MailCheck} loading={summaryLoading} error={summaryError} />
      </section>

      <section className="rounded-xl border bg-[hsl(var(--content-bg))] shadow-glass">
        <div className="space-y-3 border-b p-4">
          <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-4">
            <div className="relative lg:col-span-2">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={isVi ? "Tìm theo họ tên, email, đơn vị hoặc mã tài khoản" : "Search users"}
                placeholder={isVi ? "Tìm theo họ tên, email, đơn vị hoặc User ID…" : "Search name, email, institution, or User ID…"}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-9 pl-9 text-xs"
              />
            </div>
            <Input
              aria-label={isVi ? "Lọc theo đơn vị" : "Filter by institution"}
              placeholder={isVi ? "Lọc theo trường / viện…" : "Filter by institution…"}
              value={institutionFilter}
              onChange={(event) => setInstitutionFilter(event.target.value)}
              className="h-9 text-xs"
            />
            <div className="flex gap-1.5">
              <select
                aria-label={isVi ? "Sắp xếp người dùng" : "Sort users"}
                className={`${SELECT_CLASS} flex-1`}
                value={sort}
                onChange={(event) => setSort(event.target.value as typeof sort)}
              >
                <option value="createdAt">{isVi ? "Mới tham gia" : "Joined date"}</option>
                <option value="lastLoginAt">{isVi ? "Đăng nhập gần nhất" : "Last login"}</option>
                <option value="fullName">{isVi ? "Theo họ tên" : "Full name"}</option>
                <option value="email">{isVi ? "Theo email" : "Email"}</option>
              </select>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0"
                aria-label={sortOrder === "desc" ? (isVi ? "Đang giảm dần, nhấn để tăng dần" : "Descending, click for ascending") : (isVi ? "Đang tăng dần, nhấn để giảm dần" : "Ascending, click for descending")}
                title={sortOrder === "desc" ? (isVi ? "Giảm dần" : "Descending") : (isVi ? "Tăng dần" : "Ascending")}
                onClick={() => setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
              >
                <ArrowDownUp className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={isVi ? "Lọc vai trò hệ thống" : "Filter by role"}
              className={SELECT_CLASS}
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value as SystemRole | "all")}
            >
              <option value="all">{isVi ? "Mọi vai trò hệ thống" : "All system roles"}</option>
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {systemRoleLabel(role, isVi)}
                </option>
              ))}
            </select>

            <select
              aria-label={isVi ? "Lọc vai trò học thuật" : "Filter by academic role"}
              className={SELECT_CLASS}
              value={academicRoleFilter}
              onChange={(event) => setAcademicRoleFilter(event.target.value as AdminAcademicRole | "all")}
            >
              <option value="all">{isVi ? "Mọi vai trò học thuật" : "All academic roles"}</option>
              {ACADEMIC_ROLES.map((role) => (
                <option key={role} value={role}>
                  {academicRoleLabel(role, isVi)}
                </option>
              ))}
            </select>

            <select
              aria-label={isVi ? "Lọc trạng thái xác minh học thuật" : "Filter by academic verification"}
              className={SELECT_CLASS}
              value={verificationFilter}
              onChange={(event) => setVerificationFilter(event.target.value as AdminVerificationStatusFilter | "all")}
            >
              <option value="all">{isVi ? "Mọi xác minh học thuật" : "All academic verifications"}</option>
              {VERIFICATION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {verificationStatusLabel(status, isVi)}
                </option>
              ))}
            </select>

            <select
              aria-label={isVi ? "Lọc trạng thái tài khoản" : "Filter by status"}
              className={SELECT_CLASS}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as AccountStatus | "all")}
            >
              <option value="all">{isVi ? "Mọi trạng thái tài khoản" : "All account statuses"}</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {accountStatusLabel(status, isVi)}
                </option>
              ))}
            </select>

            <select
              aria-label={isVi ? "Lọc trạng thái email" : "Filter by email verification"}
              className={SELECT_CLASS}
              value={emailFilter}
              onChange={(event) => setEmailFilter(event.target.value as typeof emailFilter)}
            >
              <option value="all">{isVi ? "Mọi trạng thái email" : "All email states"}</option>
              <option value="verified">{isVi ? "Email đã xác minh" : "Email verified"}</option>
              <option value="unverified">{isVi ? "Email chưa xác minh" : "Email unverified"}</option>
            </select>

            <select
              aria-label={isVi ? "Lọc trạng thái lời mời" : "Filter by invitation status"}
              className={SELECT_CLASS}
              value={invitationFilter}
              onChange={(event) => setInvitationFilter(event.target.value as AdminInvitationFilter | "all")}
            >
              <option value="all">{isVi ? "Mọi trạng thái lời mời" : "All invitation states"}</option>
              {INVITATION_FILTERS.map((inv) => (
                <option key={inv} value={inv}>
                  {invitationFilterLabel(inv, isVi)}
                </option>
              ))}
            </select>

            {filtersActive && (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="h-9 text-xs">
                {isVi ? "Xóa bộ lọc" : "Clear filters"}
              </Button>
            )}
          </div>
        </div>

        {isError ? (
          <div className="p-4">
            <AdminErrorPanel
              title={isVi ? "Không thể tải danh sách người dùng" : "Unable to load users"}
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{isVi ? "Người dùng" : "User"}</TableHead>
                    <TableHead>{isVi ? "Vai trò hệ thống" : "System Role"}</TableHead>
                    <TableHead>{isVi ? "Vai trò học thuật" : "Academic Role"}</TableHead>
                    <TableHead>{isVi ? "Trạng thái tài khoản" : "Account Status"}</TableHead>
                    <TableHead>{isVi ? "Xác minh email" : "Email"}</TableHead>
                    <TableHead>{isVi ? "Đăng nhập gần nhất" : "Last Login"}</TableHead>
                    <TableHead className="w-[180px] text-right">{isVi ? "Hành động" : "Actions"}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    Array.from({ length: 7 }).map((_, row) => (
                      <TableRow key={row}>
                        {Array.from({ length: 7 }).map((__, cell) => (
                          <TableCell key={cell}>
                            <Skeleton className="h-5 w-full" />
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  ) : data?.data.length ? (
                    data.data.map((user) => (
                      <TableRow
                        key={user.id}
                        className="cursor-pointer"
                        onClick={() => openUserDetail(user.id, "overview")}
                      >
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/70 bg-muted text-xs font-semibold text-foreground"
                            >
                              <AvatarImage src={(user as { avatarUrl?: string }).avatarUrl} fallback={getUserInitials(user.fullName)} />
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-medium text-foreground">{user.fullName}</div>
                              <div className="max-w-[230px] truncate text-xs text-muted-foreground">{user.email}</div>
                              {user.institution && (
                                <div className="max-w-[230px] truncate text-[11px] text-muted-foreground/85">
                                  {user.institution}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-xs font-medium">
                              <Shield className="h-3.5 w-3.5 text-muted-foreground" />
                              <span>{systemRoleLabel(user.role, isVi)}</span>
                            </div>
                            {user.activationState === "AWAITING_ADMIN_CONFIRMATION" && (
                              <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-200">
                                {isVi ? "Chờ xác nhận ADMIN" : "Awaiting ADMIN"}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-0.5">
                            <div className="text-xs font-medium text-foreground">
                              {academicRoleLabel(user.academicRole, isVi)}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {verificationStatusLabel(user.verificationStatus, isVi)}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <AdminStatusBadge status={user.accountStatus} />
                            {user.activationState && user.activationState !== "ACTIVATED" && user.activationState !== "AWAITING_ADMIN_CONFIRMATION" && (
                              <div className="text-[11px] text-muted-foreground">
                                {activationStateLabel(user.activationState, isVi)}
                                {user.invitationDeliveryStatus === "FAILED"
                                  ? ` · ${isVi ? "Lỗi gửi mail" : "Mail failed"}`
                                  : ""}
                              </div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-0.5">
                            {user.emailVerifiedAt ? (
                              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                {isVi ? "Đã xác minh" : "Verified"}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {isVi ? "Chưa xác minh" : "Unverified"}
                              </span>
                            )}
                            {user.hasPendingEmailChange && (
                              <div className="text-[11px] text-blue-700 dark:text-blue-400">
                                {isVi ? "Đang chờ đổi email" : "Email change pending"}
                              </div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {formatAdminDate(user.lastLoginAt, isVi, isVi ? "Chưa từng đăng nhập" : "Never")}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              asChild
                              aria-label={`${isVi ? "Xem hồ sơ" : "View profile of"} ${user.fullName}`}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <Link to={`/academics/${user.id}`} target="_blank" rel="noopener noreferrer">
                                <ExternalLink className="mr-1 h-3.5 w-3.5" />
                                {isVi ? "Hồ sơ" : "Profile"}
                              </Link>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`${isVi ? "Xem chi tiết" : "View details for"} ${user.fullName}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                openUserDetail(user.id, "overview");
                              }}
                            >
                              <Eye className="mr-1 h-4 w-4" />
                              {isVi ? "Chi tiết" : "Details"}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={7} className="p-6">
                        <AdminEmptyPanel
                          title={isVi ? "Không tìm thấy người dùng phù hợp" : "No users match the current filters"}
                          description={
                            filtersActive
                              ? isVi
                                ? "Hãy thử nới lỏng từ khóa hoặc xóa bộ lọc đang áp dụng."
                                : "Try broadening your query or clearing active filters."
                              : undefined
                          }
                          action={
                            filtersActive ? (
                              <Button variant="outline" size="sm" onClick={clearFilters}>
                                {isVi ? "Xóa bộ lọc" : "Clear filters"}
                              </Button>
                            ) : undefined
                          }
                        />
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            <AdminPaginationBar
              page={meta?.page ?? page}
              totalPages={meta?.totalPages ?? 1}
              total={meta?.total ?? 0}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              isFetching={isFetching && !isLoading}
              noun={isVi ? "người dùng" : "users"}
            />
          </>
        )}
      </section>

      <AdminCreateUserDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreatedSelectUser={(id) => openUserDetail(id, "overview")}
        isVi={isVi}
      />

      <AdminUserDetailSheet
        userId={selectedId}
        open={Boolean(selectedId)}
        activeTab={activeDetailTab}
        onTabChange={setDetailTab}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeUserDetail();
        }}
        actorId={myId}
        actorRole={myRole}
        onAction={setAction}
        isVi={isVi}
      />

      <AdminUserActionDialog
        action={action}
        actorEmail={myEmail}
        actorHasPassword={myHasPassword}
        pending={actionPending}
        onClose={() => setAction(undefined)}
        onSubmit={submitAction}
        isVi={isVi}
      />
    </main>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  loading,
  error,
  tone = "slate",
}: {
  label: string;
  value?: number;
  icon: typeof Users;
  loading: boolean;
  error?: boolean;
  tone?: "slate" | "emerald" | "amber" | "rose";
}) {
  const tones = {
    slate: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
    emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    amber: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
    rose: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
  };
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-[hsl(var(--content-bg))] p-4 shadow-glass">
      <div className={`rounded-lg p-2 ${tones[tone]}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <div className="text-xs text-muted-foreground">{label}</div>
        {loading ? (
          <Skeleton className="mt-1 h-6 w-12" />
        ) : error ? (
          <div className="text-sm font-medium text-destructive" aria-label="Unavailable">—</div>
        ) : (
          <div className="text-xl font-semibold tabular-nums">{value ?? "—"}</div>
        )}
      </div>
    </div>
  );
}
