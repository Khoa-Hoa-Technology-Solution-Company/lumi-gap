// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BriefGapAnalysisCard } from "../components/brief-gap-analysis-card";

const mocks = vi.hoisted(() => ({ discovery: vi.fn() }));
vi.mock("../api/project-research.api", () => ({ researchApi: mocks }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "actor" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string, variables?: Record<string, string | number>) => key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(variables?.[name] ?? name)) }) }));

const base = { eligibleCount: 3, minPapers: 2, maxPapers: 10, latestAnalysis: null };
const briefAnalysis = {
  briefId: "b 1", analysisId: "a1", topic: "Federated learning", researchQuestion: "Does it transfer?", status: "ready",
  createdAt: "2026-12-01T00:00:00Z", includedPaperCount: 4, evidencePaperCount: 5,
  gaps: [{ id: "g1", title: "Gap one" }, { id: "g 2", title: "Gap two" }],
};
let host: HTMLDivElement, root: Root, client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });
async function render() {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><BriefGapAnalysisCard projectId="p" /></MemoryRouter></QueryClientProvider>));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

it("renders nothing when the project has no brief analysis", async () => {
  mocks.discovery.mockResolvedValue({ ...base, briefAnalysis: null });
  await render();
  expect(host.innerHTML).toBe("");
});

it("renders nothing when the overview request fails", async () => {
  mocks.discovery.mockRejectedValue(new Error("boom"));
  await render();
  expect(host.innerHTML).toBe("");
});

it("shows the heading, the included count and links to each gap and the brief", async () => {
  mocks.discovery.mockResolvedValue({ ...base, briefAnalysis });
  await render();
  expect(host.textContent).toContain("Gap analysis from the research brief");
  expect(host.textContent).toContain("4 of 5 evidence papers are included in this project");
  expect(host.textContent).toContain("Does it transfer?");
  expect(host.querySelector('a[href="/research-gaps?gap=g1"]')?.textContent).toBe("Gap one");
  expect(host.querySelector('a[href="/research-gaps?gap=g%202"]')).not.toBeNull();
  expect(host.querySelector('a[href="/research-briefs/b%201"]')).not.toBeNull();
});

it("says the analysis is not ready and lists no gaps otherwise", async () => {
  mocks.discovery.mockResolvedValue({ ...base, briefAnalysis: { ...briefAnalysis, status: "analyzing" } });
  await render();
  expect(host.textContent).toContain("The brief's gap analysis is not ready yet.");
  expect(host.querySelector('a[href^="/research-gaps"]')).toBeNull();
});
