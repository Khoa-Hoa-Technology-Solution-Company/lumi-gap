import { describe, expect, it } from "vitest";
import { artifactDeleteError } from "../artifact-status.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-013: artifactDeleteError — Review history", () => {
  // Keep a report when a review is in progress or a reviewer has completed one.
  // Count active and completed requests for the same report.
  it("UT-062 [N] No requests", () => {
    expect(artifactDeleteError({ activeRequestCount: 0, completedRequestCount: 0 })).toBeNull();
  });

  it("UT-063 [B] First active request", () => {
    expect(artifactDeleteError({ activeRequestCount: 1, completedRequestCount: 0 })).toEqual(expect.stringMatching(/review/i));
  });

  it("UT-064 [B] One completed review", () => {
    expect(artifactDeleteError({ activeRequestCount: 0, completedRequestCount: 1 })).toEqual(expect.stringMatching(/review/i));
  });

  it("UT-065 [A] Both active and completed reviews", () => {
    expect(artifactDeleteError({ activeRequestCount: 1, completedRequestCount: 2 })).toEqual(expect.stringMatching(/review/i));
  });
});
