import { describe, expect, it } from "vitest";
import { canReadProjectContent, assertProjectActionAllowed, trashDaysRemaining, invitationBelongsToUser, projectDeleteError, canReadProjectSummary } from "../project-workspace.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-022: canReadProjectContent — Workspace access", () => {
  // Limit private project content to the owner and active members.
  // Project P belongs to O. Use the current list of active memberships.
  it("UT-105 [N] The owner opens P.", () => {
    expect(canReadProjectContent({ id: "P", ownerId: "O" }, "O", new Set([]))).toBe(true);
  });

  it("UT-106 [N] A member belongs to P.", () => {
    expect(canReadProjectContent({ id: "P", ownerId: "O" }, "M", new Set(["P"]))).toBe(true);
  });

  it("UT-107 [A] A former member now belongs only to Q.", () => {
    expect(canReadProjectContent({ id: "P", ownerId: "O" }, "M", new Set(["Q"]))).toBe(false);
  });

  it("UT-108 [A] A guest opens P.", () => {
    expect(canReadProjectContent({ id: "P", ownerId: "O" }, undefined, new Set([]))).toBe(false);
  });
});

describe("Report 5 FN-023: assertProjectActionAllowed — Project changes", () => {
  // Check ownership, active membership and archive restrictions before changing a project.
  // Evaluate permissions before writing project data.
  it("UT-109 [N] An owner edits settings.", () => {
    expect(() => assertProjectActionAllowed("OWNER", "ACTIVE", "EDIT_SETTINGS")).not.toThrow();
  });

  it("UT-110 [A] A member manages the team.", () => {
    expect(() => assertProjectActionAllowed("MEMBER", "ACTIVE", "MANAGE_MEMBERS")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });

  it("UT-111 [A] An owner leaves without a transfer.", () => {
    expect(() => assertProjectActionAllowed("OWNER", "ACTIVE", "LEAVE")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 409, code: "CONFLICT" }),
    );
  });

  it("UT-112 [A] A member edits archived work.", () => {
    expect(() => assertProjectActionAllowed("MEMBER", "ARCHIVED", "CONTRIBUTE")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 409, code: "CONFLICT" }),
    );
  });

  it("UT-113 [N] A member leaves an archived project.", () => {
    expect(() => assertProjectActionAllowed("MEMBER", "ARCHIVED", "LEAVE")).not.toThrow();
  });

  it("UT-114 [A] A former member contributes.", () => {
    expect(() => assertProjectActionAllowed(undefined, "ACTIVE", "CONTRIBUTE")).toThrowError(
      expect.objectContaining({ name: "AppError", statusCode: 403, code: "FORBIDDEN" }),
    );
  });
});

describe("Report 5 FN-049: trashDaysRemaining — Project retention", () => {
  // Round partial days up. Return zero at or after expiry.
  // Use 1 December 2026 at 00:00 UTC as the current time.
  it("UT-235 [B] 86400001 ms until expiry.", () => {
    expect(trashDaysRemaining(new Date("2026-12-02T00:00:00.001Z"), new Date("2026-12-01T00:00:00.000Z"))).toBe(2);
  });

  it("UT-236 [B] 86400000 ms until expiry.", () => {
    expect(trashDaysRemaining(new Date("2026-12-02T00:00:00.000Z"), new Date("2026-12-01T00:00:00.000Z"))).toBe(1);
  });

  it("UT-237 [B] 1 ms until expiry.", () => {
    expect(trashDaysRemaining(new Date("2026-12-01T00:00:00.001Z"), new Date("2026-12-01T00:00:00.000Z"))).toBe(1);
  });

  it("UT-238 [B] 0 ms until expiry.", () => {
    expect(trashDaysRemaining(new Date("2026-12-01T00:00:00.000Z"), new Date("2026-12-01T00:00:00.000Z"))).toBe(0);
  });

  it("UT-239 [B] -1 ms until expiry.", () => {
    expect(trashDaysRemaining(new Date("2026-11-30T23:59:59.999Z"), new Date("2026-12-01T00:00:00.000Z"))).toBe(0);
  });
});

describe("Report 5 FN-050: invitationBelongsToUser — Project invitations", () => {
  // Match a verified address and respect the account named in the invitation.
  // User A has verified linh@example.org.
  it("UT-240 [N] Named invite for A.", () => {
    expect(invitationBelongsToUser({ invitedUserId: "A", email: "linh@example.org" }, { id: "A", verifiedEmails: ["linh@example.org"] })).toBe(true);
  });

  it("UT-241 [N] Email invite with spaces and capitals.", () => {
    expect(invitationBelongsToUser({ invitedUserId: null, email: " LINH@example.org " }, { id: "A", verifiedEmails: ["linh@example.org"] })).toBe(true);
  });

  it("UT-242 [A] Invite names B.", () => {
    expect(invitationBelongsToUser({ invitedUserId: "B", email: "linh@example.org" }, { id: "A", verifiedEmails: ["linh@example.org"] })).toBe(false);
  });

  it("UT-243 [A] Address is unverified.", () => {
    expect(invitationBelongsToUser({ invitedUserId: "A", email: "other@example.org" }, { id: "A", verifiedEmails: ["linh@example.org"] })).toBe(false);
  });
});

describe("Report 5 FN-051: projectDeleteError — Preserve academic work", () => {
  // Prevent permanent deletion if the project contains a submission or another member’s work.
  // Start with an empty project and add only the listed record.
  it("UT-244 [N] No protected records.", () => {
    expect(projectDeleteError({ submissions: 0, reportsByOthers: 0, gapsByOthers: 0, contributionsByOthers: 0 })).toBeNull();
  });

  it("UT-245 [A] One submission.", () => {
    expect(projectDeleteError({ submissions: 1, reportsByOthers: 0, gapsByOthers: 0, contributionsByOthers: 0 })).toEqual(expect.stringContaining("Archive it instead of deleting it."));
  });

  it("UT-246 [A] One report by another member.", () => {
    expect(projectDeleteError({ submissions: 0, reportsByOthers: 1, gapsByOthers: 0, contributionsByOthers: 0 })).toEqual(expect.stringContaining("Archive it instead of deleting it."));
  });

  it("UT-247 [A] One gap by another member.", () => {
    expect(projectDeleteError({ submissions: 0, reportsByOthers: 0, gapsByOthers: 1, contributionsByOthers: 0 })).toEqual(expect.stringContaining("Archive it instead of deleting it."));
  });

  it("UT-248 [A] One contribution by another member.", () => {
    expect(projectDeleteError({ submissions: 0, reportsByOthers: 0, gapsByOthers: 0, contributionsByOthers: 1 })).toEqual(expect.stringContaining("Archive it instead of deleting it."));
  });
});

describe("Report 5 FN-058: canReadProjectSummary — Project summary", () => {
  // Allow a public summary without granting access to private workspace content.
  // Test summary visibility independently of permission to edit.
  it("UT-277 [N] Private member", () => {
    expect(canReadProjectSummary("PRIVATE", true)).toBe(true);
  });

  it("UT-278 [A] Private nonmember", () => {
    expect(canReadProjectSummary("PRIVATE", false)).toBe(false);
  });

  it("UT-279 [N] Shared summary", () => {
    expect(canReadProjectSummary("PUBLIC_SUMMARY", false)).toBe(true);
  });

  it("UT-280 [N] Public project", () => {
    expect(canReadProjectSummary("PUBLIC", false)).toBe(true);
  });

  it("UT-281 [A] Unknown setting", () => {
    expect(canReadProjectSummary("OTHER", false)).toBe(false);
  });
});
