import { describe, expect, it, vi } from "vitest";
import { collectPaperLinkedResearchQuestions } from "../screening-review-context.js";
import { screeningPageSchema } from "../dto/screening.schema.js";

const RQ1 = { id: "11111111-1111-4111-8111-111111111111", text: "Do LLM hints improve transfer?" };
const RQ2 = { id: "22222222-2222-4222-8222-222222222222", text: "How do hints affect problem solving time?" };
const PAPER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PAPER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("screening research-question linkage", () => {
  it("validates questionId query param for UUID and NONE", () => {
    expect(screeningPageSchema.parse({ questionId: RQ1.id }).questionId).toBe(RQ1.id);
    expect(screeningPageSchema.parse({ questionId: "NONE" }).questionId).toBe("NONE");
    expect(() => screeningPageSchema.parse({ questionId: "not-a-uuid" })).toThrow();
  });

  it("respects blind-review privacy before unblinding and reveals linked RQs once unblinded or finalized", async () => {
    const blindRound = {
      id: "r-blind",
      paperId: PAPER_A,
      status: "IN_REVIEW",
      unblindedAt: null,
      settings: { reviewMode: "INDEPENDENT", blindReview: true },
    };
    const includedRound = {
      id: "r-done",
      paperId: PAPER_B,
      status: "INCLUDED",
      unblindedAt: new Date("2026-12-20T00:00:00Z"),
      settings: { reviewMode: "INDEPENDENT", blindReview: true },
    };

    const tx = {
      screeningAssignment: {
        findMany: vi.fn().mockResolvedValue([
          { id: "asg-a1", roundId: "r-blind", reviewerId: "rev-a", revision: 1 },
          { id: "asg-b1", roundId: "r-done", reviewerId: "rev-a", revision: 2 },
        ]),
      },
      screeningReview: {
        findMany: vi.fn().mockResolvedValue([
          { assignmentId: "asg-a1", revision: 1, researchQuestions: [RQ1] },
          // Older revision 1 should be ignored because assignment is at revision 2
          { assignmentId: "asg-b1", revision: 1, researchQuestions: [RQ1] },
          { assignmentId: "asg-b1", revision: 2, researchQuestions: [RQ2] },
        ]),
      },
      projectEvidenceItem: {
        findMany: vi.fn().mockResolvedValue([
          { paperId: PAPER_B, sourceSnapshot: { questionIds: [RQ1.id] } },
        ]),
      },
    } as unknown as Parameters<typeof collectPaperLinkedResearchQuestions>[0];

    // Reviewer B must NOT see Reviewer A's RQ on blinded paper A, but sees both RQ1 (evidence) & RQ2 (latest screening review) on finalized paper B in canonical plan order.
    const forPeerB = await collectPaperLinkedResearchQuestions(
      tx,
      "proj-1",
      [PAPER_A, PAPER_B],
      [RQ1, RQ2],
      { actorId: "rev-b", rounds: [blindRound, includedRound] },
    );
    expect(forPeerB.get(PAPER_A)).toBeUndefined();
    expect(forPeerB.get(PAPER_B)).toEqual([RQ1, RQ2]);

    // Reviewer A DOES see their own RQ1 on blinded paper A.
    const forAuthorA = await collectPaperLinkedResearchQuestions(
      tx,
      "proj-1",
      [PAPER_A],
      [RQ1, RQ2],
      { actorId: "rev-a", rounds: [blindRound], includeEvidence: false },
    );
    expect(forAuthorA.get(PAPER_A)).toEqual([RQ1]);
  });
});
