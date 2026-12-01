import type { User } from "@trend/shared-types";

/** Navigation only; the workspace route and backend still enforce Lecturer eligibility. */
export function lecturerWorkspaceEntry(input: Pick<User, "academicRole" | "positionVerificationStatus" | "requiresEmailReverification"> & { eligible: boolean }) {
  if (input.academicRole !== "LECTURER") return null;
  if (input.eligible) return { to: "/mentor-workspace", label: "mentorWorkspace.title" as const };
  if (input.requiresEmailReverification) return { to: "/settings/security", label: "identity.mentor.confirmEmail" as const };
  const status = input.positionVerificationStatus;
  const label = status === "PENDING" || status === "VERIFIED" ? "identity.mentor.track"
    : status === "NEEDS_MORE_INFORMATION" ? "identity.mentor.supplement"
    : status === "REJECTED" ? "identity.mentor.reapply"
    : status === "INVALIDATED" || status === "EXPIRED" ? "identity.mentor.reverify"
    : "identity.mentor.apply";
  return { to: "/settings/verification/lecturer", label } as const;
}
