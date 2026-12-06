// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { IProject } from "@trend/shared-types";
import { PublicProjectView } from "../components/public-project-view";

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, language: "en" }),
}));

const baseProject: IProject = {
  _id: "p-1",
  title: "LumiGap",
  description: "Short public summary",
  publicSummary: "Short public summary",
  publicReadme: "# LumiGap Overview\n\nThis is the **public README**.",
  researchField: "Computer Science",
  researchAreas: ["Computer Science", "Artificial Intelligence"],
  status: "ACTIVE",
  visibility: "PUBLIC",
  isPublicSummary: true,
  ownerId: "",
  members: [],
  papers: [],
  memberCount: 0,
  paperCount: 0,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-05T00:00:00.000Z",
};

describe("PublicProjectView", () => {
  it("renders title, summary, research areas, and Markdown README.md", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      act(() => {
        root.render(<PublicProjectView project={baseProject} />);
      });
      expect(container.querySelector("h1")?.textContent).toBe("LumiGap");
      expect(container.textContent).toContain("Short public summary");
      expect(container.textContent).toContain("README.md");
      expect(container.querySelector(".project-readme-content h1")?.textContent).toBe("LumiGap Overview");
      expect(container.querySelector(".project-readme-content strong")?.textContent).toBe("public README");
    } finally {
      act(() => root.unmount());
    }
  });
});
