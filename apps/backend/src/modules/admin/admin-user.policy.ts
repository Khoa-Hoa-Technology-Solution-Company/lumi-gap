import type { SystemRole } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";

export type UserManagementAction =
  | "UPDATE_PROFILE"
  | "UPDATE_ROLE"
  | "UPDATE_STATUS"
  | "REVOKE_SESSIONS"
  | "MANAGE_INVITATION"
  | "ACCOUNT_RECOVERY"
  | "REQUEST_EMAIL_CHANGE";

function assertActiveAdminActor(actor: { systemRole: string; accountStatus?: string; isActive?: boolean }): void {
  if (actor.systemRole !== "ADMIN") throw AppError.forbidden();
  if (actor.accountStatus !== undefined && actor.accountStatus !== "ACTIVE") throw AppError.forbidden();
  if (actor.isActive === false) throw AppError.forbidden();
}

export function assertCanCreateUser(
  actor: { systemRole: string; accountStatus?: string; isActive?: boolean },
  requestedRole: SystemRole,
): void {
  assertActiveAdminActor(actor);
  if (requestedRole === "USER") return;
  throw AppError.forbidden();
}

export function assertCanInviteAdmin(
  actor: { systemRole: string; accountStatus?: string; isActive?: boolean },
): void {
  assertActiveAdminActor(actor);
}

export function assertCanManageUser(
  actor: { id: string; systemRole: string; accountStatus?: string; isActive?: boolean },
  target: { id: string; systemRole: string },
  action: UserManagementAction,
): void {
  if (actor.id === target.id && (action === "UPDATE_ROLE" || action === "UPDATE_STATUS")) {
    throw AppError.badRequest(`You cannot change your own ${action === "UPDATE_ROLE" ? "system role" : "account status"}`);
  }

  assertActiveAdminActor(actor);
}

export function legacyRole(systemRole: SystemRole): "admin" | "user" {
  return systemRole === "USER" ? "user" : "admin";
}
