// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { ResearchGapItem } from "@trend/shared-types";
import { GapDetailDrawer } from "@/features/gaps/components/gap-detail-drawer";

const mocks = vi.hoisted(() => ({ projectGap: vi.fn(), listChecks: vi.fn(), startCheck: vi.fn() }));

vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string) => key }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "member" } }) }));
vi.mock("@/features/gap-closure/api/gap-closure.api", () => ({ gapClosureApi: mocks }));
vi.mock("@/features/gaps/components/gap-detail-content", () => ({ GapDetailContent: () => null }));
vi.mock("@/features/gaps/components/gap-expert-validation", () => ({ GapExpertValidationPanel: () => null }));
vi.mock("../api/project-research.api", () => ({ researchApi: { gap: mocks.projectGap } }));
vi.mock("../components/project-mentor-action", () => ({ ProjectMentorAction: () => null }));
vi.mock("../components/research-attribution", () => ({ ResearchAttribution: () => null }));
// The drawer hands the closure check to the evaluation's Evaluate tab; render only that slot here.
vi.mock("../components/research-gap-evaluation", () => ({ ResearchGapEvaluation: ({ closure }: { closure?: import("react").ReactNode }) => <>{closure}</> }));

it.each([true, false])("opens existing closure flow on demand and respects canContribute=%s", async canContribute => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  // Keep lazy module loading time out of the assertion about when the query starts.
  await import("@/features/gap-closure/components/gap-closure-panel");
  const gap = {
    id: "gap-1", title: "Research candidate", topic: "Evidence synthesis", description: "Claim", rationale: "Rationale",
    suggestedResearchQuestion: "What evidence addresses the research question?",
    origin: "HUMAN", canManage: true,
  } satisfies Partial<ResearchGapItem>;
  const currentTitle = "Revised research candidate";
  mocks.projectGap.mockResolvedValue({ gap: { ...gap, title: currentTitle }, canContribute });
  mocks.listChecks.mockResolvedValue([]);
  const onDraftProposal = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <GapDetailDrawer gap={gap as ResearchGapItem} researchProjectId="project-1" isOpen onClose={vi.fn()} onDraftProposal={onDraftProposal} />
    </MemoryRouter></QueryClientProvider>));
    const dialog = document.querySelector('[role="dialog"]')!;
    const closureEntry = () => Array.from(dialog.querySelectorAll("summary")).find(summary => summary.textContent === "Closure check");
    await vi.waitFor(() => expect(closureEntry()).toBeDefined());
    expect(mocks.projectGap).toHaveBeenCalledWith("project-1", gap.id);
    expect(mocks.listChecks).not.toHaveBeenCalled();

    const draft = [...dialog.querySelectorAll("button")].find(button => button.textContent === "Draft research proposal");
    if (canContribute) {
      expect(draft).toBeDefined();
      await act(async () => draft!.click());
      expect(onDraftProposal).toHaveBeenCalledWith(expect.objectContaining({ id: gap.id, title: currentTitle }));
    } else {
      expect(draft).toBeUndefined();
    }

    const summary = closureEntry()!;
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    await act(async () => summary.click());
    expect(details.open).toBe(true);
    await vi.waitFor(() => expect(mocks.listChecks).toHaveBeenCalledWith(gap.id));
    await vi.waitFor(() => expect(Boolean(dialog.querySelector("form"))).toBe(canContribute));
    expect(mocks.startCheck).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  }
});
