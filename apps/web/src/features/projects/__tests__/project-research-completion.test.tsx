// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { IProject, ResearchCompletionReadiness } from "@trend/shared-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectResearchCompletion } from "../components/project-research-completion";

const mocks = vi.hoisted(() => ({
  getReadiness: vi.fn(),
  completeProject: vi.fn(),
  reopenProject: vi.fn(),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ language: "en", t: (key: string) => key }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "owner-1" } }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../api/research-outcomes.api", () => ({
  researchOutcomesApi: {
    getCompletionReadiness: mocks.getReadiness,
    completeProject: mocks.completeProject,
    reopenProject: mocks.reopenProject,
  },
}));

const baseProject: IProject = {
  _id: "proj-1",
  title: "Neural Retrieval Study",
  visibility: "PRIVATE",
  status: "ACTIVE",
  ownerId: "owner-1",
  accessRole: "OWNER",
  version: 5,
  memberCount: 2,
  paperCount: 4,
  members: [],
  papers: [],
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-10T00:00:00Z",
};

const baseReadiness: ResearchCompletionReadiness = {
  projectId: "proj-1",
  projectTitle: "Neural Retrieval Study",
  projectStatus: "ACTIVE",
  outputCount: 1,
  manuscriptCount: 1,
  finalizedSnapshotCount: 1,
  verifiedAttributionCount: 1,
  contributionCount: 2,
  pendingContributionCount: 2,
  incompleteTaskCount: 0,
  activeMentorshipCount: 0,
  completedMentorshipCount: 0,
  publicationAttemptCount: 0,
  publishedCount: 0,
  openIntegrityCaseCount: 0,
  purgeHoldBlocked: false,
  latestCompletionRecord: null,
  completionHistory: [],
  notices: [],
};

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.unstubAllGlobals();
});

async function renderCompletion(project: IProject) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ProjectResearchCompletion project={project} />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
  });
}

describe("ProjectResearchCompletion", () => {
  it("confirms completion in one click via dialog with no form inputs and shows non-blocking warnings", async () => {
    mocks.getReadiness.mockResolvedValue(baseReadiness);
    mocks.completeProject.mockResolvedValue({ id: "rec-1", outcome: "COMPLETED" });

    await renderCompletion(baseProject);

    const openBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Mark as completed"),
    )!;
    expect(openBtn).toBeTruthy();

    await act(async () => openBtn.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.querySelector("textarea")).toBeNull();
    expect(dialog.querySelector("select")).toBeNull();
    expect(dialog.textContent).toContain("2 contributions awaiting review or resolution");

    const confirmBtn = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Confirm completion"),
    )!;
    expect(confirmBtn.disabled).toBe(false);

    await act(async () => confirmBtn.click());
    expect(mocks.completeProject).toHaveBeenCalledWith(
      "proj-1",
      expect.objectContaining({
        outcome: "COMPLETED",
        expectedVersion: 5,
        clientKey: expect.any(String),
      }),
    );
  });

  it("reopens a completed or legacy ON_HOLD project in one click with no reason form", async () => {
    mocks.getReadiness.mockResolvedValue({ ...baseReadiness, projectStatus: "ON_HOLD", pendingContributionCount: 0 });
    mocks.reopenProject.mockResolvedValue({ projectId: "proj-1", status: "ACTIVE", reopenedAt: "2026-12-28T00:00:00Z", reason: "" });

    await renderCompletion({ ...baseProject, status: "ON_HOLD" });

    const reopenBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Reopen project"),
    )!;
    expect(reopenBtn).toBeTruthy();

    await act(async () => reopenBtn.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector("textarea")).toBeNull();

    const confirmBtn = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(b =>
      b.textContent?.includes("Confirm reopening"),
    )!;
    await act(async () => confirmBtn.click());
    expect(mocks.reopenProject).toHaveBeenCalledWith("proj-1");
  });
});
