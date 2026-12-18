import { describe, expect, it } from "vitest";
import {
  canAcceptMentorRelationship,
  canEndMentorRelationship,
  canViewMentorRelationship,
  canConfirmSharedMentorScope,
} from "../project-mentorship.rules.js";
import { requestMentorshipInfoSchema } from "../project-mentorship.controller.js";
import { buildMentorshipMail } from "../mentorship-mail.service.js";

describe("project mentorship rules", () => {
  it("binds scope confirmation to the invited lecturer, explicit acceptance and shared areas", () => {
    const input = { actorId: "lecturer", mentorUserId: "lecturer", action: "ACCEPTED", sharedSupportAreas: ["EXPERIMENT_DESIGN"], confirmations: [{ needId: "support-experiment_design" }] };
    expect(canConfirmSharedMentorScope(input)).toBe(true);
    expect(canConfirmSharedMentorScope({ ...input, actorId: "owner" })).toBe(false);
    expect(canConfirmSharedMentorScope({ ...input, action: "DECLINED" })).toBe(false);
    expect(canConfirmSharedMentorScope({ ...input, confirmations: [{ needId: "support-academic_writing" }] })).toBe(false);
    expect(canConfirmSharedMentorScope({ ...input, confirmations: [input.confirmations[0]!, input.confirmations[0]!] })).toBe(false);
  });
  it("keeps mentorship visibility explicit and project-scoped", () => {
    expect(canViewMentorRelationship({
      actorId: "member",
      mentorUserId: "lecturer",
      requestedBy: "student",
      actorHasProjectAccess: true,
    })).toBe(true);
    expect(canViewMentorRelationship({
      actorId: "lecturer",
      mentorUserId: "lecturer",
      requestedBy: "student",
      actorHasProjectAccess: false,
    })).toBe(true);
    expect(canViewMentorRelationship({
      actorId: "unrelated",
      mentorUserId: "lecturer",
      requestedBy: "student",
      actorHasProjectAccess: false,
    })).toBe(false);
  });

  it("does not allow a pending Lecturer without MENTOR_PROJECT to accept mentorship", () => {
    expect(canAcceptMentorRelationship({
      actorId: "lecturer",
      mentorUserId: "lecturer",
      status: "PENDING",
      hasMentorCapability: false,
    })).toBe(false);
  });

  it("allows the requested verified Lecturer to accept a pending mentorship request", () => {
    expect(canAcceptMentorRelationship({
      actorId: "lecturer",
      mentorUserId: "lecturer",
      status: "PENDING",
      hasMentorCapability: true,
    })).toBe(true);
    expect(canAcceptMentorRelationship({
      actorId: "other-lecturer",
      mentorUserId: "lecturer",
      status: "PENDING",
      hasMentorCapability: true,
    })).toBe(false);
  });

  it("preserves mentorship history by ending rather than deleting accepted relationships", () => {
    expect(canEndMentorRelationship({
      actorId: "owner",
      mentorUserId: "lecturer",
      requestedBy: "student",
      projectOwnerId: "owner",
      status: "ACTIVE",
    })).toBe(true);
    expect(canEndMentorRelationship({
      actorId: "owner",
      mentorUserId: "lecturer",
      requestedBy: "student",
      projectOwnerId: "owner",
      status: "PENDING",
    })).toBe(false);
  });

  it("validates lecturer clarification notes via requestMentorshipInfoSchema", () => {
    expect(requestMentorshipInfoSchema.safeParse({ note: "abc" }).success).toBe(false);
    expect(requestMentorshipInfoSchema.safeParse({ note: "  Please clarify methodology  " }).success).toBe(true);
    expect(requestMentorshipInfoSchema.safeParse({ note: "Clarify scope", extra: true }).success).toBe(false);
  });

  it("builds MENTORSHIP_INFO_REQUESTED mail targeting project support tab", () => {
    const mail = buildMentorshipMail(
      {
        event: "MENTORSHIP_INFO_REQUESTED",
        projectId: "6ab33f15-3780-2fe3-0d38-753b00000001",
        projectTitle: "AI Vulnerability Detection",
        actorName: "Dr. Tran",
      },
      "Nguyen An",
      "vi",
      "https://lumigap.example",
    );
    expect(mail.subject).toContain("Dr. Tran");
    expect(mail.text).toContain("https://lumigap.example/projects/6ab33f15-3780-2fe3-0d38-753b00000001?tab=support");
  });
  it("links a private conversation notification to its exact invitation and tab", () => {
    const mail = buildMentorshipMail({ event: "MENTORSHIP_INFO_REQUESTED", projectId: "project-a", requestId: "request-a", projectTitle: "Synthetic research", actorName: "Researcher" }, "Recipient", "vi", "https://lumigap.example");
    expect(mail.text).toContain("invitationProjectId=project-a&requestId=request-a&invitationTab=conversation");
    expect(mail.text).not.toContain("token=");
  });
});
