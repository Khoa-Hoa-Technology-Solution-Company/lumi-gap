import { describe, expect, it } from "vitest";
import { lecturerWorkspaceEntry } from "./lecturer-workspace-entry";

describe("Lecturer activation navigation", () => {
  it.each(["STUDENT", "RESEARCHER"] as const)("does not add Lecturer navigation for %s", academicRole => {
    expect(lecturerWorkspaceEntry({ academicRole, eligible: false })).toBeNull();
  });
  it.each([
    ["NOT_SUBMITTED", "identity.mentor.apply"], ["PENDING", "identity.mentor.track"],
    ["NEEDS_MORE_INFORMATION", "identity.mentor.supplement"], ["REJECTED", "identity.mentor.reapply"],
    ["INVALIDATED", "identity.mentor.reverify"], ["EXPIRED", "identity.mentor.reverify"],
  ] as const)("points %s to the existing verification workflow", (positionVerificationStatus, label) => {
    expect(lecturerWorkspaceEntry({ academicRole: "LECTURER", positionVerificationStatus, eligible: false })).toEqual({ to: "/settings/verification/lecturer", label });
  });
  it("opens the workspace only when server eligibility permits it", () => {
    expect(lecturerWorkspaceEntry({ academicRole: "LECTURER", eligible: true })).toEqual({ to: "/mentor-workspace", label: "mentorWorkspace.title" });
    expect(lecturerWorkspaceEntry({ academicRole: "LECTURER", positionVerificationStatus: "VERIFIED", eligible: false })?.to).toBe("/settings/verification/lecturer");
  });
  it("routes insufficient mailbox provenance to account confirmation without a repeat Lecturer approval", () => {
    expect(lecturerWorkspaceEntry({ academicRole: "LECTURER", positionVerificationStatus: "VERIFIED", eligible: false, requiresEmailReverification: true })).toEqual({ to: "/settings/security", label: "identity.mentor.confirmEmail" });
  });
});
