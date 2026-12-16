import { describe, expect, it } from "vitest";
import { canShowAcademicIdentity, canExposeForumProject } from "../forum.rules.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-038: canShowAcademicIdentity — Profile privacy", () => {
  // Apply the profile visibility setting to the viewer.
  // The viewer opens an academic discussion.
  it("UT-179 [N] A guest views a public profile.", () => {
    expect(canShowAcademicIdentity("PUBLIC", false, false)).toBe(true);
  });

  it("UT-180 [A] A guest views a members-only profile.", () => {
    expect(canShowAcademicIdentity("MEMBERS_ONLY", false, false)).toBe(false);
  });

  it("UT-181 [N] A member views a members-only profile.", () => {
    expect(canShowAcademicIdentity("MEMBERS_ONLY", true, false)).toBe(true);
  });

  it("UT-182 [A] A member views another private profile.", () => {
    expect(canShowAcademicIdentity("PRIVATE", true, false)).toBe(false);
  });

  it("UT-183 [N] The owner views a private profile.", () => {
    expect(canShowAcademicIdentity("PRIVATE", true, true)).toBe(true);
  });
});

describe("Report 5 FN-039: canExposeForumProject — Project links", () => {
  // Show a project summary in the forum only when summary sharing is enabled.
  // Read the visibility of the referenced project.
  it("UT-184 [N] Public summary", () => {
    expect(canExposeForumProject("PUBLIC_SUMMARY")).toBe(true);
  });

  it("UT-185 [A] Private workspace", () => {
    expect(canExposeForumProject("PRIVATE")).toBe(false);
  });

  it("UT-186 [A] Unknown setting", () => {
    expect(canExposeForumProject("UNKNOWN")).toBe(false);
  });
});
