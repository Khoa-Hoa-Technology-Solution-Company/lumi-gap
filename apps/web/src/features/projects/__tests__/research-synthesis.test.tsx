// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { autoSelectEvidence, ProjectGapAnalysisForm, ResearchSynthesis } from "../components/research-synthesis";
import { ProjectResearchWorkspace } from "../components/project-research-workspace";

const mocks = vi.hoisted(() => Object.fromEntries(["synthesis", "synthesisHistory", "saveSynthesis", "acceptSynthesis", "generateSynthesis", "evidence", "questions", "matrix", "leave"].map(key => [key, vi.fn()])));
vi.mock("../api/project-research.api", () => ({ researchApi: mocks }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "actor" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../components/workspace-common", async importOriginal => ({ ...await importOriginal<object>(), canLeaveWorkspace: mocks.leave }));

const sources = [1, 2, 3].map(index => ({ id: `e${index}`, paperId: `p${index}`, version: 2, sourceTitle: `Study ${index}`, claim: `Finding ${index}`, revisionId: `r${index}` }));
const synthesis = { id: "p", revisionId: "s1", version: 3, status: "ACCEPTED", sources, commonFindings: "Shared finding [1] [2] [3]", contradictions: "", openQuestions: "", rationale: "Checked", origin: "HUMAN", stale: false };
let host: HTMLDivElement, root: Root, client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks(); (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.synthesis!.mockResolvedValue(synthesis); mocks.synthesisHistory!.mockResolvedValue([]); mocks.leave!.mockResolvedValue(true);
  mocks.evidence!.mockResolvedValue({ items: sources, page: 1, pageSize: 20, total: 3, hasNext: false });
  mocks.questions!.mockResolvedValue([]);
  mocks.matrix!.mockResolvedValue({ canEdit: false, criteria: [], rows: [], total: 0, truncated: false, questions: [], themes: [] });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); });
async function render(node: ReactNode, route = "/projects/p?tab=gaps") {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[route]}>{node}</MemoryRouter></QueryClientProvider>));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
}
async function click(text: string) { const button = [...host.querySelectorAll("button")].find(item => item.textContent === text); expect(button).toBeTruthy(); await act(async () => button!.click()); }
async function fill(label: string, text: string) {
  const input = [...host.querySelectorAll("label")].find(item => item.textContent?.startsWith(label))?.querySelector("input,textarea") as HTMLInputElement;
  expect(input).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(input, text); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
it("blocks gap analysis until a synthesis has been accepted", async () => {
  mocks.synthesis!.mockResolvedValue(null); const analyze = vi.fn();
  await render(<ProjectGapAnalysisForm projectId="p" defaultTopic="Learning" isAnalyzing={false} onAnalyze={analyze} />);
  expect(host.textContent).toContain("Review the synthesis before finding gaps"); expect(host.querySelector("form")).toBeNull(); expect(analyze).not.toHaveBeenCalled();
});
it("submits only the pinned synthesis and its exact paper set", async () => {
  const analyze = vi.fn(); await render(<ProjectGapAnalysisForm projectId="p" defaultTopic="Learning" isAnalyzing={false} onAnalyze={analyze} />);
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(analyze).toHaveBeenCalledWith({ projectId: "p", topic: "Learning", synthesisRevisionId: "s1", evidenceMode: "selected", selectedPaperIds: ["p1", "p2", "p3"] });
});
it("blocks an accepted but stale synthesis", async () => {
  mocks.synthesis!.mockResolvedValue({ ...synthesis, stale: true });
  await render(<ProjectGapAnalysisForm projectId="p" isAnalyzing={false} onAnalyze={vi.fn()} />);
  expect(host.querySelector("form")).toBeNull(); expect(host.textContent).toContain("Review the synthesis");
});
it("keeps the version the reviewer opened when another member edits the draft", async () => {
  mocks.synthesis!.mockResolvedValue({ ...synthesis, status: "DRAFT" }); mocks.acceptSynthesis!.mockRejectedValue(new Error("Conflict"));
  await render(<ResearchSynthesis projectId="p" readOnly={false} />);
  await fill("Review rationale", "Checked the cited sources");
  await act(async () => client.setQueryData(["project-research", "actor", "p", "synthesis"], { ...synthesis, version: 4, status: "DRAFT" }));
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(mocks.acceptSynthesis).toHaveBeenCalledWith("p", { expectedVersion: 3, rationale: "Checked the cited sources" });
  expect(host.querySelector("input")?.value).toBe("Checked the cited sources");
});
it("keeps the editor's original version and retained text on a conflict", async () => {
  mocks.saveSynthesis!.mockRejectedValue(new Error("Conflict"));
  await render(<ResearchSynthesis projectId="p" readOnly={false} />); await click("Revise synthesis");
  await fill("Shared findings", "My revised finding [1]");
  await act(async () => client.setQueryData(["project-research", "actor", "p", "synthesis"], { ...synthesis, version: 4 }));
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(mocks.saveSynthesis).toHaveBeenCalledWith("p", expect.objectContaining({ expectedVersion: 3, commonFindings: "My revised finding [1]" }));
  expect(host.querySelector("textarea")?.value).toBe("My revised finding [1]");
});
it("opens with the sources already chosen and drafts with AI in one click, without approving it", async () => {
  mocks.synthesis!.mockResolvedValue(null); mocks.generateSynthesis!.mockResolvedValue({ version: 1 });
  await render(<ResearchSynthesis projectId="p" readOnly={false} />);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(mocks.evidence).toHaveBeenCalledWith("p", expect.objectContaining({ state: "ACCEPTED", pageSize: 50 }));
  await click("Draft with AI · 20 credits");
  expect(mocks.generateSynthesis).toHaveBeenCalledWith("p", { expectedVersion: 0, evidence: sources.map(source => ({ id: source.id, version: source.version })) });
  expect(mocks.acceptSynthesis).not.toHaveBeenCalled();
});
it("lets members change the chosen sources without repeated discard prompts", async () => {
  mocks.synthesis!.mockResolvedValue(null);
  await render(<ResearchSynthesis projectId="p" readOnly={false} />);
  await act(async () => { host.querySelector<HTMLDetailsElement>(".synthesis-source-picker")!.open = true; host.querySelector(".synthesis-source-picker")!.dispatchEvent(new Event("toggle")); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  expect(mocks.leave).not.toHaveBeenCalled();
  expect(host.textContent).toContain("At least 3 papers with verified extractions are needed");
  expect([...host.querySelectorAll("button")].find(button => button.textContent?.includes("Draft with AI"))?.disabled).toBe(true);
});
it("picks every paper before a second extraction of any paper, findings first, within the limits", () => {
  const item = (paperId: string, id: string, evidenceKind?: string) => ({ id, paperId, version: 1, sourceTitle: paperId, claim: id, evidenceKind }) as never;
  const picked = autoSelectEvidence([item("a", "a-limit", "LIMITATION"), item("a", "a-find", "FINDING"), item("b", "b-method", "METHOD"), item("c", "c-find")]);
  expect(picked.map(source => source.id)).toEqual(["a-find", "b-method", "c-find", "a-limit"]);
  const many = Array.from({ length: 12 }, (_, paper) => Array.from({ length: 5 }, (_, index) => item(`p${paper}`, `p${paper}-${index}`))).flat();
  const limited = autoSelectEvidence(many);
  expect(limited).toHaveLength(30); expect(new Set(limited.map(source => source.paperId)).size).toBe(10);
});
it("accepts a draft without requiring a typed rationale", async () => {
  mocks.synthesis!.mockResolvedValue({ ...synthesis, status: "DRAFT" }); mocks.acceptSynthesis!.mockResolvedValue({});
  await render(<ResearchSynthesis projectId="p" readOnly={false} />);
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(mocks.acceptSynthesis).toHaveBeenCalledWith("p", { expectedVersion: 3, rationale: expect.any(String) });
});
it("shows questions and stale provenance in the existing gap workspace", async () => {
  mocks.questions!.mockResolvedValue([{ id: "q", text: "Does it replicate?", sourceGapId: "gap", sourceGapTitle: "Replication gap", sourceGapVersion: 2, evidenceCount: 3, needsReview: true }]);
  await render(<ProjectResearchWorkspace projectId="p" readOnly><p>Candidate list</p></ProjectResearchWorkspace>, "/projects/p?tab=gaps&research=questions");
  expect(host.textContent).toContain("Does it replicate?"); expect(host.textContent).toContain("Review this research direction again"); expect(host.textContent).not.toContain("Candidate list");
});

it("switches analysis, matrix and questions within the same project and retains the analysis set", async () => {
  function LocationProbe() {
    const { pathname, search } = useLocation();
    return <output>{pathname}{search}</output>;
  }

  await render(<><ProjectResearchWorkspace projectId="p" readOnly><p>Candidate list</p></ProjectResearchWorkspace><LocationProbe /></>,
    "/projects/p?tab=gaps&analysisSet=set-1&gap=old-gap&gapStatus=resolved");

  const nav = host.querySelector("nav.research-workspace-nav");
  const current = () => nav?.querySelector('[aria-current="step"]')?.textContent;
  const subview = () => host.querySelector('nav.research-subviews [aria-current="page"]')?.textContent;
  const clickStep = async (label: string) => {
    const button = [...(nav?.querySelectorAll("button") ?? [])].find(item => item.textContent === label);
    expect(button).toBeTruthy(); await act(async () => button!.click());
  };
  expect(current()).toBe("Tìm khoảng trống");
  expect(nav?.querySelectorAll("a")).toHaveLength(0);
  expect(host.querySelector("nav.research-subviews")).toBeNull();

  await clickStep("Evidence");
  expect(current()).toBe("Evidence");
  expect(subview()).toBe("Trích xuất");
  expect(host.querySelector("output")?.textContent).toBe("/projects/p?tab=gaps&analysisSet=set-1&research=evidence");

  // The matrix is a layout of the extractions, reached from the same switch, not a separate sub-view.
  expect([...host.querySelectorAll("nav.research-subviews button")].map(item => item.textContent)).toEqual(["Trích xuất", "Limitations", "Tổng hợp"]);
  await click("Comparison matrix");
  expect(current()).toBe("Evidence");
  expect(subview()).toBe("Trích xuất");
  expect(host.querySelector("section[aria-label='Ma trận tài liệu'] h2")?.textContent).toBe("Ma trận tài liệu");
  expect(host.querySelector("output")?.textContent).toBe("/projects/p?tab=gaps&analysisSet=set-1&research=matrix");

  // The step of the current view keeps its layout instead of jumping back to the table.
  await clickStep("Evidence");
  expect(host.querySelector("section[aria-label='Ma trận tài liệu']")).not.toBeNull();

  mocks.leave!.mockResolvedValueOnce(false);
  await clickStep("Research questions");
  expect(current()).toBe("Evidence");
  await clickStep("Research questions");
  expect(current()).toBe("Research questions");
  expect(host.querySelector("output")?.textContent).toBe("/projects/p?tab=gaps&analysisSet=set-1&research=questions");

  await clickStep("Tìm khoảng trống");
  expect(current()).toBe("Tìm khoảng trống");
  expect(host.textContent).toContain("Candidate list");
  expect(host.querySelector("output")?.textContent).toBe("/projects/p?tab=gaps&analysisSet=set-1");
});
it("renders untrusted synthesis as text and hides editing for read-only projects", async () => {
  mocks.synthesis!.mockResolvedValue({ ...synthesis, commonFindings: "<script>attack()</script> [1]" });
  await render(<ResearchSynthesis projectId="p" readOnly />);
  expect(host.textContent).toContain("<script>attack()</script>"); expect(host.querySelector("script")).toBeNull();
  expect(host.textContent).not.toContain("Revise synthesis"); expect(host.textContent).not.toContain("Accept synthesis");
});
