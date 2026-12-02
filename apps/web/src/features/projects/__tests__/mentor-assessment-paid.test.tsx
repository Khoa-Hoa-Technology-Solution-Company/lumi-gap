// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LecturerMatchEvidence, SavedMentorAssessment, ValidatedMentorAiExplanation } from "@trend/shared-types";
import { MentorAssessmentPaidPanel, usePaidMentorAssessment } from "../components/mentor-assessment-paid";

const api = vi.hoisted(() => ({ savedMentorAssessment: vi.fn(), explainMentor: vi.fn(), getBalance: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { id: "student-a" } }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: api }));
vi.mock("@/features/credits/api/credits.api", () => ({ creditsApi: { getBalance: api.getBalance } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: Object.assign((select: (s: typeof auth) => unknown) => select(auth), { getState: () => auth }) }));
const analysis = (hash = "hash-a"): ValidatedMentorAiExplanation => ({ kind: "NEED_EVIDENCE_ASSESSMENT", summary: "Related declarations can inform a discussion; actual support remains unconfirmed.", researchProfile: [], needNotes: [], evidenceNotes: [], discussionQuestions: ["Which task could we discuss?", "What should the team prepare?"], uncertainties: [], invitationDraft: { text: "Dear lecturer, this is a private invitation draft for our project.", requiresUserReview: true }, source: "AI_VALIDATED", validated: true, promptVersion: "mentor-assessment-v4-paid-invitation", generatedAt: "2026-12-02T00:00:00Z", contextHash: hash });
const receipt = (hash = "hash-a"): SavedMentorAssessment => ({ status: "CURRENT", cost: 5, contextHash: hash, analysis: analysis(hash) });
const detail = { assessmentContextHash: "hash-a", canGenerateAiExplanation: true, evidenceItems: [], publications: [] } as unknown as LecturerMatchEvidence;
let root: Root, host: HTMLDivElement, cache: QueryClient, stored: SavedMentorAssessment;
function Harness({ mentor = "mentor-a", project = "project-a", hash = "hash-a", blocked = false }) {
  const state = usePaidMentorAssessment(project, mentor, "en", { ...detail, assessmentContextHash: hash }, blocked);
  return <MentorAssessmentPaidPanel state={state} detail={detail} isVi={false} />;
}
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); }); }
async function mount(props: Parameters<typeof Harness>[0] = {}) { await act(async () => root.render(<QueryClientProvider client={cache}><Harness {...props} /></QueryClientProvider>)); await tick(); await tick(); }
async function click(text: string) { await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent?.includes(text))!.click()); await tick(); }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.resetAllMocks(); auth.user = { id: "student-a" };
  stored = { status: "NONE", cost: 5, contextHash: "hash-a" };
  api.savedMentorAssessment.mockImplementation(async () => stored);
  api.explainMentor.mockImplementation(async () => { stored = receipt(); return stored; });
  api.getBalance.mockResolvedValue({ success: true, data: { credits: 20 } });
  cache = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); cache.clear(); host.remove(); vi.unstubAllGlobals(); });

it("loads the paid result after a fresh mount with no AI request or debit", async () => {
  stored = receipt(); await mount();
  expect(host.textContent).toContain(analysis().summary); expect(api.explainMentor).not.toHaveBeenCalled();
  await act(async () => root.render(null)); cache.clear(); await mount();
  expect(host.textContent).toContain(analysis().summary); expect(api.explainMentor).not.toHaveBeenCalled();
});
it("requires an explicit five-credit action and confirms actual reanalysis", async () => {
  await mount(); expect(api.explainMentor).not.toHaveBeenCalled();
  await click("Analyze with AI · 5 credits");
  expect(api.explainMentor).toHaveBeenCalledWith("project-a", "mentor-a", "en", expect.objectContaining({ requestKey: expect.any(String), contextHash: "hash-a", regenerate: false }));
  expect(host.textContent).toContain(analysis().summary);
  await click("Analyze again"); expect(api.explainMentor).toHaveBeenCalledTimes(1);
  await click("Cancel"); expect(api.explainMentor).toHaveBeenCalledTimes(1);
  await click("Analyze again"); await click("Confirm new analysis");
  expect(api.explainMentor.mock.calls[1]![3]).toMatchObject({ regenerate: true });
  expect(api.explainMentor.mock.calls[1]![3].requestKey).not.toBe(api.explainMentor.mock.calls[0]![3].requestKey);
});
it.each([0, 4])("blocks paid analysis with %s credits while keeping the baseline available", async credits => {
  api.getBalance.mockResolvedValue({ success: true, data: { credits } }); await mount();
  expect(host.querySelector<HTMLButtonElement>("button")!.disabled).toBe(true);
  expect(host.textContent).toContain("Profile and evidence remain free"); expect(api.explainMentor).not.toHaveBeenCalled();
});
it("never launches a second analysis while a durable attempt is processing", async () => {
  stored = { status: "PROCESSING", cost: 5, contextHash: "hash-a" }; await mount();
  expect(host.textContent).toContain("Analysis is processing");
  expect([...host.querySelectorAll("button")].find(b => b.textContent?.includes("Analyze with AI"))!.disabled).toBe(true);
  expect(api.explainMentor).not.toHaveBeenCalled();
});
it("keeps one request key through a lost-response retry and prevents double clicks", async () => {
  api.explainMentor.mockRejectedValueOnce(Error("lost response")); await mount(); await click("Analyze with AI");
  expect(host.textContent).toContain("Retry to check or recover"); await click("Analyze with AI");
  expect(api.explainMentor.mock.calls[0]![3].requestKey).toBe(api.explainMentor.mock.calls[1]![3].requestKey);
});
it("restores a saved response after a network failure without another paid request", async () => {
  api.explainMentor.mockImplementation(async () => { stored = receipt(); throw Error("response lost after commit"); });
  await mount(); await click("Analyze with AI"); await tick();
  expect(host.textContent).toContain(analysis().summary); expect(api.explainMentor).toHaveBeenCalledTimes(1);
});
it.each(["mentor", "project", "account", "hash"])("does not expose another %s's cached result", async change => {
  stored = receipt(); await mount(); expect(host.textContent).toContain(analysis().summary);
  stored = { status: "NONE", cost: 5, contextHash: "hash-b" };
  if (change === "account") auth.user = { id: "student-b" };
  await mount({ ...(change === "mentor" ? { mentor: "mentor-b" } : {}), ...(change === "project" ? { project: "project-b" } : {}), ...(change === "hash" ? { hash: "hash-b" } : {}) });
  expect(host.textContent).not.toContain(analysis().summary); expect(api.explainMentor).not.toHaveBeenCalled();
});
it("hides cached content when access is revoked or saved-result authorization fails", async () => {
  stored = receipt(); await mount(); await mount({ blocked: true }); expect(host.textContent).not.toContain(analysis().summary);
  api.savedMentorAssessment.mockRejectedValue(Error("access revoked")); await mount();
  await act(async () => { await cache.invalidateQueries({ queryKey: ["academic-support"] }); }); await tick();
  expect(host.textContent).not.toContain(analysis().summary); expect(host.textContent).toContain("Could not check saved results");
});

it("sends only one paid request when clicked twice before React rerenders", async () => {
  let resolve!: (value: SavedMentorAssessment) => void;
  api.explainMentor.mockImplementation(() => new Promise(done => { resolve = done; }));
  await mount();
  const action = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Analyze with AI"))!;
  await act(async () => { action.click(); action.click(); });
  expect(api.explainMentor).toHaveBeenCalledTimes(1);
  stored = receipt(); await act(async () => resolve(stored)); await tick();
});
it("ignores an in-flight response after switching the signed-in actor", async () => {
  let resolve!: (value: SavedMentorAssessment) => void;
  api.explainMentor.mockImplementation(() => new Promise(done => { resolve = done; }));
  await mount(); await click("Analyze with AI"); auth.user = { id: "student-b" }; await mount();
  await act(async () => resolve(receipt())); await tick();
  expect(host.textContent).not.toContain(analysis().summary);
});

it.each(["LLM_UNAVAILABLE", "LLM_QUOTA_EXHAUSTED", "MENTOR_ASSESSMENT_INVALID"])("distinguishes %s without showing a paid result or silently retrying AI", async code => {
  api.explainMentor.mockRejectedValue({ response: { status: code === "LLM_QUOTA_EXHAUSTED" ? 429 : 503, data: { error: { code, message: "Original technical message" } } } });
  await mount(); await click("Analyze with AI");
  expect(host.textContent).toContain(code === "LLM_UNAVAILABLE" ? "slow or temporarily overloaded" : code === "LLM_QUOTA_EXHAUSTED" ? "quota is exhausted" : "did not pass evidence validation");
  expect(host.textContent).toMatch(/no credits were deducted/i);
  expect(host.textContent).not.toContain("Original technical message");
  expect(host.querySelector('.mentor-assessment-ai-workspace')).toBeNull();
  expect(api.explainMentor).toHaveBeenCalledTimes(1);
});

it("keeps the old paid result and explains a failed deliberate reanalysis", async () => {
  stored = { ...receipt(), transactionId: "old-paid-result" }; await mount();
  api.explainMentor.mockRejectedValue({ response: { status: 503, data: { error: { code: "LLM_UNAVAILABLE" } } } });
  await click("Analyze again"); await click("Confirm new analysis");
  expect(host.textContent).toContain(analysis().summary);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("temporarily overloaded");
  expect(api.explainMentor).toHaveBeenCalledTimes(1);
});
