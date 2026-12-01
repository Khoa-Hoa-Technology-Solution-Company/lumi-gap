import { expect, it, vi } from 'vitest';
import type { ContributionInput, WorkContribution } from '@trend/shared-types';
import { ContributionEditorPersistence } from '../utils/contribution-editor-persistence';
const input: ContributionInput = { title: 'Research work', description: 'Performed methodological research work.', source: 'MANUAL', workDate: '2026-11-17T00:00:00+07:00', participants: [{ userId: 'me', roles: ['METHODOLOGY'] }], evidence: 'Protocol analysis', evidenceRefs: [] };
const record = (data: ContributionInput, version = 1) => ({ ...data, category: 'CONCEPTUALIZATION_METHODOLOGY', id: 'claim', version, status: 'DRAFT', participants: data.participants.map(person => ({ ...person, name: 'Author' })) }) as WorkContribution;
it('resolves an uncertain create with its original receipt before applying changed content to the same record', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost response')).mockImplementation(async (data: ContributionInput, id?: string) => record(data, id ? 2 : 1));
  const submit = vi.fn().mockResolvedValue({ ...record({ ...input, title: 'Edited work' }, 2), status: 'SUBMITTED' });
  const flow = new ContributionEditorPersistence({ save, submit, detail: vi.fn() });
  await expect(flow.run(input, true, '')).rejects.toThrow('Lost response');
  await flow.run({ ...input, title: 'Edited work' }, true, '');
  expect(save.mock.calls[1]?.[0]).toEqual(save.mock.calls[0]?.[0]);
  expect(save.mock.calls[2]).toEqual([expect.objectContaining({ expectedVersion: 1, title: 'Edited work' }), 'claim']);
  expect(save.mock.calls[2]?.[0]).not.toHaveProperty('clientKey'); expect(submit).toHaveBeenCalledWith('claim', 2);
});
it('recovers the exact saved correction after a lost edit response without bypassing version checks', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost edit response'));
  const changed = { ...input, title: 'Corrected work' }, latest = record(changed, 2), detail = vi.fn().mockResolvedValue(latest);
  const flow = new ContributionEditorPersistence({ save, detail, submit: vi.fn().mockResolvedValue(latest) }, record(input));
  await expect(flow.run(changed, false, 'Clarified work')).rejects.toThrow();
  await flow.run(changed, false, 'Clarified work');
  expect(save).toHaveBeenCalledOnce(); expect(detail).toHaveBeenCalledWith('claim'); expect(flow.record?.version).toBe(2);
});
it('preserves stale-version rejection when another correction differs from the attempted content', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost edit')).mockRejectedValueOnce({ response: { status: 409 } });
  const flow = new ContributionEditorPersistence({ save, detail: vi.fn().mockResolvedValue(record({ ...input, title: 'Another correction' }, 4)), submit: vi.fn() }, record(input));
  await expect(flow.run({ ...input, title: 'My correction' }, false, 'Reason')).rejects.toThrow();
  await expect(flow.run({ ...input, title: 'My correction' }, false, 'Reason')).rejects.toMatchObject({ response: { status: 409 } });
  expect(save.mock.calls[1]?.[0].expectedVersion).toBe(1);
});
