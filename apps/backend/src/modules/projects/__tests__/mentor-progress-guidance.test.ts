import { describe, expect, it, vi } from "vitest";
import {
  buildProgressMetricsPreview,
  stripServerGuidanceFields,
} from "../mentor-progress-guidance.js";
import { canReadMentorShare } from "../mentor-access.service.js";
import { mentorFeedbackSchema } from "../dto/mentor-access.schema.js";

describe("mentor progress guidance unit checks", () => {
  it("filters shareableEvidence in preview by canReadShare so unpermitted resources are never exposed", async () => {
    const fakeTx = {
      $queryRaw: vi.fn()
        .mockResolvedValueOnce([]) // last check-in
        .mockResolvedValueOnce([{ screened: 2n, included: 1n, added: 3n }])
        .mockResolvedValueOnce([{ screened: 5n, included: 2n, total: 6n }])
        .mockResolvedValueOnce([{ n: 1n }])
        .mockResolvedValueOnce([{ n: 4n }]),
      projectTask: {
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([]),
      },
      projectMilestone: { count: vi.fn().mockResolvedValue(1) },
      researchGap: { count: vi.fn().mockResolvedValue(1) },
      manuscriptSnapshot: { count: vi.fn().mockResolvedValue(0) },
      draftWorkspace: { count: vi.fn().mockResolvedValue(1) },
      mentorResourceShare: {
        findMany: vi.fn().mockResolvedValue([
          { id: "s1", kind: "OVERVIEW", resourceId: "p1", title: "Allowed Overview", accessMode: null },
          { id: "s2", kind: "MANUSCRIPT", resourceId: "m1", title: "Blocked Manuscript", accessMode: null },
          { id: "s3", kind: "PAPER", resourceId: "pa1", title: "Shared Paper", accessMode: "VIEW" },
        ]),
      },
    };

    const preview = await buildProgressMetricsPreview(
      fakeTx as never,
      "00000000-0000-0000-0000-000000000001",
      new Date("2026-11-01T00:00:00.000Z"),
      { preset: "SINCE_LAST", accessId: "00000000-0000-0000-0000-000000000002" },
      {
        canReadShare: share => canReadMentorShare({ permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"] }, share),
      },
    );

    expect(preview.lastCheckInAt).toBeNull();
    expect(preview.period.from).toBe("2026-11-01T00:00:00.000Z");
    expect(preview.shareableEvidence.map(s => s.title)).toEqual(["Allowed Overview", "Shared Paper"]);
  });

  it("accepts progress reports with only difficulties or only nextSteps and rejects completely empty reports", () => {
    const base = {
      kind: "MESSAGE" as const,
      body: "Update",
      clientKey: "11111111-1111-4111-8111-111111111111",
    };

    expect(
      mentorFeedbackSchema.safeParse({
        ...base,
        guidance: {
          type: "CHECK_IN",
          title: "Báo cáo tiến độ 01/12 – 04/12/2026",
          responseRequested: false,
          checkIn: { completed: "", difficulties: "Stuck on dataset cleaning", questions: "", nextSteps: "" },
        },
      }).success,
    ).toBe(true);

    expect(
      mentorFeedbackSchema.safeParse({
        ...base,
        guidance: {
          type: "CHECK_IN",
          title: "Báo cáo tiến độ 01/12 – 04/12/2026",
          responseRequested: false,
          checkIn: { completed: "", difficulties: "", questions: "", nextSteps: "Start screening next week" },
        },
      }).success,
    ).toBe(true);

    expect(
      mentorFeedbackSchema.safeParse({
        ...base,
        guidance: {
          type: "CHECK_IN",
          title: "Báo cáo tiến độ 01/12 – 04/12/2026",
          responseRequested: false,
          checkIn: { completed: "", difficulties: "", questions: "", nextSteps: "" },
        },
      }).success,
    ).toBe(false);
  });

  it("strips server-enriched snapshot fields consistently for idempotent retries", () => {
    const clientPayload = {
      type: "CHECK_IN",
      title: "Progress update Dec 1 – Dec 4, 2026",
      responseRequested: false,
      checkIn: {
        completed: "Done",
        difficulties: "",
        questions: "",
        nextSteps: "",
        period: { preset: "7D" },
        includedSections: { metrics: false, tasks: false, milestones: false, screening: false, evidence: false, gaps: false, manuscripts: false },
      },
    };
    const storedPayload = {
      ...clientPayload,
      checkIn: {
        ...clientPayload.checkIn,
        period: { preset: "7D", from: "2026-11-27T00:00:00.000Z", to: "2026-12-04T00:00:00.000Z", previousCheckInAt: null },
        provenance: { computedAt: "2026-12-04T00:00:00.000Z", senderId: "u1", senderName: "A", recipientMentorId: "m1", recipientMentorName: "B", accessId: "a1" },
      },
    };
    expect(stripServerGuidanceFields(storedPayload)).toEqual(stripServerGuidanceFields(clientPayload));
  });
});
