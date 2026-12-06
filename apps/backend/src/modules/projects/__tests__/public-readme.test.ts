import { describe, expect, it } from "vitest";
import { resolvePublicReadme } from "../project.service.js";

describe("resolvePublicReadme", () => {
  it("returns README.md content when the team wrote or updated README.md", () => {
    expect(
      resolvePublicReadme(
        { description: "Private initial note", publicSummary: "Public summary" },
        { problem: "# LumiGap\n\nDetailed public README", version: 2 },
      ),
    ).toBe("# LumiGap\n\nDetailed public README");
  });

  it("hides an untouched private description seed when a different publicSummary was explicitly chosen", () => {
    expect(
      resolvePublicReadme(
        { description: "CONFIDENTIAL objectives", publicSummary: "Safe public introduction" },
        { problem: "CONFIDENTIAL objectives", version: 1 },
      ),
    ).toBeUndefined();
  });

  it("exposes README when the owner published the same description as publicSummary", () => {
    expect(
      resolvePublicReadme(
        { description: "LumiGap overview", publicSummary: "LumiGap overview" },
        { problem: "LumiGap overview", version: 1 },
      ),
    ).toBe("LumiGap overview");
  });

  it("returns undefined when README is empty", () => {
    expect(resolvePublicReadme({ description: "Desc", publicSummary: "Desc" }, { problem: "   ", version: 2 })).toBeUndefined();
  });
});
