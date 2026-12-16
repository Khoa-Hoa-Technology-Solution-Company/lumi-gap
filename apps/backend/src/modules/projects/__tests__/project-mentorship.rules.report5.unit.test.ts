import { describe, expect, it } from "vitest";
import { canConfirmSharedMentorScope, canAcceptMentorRelationship, canEndMentorRelationship, canViewMentorRelationship } from "../project-mentorship.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-027: canConfirmSharedMentorScope — Shared mentoring needs", () => {
  // Allow the invited lecturer to confirm only the needs shared by the team.
  // Lecturer M accepts the invitation. The team shared need A and support for writing.
  it("UT-130 [N] M confirms need A.", () => {
    expect(canConfirmSharedMentorScope({
      actorId: "M",
      mentorUserId: "M",
      action: "ACCEPTED",
      sharedSupportAreas: ["WRITING"],
      sharedNeedScopeIds: ["A"],
      confirmations: [{ needId: "A" }],
    })).toBe(true);
  });

  it("UT-131 [N] M confirms writing support.", () => {
    expect(canConfirmSharedMentorScope({
      actorId: "M",
      mentorUserId: "M",
      action: "ACCEPTED",
      sharedSupportAreas: ["WRITING"],
      sharedNeedScopeIds: ["A"],
      confirmations: [{ needId: "support-writing" }],
    })).toBe(true);
  });

  it("UT-132 [A] M confirms a private need.", () => {
    expect(canConfirmSharedMentorScope({
      actorId: "M",
      mentorUserId: "M",
      action: "ACCEPTED",
      sharedSupportAreas: ["WRITING"],
      sharedNeedScopeIds: ["A"],
      confirmations: [{ needId: "B" }],
    })).toBe(false);
  });

  it("UT-133 [A] M confirms A twice.", () => {
    expect(canConfirmSharedMentorScope({
      actorId: "M",
      mentorUserId: "M",
      action: "ACCEPTED",
      sharedSupportAreas: ["WRITING"],
      sharedNeedScopeIds: ["A"],
      confirmations: [{ needId: "A" }, { needId: "A" }],
    })).toBe(false);
  });

  it("UT-134 [A] The owner confirms on behalf of M.", () => {
    expect(canConfirmSharedMentorScope({
      actorId: "O",
      mentorUserId: "M",
      action: "ACCEPTED",
      sharedSupportAreas: ["WRITING"],
      sharedNeedScopeIds: ["A"],
      confirmations: [{ needId: "A" }],
    })).toBe(false);
  });

  it("UT-135 [A] M declines the invitation.", () => {
    expect(canConfirmSharedMentorScope({
      actorId: "M",
      mentorUserId: "M",
      action: "DECLINED",
      sharedSupportAreas: ["WRITING"],
      sharedNeedScopeIds: ["A"],
      confirmations: [{ needId: "A" }],
    })).toBe(false);
  });
});

describe("Report 5 FN-028: canAcceptMentorRelationship — Mentor acceptance", () => {
  // Allow a lecturer with the required permission to accept a pending invitation addressed to them.
  // M has permission to mentor and a pending invitation.
  it("UT-136 [N] M accepts.", () => {
    expect(canAcceptMentorRelationship({
      actorId: "M",
      mentorUserId: "M",
      status: "PENDING",
      hasMentorCapability: true,
    })).toBe(true);
  });

  it("UT-137 [A] Another lecturer accepts.", () => {
    expect(canAcceptMentorRelationship({
      actorId: "X",
      mentorUserId: "M",
      status: "PENDING",
      hasMentorCapability: true,
    })).toBe(false);
  });

  it("UT-138 [A] Permission has expired.", () => {
    expect(canAcceptMentorRelationship({
      actorId: "M",
      mentorUserId: "M",
      status: "PENDING",
      hasMentorCapability: false,
    })).toBe(false);
  });

  it("UT-139 [B] The invitation has just expired.", () => {
    expect(canAcceptMentorRelationship({
      actorId: "M",
      mentorUserId: "M",
      status: "EXPIRED",
      hasMentorCapability: true,
    })).toBe(false);
  });
});

describe("Report 5 FN-029: canEndMentorRelationship — Ending mentorship", () => {
  // Allow the owner or mentor to end an active agreement.
  // M mentors an active project owned by O. R sent the request.
  it("UT-140 [N] M ends the agreement.", () => {
    expect(canEndMentorRelationship({ actorId: "M", mentorUserId: "M", requestedBy: "R", projectOwnerId: "O", status: "ACTIVE" })).toBe(true);
  });

  it("UT-141 [N] O ends the agreement.", () => {
    expect(canEndMentorRelationship({ actorId: "O", mentorUserId: "M", requestedBy: "R", projectOwnerId: "O", status: "ACTIVE" })).toBe(true);
  });

  it("UT-142 [A] R tries to end the agreement.", () => {
    expect(canEndMentorRelationship({ actorId: "R", mentorUserId: "M", requestedBy: "R", projectOwnerId: "O", status: "ACTIVE" })).toBe(false);
  });

  it("UT-143 [B] M repeats the action after it ended.", () => {
    expect(canEndMentorRelationship({ actorId: "M", mentorUserId: "M", requestedBy: "R", projectOwnerId: "O", status: "ENDED" })).toBe(false);
  });
});

describe("Report 5 FN-059: canViewMentorRelationship — Mentoring agreement", () => {
  // Allow the invited mentor, the requester and authorized project members to read the agreement.
  // Mentor M received the request from R.
  it("UT-282 [N] Mentor", () => {
    expect(canViewMentorRelationship({ actorId: "M", mentorUserId: "M", requestedBy: "R", actorHasProjectAccess: false })).toBe(true);
  });

  it("UT-283 [N] Requester", () => {
    expect(canViewMentorRelationship({ actorId: "R", mentorUserId: "M", requestedBy: "R", actorHasProjectAccess: false })).toBe(true);
  });

  it("UT-284 [N] Active member", () => {
    expect(canViewMentorRelationship({ actorId: "A", mentorUserId: "M", requestedBy: "R", actorHasProjectAccess: true })).toBe(true);
  });

  it("UT-285 [A] Former member", () => {
    expect(canViewMentorRelationship({ actorId: "A", mentorUserId: "M", requestedBy: "R", actorHasProjectAccess: false })).toBe(false);
  });

  it("UT-286 [A] Unrelated user", () => {
    expect(canViewMentorRelationship({ actorId: "B", mentorUserId: "M", requestedBy: "R", actorHasProjectAccess: false })).toBe(false);
  });
});
