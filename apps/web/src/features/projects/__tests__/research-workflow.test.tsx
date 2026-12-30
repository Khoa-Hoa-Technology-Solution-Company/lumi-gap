// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ResearchScreening } from "../components/research-screening";
import { ResearchGapEvaluation } from "../components/research-gap-evaluation";
import { WorkspaceArtifactLink } from "../components/workspace-common";

const mocks = vi.hoisted(() => Object.fromEntries(["evidence", "library", "suggestions", "createEvidence", "editEvidence", "reviewEvidence", "evidenceHistory", "gap", "assessGap", "linkEvidence", "deriveQuestion", "feasibility", "saveFeasibility", "guidance", "plan", "confirm", "updatePaper"].map(key => [key, vi.fn()])));
vi.mock("@/services/confirmation", () => ({ confirmUnsavedChanges: mocks.confirm }));
vi.mock("../hooks/use-projects", () => ({ useUpdateProjectPaper: () => ({ mutateAsync: mocks.updatePaper, isPending: false }) }));
vi.mock("../api/project-research.api", () => ({ researchApi: mocks }));
vi.mock("../api/workspace.api", () => ({ workspaceApi: { plan: mocks.plan } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "actor" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string) => key }) }));
const page = { items: [], total: 0, page: 1, pageSize: 20, hasNext: false };
const gap = { gap: { id: "g", version: 3, title: "A bounded gap", description: "Single site limitation", rationale: "Lacks replication", assumptions: "", assessmentStatus: "PROPOSED", assessmentRationale: "" }, evidence: [], questions: [], history: [], discussions: [], guidance: [], canContribute: true };
const unassessed = { count: 0, verdict: null, blockers: [] };
const feasible = { count: 1, verdict: "CONDITIONAL", blockers: [] };
const gapQuery = ["project-research", "actor", "p", "gap", "g"];
let root: Root, container: HTMLDivElement, client: QueryClient;
async function render(node: ReactNode, path = "/projects/p?tab=papers&view=evidence") {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{node}</MemoryRouter></QueryClientProvider>));
  await settle();
}
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); }); }
function button(text: string) {
  const match = [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.trim() === text);
  expect(match, text).toBeDefined();
  return match!;
}
async function click(text: string) { await act(async () => button(text).click()); await settle(); }
async function fill(label: string, value: string) {
  const input = [...container.querySelectorAll("label")].find(item => item.textContent?.startsWith(label))?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select"); expect(input, label).toBeDefined();
  await act(async () => { const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value); input!.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); }); await settle();
}
async function chooseFilter(label: string, value: string) { const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }); await settle(); }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.resetAllMocks(); Object.values(mocks).forEach(mock => mock.mockResolvedValue(undefined));
  mocks.evidence!.mockResolvedValue(page); mocks.evidenceHistory!.mockResolvedValue([]); mocks.library!.mockResolvedValue({ ...page, items: [{ paperId: "paper", title: "Source study" }] }); mocks.suggestions!.mockResolvedValue([]); mocks.gap!.mockResolvedValue(gap); mocks.plan!.mockResolvedValue({ version: 1, canEdit: true });
  mocks.feasibility!.mockResolvedValue({ summary: unassessed, assessments: [], canAssess: true });
  mocks.confirm!.mockResolvedValue(true);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } }); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(["filter", "page", "search"])("protects a screening rationale before changing the %s", async action => {
  const source = { id: "source", paperId: "paper", title: "Source study", tags: [], collectionName: null, screeningStatus: "UNDECIDED", updatedAt: "2026-10-23T00:00:00Z", votes: [], files: [] };
  mocks.library!.mockImplementation(async (_id, params) => ({ ...page, hasNext: true, mode: "EXPLORATORY", canManage: false, people: [], items: params.state || params.page > 1 || params.q ? [] : [source] }));
  await render(<ResearchScreening projectId="p" readOnly={false} />); await act(async () => container.querySelector<HTMLButtonElement>(".research-source-title")!.click()); await settle(); await fill("Decision rationale", "Keep my screening rationale");
  mocks.confirm!.mockResolvedValue(false); const calls = mocks.library!.mock.calls.length;
  if (action === "filter") await chooseFilter("Screening state", "INCLUDED");
  else if (action === "page") await click("Next");
  else { const input = container.querySelector<HTMLInputElement>('[aria-label="Search project sources"]')!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "another"); input.dispatchEvent(new Event("input", { bubbles: true })); }); await click("Search"); }
  expect(mocks.confirm).toHaveBeenCalledOnce(); expect(mocks.library!.mock.calls.length).toBe(calls);
  expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Keep my screening rationale");
});
it("preserves an evidence artifact ID in the project matrix destination", async () => {
  await render(<WorkspaceArtifactLink projectId="p" link={{ kind: "EVIDENCE", id: "e1" }} />);
  expect(container.querySelector("a")?.getAttribute("href")).toBe("/projects/p?tab=papers&view=evidence&evidence=e1");
});
it("does not rebase a drafted team assessment onto a newer gap revision", async () => {
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />); await fill("Assessment rationale", "A cautiously scoped direction");
  await act(async () => client.setQueryData(["project-research", "actor", "p", "gap", "g"], { ...gap, gap: { ...gap.gap, version: 4 } }));
  mocks.assessGap!.mockRejectedValue(new Error("Conflict")); await click("Save team assessment"); expect(mocks.assessGap).toHaveBeenCalledWith("p", "g", expect.objectContaining({ expectedVersion: 3 })); expect(container.textContent).toContain("A cautiously scoped direction");
});
it("reloads the gap after a version conflict so the retried assessment uses the current version", async () => {
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />); await fill("Assessment rationale", "A cautiously scoped direction");
  mocks.gap!.mockResolvedValue({ ...gap, gap: { ...gap.gap, version: 4 } });
  mocks.assessGap!.mockRejectedValueOnce({ isAxiosError: true, response: { status: 409, data: { error: { code: "CONFLICT", message: "This item changed. Reload before saving again" } } } });
  await click("Save team assessment");
  expect(mocks.assessGap).toHaveBeenLastCalledWith("p", "g", expect.objectContaining({ expectedVersion: 3 }));
  expect([...container.querySelectorAll("label")].find(item => item.textContent?.startsWith("Assessment rationale"))?.querySelector("textarea")?.value).toBe("A cautiously scoped direction");
  await click("Save team assessment");
  expect(mocks.assessGap).toHaveBeenLastCalledWith("p", "g", expect.objectContaining({ expectedVersion: 4, rationale: "A cautiously scoped direction" }));
});
it("shows why the server refused a candidate revision", async () => {
  mocks.reviseGap = vi.fn().mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { error: { code: "BAD_REQUEST", message: "Change the candidate before saving a new revision" } } } });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  await click("Edit candidate"); await click("Save candidate revision");
  expect(mocks.reviseGap).toHaveBeenCalledWith("p", "g", expect.objectContaining({ expectedVersion: 3 }));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Change the candidate before saving a new revision");
});
it("shows source changes and counterevidence without presenting team support as scientific proof", async () => {
  mocks.gap!.mockResolvedValue({ ...gap, evidence: [{ id: "link", evidenceKind: "COUNTER", sourceTitle: "Contradictory study", explanation: "Different reported result", sourceChanged: true, reviewed: true }] }); await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  expect(container.textContent).toContain("not scientific proof"); expect(container.textContent).toContain("Contradictory study"); expect(container.textContent).toContain("The source or extraction changed");
});
it("requires source confirmation and sends the exact evidence versions when recording support", async () => {
  const source = { id: "link", paperId: "paper", evidenceItemId: "e1", evidenceVersion: 2, evidenceKind: "SUPPORTING", sourceTitle: "Source study", excerpt: "Exact source passage", claim: "AI interpretation", discovery: true, reviewState: "PENDING", sourceChanged: false, reviewed: false };
  mocks.gap!.mockResolvedValue({ ...gap, evidence: [source], feasibility: feasible });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />); await fill("Assessment", "TEAM_SUPPORTED"); await fill("Assessment rationale", "Checked the paper and its interpretation");
  const save = [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Save team assessment")!;
  expect(save.disabled).toBe(true); expect(container.textContent).toContain("AI extraction awaiting source review");
  await act(async () => container.querySelector<HTMLInputElement>('.gap-source-confirm input')!.click());
  expect(save.disabled).toBe(false); await click("Save team assessment");
  expect(mocks.assessGap).toHaveBeenCalledWith("p", "g", expect.objectContaining({ expectedVersion: 3, reviewedEvidence: [{ id: "e1", version: 2 }], status: "TEAM_SUPPORTED" }));
});
it("does not silently re-confirm an AI extraction changed by another member", async () => {
  const source = { id: "link", evidenceItemId: "e1", evidenceVersion: 2, evidenceKind: "SUPPORTING", sourceTitle: "Source study", discovery: true, reviewState: "PENDING", sourceChanged: false, reviewed: false };
  mocks.gap!.mockResolvedValue({ ...gap, evidence: [source], feasibility: feasible });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />); await fill("Assessment", "TEAM_SUPPORTED"); await fill("Assessment rationale", "Checked the old source interpretation");
  await act(async () => container.querySelector<HTMLInputElement>('.gap-source-confirm input')!.click());
  await act(async () => client.setQueryData(gapQuery, { ...gap, gap: { ...gap.gap, version: 4 }, evidence: [{ ...source, evidenceVersion: 3, sourceChanged: true }], feasibility: feasible }));
  await settle();
  expect(container.querySelector<HTMLInputElement>('.gap-source-confirm input')?.checked).toBe(false); expect(container.querySelector<HTMLInputElement>('.gap-source-confirm input')?.disabled).toBe(true);
  const save = [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Save team assessment")!; expect(save.disabled).toBe(true);
});
it("opens the missing feasibility step and carries an early question draft into the supported gap revision", async () => {
  const text = "Does metadata distinguish the causes of empty results?";
  const assessed = { ...gap, feasibility: feasible };
  mocks.saveFeasibility!.mockImplementation(async () => {
    mocks.gap!.mockResolvedValue(assessed);
    mocks.feasibility!.mockResolvedValue({ summary: feasible, assessments: [], canAssess: true });
  });
  mocks.assessGap!.mockImplementation(async () => {
    mocks.gap!.mockResolvedValue({ ...assessed, gap: { ...gap.gap, version: 4, assessmentStatus: "TEAM_SUPPORTED" } });
  });

  await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  await fill("Research question", text);
  await fill("Assessment", "TEAM_SUPPORTED");
  await fill("Assessment rationale", "Check a small controlled corpus first.");
  expect(button("Save team assessment").disabled).toBe(true);
  expect(button("Add question to research plan").disabled).toBe(true);
  await click("Save team assessment");
  expect(mocks.assessGap).not.toHaveBeenCalled();

  const open = button("Open feasibility assessment");
  const details = document.getElementById(open.getAttribute("aria-controls")!) as HTMLDetailsElement;
  expect(details.open).toBe(false);
  await click("Open feasibility assessment");
  expect(details.open).toBe(true);
  expect(document.activeElement).toBe(details.querySelector("summary"));
  await click("Thêm đánh giá của tôi");
  await click("Lưu đánh giá");
  expect(button("Save team assessment").disabled).toBe(false);
  await click("Save team assessment");
  expect(mocks.assessGap).toHaveBeenCalledWith("p", "g", expect.objectContaining({ expectedVersion: 3 }));
  expect(button("Add question to research plan").disabled).toBe(false);
  await click("Add question to research plan");
  expect(mocks.deriveQuestion).toHaveBeenCalledWith("p", "g", expect.objectContaining({ text, expectedVersion: 4, expectedPlanVersion: 1 }));
});
it("keeps team support unavailable when the feasibility verdict blocks it", async () => {
  mocks.gap!.mockResolvedValue({ ...gap, feasibility: { count: 1, verdict: "NOT_FEASIBLE" } });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  await fill("Assessment", "TEAM_SUPPORTED");
  await fill("Assessment rationale", "Attempt to approve this candidate.");
  expect(button("Save team assessment").disabled).toBe(true);
  expect(container.textContent).toContain("The team assessed this candidate as not feasible");
});
it("asks for explicit confirmation before attaching a draft to a newer supported gap and plan", async () => {
  const supported = { ...gap, gap: { ...gap.gap, assessmentStatus: "TEAM_SUPPORTED" } };
  mocks.gap!.mockResolvedValue(supported);
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  const text = "Which conditions explain different results across studies?";
  await fill("Research question", text);
  await act(async () => {
    client.setQueryData(gapQuery, { ...supported, gap: { ...supported.gap, version: 4 } });
    client.setQueryData(["project-research", "actor", "p", "question-plan"], { version: 2, canEdit: true });
  });
  await settle();
  expect(button("Add question to research plan").disabled).toBe(true);
  expect(mocks.deriveQuestion).not.toHaveBeenCalled();
  await click("Use current gap and plan versions");
  await click("Add question to research plan");
  expect(mocks.deriveQuestion).toHaveBeenCalledWith("p", "g", expect.objectContaining({ text, expectedVersion: 4, expectedPlanVersion: 2 }));
});
it("shows the API validation message within the assessment and keeps the input", async () => {
  mocks.assessGap!.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { error: { message: "Review and link supporting evidence before recording team support" } } } });
  mocks.gap!.mockResolvedValue({ ...gap, feasibility: feasible });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  await fill("Assessment", "TEAM_SUPPORTED");
  await fill("Assessment rationale", "Scope is limited to a small pilot.");
  await click("Save team assessment");
  const alert = container.querySelector('[role="alert"]');
  expect(alert?.textContent).toContain("Review and link supporting evidence");
  expect(alert?.closest("details")?.querySelector("textarea")?.value).toBe("Scope is limited to a small pilot.");
});
it("routes candidate requests to the canonical mentor conversation without broadcasting a legacy note", async () => {
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  const link = [...container.querySelectorAll("a")].find(node => node.textContent === "Request mentor feedback");
  expect(link?.getAttribute("href")).toBe("/projects/p?tab=support&view=mentors&guidance=1&guidanceKind=GAP&guidanceResource=g");
  expect(container.textContent).not.toContain("Send feedback or request");
  expect(mocks.guidance).not.toHaveBeenCalled();
});
it("opens related literature and supporting/counter evidence in LumiGap paper details", async () => {
  mocks.gap!.mockResolvedValue({ ...gap,
    relatedLiterature: [{ paperId: "related", title: "Related study", publicationYear: 2025 }],
    evidence: [
      { id: "support", paperId: "supporting", evidenceKind: "SUPPORTING", sourceTitle: "Supporting study", explanation: "Relevant findings", reviewed: true },
      { id: "counter", paperId: "countering", evidenceKind: "COUNTER", sourceTitle: "Counter study", explanation: "Different findings", reviewed: true },
    ],
  });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" />);
  for (const id of ["related", "supporting", "countering"]) {
    expect(container.querySelector(`a[href="/papers/${id}"]`)).not.toBeNull();
  }
  expect(container.querySelector('a[href*="view=screening&source="]')).toBeNull();
});
it("directs mentors to contextual guidance without loading team-only edit resources", async () => {
  await render(<ResearchGapEvaluation projectId="p" gapId="g" mentor />);
  expect(mocks.plan).not.toHaveBeenCalled(); expect(mocks.evidence).not.toHaveBeenCalled();
  expect(container.textContent).toContain("A bounded gap");
  expect(container.querySelector('a[href*="tab=chat&guidance=1"]')).not.toBeNull();
  expect(container.textContent).not.toContain("Feedback or request");
  expect(container.textContent).not.toContain("Save team assessment");
  expect(container.textContent).not.toContain("Save candidate revision");
});

it("guides the tabbed drawer to the next missing step and opens it on the Evaluate tab", async () => {
  await render(<ResearchGapEvaluation projectId="p" gapId="g" layout="tabs" intro={<p>Candidate claim</p>} closure={<details><summary>Closure check</summary></details>} history={<p>Attribution</p>} />);
  const tab = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(item => item.textContent === name)!;
  expect(tab("Overview").getAttribute("aria-selected")).toBe("true");
  expect(container.textContent).toContain("Candidate claim");
  expect(container.textContent).not.toContain("Closure check");
  expect(container.querySelector(".gap-next-step strong")?.textContent).toBe("Next step: Link supporting evidence");

  await click("Link supporting evidence");
  expect(tab("Evaluate").getAttribute("aria-selected")).toBe("true");
  const link = [...container.querySelectorAll("details")].find(item => item.querySelector("summary")?.textContent === "Link reviewed evidence");
  expect(link?.open).toBe(true);
  expect(container.textContent).toContain("Closure check");

  await act(async () => tab("Discussion & history").click());
  expect(container.textContent).toContain("Attribution");
  expect(container.textContent).toContain("Candidate revision history");
});

it("offers a supported candidate without a question the one-click path, prefilled with its suggested question", async () => {
  mocks.gap!.mockResolvedValue({ ...gap, gap: { ...gap.gap, assessmentStatus: "TEAM_SUPPORTED", suggestedResearchQuestion: "Does it replicate?" }, feasibility: feasible, evidence: [{ id: "l", evidenceKind: "SUPPORTING", sourceTitle: "Study", explanation: "Supports", paperId: "p1", reviewed: true }] });
  mocks.deriveQuestion!.mockResolvedValue({ questionId: "q" });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" layout="tabs" />);
  expect(container.querySelector(".gap-quick-adopt textarea")?.textContent).toBe("Does it replicate?");
  expect(container.querySelector(".gap-quick-choice")).toBeNull();
  await click("Support and add to research plan");
  expect(mocks.saveFeasibility).not.toHaveBeenCalled(); expect(mocks.assessGap).not.toHaveBeenCalled();
  expect(mocks.deriveQuestion).toHaveBeenCalledWith("p", "g", expect.objectContaining({ text: "Does it replicate?", expectedVersion: 3, expectedPlanVersion: 1 }));
  const note = container.querySelector(".gap-question-settled");
  expect(note?.textContent).toContain("Check that they match the question.");
  expect([...note!.querySelectorAll("a")].map(link => link.getAttribute("href"))).toEqual(["/projects/p?tab=plan&question=q", "/projects/p?tab=members&team=settings"]);
});
it("does not ask to review the project when the question could not be saved", async () => {
  mocks.gap!.mockResolvedValue({ ...gap, gap: { ...gap.gap, assessmentStatus: "TEAM_SUPPORTED", suggestedResearchQuestion: "Does it replicate?" }, feasibility: feasible, evidence: [{ id: "l", evidenceKind: "SUPPORTING", sourceTitle: "Study", explanation: "Supports", paperId: "p1", reviewed: true }] });
  mocks.deriveQuestion!.mockRejectedValue(new Error("offline"));
  await render(<ResearchGapEvaluation projectId="p" gapId="g" layout="tabs" />);
  await click("Support and add to research plan");
  expect(mocks.deriveQuestion).toHaveBeenCalled();
  expect(container.querySelector(".gap-question-settled")).toBeNull();
});
it("records feasibility, team support with the AI evidence confirmed, and the question in one click", async () => {
  const pending = { id: "l", evidenceKind: "SUPPORTING", sourceTitle: "Study", explanation: "AI link", excerpt: "A quoted finding", paperId: "p1", reviewed: false, discovery: true, reviewState: "PENDING", evidenceItemId: "e1", evidenceVersion: 2, sourceChanged: false };
  mocks.gap!.mockResolvedValue({ ...gap, gap: { ...gap.gap, suggestedResearchQuestion: "Does it replicate?" }, evidence: [pending] });
  mocks.saveFeasibility!.mockResolvedValue({}); mocks.assessGap!.mockResolvedValue({}); mocks.deriveQuestion!.mockResolvedValue({ questionId: "q" });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" layout="tabs" />);
  expect(container.querySelector(".gap-quick-evidence")?.textContent).toContain("A quoted finding");
  await click("Support and add to research plan");
  expect(mocks.saveFeasibility).toHaveBeenCalledWith("p", "GAP", "g", expect.objectContaining({ dataAvailability: 4, risk: 4 }));
  expect(mocks.assessGap).toHaveBeenCalledWith("p", "g", expect.objectContaining({ status: "TEAM_SUPPORTED", expectedVersion: 3, reviewedEvidence: [{ id: "e1", version: 2 }] }));
  expect(mocks.deriveQuestion).toHaveBeenCalledWith("p", "g", expect.objectContaining({ text: "Does it replicate?" }));
});
it("adopts an imported idea in one click by confirming and linking an extraction from its source papers", async () => {
  const imported = { ...gap, gap: { ...gap.gap, suggestedResearchQuestion: "Does it replicate?" }, importedFrom: { paperReferences: [{ paperId: "p1", title: "Study" }] } };
  mocks.gap!.mockResolvedValue(imported);
  const extraction = { id: "x1", paperId: "p1", version: 1, reviewState: "PENDING", claim: "One site only", quotation: "We studied one site", sourceTitle: "Study", evidenceKind: "FINDING" };
  mocks.evidence!.mockResolvedValue({ items: [extraction, { ...extraction, id: "x2", paperId: "other" }, { ...extraction, id: "x3", reviewState: "REJECTED" }], total: 3, page: 1, pageSize: 50, hasNext: false });
  mocks.reviewEvidence!.mockResolvedValue({ ...extraction, version: 2, reviewState: "ACCEPTED" }); mocks.linkEvidence!.mockResolvedValue({});
  mocks.saveFeasibility!.mockResolvedValue({}); mocks.assessGap!.mockResolvedValue({}); mocks.deriveQuestion!.mockResolvedValue({ questionId: "q" });
  await render(<ResearchGapEvaluation projectId="p" gapId="g" layout="tabs" />); await settle();
  expect(container.querySelector(".gap-quick-evidence")?.textContent).toContain("We studied one site");
  await click("Support and add to research plan");
  expect(mocks.reviewEvidence).toHaveBeenCalledTimes(1);
  expect(mocks.reviewEvidence).toHaveBeenCalledWith("p", "x1", expect.objectContaining({ state: "ACCEPTED", sourceConfirmed: true, expectedVersion: 1 }));
  expect(mocks.linkEvidence).toHaveBeenCalledWith("p", "g", expect.objectContaining({ evidenceItemId: "x1", expectedEvidenceVersion: 2, kind: "SUPPORTING" }));
  expect(mocks.deriveQuestion).toHaveBeenCalledWith("p", "g", expect.objectContaining({ text: "Does it replicate?" }));
});
it("keeps the step-by-step progress for a candidate without supporting evidence", async () => {
  await render(<ResearchGapEvaluation projectId="p" gapId="g" layout="tabs" />);
  expect(container.querySelector(".gap-quick-adopt")).toBeNull();
  expect(container.querySelector(".gap-next-step strong")?.textContent).toBe("Next step: Link supporting evidence");
});
