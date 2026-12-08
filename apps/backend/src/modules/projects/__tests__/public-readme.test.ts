import { describe, expect, it } from "vitest";
import { isPublicResearchProject } from "../public-research-project.js";

describe("public project eligibility", () => {
  const project = { deletedAt: null };
  it("requires an approved public summary as well as public visibility", () => {
    expect(isPublicResearchProject({ ...project, publicSummary: "Approved summary", visibility: "PRIVATE" })).toBe(false);
    expect(isPublicResearchProject({ ...project, publicSummary: "  ", visibility: "PUBLIC" })).toBe(false);
    expect(isPublicResearchProject({ ...project, publicSummary: "Approved summary", visibility: "PUBLIC_SUMMARY" })).toBe(true);
    expect(isPublicResearchProject({ ...project, publicSummary: "Approved summary", visibility: "PUBLIC" })).toBe(true);
  });
});
