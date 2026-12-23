// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { ResearchGapItem } from "@trend/shared-types";
import { ProjectGapList, ProjectGapResults } from "../components/project-gap-results";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string, args?: Record<string, string | number>) => key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(args?.[name] ?? name)) }) }));
vi.mock("../components/research-gap-evaluation", () => ({ assessmentLabels: { PROPOSED: "Proposed candidate" } }));
const gap: ResearchGapItem = {
  id: "g1", title: "Replication across institutions", topic: "Learning", normalizedTopic: "learning", description: "A bounded research opportunity.",
  rationale: "One institution [1]", suggestedResearchQuestion: "Do outcomes replicate across institutions?", observedLimitation: "Single institution in the available source [1].",
  supportingPaperIds: ["p1"], supportingPapers: [{ id: "p1", title: "Original study" }], evidencePaperIds: ["p1"], evidencePapers: [{ id: "p1", title: "Original study" }],
  confidence: 0, evidenceStatus: "weak", source: "standalone", userId: "actor", status: "active", createdAt: "2026-10-19T00:00:00Z", origin: "AI_ASSISTED", assessmentStatus: "PROPOSED",
};
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => { await cleanup?.(); vi.unstubAllGlobals(); });
async function render(value = gap) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host), open = vi.fn();
  await act(async () => root.render(<MemoryRouter><ProjectGapResults gaps={[value]} onOpen={open} /></MemoryRouter>));
  cleanup = async () => { await act(async () => root.unmount()); host.remove(); };
  return { host, open };
}
it("shows an actionable question, its source limitation and actual supporting papers", async () => {
  const { host, open } = await render();
  expect(host.textContent).toContain(gap.suggestedResearchQuestion); expect(host.textContent).toContain(gap.observedLimitation);
  expect(host.textContent).toContain("1 supporting papers"); expect(host.querySelector('a[href="/papers/p1"]')).not.toBeNull();
  expect(host.querySelector('a[href*="tab=papers&source="]')).toBeNull();
  expect(host.textContent).not.toContain("99%"); expect(host.textContent).not.toContain("v1");
  await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === gap.title)!.click());
  expect(open).toHaveBeenCalledWith(gap);
});
it.each(["HUMAN", "AI_ASSISTED"] as const)("uses the AI indicator only when the candidate's recorded origin is AI-assisted: %s", async origin => {
  const { host, open } = await render({ ...gap, origin });
  expect(host.querySelectorAll("svg.lucide-sparkles")).toHaveLength(origin === "AI_ASSISTED" ? 1 : 0);
  expect(host.textContent).toContain(origin === "HUMAN" ? "Human proposal" : "AI-suggested candidate");
  await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === gap.title)!.click());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ origin }));
});
it("preserves earlier candidates and explains that reanalysis is needed for the new format", async () => {
  const { host } = await render({ ...gap, suggestedResearchQuestion: undefined });
  expect(host.textContent).toContain("These earlier results are saved"); expect(host.textContent).toContain(gap.description);
});
it("labels imported sources as unreviewed references and opens corpus metadata instead of implying project inclusion", async () => {
  const { host } = await render({ ...gap, importedFrom: { kind: "GLOBAL_GAP", gapId: "original", version: 3, title: gap.title, topic: gap.topic, importedAt: "2026-11-29T00:00:00Z", sourceUpdatedAt: "2026-11-29T00:00:00Z", source: "standalone", paperReferences: [], evidenceReferences: [] } });
  expect(host.textContent).toContain("Imported opportunity · needs review");
  expect(host.textContent).toContain("Original opportunity references");
  expect(host.querySelector('a[href="/papers/p1"]')).not.toBeNull();
  expect(host.querySelector('a[href*="tab=papers"]')).toBeNull();
});
it("marks the latest analysis only when other candidates are listed with it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  cleanup = async () => { await act(async () => root.unmount()); host.remove(); };
  const latest = { ...gap, analysisId: "latest" }, older = { ...gap, id: "g2", analysisId: "older" };
  const show = (gaps: ResearchGapItem[]) => act(async () => root.render(<MemoryRouter><ProjectGapResults gaps={gaps} onOpen={vi.fn()} highlightAnalysisId="latest" /></MemoryRouter>));
  await show([latest]); expect(host.querySelectorAll(".gap-new-badge")).toHaveLength(0);
  await show([latest, older]); expect(host.querySelectorAll(".gap-new-badge")).toHaveLength(1);
});
async function renderList(props: Partial<Parameters<typeof ProjectGapList>[0]> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host), onSource = vi.fn(), onAssessment = vi.fn();
  await act(async () => root.render(<MemoryRouter><ProjectGapList projectId="project" gaps={[gap]} total={1} page={1} totalPages={1} onPage={vi.fn()} source="all" onSource={onSource}
    assessment="all" onAssessment={onAssessment} onOpen={vi.fn()} loading={false} error={false} onRetry={vi.fn()} readOnly={false} topic="Learning" {...props} /></MemoryRouter>));
  cleanup = async () => { await act(async () => root.unmount()); host.remove(); };
  const button = (text: string) => [...host.querySelectorAll("button")].find(item => item.textContent?.includes(text));
  return { host, button, onSource };
}
it("lists every candidate once and filters by source", async () => {
  const { host, button, onSource } = await renderList();
  expect(host.querySelectorAll(".gap-row")).toHaveLength(1); expect(button("Propose a gap")).toBeDefined();
  await act(async () => button("Team proposals")!.click()); expect(onSource).toHaveBeenCalledWith("team");
});
it("hides filters while there is nothing to filter, but keeps them when they caused the empty list", async () => {
  const { host } = await renderList({ gaps: [], total: 0 });
  expect(host.querySelector(".gap-list-filters")).toBeNull(); expect(host.textContent).toContain("No research gap candidates yet");
  await cleanup?.();
  const filtered = await renderList({ gaps: [], total: 0, source: "team" });
  expect(filtered.host.querySelector(".gap-list-filters")).not.toBeNull(); expect(filtered.host.textContent).toContain("No candidate matches these filters");
});
it("offers a way back to every candidate when one saved analysis is listed", async () => {
  const onShowAll = vi.fn(), { host, button } = await renderList({ onShowAll });
  expect(host.querySelector('[aria-label="Filter by source"]')).toBeNull();
  await act(async () => button("All candidates")!.click()); expect(onShowAll).toHaveBeenCalledOnce();
});
it("does not offer proposals in a read-only project", async () => {
  expect((await renderList({ readOnly: true })).button("Propose a gap")).toBeUndefined();
});
