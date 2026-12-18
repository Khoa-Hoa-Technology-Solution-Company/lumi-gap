import { describe, expect, it } from "vitest";
import { screeningSubmitSchema, screeningAssignSchema } from "../dto/screening.schema.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-024: screeningSubmitSchema — Screening ballots", () => {
  // Require explicit confirmation and a reason for exclusion or uncertainty.
  // Submit a confirmed ballot for revision 1 with a valid request ID.
  it("UT-115 [N] Include the paper.", () => {
    expect(screeningSubmitSchema.safeParse({
      decision: "INCLUDE",
      clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472",
      expectedRevision: 1,
      confirmed: true,
    })).toMatchObject({ success: true });
  });

  it("UT-116 [A] Confirmation is missing.", () => {
    expect(screeningSubmitSchema.safeParse({
      decision: "INCLUDE",
      clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472",
      expectedRevision: 1,
      confirmed: false,
    })).toMatchObject({ success: false });
  });

  it("UT-117 [A] Exclude without a reason.", () => {
    expect(screeningSubmitSchema.safeParse({
      decision: "EXCLUDE",
      clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472",
      expectedRevision: 1,
      confirmed: true,
    })).toMatchObject({ success: false });
  });

  it("UT-118 [B] Exclude with a two-character reason.", () => {
    expect(screeningSubmitSchema.safeParse({
      decision: "EXCLUDE",
      clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472",
      expectedRevision: 1,
      confirmed: true,
      exclusionReason: "NA",
    })).toMatchObject({ success: false });
  });

  it("UT-119 [B] Exclude with a three-character reason.", () => {
    expect(screeningSubmitSchema.safeParse({
      decision: "EXCLUDE",
      clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472",
      expectedRevision: 1,
      confirmed: true,
      exclusionReason: "Age",
    })).toMatchObject({ success: true });
  });

  it("UT-120 [A] Unsure without a comment.", () => {
    expect(screeningSubmitSchema.safeParse({
      decision: "UNSURE",
      clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472",
      expectedRevision: 1,
      confirmed: true,
    })).toMatchObject({ success: false });
  });

  it("UT-121 [N] Unsure with a question.", () => {
    expect(screeningSubmitSchema.safeParse({
      decision: "UNSURE",
      clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472",
      expectedRevision: 1,
      confirmed: true,
      comment: "Which age group?",
    })).toMatchObject({ success: true });
  });
});

describe("Report 5 FN-025: screeningAssignSchema — Reviewer assignment", () => {
  // Require reviewers for manual assignment and prevent duplicate selections.
  // Use one screening round and a valid request ID.
  it("UT-122 [N] Assign a single reviewer.", () => {
    expect(screeningAssignSchema.safeParse({
      roundIds: ["781b1e98-053d-4ea9-b734-38153e4b9472"],
      clientKey: "15333784-0257-4df8-ab15-b9d11b8c1145",
      mode: "MANUAL",
      reviewerIds: ["781b1e98-053d-4ea9-b734-38153e4b9472"],
    })).toMatchObject({ success: true });
  });

  it("UT-123 [A] Manual assignment without a reviewer.", () => {
    expect(screeningAssignSchema.safeParse({
      roundIds: ["781b1e98-053d-4ea9-b734-38153e4b9472"],
      clientKey: "15333784-0257-4df8-ab15-b9d11b8c1145",
      mode: "MANUAL",
    })).toMatchObject({ success: false });
  });

  it("UT-124 [A] Select the same reviewer twice.", () => {
    expect(screeningAssignSchema.safeParse({
      roundIds: ["781b1e98-053d-4ea9-b734-38153e4b9472"],
      clientKey: "15333784-0257-4df8-ab15-b9d11b8c1145",
      mode: "MANUAL",
      reviewerIds: ["781b1e98-053d-4ea9-b734-38153e4b9472", "781b1e98-053d-4ea9-b734-38153e4b9472"],
    })).toMatchObject({ success: false });
  });

  it("UT-125 [B] Automatic assignment without a named reviewer.", () => {
    expect(screeningAssignSchema.safeParse({
      roundIds: ["781b1e98-053d-4ea9-b734-38153e4b9472"],
      clientKey: "15333784-0257-4df8-ab15-b9d11b8c1145",
      mode: "AUTO",
    })).toMatchObject({ success: true });
  });
});
