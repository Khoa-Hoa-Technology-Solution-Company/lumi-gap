// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ContributionInput, WorkContribution } from "@trend/shared-types";
import { ContributionEditor } from "../components/contribution-editor";

const mocks = vi.hoisted(() => ({ people: vi.fn(), research: vi.fn(), save: vi.fn(), submit: vi.fn(), detail: vi.fn(), artifact: vi.fn(), tasks: vi.fn(), artifacts: vi.fn(), milestones: vi.fn(), saved: vi.fn(), close: vi.fn(), confirm: vi.fn() }));
vi.mock("../api/contributions.api", () => ({ contributionsApi: mocks }));
vi.mock("../api/workspace.api", () => ({ workspaceApi: mocks }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (selector: (s: unknown) => unknown) => selector({ user: { id: "me" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string) => key }) }));
vi.mock("@/services/confirmation", () => ({ confirmUnsavedChanges: mocks.confirm }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
let root: Root, host: HTMLDivElement, client: QueryClient;
function record(input: ContributionInput): WorkContribution { return { ...input, id: "claim", projectId: "project", category: input.category ?? "EXECUTION_VALIDATION", version: 1, status: "DRAFT", createdBy: { id: "me", name: "Minh Anh" }, participants: input.participants.map(person => ({ ...person, name: person.userId === "me" ? "Minh Anh" : "Quoc Bao" })), reviews: [], history: [], readOnly: false, viewerId: "me", reviewActions: [], canManage: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; }
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); }); }
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent === text)!;
async function click(text: string) { await act(async () => button(text).click()); await tick(); }
async function fill(label: string, value: string) {
  const parent = [...document.querySelectorAll('label')].find(node => node.firstChild?.textContent === label)!;
  const input = (parent.querySelector('input,textarea,select') ?? document.getElementById(parent.htmlFor)) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  expect(input, label).not.toBeNull();
  await act(async () => { const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : input.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value); input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); });
}
async function mount(props: Partial<Parameters<typeof ContributionEditor>[0]> = {}) {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><ContributionEditor projectId="project" currentUserId="me" readOnly={false} close={mocks.close} saved={mocks.saved} {...props} /></MemoryRouter></QueryClientProvider>)); await tick();
}
async function valid() { await fill('Title', 'Compare reproducible study methods'); await fill('Description', 'Reviewed source studies and documented the methodological differences.'); }
async function addTextEvidence(text = 'Documented protocol notes in lab notebook.') {
  await click('contributionEditor.addTextNote');
  const noteInput = document.getElementById('contribution-evidence-note') as HTMLTextAreaElement;
  expect(noteInput).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(noteInput, text);
    noteInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function clickTab(label: string) {
  const tabBtn = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(item => item.textContent?.includes(label))!;
  expect(tabBtn, label).toBeDefined();
  await act(async () => tabBtn.click());
  await tick();
}
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); mocks.confirm.mockResolvedValue(true);
  mocks.people.mockResolvedValue({ items: [{ id: "me", name: "Minh Anh" }, { id: "other", name: "Quoc Bao" }], canSelfRecord: false });
  mocks.tasks.mockResolvedValue({ items: [], total: 0, page: 1, hasNext: false }); mocks.research.mockResolvedValue({ items: [], manuscripts: [], total: 0, page: 1, hasNext: false });
  mocks.milestones.mockResolvedValue({ items: [] }); mocks.artifacts.mockResolvedValue([]);
  mocks.artifact.mockResolvedValue({ title: 'Recorded work', content: 'The original research activity.' });
  mocks.save.mockImplementation(async (_id: string, input: ContributionInput) => record(input));
  mocks.submit.mockImplementation(async () => ({ ...record(mocks.save.mock.calls.at(-1)![1]), status: "SUBMITTED" }));
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it("starts with exactly three sections, only the current contributor and no assigned roles or open evidence pickers", async () => {
  await mount();
  expect(document.querySelectorAll('.contribution-editor-section')).toHaveLength(3);
  expect(document.querySelectorAll('.contribution-selected-people > li')).toHaveLength(1);
  expect(document.querySelectorAll('.contribution-role-choices')).toHaveLength(0);
  expect(document.querySelectorAll('.contribution-role-chips li')).toHaveLength(0);
  expect(document.querySelector('.contribution-selected-people')?.textContent).not.toContain('Quoc Bao');
  expect(document.querySelector('.contribution-evidence-composer')).toBeNull();
  expect(mocks.tasks).not.toHaveBeenCalled(); expect(mocks.milestones).not.toHaveBeenCalled();
  expect(button('contributionEditor.submit')).toBeDefined(); expect(button('Record contribution')).toBeUndefined();
});

it("lets users add eligible people and select all fourteen bilingual CRediT roles only when requested", async () => {
  await mount(); await click('+ Add contributor');
  await act(async () => {
    [...document.querySelectorAll<HTMLButtonElement>('.contribution-person-picker button')]
      .find(item => item.textContent?.includes('Quoc Bao'))!
      .click();
  });
  await tick();
  expect(document.querySelectorAll('.contribution-selected-people > li')).toHaveLength(2);
  await click('+ Choose roles');
  const choices = [...document.querySelectorAll<HTMLInputElement>('.contribution-role-choices input')]; expect(choices).toHaveLength(14);
  expect(choices.every(input => !input.checked)).toBe(true);
  await act(async () => { for (const input of choices) input.click(); });
  expect(document.querySelectorAll('.contribution-role-chips li')).toHaveLength(14);
  const help = document.querySelector<HTMLButtonElement>('[aria-label="Role definition: Conceptualization"]')!;
  await act(async () => help.click());
  expect(document.querySelector('.contribution-role-help a')?.getAttribute('href')).toMatch(/credit\.niso\.org/);
  expect(document.querySelector('.contribution-role-help')?.textContent).toContain('Conceptualization');
  await fill('Search CRediT roles', 'software'); expect(document.querySelectorAll('.contribution-role-choices input')).toHaveLength(1);
});

it("does not auto-assign source role suggestions and infers category only after the user applies them", async () => {
  await mount({ initialWork: { title: 'Source work', source: 'WORKSPACE', sourceRecord: { kind: 'PROJECT_ACTIVITY', id: 'source' }, evidenceRefs: [{ kind: 'PROJECT_ACTIVITY', id: 'source' }], category: 'EXECUTION_VALIDATION', workDate: '2026-11-17T09:00:00Z', participants: [{ userId: 'me', roles: [] }] }, suggestedRoles: ['METHODOLOGY'] });
  expect(document.querySelectorAll('.contribution-role-chips li')).toHaveLength(0);
  expect(document.querySelector<HTMLInputElement>('input[type=date]')!.value).toBe('2026-11-17');
  await click('Use suggested roles'); await valid(); await click('researchContribution.saveDraft');
  expect(mocks.save.mock.calls[0]![1]).toMatchObject({ category: 'CONCEPTUALIZATION_METHODOLOGY', participants: [{ userId: 'me', roles: ['METHODOLOGY'] }] });
});

it("blocks submitting to teammates without evidence while still allowing draft save", async () => {
  await mount(); await valid();
  await click('contributionEditor.submit');
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.submit).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('Attach at least one piece of evidence');

  await click('researchContribution.saveDraft');
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(mocks.submit).not.toHaveBeenCalled();
});

it("saves and submits in one action, using server roster eligibility even with only one selected person", async () => {
  await mount(); await valid(); await addTextEvidence(); await click('contributionEditor.submit');
  expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.submit).toHaveBeenCalledWith('project', 'claim', 1);
  expect(mocks.saved).toHaveBeenCalledWith(expect.objectContaining({ id: 'claim', status: 'SUBMITTED' }));
});

it("offers self-recording only when the backend says the project is eligible", async () => {
  mocks.people.mockResolvedValue({ items: [{ id: 'me', name: 'Minh Anh' }], canSelfRecord: true });
  await mount(); await valid(); await click('Record contribution');
  expect(mocks.submit).toHaveBeenCalledWith('project', 'claim', 1);
});

it("retains the editor after a failed submit and retries that record without saving or creating it again", async () => {
  mocks.submit.mockRejectedValueOnce(new Error('Reply lost'));
  await mount(); await valid(); await addTextEvidence(); await click('contributionEditor.submit');
  expect(mocks.saved).not.toHaveBeenCalled(); expect(document.querySelector('[role=dialog]')).not.toBeNull();
  expect(document.body.textContent).toContain('A draft is saved.');
  await click('contributionEditor.submit');
  expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.submit).toHaveBeenCalledTimes(2); expect(mocks.saved).toHaveBeenCalledOnce();
});

it("uses pill tabs, attaches tasks in one click, keeps external source versions and does not infer manuscript scope", async () => {
  mocks.tasks.mockResolvedValue({ items: [{ id: 'task-1', title: 'Run baseline benchmark', version: 2 }], total: 1, page: 1, hasNext: false });
  await mount(); await valid(); await click('+ Add evidence');
  const taskOption = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(el => el.textContent?.includes('Run baseline benchmark'))!;
  await act(async () => taskOption.click());
  await tick();
  expect(document.querySelector('.contribution-unified-evidence')?.textContent).toContain('Run baseline benchmark');
  expect(document.querySelector('.contribution-evidence-composer')).toBeNull();

  await click('+ Add evidence'); await clickTab('External link');
  expect(document.querySelector('.coord-artifact-picker')).toBeNull();
  await fill('Evidence label', 'Reproducible analysis code'); await fill('Evidence URL', 'https://github.com/example/research'); await fill('Commit or source version (optional)', 'release-1'); await click('Add evidence');
  expect(document.querySelector('.contribution-unified-evidence')?.textContent).toContain('Reproducible analysis code');
  expect(document.querySelector('.contribution-unified-evidence')?.textContent).toContain('release-1');
  await click('researchContribution.saveDraft');
  expect(mocks.save.mock.calls[0]![1]).toMatchObject({ evidenceRefs: [{ kind: 'TASK', id: 'task-1' }], externalEvidence: [{ kind: 'LINK', label: 'Reproducible analysis code', version: 'release-1' }] });
});
it("keeps edited fields when opening a saved record fails after a partial send", async () => {
  mocks.submit.mockRejectedValueOnce(new Error('Send failed')); mocks.detail.mockRejectedValueOnce(new Error('Access unavailable'));
  await mount(); await valid(); await addTextEvidence(); await click('contributionEditor.submit'); await click('Open saved declaration');
  expect(document.body.textContent).toContain('Could not open the saved declaration.');
  expect(document.querySelector<HTMLInputElement>('.contribution-editor input')?.value).toBe('Compare reproducible study methods');
  expect(mocks.saved).not.toHaveBeenCalled();
});

it("retains historical category and revision protection when correcting a declaration", async () => {
  const existing = { ...record({ title: 'Existing source', description: 'Recorded methodological research work.', source: 'MANUAL', workDate: '2026-11-17T00:00:00Z', category: 'LITERATURE_DATA', participants: [{ userId: 'me', roles: ['METHODOLOGY'] }], evidence: '', evidenceRefs: [] }), version: 3, status: 'NEEDS_CHANGES' };
  await mount({ existing }); await fill('Correction reason', 'Clarify the contribution description.'); await click('researchContribution.saveDraft');
  expect(mocks.save).toHaveBeenCalledWith('project', expect.objectContaining({ category: 'LITERATURE_DATA', expectedVersion: 3, correctionReason: 'Clarify the contribution description.' }), 'claim');
});

it("limits mentor declarations to their own work and disables all writes when archived", async () => {
  await mount({ mentorView: true, readOnly: true });
  expect(button('+ Add contributor')).toBeUndefined(); expect(button('researchContribution.saveDraft').disabled).toBe(true);
  await act(async () => document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(mocks.save).not.toHaveBeenCalled();
});

it("allows saving when an empty evidence composer is open, auto-selects single-kind snapshot picker, rejects duplicate evidence, and edits text notes inline", async () => {
  mocks.artifacts.mockResolvedValue([{ kind: "MANUSCRIPT_SNAPSHOT", id: "snap-1", label: "Mentor snapshot · v1" }]);
  await mount(); await valid();

  // Opening + Add evidence and switching to exact snapshot without selecting anything should not block saving
  await click('+ Add evidence');
  await clickTab('Manuscripts');
  const snapshotToggle = [...document.querySelectorAll<HTMLButtonElement>('button')].find(el => el.textContent?.includes('specific snapshot'))!;
  await act(async () => snapshotToggle.click());
  await tick();
  // Single-kind picker skips the redundant "Resource type" dropdown
  expect([...document.querySelectorAll('label')].some(l => l.textContent?.includes('Resource type'))).toBe(false);
  await click('researchContribution.saveDraft');
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(document.querySelector('.contribution-evidence-composer')).toBeNull();

  // Adding a duplicate external URL shows an explicit alert instead of silently closing
  await click('+ Add evidence');
  await clickTab('External link');
  await fill('Evidence label', 'Repo');
  await fill('Evidence URL', 'https://example.org/repo');
  await click('Add evidence');
  await click('+ Add evidence');
  await clickTab('External link');
  await fill('Evidence label', 'Repo duplicate');
  await fill('Evidence URL', 'https://example.org/repo');
  await click('Add evidence');
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('contributionEditor.duplicateEvidence');
  const closePickerBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Cancel evidence selection"]')!;
  await act(async () => closePickerBtn.click());
  await tick();

  // Inline explanatory note works directly without going through the attachment composer
  await addTextEvidence();
  const noteInput = document.getElementById('contribution-evidence-note') as HTMLTextAreaElement;
  expect(noteInput.value).toBe('Documented protocol notes in lab notebook.');
});

it("previews independent reviewers and warns transparently when all active project members are selected", async () => {
  mocks.people.mockResolvedValue({
    items: [
      { id: "me", name: "Minh Anh" },
      { id: "other", name: "Quoc Bao" },
      { id: "third", name: "Lan Chi" },
    ],
    activeMemberIds: ["me", "other", "third"],
    canSelfRecord: false,
  });
  await mount();
  // With only creator selected, 2 independent teammates can confirm
  expect(document.body.textContent).toContain("After submitting:");
  expect(document.body.textContent).toContain("2 independent teammates");

  // Add Quoc Bao -> Quoc Bao acknowledges roles, Lan Chi remains independent peer
  await click('+ Add contributor');
  await act(async () => {
    [...document.querySelectorAll<HTMLButtonElement>('.contribution-person-picker button')]
      .find(item => item.textContent?.includes('Quoc Bao'))!
      .click();
  });
  await tick();
  expect(document.body.textContent).toContain("Quoc Bao will acknowledge their roles");
  expect(document.body.textContent).toContain("Lan Chi (independent peer)");

  // Multi-person text explanation placeholder prompts splitting shared work by person
  await click('contributionEditor.addTextNote');
  const noteInput = document.getElementById('contribution-evidence-note') as HTMLTextAreaElement;
  expect(noteInput.placeholder).toContain("Minh Anh");
  expect(noteInput.placeholder).toContain("Quoc Bao");

  // Add Lan Chi too -> all active members selected, warns transparently about Self-recorded status
  await click('+ Add contributor');
  await act(async () => {
    [...document.querySelectorAll<HTMLButtonElement>('.contribution-person-picker button')]
      .find(item => item.textContent?.includes('Lan Chi'))!
      .click();
  });
  await tick();
  expect(document.body.textContent).toContain("All active project members are named in this declaration");
  expect(document.body.textContent).toContain("Self-recorded");
});

it("reconciles legacy initial currentUserId to canonical isSelf UUID from people roster", async () => {
  mocks.people.mockResolvedValue({
    items: [
      { id: "uuid-me", name: "Minh Anh", isSelf: true },
      { id: "uuid-other", name: "Quoc Bao" },
    ],
    activeMemberIds: ["uuid-me", "uuid-other"],
    canSelfRecord: false,
  });
  await mount({ currentUserId: "legacy-mongo-id" });
  expect(document.body.textContent).not.toContain("Former contributor");
  expect(document.body.textContent).toContain("Minh Anh");
  expect(document.body.textContent).toContain("Quoc Bao (independent peer)");
});
