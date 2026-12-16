import { describe, expect, it } from "vitest";
import { deadlineState } from "../conference.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-040: deadlineState — Conference deadlines", () => {
  // Flag deadlines within 14 days and close submissions after the deadline.
  // Use 1 December 2026 at midnight UTC. There is no separate abstract deadline.
  it("UT-187 [N] 20 days left", () => {
    expect(deadlineState({ abstractDeadline: null, submissionDeadline: new Date("2026-12-21T00:00:00.000Z") }, new Date("2026-12-01T00:00:00.000Z"))).toBe("OPEN");
  });

  it("UT-188 [B] 15 days left", () => {
    expect(deadlineState({ abstractDeadline: null, submissionDeadline: new Date("2026-12-16T00:00:00.000Z") }, new Date("2026-12-01T00:00:00.000Z"))).toBe("OPEN");
  });

  it("UT-189 [B] 14 days left", () => {
    expect(deadlineState({ abstractDeadline: null, submissionDeadline: new Date("2026-12-15T00:00:00.000Z") }, new Date("2026-12-01T00:00:00.000Z"))).toBe("CLOSING_SOON");
  });

  it("UT-190 [B] Exactly at the deadline", () => {
    expect(deadlineState({ abstractDeadline: null, submissionDeadline: new Date("2026-12-01T00:00:00.000Z") }, new Date("2026-12-01T00:00:00.000Z"))).toBe("CLOSING_SOON");
  });

  it("UT-191 [B] One day late", () => {
    expect(deadlineState({ abstractDeadline: null, submissionDeadline: new Date("2026-11-30T00:00:00.000Z") }, new Date("2026-12-01T00:00:00.000Z"))).toBe("CLOSED");
  });
});
