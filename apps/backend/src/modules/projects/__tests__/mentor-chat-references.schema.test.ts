import { describe, expect, it } from "vitest";
import { mentorChatReferenceListSchema, mentorChatReferenceSchema, mentorFeedbackSchema } from "../dto/mentor-access.schema.js";

const validId = "11111111-1111-4111-8111-111111111111";
const clientKey = "22222222-2222-4222-8222-222222222222";

describe("mentor chat reference schemas", () => {
  it("accepts all four research reference kinds", () => {
    for (const kind of ["PAPER", "TASK", "MANUSCRIPT_SNAPSHOT", "SUBMISSION_REVISION"] as const) {
      expect(mentorChatReferenceSchema.parse({ kind, id: validId })).toEqual({ kind, id: validId });
      expect(mentorChatReferenceListSchema.parse({ kind })).toEqual({ kind, q: "", page: 1 });
    }
  });

  it("allows sending a mentor chat message with a reference and empty body", () => {
    const parsed = mentorFeedbackSchema.parse({
      shareId: null,
      replyToId: null,
      kind: "MESSAGE",
      body: "",
      creditRoles: [],
      clientKey,
      reference: { kind: "PAPER", id: validId },
    });
    expect(parsed.body).toBe("");
    expect(parsed.reference).toEqual({ kind: "PAPER", id: validId });
  });

  it("rejects an empty message without a reference", () => {
    expect(() =>
      mentorFeedbackSchema.parse({
        shareId: null,
        replyToId: null,
        kind: "MESSAGE",
        body: "   ",
        creditRoles: [],
        clientKey,
      }),
    ).toThrow();
  });

  it("rejects attaching a chat reference to non-MESSAGE feedback or guidance threads", () => {
    expect(() =>
      mentorFeedbackSchema.parse({
        shareId: null,
        replyToId: null,
        kind: "COMMENT",
        body: "Note",
        creditRoles: [],
        clientKey,
        reference: { kind: "TASK", id: validId },
      }),
    ).toThrow();

    expect(() =>
      mentorFeedbackSchema.parse({
        shareId: null,
        replyToId: null,
        kind: "MESSAGE",
        body: "Note",
        creditRoles: [],
        clientKey,
        reference: { kind: "TASK", id: validId },
        guidance: { type: "QUESTION", title: "Need advice", responseRequested: true },
      }),
    ).toThrow();
  });
});
