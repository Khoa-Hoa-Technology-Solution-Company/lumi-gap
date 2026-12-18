import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";
import type {
  AdminAccountInvitationInfo,
  AdminRecoveryDeliveryResponse,
  AdminRequestEmailChangeRequest,
  AdminRequestEmailChangeResponse,
  AdminRevokeSessionsResponse,
  AdminRevokeSingleSessionResponse,
  AdminStats,
  AdminUserAuditLogsResponse,
  AdminUserDetail,
  AdminUserItem,
  AdminUserSessionsResponse,
  AdminUserSummary,
  ConfirmAdminInvitationRequest,
  CreateAdminUserRequest,
  CreateAdminUserResponse,
  InviteAdminUserRequest,
  ListUsersQuery,
  ListUsersResponse,
  UpdateAdminUserRequest,
  UpdateUserRoleRequest,
} from "@trend/shared-types";

export const adminUsersApi = {
  async list(query: ListUsersQuery): Promise<ListUsersResponse> {
    const res = await api.get(API_ROUTES.admin.users, { params: query });
    return { data: res.data.data as AdminUserItem[], meta: res.data.meta };
  },
  async detail(id: string): Promise<AdminUserDetail> {
    const res = await api.get(API_ROUTES.admin.user(id));
    return res.data.data as AdminUserDetail;
  },
  async sessions(
    id: string,
    params: { scope?: "active" | "history" | "all"; page?: number; pageSize?: number } = {},
  ): Promise<AdminUserSessionsResponse> {
    const res = await api.get(API_ROUTES.admin.userSessionsList(id), { params });
    return {
      summary: res.data.summary,
      data: res.data.data,
      meta: res.data.meta,
    };
  },
  async auditLogs(
    id: string,
    params: { page?: number; pageSize?: number } = {},
  ): Promise<AdminUserAuditLogsResponse> {
    const res = await api.get(API_ROUTES.admin.userAuditLogs(id), { params });
    return { data: res.data.data, meta: res.data.meta };
  },
  async summary(): Promise<AdminUserSummary> {
    const res = await api.get(API_ROUTES.admin.usersSummary);
    return res.data.data as AdminUserSummary;
  },
  async create(input: CreateAdminUserRequest): Promise<CreateAdminUserResponse> {
    const res = await api.post(API_ROUTES.admin.users, input);
    return res.data.data as CreateAdminUserResponse;
  },
  async inviteAdmin(input: InviteAdminUserRequest): Promise<CreateAdminUserResponse> {
    const res = await api.post(API_ROUTES.admin.inviteAdmin, input);
    return res.data.data as CreateAdminUserResponse;
  },
  async resendInvitation(id: string, locale: "vi" | "en" = "vi"): Promise<AdminAccountInvitationInfo> {
    const res = await api.post(API_ROUTES.admin.userInvitationResend(id), { locale });
    return res.data.data as AdminAccountInvitationInfo;
  },
  async revokeInvitation(id: string, reason: string): Promise<{ revoked: true }> {
    const res = await api.post(API_ROUTES.admin.userInvitationRevoke(id), { reason });
    return res.data.data as { revoked: true };
  },
  async confirmAdminInvitation(id: string, input: ConfirmAdminInvitationRequest): Promise<AdminUserItem> {
    const res = await api.post(API_ROUTES.admin.userConfirmAdminInvitation(id), input);
    return res.data.data as AdminUserItem;
  },
  async update(id: string, input: UpdateAdminUserRequest): Promise<AdminUserItem> {
    const res = await api.patch(API_ROUTES.admin.user(id), input);
    return res.data.data as AdminUserItem;
  },
  async requestEmailChange(id: string, input: AdminRequestEmailChangeRequest): Promise<AdminRequestEmailChangeResponse> {
    const res = await api.post(API_ROUTES.admin.userEmailChange(id), input);
    return res.data.data as AdminRequestEmailChangeResponse;
  },
  async sendPasswordReset(
    id: string,
    input: { reason: string; locale?: "vi" | "en" },
  ): Promise<AdminRecoveryDeliveryResponse> {
    const res = await api.post(API_ROUTES.admin.userSendPasswordReset(id), input);
    return res.data.data as AdminRecoveryDeliveryResponse;
  },
  async sendEmailVerification(
    id: string,
    input: { reason: string; locale?: "vi" | "en" },
  ): Promise<AdminRecoveryDeliveryResponse> {
    const res = await api.post(API_ROUTES.admin.userSendEmailVerification(id), input);
    return res.data.data as AdminRecoveryDeliveryResponse;
  },
  async updateRole(id: string, input: UpdateUserRoleRequest): Promise<AdminUserItem> {
    const res = await api.patch(API_ROUTES.admin.userRole(id), input);
    return res.data.data as AdminUserItem;
  },
  async updateStatus(id: string, accountStatus: AdminUserItem["accountStatus"], reason: string): Promise<AdminUserItem> {
    const res = await api.patch(API_ROUTES.admin.userStatus(id), { accountStatus, reason });
    return res.data.data as AdminUserItem;
  },
  async revokeSession(id: string, sessionId: string, reason: string): Promise<AdminRevokeSingleSessionResponse> {
    const res = await api.post(API_ROUTES.admin.userSessionRevoke(id, sessionId), { reason });
    return res.data.data as AdminRevokeSingleSessionResponse;
  },
  async revokeSessions(id: string, reason: string): Promise<AdminRevokeSessionsResponse> {
    const res = await api.post(API_ROUTES.admin.userSessions(id), { reason });
    return res.data.data as AdminRevokeSessionsResponse;
  },
  async stats(): Promise<AdminStats> {
    const res = await api.get(API_ROUTES.admin.stats);
    return res.data.data as AdminStats;
  },
};
