// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IProject, PublicResearchProject } from "@trend/shared-types";
import { PublicProjectView } from "../components/public-project-view";

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, language: "en" }),
}));

vi.mock("@/features/academic-profile/hooks/use-academic-profile", () => ({
  useAcademicAvatar: () => null,
}));

const baseProject: IProject = {
  _id: "p-1",
  title: "LumiGap",
  description: "Internal description",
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

const research: PublicResearchProject = {
  team: [{ name: "Thanh Nguyen", role: "OWNER", href: "/u/thanh", creditRoles: [] }],
  keywords: [], objectives: [], questions: [], outcomes: "", outputs: [], publications: [],
};

let root: ReturnType<typeof createRoot>;
function render(project: IProject, guest = false, hash = "") {
  const container = document.createElement("div");
  root = createRoot(container);
  act(() => root.render(<MemoryRouter initialEntries={[{ pathname: "/projects/p-1", hash, state: { fromPortfolio: "/u/ngoc?tab=portfolio" } }]}>
    <PublicProjectView project={project} guest={guest} />
  </MemoryRouter>));
  return container;
}

afterEach(() => act(() => root.unmount()));

describe("PublicProjectView", () => {
  it("renders the approved introduction and omits the workspace README", () => {
    const container = render(baseProject);
    expect(container.querySelector("h1")?.textContent).toBe("LumiGap");
    expect(container.textContent).toContain("Short public summary");
    expect(container.textContent).toContain("Computer Science");
    expect(container.textContent).not.toContain("README.md");
    expect(container.textContent).not.toContain("LumiGap Overview");
    expect(container.querySelector("aside")).toBeNull();
  });

  it("places a short introduction beside the public roster without duplicating status or showing empty results", () => {
    const container = render({ ...baseProject, publicResearch: research });
    expect(container.querySelector(".public-project-body > section")?.textContent).toContain("Short public summary");
    expect(container.querySelector('aside a[href="/u/thanh"]')?.textContent).toContain("Thanh Nguyen");
    expect(container.textContent?.match(/Active/g)).toHaveLength(1);
    expect(container.querySelectorAll("h2")).toHaveLength(2);
    expect(container.querySelector("#research-outputs, #research-publications")).toBeNull();
  });

  it("never falls back to internal text or a roster with no public entries", () => {
    const container = render({
      ...baseProject, visibility: "PUBLIC_SUMMARY", publicSummary: undefined,
      publicResearch: { ...research, team: [], teamCounts: { members: 0, formerMembers: 0, mentors: 0, formerMentors: 0 } },
    });
    expect(container.textContent).toContain("Public project summary");
    expect(container.textContent).not.toContain("Internal description");
    expect(container.querySelector("aside")).toBeNull();
  });

  it("shows public roles and returns only the matching mentor to the originating tab", () => {
    const container = render({ ...baseProject, publicResearch: {
      ...research,
      team: [...research.team, { name: "Ngoc", role: "MENTOR", href: "/u/ngoc", creditRoles: [] }],
      teamCounts: { members: 3, mentors: 1, formerMembers: 0, formerMentors: 0 },
    } }, true);
    expect(container.querySelector('aside a[href="/u/ngoc?tab=portfolio"]')?.textContent).toContain("Project mentor");
    expect(container.querySelector('aside a[href="/u/thanh"]')?.textContent).toContain("Project owner");
    expect(container.querySelectorAll('aside a[href^="/u/"]')).toHaveLength(2);
    expect(container.textContent).toContain("2 other contributors chose to remain hidden");
    expect(container.textContent).not.toContain("Internal description");
  });

  it.each(["#research-outputs", "#research-publications"])("highlights only the requested portfolio section at %s", hash => {
    const container = render({ ...baseProject, publicResearch: {
      ...research,
      objectives: ["Describe the cohort"], questions: ["What changed?"], outcomes: "Final report",
      outputs: [{ id: "o1", versionId: "v1", versionLabel: "1", title: "Cohort dataset", kind: "DATASET", exposure: "METADATA" }],
      publications: [{ id: "p1", title: "Cohort paper", type: "JOURNAL_ARTICLE", sources: ["CROSSREF"], metadataVerification: "EXTERNAL_METADATA" }],
    } }, true, hash);
    expect(container.querySelectorAll("[data-linked]")).toHaveLength(1);
    expect(container.querySelector("[data-linked]")).toBe(container.querySelector(hash));
    expect(container.querySelector("#research-outputs h2")?.textContent).toContain("Project outputs");
    expect(container.querySelector("#research-publications h2")?.textContent).toContain("Related publications");
    expect(container.querySelector("#research-outputs")?.textContent).toContain("Cohort dataset");
    expect(container.querySelector("#research-publications")?.textContent).toContain("Cohort paper");
    expect(container.textContent).toContain("What changed?");
    expect(container.textContent).toContain("Final report");
  });
});
