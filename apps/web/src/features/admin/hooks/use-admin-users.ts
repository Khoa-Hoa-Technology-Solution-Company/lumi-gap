import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AdminRequestEmailChangeRequest,
  ConfirmAdminInvitationRequest,
  CreateAdminUserRequest,
  InviteAdminUserRequest,
  ListUsersQuery,
  UpdateAdminUserRequest,
  UpdateUserRoleRequest,
} from "@trend/shared-types";
import { useAuthStore } from "@/stores/auth-store";
import { adminUsersApi } from "../api/admin-users.api";
import { adminApi } from "../api/admin.api";

export function useAdminUsers(query: ListUsersQuery, enabled = true) {
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useQuery({
    queryKey: ["admin", viewerId, "users", query],
    queryFn: () => adminUsersApi.list(query),
    enabled,
  });
}

export function useAdminUser(id?: string) {
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useQuery({
    queryKey: ["admin", viewerId, "users", "detail", id],
    queryFn: () => adminUsersApi.detail(id!),
    enabled: Boolean(id),
  });
}

export function useAdminUserSessions(
  id: string | undefined,
  query: { scope: "active" | "history" | "all"; page: number; pageSize: number },
  enabled = true,
) {
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useQuery({
    queryKey: ["admin", viewerId, "users", "sessions", id, query],
    queryFn: () => adminUsersApi.sessions(id!, query),
    enabled: Boolean(id) && enabled,
  });
}

export function useAdminUserAuditLogs(
  id: string | undefined,
  query: { page: number; pageSize: number },
  enabled = true,
) {
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useQuery({
    queryKey: ["admin", viewerId, "users", "audit-logs", id, query],
    queryFn: () => adminUsersApi.auditLogs(id!, query),
    enabled: Boolean(id) && enabled,
  });
}

export function useAdminUsersSummary(enabled = true) {
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useQuery({
    queryKey: ["admin", viewerId, "users", "summary"],
    queryFn: adminUsersApi.summary,
    enabled,
  });
}

export function useAdminStats(enabled = true, refetchInterval?: number | false) {
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useQuery({
    queryKey: ["admin", viewerId, "stats"],
    queryFn: adminUsersApi.stats,
    enabled,
    refetchInterval,
  });
}

/** Early warnings for the admin dashboard, re-evaluated on the server every 30 s. */
export function useAdminOpsAlerts(lang: "en" | "vi", enabled = true) {
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useQuery({
    queryKey: ["admin", viewerId, "ops-alerts", lang],
    queryFn: () => adminApi.getOpsAlerts(lang),
    enabled,
    refetchInterval: 60_000,
  });
}


function invalidateUserDomain(qc: ReturnType<typeof useQueryClient>, viewerId: string) {
  void qc.invalidateQueries({ queryKey: ["admin", viewerId, "users"] });
  void qc.invalidateQueries({ queryKey: ["admin", viewerId, "stats"] });
}

export function useUpdateUserRole() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & UpdateUserRoleRequest) =>
      adminUsersApi.updateRole(id, input),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useUpdateUserStatus() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, accountStatus, reason }: { id: string; accountStatus: "ACTIVE" | "SUSPENDED" | "DISABLED"; reason: string }) =>
      adminUsersApi.updateStatus(id, accountStatus, reason),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useCreateAdminUser() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: (input: CreateAdminUserRequest) => adminUsersApi.create(input),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useInviteAdminUser() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: (input: InviteAdminUserRequest) => adminUsersApi.inviteAdmin(input),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useResendUserInvitation() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, locale }: { id: string; locale: "vi" | "en" }) =>
      adminUsersApi.resendInvitation(id, locale),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useRevokeUserInvitation() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      adminUsersApi.revokeInvitation(id, reason),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useConfirmAdminInvitation() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & ConfirmAdminInvitationRequest) =>
      adminUsersApi.confirmAdminInvitation(id, input),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useUpdateAdminUser() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateAdminUserRequest }) => adminUsersApi.update(id, input),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useRequestAdminEmailChange() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & AdminRequestEmailChangeRequest) =>
      adminUsersApi.requestEmailChange(id, input),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useSendAdminPasswordReset() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, reason, locale }: { id: string; reason: string; locale?: "vi" | "en" }) =>
      adminUsersApi.sendPasswordReset(id, { reason, locale }),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useSendAdminEmailVerification() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, reason, locale }: { id: string; reason: string; locale?: "vi" | "en" }) =>
      adminUsersApi.sendEmailVerification(id, { reason, locale }),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useRevokeSingleUserSession() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, sessionId, reason }: { id: string; sessionId: string; reason: string }) =>
      adminUsersApi.revokeSession(id, sessionId, reason),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}

export function useRevokeUserSessions() {
  const qc = useQueryClient();
  const viewerId = useAuthStore((s) => s.user?.id ?? "anon");
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => adminUsersApi.revokeSessions(id, reason),
    onSuccess: () => invalidateUserDomain(qc, viewerId),
  });
}
