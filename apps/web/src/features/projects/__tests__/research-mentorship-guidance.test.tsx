// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorAccessWorkspace, MentorFeedback } from "@trend/shared-types";
import { mentorWorkspaceEn } from "@/i18n/locales/mentor-workspace";
const api = vi.hoisted(() => ({ feedback: vi.fn(), comment: vi.fn(), handle: vi.fn() }));
vi.mock("../api/mentor-access.api", () => ({ mentorAccessApi: api }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string) => (mentorWorkspaceEn as Record<string,string>)[key] ?? key }) }));
vi.mock("../components/workspace-common", () => ({ useUnsavedWorkspace: vi.fn(), WorkspaceDate: ({ value }: { value: string }) => <time>{value}</time>, WorkspaceError: ({ error }: { error?: unknown }) => <p role="alert">{error ? "Access unavailable" : "Unexpected empty error"}</p> }));
import { MentorResearchGuidance } from "../components/mentor-research-guidance";
let root: Root, host: HTMLDivElement, client: QueryClient;
const entry = { policy: { id: "access", version: 1, effective: true, permissions: ["MENTOR_CHAT"] }, mentorId: "mentor", mentorName: "Research Mentor", shares: [{ id: "shared-method", title: "Authorized methods", revokedAt: null }] } as MentorAccessWorkspace["policies"][number];
let topic: MentorFeedback;
const btn = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === text)!;
async function field(selector: string, value: string) { await act(async () => { const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)!; const proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : input.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto,"value")!.set!.call(input,value); input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input",{bubbles:true})); }); }
async function render(actorId = "student", focused = false, readOnly = false) { await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/projects/project?tab=chat${focused ? "&feedback=feedback-root&guidance=1" : ""}`]}><MentorResearchGuidance projectId="project" entry={entry} actorId={actorId} readOnly={readOnly} /></MemoryRouter></QueryClientProvider>)); await vi.waitFor(async () => { await act(async()=>undefined); expect(document.body.textContent).not.toContain("Loading guidance…"); }); }
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true); api.feedback.mockReset(); api.comment.mockReset(); api.handle.mockReset();
  topic = { id: "feedback-root", authorId: "mentor", authorName: "Research Mentor", mentor: true, shareId: "shared-method", replyToId: null, kind: "MESSAGE", body: "Compare the evaluation protocol before collecting data.", creditRoles: [], status: "PENDING", version: 1, handledById: null, handledAt: null, response: "", createdAt: "2026-11-30T10:00:00Z", guidance: { type: "SUGGESTION", title: "Clarify the evaluation protocol", responseRequested: true }, relatedTasks: [] };
  api.feedback.mockImplementation(async (_p,_a,_page,_share,query) => ({ items: query?.threadId || query?.guidanceOnly ? [topic] : [], total: 1, page: 1, pageSize: 20, hasNext: false }));
  api.comment.mockResolvedValue({ id: "new-feedback" }); api.handle.mockResolvedValue({ id: "feedback-root" });
  client = new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}}); host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());client.clear();host.remove();vi.unstubAllGlobals();});
it("lets students ask without uploads or a rubric and keeps failed drafts for a stable retry", async () => {
  await render(); expect(document.querySelector('[role="alert"]')).toBeNull(); await act(async()=>btn("Ask a question / update progress").click());
  await field('.research-guidance-compose input', 'Which evaluation method?'); await field('.research-guidance-compose textarea', 'Our project needs a reproducible comparison group.');
  expect(document.querySelector('input[type="file"]')).toBeNull();
  api.comment.mockRejectedValueOnce(Error('offline')); await act(async()=>btn('Send to conversation').click());
  expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toContain('reproducible');
  const first=api.comment.mock.calls[0]![2]; expect(first).toMatchObject({kind:'MESSAGE',guidance:{type:'QUESTION',title:'Which evaluation method?',responseRequested:true}});
  await act(async()=>btn('Send to conversation').click()); expect(api.comment.mock.calls[1]![2]).toEqual(first);
});
it("collects an optional structured check-in without imposing a reporting frequency", async () => {
  await render(); await act(async()=>btn("Ask a question / update progress").click()); await field('.research-guidance-compose select','CHECK_IN');
  await field('.research-guidance-compose input','Current research progress'); await field('.research-check-in-fields textarea','Compared the source papers');
  await act(async()=>document.querySelector<HTMLInputElement>('.research-guidance-check input')!.click());
  await act(async()=>btn('Send to conversation').click());
  expect(api.comment.mock.calls[0]![2]).toMatchObject({guidance:{type:'CHECK_IN',responseRequested:false,checkIn:{completed:'Compared the source papers',agreedFrequency:''}}});
});
it("keeps task creation team-controlled and points to the existing Task editor with source feedback", async () => {
  await render('student',true);
  const link=[...document.querySelectorAll('a')].find(node=>node.textContent==='Prepare a task from this suggestion')!;
  expect(link.getAttribute('href')).toBe('/projects/project?tab=tasks&task=new&linkKind=MENTOR_FEEDBACK&linkId=feedback-root');
  expect(api.comment).not.toHaveBeenCalled(); expect(api.handle).not.toHaveBeenCalled();
});
it("lets mentors respond on the authorized source and does not offer task creation or team resolution", async () => {
  await render('mentor',true); expect(document.body.textContent).not.toContain('Prepare a task from this suggestion'); expect(document.body.textContent).not.toContain('Respond and resolve');
  await field('.research-guidance-compose textarea','Use the same dataset and document the baseline.'); await act(async()=>btn('Send response').click());
  expect(api.comment.mock.calls[0]![2]).toMatchObject({replyToId:'feedback-root',shareId:'shared-method',kind:'MESSAGE'});
});
it("resolves guidance through the existing versioned handler and preserves task links", async () => {
  topic.relatedTasks=[{id:'task-id',title:'Draft the protocol',status:'TODO'}]; await render('student',true);
  expect(document.querySelector('a[href="/projects/project?tab=tasks&task=task-id"]')).not.toBeNull();
  await field('.research-guidance-compose textarea','The protocol is now agreed.'); await act(async()=>btn('Respond and resolve').click());
  expect(api.handle).toHaveBeenCalledWith('project','access','feedback-root',{expectedVersion:1,status:'RESOLVED',response:'The protocol is now agreed.'});
});
it("removes cached content and write actions when a protected refetch fails", async () => {
  await render('mentor',true); expect(document.body.textContent).toContain(topic.body);
  api.feedback.mockRejectedValue(Error('revoked')); await act(async()=>{await client.invalidateQueries({queryKey:['mentor-access']});});
  await vi.waitFor(async()=>{ await act(async()=>undefined); expect(document.body.textContent).not.toContain(topic.body); }); expect(document.querySelector('textarea')).toBeNull();
});
it("renders check-in fields directly and keeps resolved threads read-only", async () => {
  topic.guidance={type:'CHECK_IN',title:'Progress',responseRequested:true,checkIn:{completed:'Reviewed papers',difficulties:'Choosing controls',questions:'Which baseline?',nextSteps:'Draft the method'}};topic.status='RESOLVED';
  await render('mentor',true); expect(document.body.textContent).toContain('Which baseline?'); expect(document.querySelector('details')).toBeNull(); expect(document.querySelector('textarea')).toBeNull();
});

it("keeps a downgraded view-only paper thread readable while hiding the reply composer", async () => {
  const saved = entry.shares;
  entry.shares = [{ ...saved[0]!, kind: "PAPER", accessMode: "VIEW" }];
  try { await render("mentor", true); expect(document.body.textContent).toContain(topic.body); expect(document.querySelector("textarea")).toBeNull(); }
  finally { entry.shares = saved; }
});

it("shows nested replies in chronological order while preserving the canonical root", async () => {
  const earlier = { ...topic, id: "reply-one", replyToId: topic.id, body: "Earlier reply", guidance: undefined, createdAt: "2026-11-30T11:00:00Z" };
  const later = { ...topic, id: "reply-two", replyToId: "reply-one", body: "Later nested reply", guidance: undefined, createdAt: "2026-11-30T12:00:00Z" };
  api.feedback.mockImplementation(async (_p,_a,_page,_share,query) => ({ items: query?.threadId ? [topic,later,earlier] : [topic], total: query?.threadId ? 3 : 1, page: 1, pageSize: 20, hasNext: false }));
  await render("mentor", true);
  expect([...document.querySelectorAll('.research-guidance-replies .research-guidance-body')].map(node => node.textContent)).toEqual(["Earlier reply", "Later nested reply"]);
});

it("lets the team accept a suggestion and later report a result using the canonical version", async () => {
  await render("student", true);
  await field('.research-guidance-compose textarea', 'We will implement this protocol.');
  await act(async () => btn('Accept suggestion').click());
  expect(api.handle).toHaveBeenCalledWith('project','access','feedback-root',{expectedVersion:1,status:'ACCEPTED',response:'We will implement this protocol.'});
});

it("distinguishes rejected suggestions from resolved work and hides task creation", async () => {
  topic.status = "REJECTED"; topic.response = "This method is outside the current project scope.";
  await render("student", true);
  expect(document.body.textContent).toContain("Declined by the team");
  expect(document.body.textContent).toContain(topic.response);
  expect(document.body.textContent).not.toContain("Prepare a task from this suggestion");
  expect(document.querySelector("textarea")).toBeNull();
});

it("shows a named public paper and keeps unavailable evidence private", async () => {
  topic.guidance = { ...topic.guidance!, recommendedPaperId: "public-paper" };
  topic.recommendedPaper = { id: "public-paper", title: "Actual public protocol", inProject: true };
  await render("student", true);
  expect(document.querySelector('a[href="/papers/public-paper"]')?.textContent).toContain("Actual public protocol");
  expect(document.body.textContent).toContain("View in project literature");
  topic = { ...topic, recommendedPaper: null };
  await act(async () => { await client.invalidateQueries({queryKey:['mentor-access']}); });
  await vi.waitFor(() => expect(document.body.textContent).toContain("The recommended paper is no longer publicly available."));
  expect(document.body.textContent).not.toContain("Actual public protocol");
});
