import { describe, expect, it } from "vitest";
import {
  assertCanCreateUser,
  assertCanInviteAdmin,
  assertCanManageUser,
  legacyRole,
} from "../admin-user.policy.js";

const owner = { id: "owner", systemRole: "ADMIN", isActive: true, accountStatus: "ACTIVE" };
const admin = { id: "admin", systemRole: "ADMIN", isActive: true, accountStatus: "ACTIVE" };
const suspendedAdmin = { id: "suspended-admin", systemRole: "ADMIN", isActive: false, accountStatus: "SUSPENDED" };
const researcher = { id: "researcher", systemRole: "USER", isActive: true, accountStatus: "ACTIVE" };

describe("admin user hierarchy", () => {
  it("allows active admins to create regular users and invite admins via dedicated flow", () => {
    expect(() => assertCanCreateUser(admin, "USER")).not.toThrow();
    expect(() => assertCanCreateUser(admin, "ADMIN")).toThrow();
    expect(() => assertCanInviteAdmin(admin)).not.toThrow();
    expect(() => assertCanInviteAdmin(researcher)).toThrow();
    expect(() => assertCanInviteAdmin(suspendedAdmin)).toThrow();
  });

  it("allows active admins to manage other accounts across all lifecycle actions", () => {
    expect(() => assertCanManageUser(owner, admin, "UPDATE_ROLE")).not.toThrow();
    expect(() => assertCanManageUser(owner, researcher, "UPDATE_PROFILE")).not.toThrow();
    expect(() => assertCanManageUser(admin, researcher, "UPDATE_STATUS")).not.toThrow();
    expect(() => assertCanManageUser(admin, researcher, "REVOKE_SESSIONS")).not.toThrow();
    expect(() => assertCanManageUser(admin, researcher, "ACCOUNT_RECOVERY")).not.toThrow();
    expect(() => assertCanManageUser(admin, researcher, "REQUEST_EMAIL_CHANGE")).not.toThrow();
    expect(() => assertCanManageUser(admin, researcher, "MANAGE_INVITATION")).not.toThrow();
  });

  it("blocks non-admin or deactivated actors from managing accounts", () => {
    expect(() => assertCanManageUser(researcher, admin, "UPDATE_PROFILE")).toThrow();
    expect(() => assertCanManageUser(suspendedAdmin, researcher, "UPDATE_ROLE")).toThrow();
  });

  it("blocks self role and account-status changes", () => {
    expect(() => assertCanManageUser(owner, owner, "UPDATE_ROLE")).toThrow(/own system role/);
    expect(() => assertCanManageUser(admin, admin, "UPDATE_STATUS")).toThrow(/own account status/);
  });

  it("keeps the legacy marker for both system roles", () => {
    expect(legacyRole("USER")).toBe("user");
    expect(legacyRole("ADMIN")).toBe("admin");
  });
});
