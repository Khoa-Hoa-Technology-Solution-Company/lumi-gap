import { describe, expect, it } from "vitest";
import {
  AdminRequestEmailChangeSchema,
  ConfirmAdminInvitationSchema,
  CreateUserSchema,
  InviteAdminSchema,
  ListUsersQuerySchema,
  ListUserSessionsQuerySchema,
  UpdateRoleSchema,
  UpdateStatusSchema,
  UpdateUserSchema,
} from "../dto/admin.schema.js";

describe("admin user schemas", () => {
  it("parses lifecycle filters, invitation filter, and deterministic sorting", () => {
    expect(ListUsersQuerySchema.parse({
      role: "ADMIN",
      accountStatus: "SUSPENDED",
      emailVerified: "false",
      invitationStatus: "AWAITING_ADMIN_CONFIRMATION",
      sortBy: "lastLoginAt",
      sortOrder: "asc",
    })).toMatchObject({
      role: "ADMIN",
      accountStatus: "SUSPENDED",
      emailVerified: false,
      invitationStatus: "AWAITING_ADMIN_CONFIRMATION",
      sortBy: "lastLoginAt",
      sortOrder: "asc",
    });
  });

  it("requires an audit reason for sensitive mutations and supports re-auth credentials", () => {
    expect(UpdateRoleSchema.safeParse({ role: "ADMIN", reason: "" }).success).toBe(false);
    expect(UpdateRoleSchema.safeParse({
      role: "ADMIN",
      reason: "Promote operations lead",
      confirmPassword: "StrongPassword123",
    }).success).toBe(true);
    expect(UpdateRoleSchema.safeParse({
      role: "USER",
      reason: "Step down from admin",
      confirmEmail: "  ADMIN@LUMIGAP.TEST ",
    })).toMatchObject({
      success: true,
      data: { confirmEmail: "admin@lumigap.test" },
    });
    expect(UpdateStatusSchema.safeParse({ accountStatus: "DISABLED", reason: "Policy violation" }).success).toBe(true);
  });

  it("creates regular users without accepting a plaintext password or ADMIN role", () => {
    const parsed = CreateUserSchema.parse({
      email: "  NEW@EXAMPLE.COM ",
      fullName: "  New User  ",
      institution: "  FPT University  ",
      sendInvite: true,
      locale: "vi",
    });
    expect(parsed).toMatchObject({
      email: "new@example.com",
      fullName: "New User",
      institution: "FPT University",
      sendInvite: true,
      locale: "vi",
      role: "USER",
    });
    expect(CreateUserSchema.safeParse({
      email: "new@example.com",
      fullName: "New User",
      password: "ShouldNotBeAccepted123",
    }).success).toBe(false);
    expect(CreateUserSchema.safeParse({
      email: "new@example.com",
      fullName: "New User",
      role: "ADMIN",
    }).success).toBe(false);
    expect(CreateUserSchema.safeParse({ email: "new@example.com", fullName: "   " }).success).toBe(false);
  });

  it("validates dedicated admin invitation and confirmation schemas", () => {
    expect(InviteAdminSchema.safeParse({
      email: "ops@example.com",
      fullName: "Ops Admin",
      reason: "ab",
    }).success).toBe(false);
    expect(InviteAdminSchema.parse({
      email: "  OPS@EXAMPLE.COM ",
      fullName: " Ops Admin ",
      reason: "Appointed platform administrator for governance",
    })).toMatchObject({
      email: "ops@example.com",
      fullName: "Ops Admin",
      locale: "vi",
    });
    expect(ConfirmAdminInvitationSchema.safeParse({
      reason: "Identity verified after activation",
      confirmPassword: "StrongPassword123",
    }).success).toBe(true);
  });

  it("rejects direct email overwrites in UpdateUserSchema and validates verified email-change requests", () => {
    expect(UpdateUserSchema.safeParse({
      fullName: "Updated Name",
      email: "should-not-pass@example.com",
    }).success).toBe(false);
    expect(UpdateUserSchema.safeParse({ fullName: "Updated Name" }).success).toBe(true);
    expect(AdminRequestEmailChangeSchema.safeParse({
      newEmail: "new-address@example.com",
      reason: "Institutional mailbox migration",
    }).success).toBe(true);
    expect(AdminRequestEmailChangeSchema.safeParse({
      newEmail: "not-an-email",
      reason: "Institutional mailbox migration",
    }).success).toBe(false);
  });

  it("parses session listing filters and pagination defaults", () => {
    expect(ListUserSessionsQuerySchema.parse({})).toMatchObject({
      scope: "active",
      page: 1,
      pageSize: 20,
    });
    expect(ListUserSessionsQuerySchema.parse({ scope: "history", page: "2", pageSize: "15" })).toMatchObject({
      scope: "history",
      page: 2,
      pageSize: 15,
    });
  });
});
