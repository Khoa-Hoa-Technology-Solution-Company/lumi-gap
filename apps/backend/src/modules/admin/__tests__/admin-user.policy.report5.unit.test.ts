import { describe, expect, it } from "vitest";
import { assertCanCreateUser, assertCanManageUser, assertCanInviteAdmin } from "../admin-user.policy.js";

const activeAdmin = { id: "A", systemRole: "ADMIN", isActive: true };
const ordinaryUser = { id: "U", systemRole: "USER" };
const inactiveAdmin = { ...activeAdmin, isActive: false };

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-041: assertCanCreateUser — Account creation", () => {
  // Allow active administrators to create ordinary user accounts only.
  // Use the direct account creation operation.
  it("UT-192 [N] Administrator creates a user.", () => {
    expect(() => assertCanCreateUser(activeAdmin, "USER")).not.toThrow();
  });

  it("UT-193 [A] Administrator creates another administrator.", () => {
    expect(() => assertCanCreateUser(activeAdmin, "ADMIN")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });

  it("UT-194 [A] A user creates an account for someone else.", () => {
    expect(() => assertCanCreateUser(ordinaryUser, "USER")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });

  it("UT-195 [A] Inactive administrator creates a user.", () => {
    expect(() => assertCanCreateUser(inactiveAdmin, "USER")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });
});

describe("Report 5 FN-042: assertCanManageUser — Account changes", () => {
  // Check the administrator’s status and prevent changes to their own role or status.
  // The administrator and target user have different IDs unless stated.
  it("UT-196 [N] Update another account.", () => {
    expect(() => assertCanManageUser(activeAdmin, ordinaryUser, "UPDATE_STATUS")).not.toThrow();
  });

  it("UT-197 [A] Change own role.", () => {
    expect(() => assertCanManageUser(activeAdmin, activeAdmin, "UPDATE_ROLE")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 400, code: "BAD_REQUEST" }),
    );
  });

  it("UT-198 [A] Change own status.", () => {
    expect(() => assertCanManageUser(activeAdmin, activeAdmin, "UPDATE_STATUS")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 400, code: "BAD_REQUEST" }),
    );
  });

  it("UT-199 [A] Inactive administrator revokes sessions.", () => {
    expect(() => assertCanManageUser(inactiveAdmin, ordinaryUser, "REVOKE_SESSIONS")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });

  it("UT-200 [A] A user edits an administrator profile.", () => {
    expect(() => assertCanManageUser(ordinaryUser, activeAdmin, "UPDATE_PROFILE")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });
});

describe("Report 5 FN-043: assertCanInviteAdmin — Administrator invitations", () => {
  // Limit administrator invitations to active administrators.
  // Check the sender before creating an invitation.
  it("UT-201 [N] Active administrator", () => {
    expect(() => assertCanInviteAdmin(activeAdmin)).not.toThrow();
  });

  it("UT-202 [A] Ordinary user", () => {
    expect(() => assertCanInviteAdmin(ordinaryUser)).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });

  it("UT-203 [A] Suspended administrator", () => {
    expect(() => assertCanInviteAdmin({ ...activeAdmin, accountStatus: "SUSPENDED" })).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });

  it("UT-204 [A] Inactive administrator", () => {
    expect(() => assertCanInviteAdmin(inactiveAdmin)).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });
});
