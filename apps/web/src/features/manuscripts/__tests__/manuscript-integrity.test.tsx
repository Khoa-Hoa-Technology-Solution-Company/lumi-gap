// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { ManuscriptIntegrityPage } from "../manuscript-integrity";
import type { IntegrityReadiness, IntegrityStoredRecord } from "@trend/shared-types";
const mocks = vi.hoisted(() => ({ overview: vi.fn(), command: vi.fn(), packet: vi.fn(), export: vi.fn(), snapshots: vi.fn(), canLeave: vi.fn().mockResolvedValue(true) }));
vi.mock('../manuscript-integrity.api', () => ({ manuscriptIntegrityApi: mocks }));
vi.mock('../manuscripts.api', () => ({ manuscriptsApi: { snapshots: mocks.snapshots }, saveDownload: vi.fn() }));
vi.mock('../components/manuscript-attribution-dialog', () => ({ ManuscriptAttributionDialog: ({ trigger }: { trigger?: React.ReactElement }) => trigger ?? <button>Existing attribution workflow</button> }));
vi.mock('@/features/projects/components/workspace-common', () => ({ useUnsavedWorkspace: () => {}, canLeaveWorkspace: mocks.canLeave }));
vi.mock('@/i18n', () => ({ useI18n: () => ({ t: (key: string, values?: Record<string, string | number>) => key.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name] ?? "")) }) }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: 'public-actor' } }) }));
let root: Root, host: HTMLDivElement, client: QueryClient, data: IntegrityReadiness;
const record = (kind: IntegrityStoredRecord['kind'], content: unknown = {}): IntegrityStoredRecord => ({ id: kind, kind, content, version: 1, createdById: 'actor', createdAt: '2026-11-06T00:00:00Z', evidenceDigest: 'digest', checksum: 'checksum', acknowledgedBy: [] });
const base = (): IntegrityReadiness => ({
  schemaVersion: 'LUMIGAP_INTEGRITY_V1', algorithmVersion: 'READINESS_V1', projectId: 'project', manuscriptId: 'manuscript', snapshotId: 'snapshot', snapshotVersion: 3, snapshotChecksum: 'snapshot-checksum', viewerId: 'actor', evaluatedAt: '2026-11-06T00:00:00Z', evidenceDigest: 'digest', state: 'PENDING', maySubmit: false, currentSnapshot: true,
  policy: { requireAiAcknowledgement: false, requireRightsAcknowledgement: false, requireCitationAudit: false, requireCurrentSnapshot: false, reason: 'Advisory policy' }, checks: [{ area: 'AUTHORSHIP', state: 'PENDING', blocking: true, reason: 'Author consent is missing', href: '/existing-authorship' }], evidenceVersions: {},
  authorship: { proposedAuthors: [], snapshotLabel: 'Saved study' } as unknown as IntegrityReadiness['authorship'], citations: null, aiOperations: [], legacyExternalAi: [], mentors: [], cases: [], records: {}, history: [], permissions: { canManagePolicy: true, canDeclareRights: true, canWrite: true, canExport: true, canAcknowledge: true }, notice: 'Checks do not certify scientific correctness or legal ownership.',
});
const tick = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.startsWith(text))!;
const field = (text: string) => [...document.querySelectorAll('label')].find(label => label.textContent?.startsWith(text))!.querySelector('textarea,input,select') as HTMLTextAreaElement;
async function type(label: string, value: string) { const element = field(label); await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); }); }
beforeEach(() => {
  vi.resetAllMocks(); mocks.canLeave.mockResolvedValue(true); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); data = base();
  mocks.snapshots.mockResolvedValue([{ id: 'snapshot', label: 'Saved study', sourceVersion: 3 }]); mocks.overview.mockImplementation(async () => data); mocks.command.mockResolvedValue(record('CITATION_AUDIT'));
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });
async function mount(suffix = '') {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/projects/project/manuscripts/manuscript/integrity${suffix}`]}><Routes><Route path="/projects/:projectId/manuscripts/:id/integrity" element={<ManuscriptIntegrityPage />} /></Routes></MemoryRouter></QueryClientProvider>)); await tick(); await tick();
}
async function tab(label: string) {
  await act(async () => button(label).click()); await tick(); }
it('selects a real saved snapshot and separates evidence completeness from scientific certification', async () => {
  await mount(); expect(mocks.overview).toHaveBeenCalledWith('project', 'manuscript', 'snapshot'); expect(host.textContent).toContain('Author consent is missing'); expect(host.textContent).toContain('Not ready for internal submission'); expect(host.textContent).not.toContain('100%');
  expect(host.querySelector('nav [aria-current="page"]')?.getAttribute('aria-label')).toBe('Pre-submission review');
  expect(button('Review authors')).toBeDefined();
  expect(button('Generate integrity report')).toBeUndefined();
  await tab('Reports and history');
  expect(button('Generate integrity report')).toBeDefined();
});
it('opens legacy Overview links on the selected snapshot and runs checks there only on request', async () => {
  mocks.snapshots.mockResolvedValue([
    { id: 'newer', label: 'New version', sourceVersion: 4 },
    { id: 'snapshot', label: 'Saved study', sourceVersion: 3 },
  ]);
  await mount('?snapshot=snapshot&panel=Overview');
  expect(host.querySelector('nav [aria-current="page"]')?.getAttribute('aria-label')).toBe('Pre-submission review');
  expect(host.querySelector<HTMLSelectElement>('select[aria-label="Version to review"]')?.value).toBe('snapshot');
  expect(mocks.command).not.toHaveBeenCalled();
  await act(async () => button('Run technical checks').click());
  await tick();
  expect(mocks.command).toHaveBeenCalledTimes(1);
  expect(mocks.command).toHaveBeenCalledWith('project', 'manuscript', 'snapshot', expect.objectContaining({ kind: 'TOOL_CHECK_RUN' }));
});
it('clearly identifies a historical snapshot and offers the existing attribution workflow', async () => {
  data.currentSnapshot = false; data.state = 'STALE'; await mount(); expect(host.textContent).toContain('The working manuscript has changed'); await tab('Authorship and contributions'); await tab('Edit author list'); expect(button('Existing attribution workflow')).toBeDefined();
});
it('runs citation analysis through the actual API command rather than presenting mock success', async () => {
  await mount(); await tab('Citation audit'); await act(async () => button('Analyze saved citations').click()); await tick(); expect(mocks.command).toHaveBeenCalledWith('project', 'manuscript', 'snapshot', expect.objectContaining({ kind: 'CITATION_AUDIT', clientKey: expect.any(String) }));
});
it('retains a typed AI declaration on failure and does not silently overwrite a newer declaration', async () => {
  await mount(); await tab('AI disclosure'); await type('AI disclosure wording', 'Authors reviewed all language assistance.');
  data = { ...data, records: { AI_DECLARATION: record('AI_DECLARATION', { disclosure: 'Another member updated the declaration', venuePolicy: '', externalUsage: [] }) } };
  await act(async () => { await client.invalidateQueries({ queryKey: ['manuscript-integrity'] }); }); await tick();
  expect(field('AI disclosure wording').value).toBe('Authors reviewed all language assistance.'); expect(document.querySelector('[role=dialog]')?.textContent).toContain('A newer declaration exists');
  mocks.command.mockRejectedValue({ response: { data: { error: { message: 'Declaration changed' } } } }); await act(async () => button('Save AI declaration').click()); await tick();
  expect(mocks.command).toHaveBeenCalledWith('project', 'manuscript', 'snapshot', expect.objectContaining({ kind: 'AI_DECLARATION', expectedVersion: 0 })); expect(field('AI disclosure wording').value).toBe('Authors reviewed all language assistance.');
});
it('requires an explicit acknowledgment and sends no identity impersonation fields', async () => {
  data.records.AI_DECLARATION = record('AI_DECLARATION', { disclosure: 'The authors reviewed AI usage.', venuePolicy: '', externalUsage: [] });
  await mount(); await tab('AI disclosure'); const acknowledge = button('Acknowledge as myself'); expect(acknowledge.disabled).toBe(true);
  const checkbox = [...document.querySelectorAll('label')].find(label => label.textContent?.startsWith('I reviewed this snapshot'))!.querySelector<HTMLInputElement>('input')!;
  await act(async () => checkbox.click()); await act(async () => acknowledge.click()); await tick();
  expect(mocks.command).toHaveBeenCalledWith('project', 'manuscript', 'snapshot', { kind: 'ACKNOWLEDGE', recordId: 'AI_DECLARATION', evidenceDigest: 'digest', confirmed: true });
});
it('recognizes the authenticated canonical viewer after an acknowledgment, including legacy public account ids', async () => {
  const declaration = record('AI_DECLARATION', { disclosure: 'Reviewed AI usage', venuePolicy: '', externalUsage: [] }); declaration.acknowledgedBy = [{ userId: 'actor', at: '2026-11-06T00:00:00Z' }]; data.records.AI_DECLARATION = declaration;
  await mount(); await tab('AI disclosure'); expect(document.querySelector('[role=dialog]')?.textContent).toContain('You acknowledged this declaration.'); expect(button('Acknowledge as myself')).toBeUndefined();
});
it('disables owner-only rights declarations and report exports according to backend permissions', async () => {
  data.permissions.canDeclareRights = false; data.permissions.canExport = false; data.records.READINESS_REPORT = record('READINESS_REPORT');
  await mount('?snapshot=snapshot&panel=rights'); expect(field('Claimed rights holders').closest('fieldset')?.disabled).toBe(true); await tab('Close'); await tab('Reports and history'); expect(button('Download JSON').disabled).toBe(true);
});
it('gives former authors only their declaration packet with readable content and no source request', async () => {
  mocks.packet.mockResolvedValue({ record: record('AI_DECLARATION', { disclosure: 'Language assistance was reviewed.', venuePolicy: '', externalUsage: [] }), snapshotChecksum: 'checksum', viewerId: 'actor', stale: false, canAcknowledge: true, notice: 'Not a certificate' });
  await mount('?snapshot=snapshot&declaration=AI_DECLARATION'); expect(mocks.overview).not.toHaveBeenCalled(); expect(mocks.snapshots).not.toHaveBeenCalled(); expect(host.textContent).toContain('Language assistance was reviewed.'); expect(host.textContent).toContain('does not grant access to manuscript sources'); expect(host.querySelector('pre')).toBeNull();
});
it('blocks acknowledgment of a stale declaration and explains how to recover', async () => {
  mocks.packet.mockResolvedValue({ record: record('AI_DECLARATION', { disclosure: 'Old declaration' }), snapshotChecksum: 'checksum', viewerId: 'actor', stale: true, latestRecordId: 'new-record', canAcknowledge: true, notice: 'Not a certificate' });
  await mount('?snapshot=snapshot&declaration=AI_DECLARATION'); expect(button('Acknowledge as myself')).toBeUndefined(); expect(host.textContent).toContain('no longer matches the current evidence'); expect(host.querySelector('a[href*="new-record"]')).not.toBeNull();
});
it('offers retry after evidence loading fails', async () => {
  mocks.overview.mockRejectedValue(new Error('Offline')); await mount(); expect(host.querySelector('[role="alert"]')).not.toBeNull(); mocks.overview.mockImplementation(async () => data); await act(async () => button('Try again').click()); await tick(); expect(host.textContent).toContain('Author consent is missing');
});
it('supports an empty saved history without inventing snapshot data', async () => {
  mocks.snapshots.mockResolvedValue([]); await mount(); expect(mocks.overview).not.toHaveBeenCalled(); expect(host.textContent).toContain('Create a saved snapshot');
});

it('renders concrete counts in authoritative authorship blockers using the application translation syntax', async () => {
  data.checks[0]!.reason = 'Save an ordered author list and CRediT contribution roles before internal submission. 2 detected scope contributor(s) have not been reviewed as author, acknowledged contributor, or justified non-author. 1 proposed author(s) have not confirmed authorship and author order yet. 3 unresolved contribution or attribution dispute/clarification item(s) must be resolved before submission.';
  await mount();
  expect(host.textContent).toContain('Contributors awaiting a recorded authorship or acknowledgment decision: 2');
  expect(host.textContent).toContain('Proposed authors awaiting authorship and author-order confirmation: 1');
  expect(host.textContent).toContain('Contribution or attribution issues to resolve before submission: 3');
  expect(host.textContent).not.toContain('{count}');
});

it('keeps advisory findings out of the required list and opens the blocking form for the selected version', async () => {
  data.checks = [
    { area: 'CITATIONS', state: 'NEEDS_REVIEW', blocking: false, reason: 'Advisory only', href: '/citations' },
    { area: 'AI', state: 'PENDING', blocking: true, reason: 'Confirm AI use', href: '/ai' },
  ];
  await mount('?snapshot=snapshot&panel=Pre-submission+review');
  expect(host.textContent).toContain('Confirm AI use');
  expect(host.textContent).not.toContain('Advisory only');
  expect(host.textContent).toContain('Required items remaining for this version: 1');
  await tab('Review AI disclosure');
  expect(field('AI disclosure wording')).toBeDefined();
  expect(mocks.command).not.toHaveBeenCalled();
  await type('AI disclosure wording', 'A local unsaved declaration');
  mocks.canLeave.mockResolvedValueOnce(false);
  await tab('Close');
  expect(field('AI disclosure wording').value).toBe('A local unsaved declaration');
  await tab('Close');
  expect(button('Review AI disclosure')).toBeDefined();
});

it('keeps a historical version eligible when the backend marks the change as advisory', async () => {
  data.maySubmit = true;
  data.currentSnapshot = false;
  data.state = 'STALE';
  data.checks = [{ area: 'SNAPSHOT', state: 'STALE', blocking: false, reason: 'Different from draft', href: '/draft' }];
  await mount();
  expect(host.textContent).toContain('This version is eligible for internal submission');
  expect(host.textContent).toContain('saved version v3');
  expect(host.textContent).not.toContain('Not ready');
  expect(mocks.command).not.toHaveBeenCalled();
});

it('shows read-only guidance without offering to run checks or submit', async () => {
  data.permissions.canWrite = false;
  data.permissions.canManagePolicy = false;
  data.checks = [{ area: 'SNAPSHOT', state: 'PENDING', blocking: true, reason: 'Read only', href: '/draft' }];
  await mount();
  expect(host.textContent).toContain('You can only view this version');
  expect(button('Run technical checks')).toBeUndefined();
  expect(host.querySelector('a[href="/draft"]')).not.toBeNull();
  expect(mocks.command).not.toHaveBeenCalled();
});

it('hides optional venue forms from the default directory while preserving direct deep links', async () => {
  await mount('?snapshot=snapshot&panel=Mentorship+and+rights');
  expect(field('Claimed rights holders')).toBeDefined();
  expect(document.querySelector('[role=dialog]')?.textContent).not.toContain('Research ethics approval status');
  await tab('Close');
  expect(host.textContent).not.toContain('Additional venue declarations');
  expect(button('Similarity report')).toBeUndefined();
  expect(button('Research ethics & sensitive data')).toBeUndefined();
  await act(async () => root.unmount());
  root = createRoot(host);
  await mount('?snapshot=snapshot&panel=ethics');
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Research ethics approval status');
  await act(async () => root.unmount());
  root = createRoot(host);
  await mount('?snapshot=snapshot&panel=similarity');
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Turnitin');
  expect(button('Analyze saved citations')).toBeUndefined();
});

it('shows an existing submission instead of prompting users to send it again', async () => {
  data.maySubmit = true;
  data.checks = [];
  data.authorship.officialSubmissionId = 'sent-version';
  await mount();
  expect(host.querySelector('a[href="/submissions/sent-version"]')?.textContent).toBe('Open submitted version');
  expect(button('Review before sending')).toBeUndefined();
  expect(mocks.command).not.toHaveBeenCalled();
});

it('keeps technical findings separate from submission eligibility', async () => {
  data.maySubmit = true;
  data.checks = [];
  data.toolCheckRun = {
    snapshotVersion: 3, checkedAt: '2026-11-06T00:00:00Z', executionStatus: 'PARTIAL',
    coverage: { blockerFindings: 1, completedChecks: 2, totalChecks: 5 },
    checkers: [], findings: [{ id: 'f', code: 'AUTHORSHIP_CONFIRMATION_PENDING', severity: 'BLOCKER', title: 'Author confirmation incomplete', description: 'Earlier technical finding' }],
  } as unknown as IntegrityReadiness['toolCheckRun'];
  await mount();
  expect(host.textContent).toContain('This version is eligible for internal submission');
  expect(host.textContent).toContain('Priority findings: 1');
  expect(host.textContent).not.toContain('Earlier technical finding');
  await tab('View results');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Earlier technical finding');
  expect(mocks.command).not.toHaveBeenCalled();
});

it('opens every directory item in a dialog and keeps the version and directory in place after closing', async () => {
  await mount('?snapshot=snapshot&panel=Declarations+and+checks');
  const rows = [...host.querySelectorAll<HTMLButtonElement>('li button[aria-haspopup=dialog]')];
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    await act(async () => row.click()); await tick();
    expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1);
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Manuscript v3');
    await tab('Close');
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(row.isConnected).toBe(true);
    expect(host.querySelector('nav [aria-current]')?.getAttribute('aria-label')).toBe('Pre-submission review');
  }
  expect(mocks.command).not.toHaveBeenCalled();
});

it('distinguishes saved report contents from current checks and groups repeated activity', async () => {
  const saved = record('READINESS_REPORT', { maySubmit: true, checks: [] });
  data.records.READINESS_REPORT = { ...saved, version: 9, evidenceDigest: 'outdated' };
  data.history = [9, 8, 7].map(version => ({ ...saved, id: String(version), version }));
  await mount('?snapshot=snapshot&panel=Integrity+history');
  expect(host.textContent).toContain('Report for manuscript v3');
  expect(host.textContent).not.toContain('Version 9');
  expect(button('Update report')).toBeDefined();
  await tab('View saved report');
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Eligible at the time of the report');
  await tab('Close');
  await tab('View check history');
  expect(document.querySelectorAll('[role=dialog] time')).toHaveLength(1);
  await tab('View each save');
  expect(document.querySelectorAll('[role=dialog] time')).toHaveLength(3);
  await tab('Close');
  expect(host.querySelector('nav [aria-current]')?.getAttribute('aria-label')).toBe('Reports and history');
  expect(mocks.command).not.toHaveBeenCalled();
});

it('avoids creating duplicate reports when the latest one still matches and respects the export permission', async () => {
  data.records.READINESS_REPORT = record('READINESS_REPORT');
  data.permissions.canExport = false;
  await mount('?panel=Integrity+history');
  expect(button('Generate integrity report')).toBeUndefined();
  expect(button('Update report')).toBeUndefined();
  expect(button('Download JSON').disabled).toBe(true);
  expect(button('View saved report')).toBeDefined();
});

it('merges duplicate technical findings, translates provenance warnings, explains not-applicable checks, formats ISO snapshot labels, and jumps directly to the relevant section', async () => {
  mocks.snapshots.mockResolvedValue([{ id: 'snapshot', label: 'PDF · 2026-12-09T07:31:12.994Z', sourceVersion: 1 }]);
  data.toolCheckRun = {
    snapshotVersion: 1,
    checkedAt: '2026-12-22T04:06:44Z',
    executionStatus: 'COMPLETED',
    coverage: { blockerFindings: 2, completedChecks: 8, totalChecks: 10 },
    checkers: [
      { checkerId: 'EXTERNAL_SIMILARITY', executionStatus: 'NOT_RUN', summary: 'No external similarity report.' },
      { checkerId: 'REFERENCE_VALIDATOR', executionStatus: 'NOT_RUN', summary: 'No DOIs.' },
    ],
    findings: [
      { id: 'a1', checker: 'AUTHORSHIP_CHECKER', criterionKey: 'authorship', code: 'AUTHORSHIP_CONFIRMATION_PENDING', severity: 'BLOCKER', title: 'Author confirmation incomplete', description: 'Save an ordered author list and CRediT contribution roles before internal submission.', recommendedAction: 'Complete author confirmations or resolve attribution issues in the Attribution dialog.', sourceProvider: 'MANUSCRIPT_ATTRIBUTION' },
      { id: 'a2', checker: 'AUTHORSHIP_CHECKER', criterionKey: 'authorship', code: 'AUTHORSHIP_CONFIRMATION_PENDING', severity: 'BLOCKER', title: 'Author confirmation incomplete', description: '2 detected scope contributor(s) have not been reviewed as author, acknowledged contributor, or justified non-author.', recommendedAction: 'Complete author confirmations or resolve attribution issues in the Attribution dialog.', sourceProvider: 'MANUSCRIPT_ATTRIBUTION' },
      { id: 'd1', checker: 'DATA_PROVENANCE', criterionKey: 'data', code: 'MISSING_OUTPUT_VERSION_PROVENANCE', severity: 'WARNING', title: 'Missing version/origin provenance on dataset "11222112"', description: 'Research output "11222112" has no immutable commit SHA, release tag, DOI, or file checksum recorded.', recommendedAction: 'Record dataset version/origin or source code commit SHA/release tag in Research Outcomes.', sourceProvider: 'RESEARCH_OUTPUTS' },
    ],
  } as unknown as IntegrityReadiness['toolCheckRun'];
  await mount('?snapshot=snapshot&panel=overview');
  expect(host.querySelector('main')).toBeNull();
  const selectText = host.querySelector<HTMLSelectElement>('select[aria-label="Version to review"]')?.textContent ?? '';
  expect(selectText).not.toContain('2026-12-09T07:31:12.994Z');
  expect(host.textContent).toContain('2 not applicable');
  expect(host.textContent).toContain('View results (2 findings)');
  await tab('View results');
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelectorAll('h3')).toHaveLength(2);
  expect(dialog.textContent).toContain('Contributors awaiting a recorded authorship or acknowledgment decision: 2.');
  expect(dialog.textContent).toContain('Missing version or origin provenance on dataset “11222112”');
  expect(dialog.querySelector('a[href="/projects/project?tab=outcomes"]')).not.toBeNull();
  const reviewAuthorsBtn = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.startsWith('Review authors'))!;
  await act(async () => reviewAuthorsBtn.click());
  await tick();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Authorship and contributions');
});

it('collapses duplicate snapshots sharing the exact same source checksum in the version selector', async () => {
  mocks.snapshots.mockResolvedValue([
    { id: 'snap-v2-latest', label: 'Manual v2', sourceVersion: 2, checksum: 'same-sha-v2' },
    { id: 'snap-v2-dup', label: 'PDF v2', sourceVersion: 2, checksum: 'same-sha-v2' },
    { id: 'snap-v1', label: 'Initial v1', sourceVersion: 1, checksum: 'sha-v1' },
  ]);
  await mount();
  const options = [...host.querySelectorAll<HTMLOptionElement>('select[aria-label="Version to review"] option')];
  expect(options).toHaveLength(2);
  expect(options.map(o => o.value)).toEqual(['snap-v2-latest', 'snap-v1']);
});
