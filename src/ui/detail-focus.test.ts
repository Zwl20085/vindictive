import { describe, expect, it } from 'vitest';
import { editFromTip } from '../lib/edit';
import { mockInvoke, resetMock } from '../mock/backend';
import { $, bootApp, installAppHarness } from '../test/app-harness';
import { waitFor } from '../test/wait';

installAppHarness();

const stored = async (id: string) => (await mockInvoke('get_state')).tips.find((t) => t.id === id);
const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string): void => {
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('detail panel keeps focus across saves and board updates', () => {
  it('typing in a More field survives its own autosave and the board update that follows', async () => {
    resetMock();
    await bootApp('#inbox&task=scope-probes');
    $<HTMLElement>('.more-summary').click();
    const place = $<HTMLInputElement>('[data-field="location"]');
    place.focus();
    type(place, 'Cab');
    await waitFor(async () => expect((await stored('scope-probes'))?.location).toBe('Cab'));
    expect(document.activeElement).toBe(place);
    expect($<HTMLDetailsElement>('.detail .more').open).toBe(true);
    type(place, 'Cabinet B');
    await waitFor(async () => expect((await stored('scope-probes'))?.location).toBe('Cabinet B'));
    expect(document.activeElement).toBe(place);
    expect(place.value).toBe('Cabinet B');
  });

  it('a focused property chip and the head buttons survive an outside board update, and show the new values', async () => {
    resetMock();
    await bootApp('#today&task=iemdc-abstract');
    const priority = $<HTMLButtonElement>('.detail .prop[data-priority]');
    priority.focus();
    const before = await stored('iemdc-abstract');
    if (!before) throw new Error('sample task missing');
    await mockInvoke('update_tip', { id: before.id, base: before.sha ?? null, edit: { ...editFromTip(before), priority: 'low' } });
    await waitFor(() => expect($('.detail .prop[data-priority]').dataset.priority).toBe('low'));
    expect(document.activeElement).toBe(priority);
    expect(priority.textContent).toContain('Low');
    const box = $<HTMLButtonElement>('.detail-head .tickbox');
    box.focus();
    await mockInvoke('set_pinned', { id: 'iemdc-abstract', pinned: false });
    await waitFor(() => expect($('.detail .prop[aria-pressed]').getAttribute('aria-pressed')).toBe('false'));
    expect(document.activeElement).toBe(box);
  });

  it('a focused notes view and a focused link survive an unrelated board update', async () => {
    resetMock();
    await bootApp('#today&task=iemdc-abstract');
    const notes = $<HTMLElement>('.detail .notes-view');
    notes.focus();
    await mockInvoke('set_stage', { id: 'iemdc-abstract', stage: 'blocked' });
    await waitFor(() => expect($('.detail .prop[data-stage]').dataset.stage).toBe('blocked'));
    expect(document.activeElement).toBe(notes);
    const link = $<HTMLElement>('.detail .links .link');
    link.focus();
    await mockInvoke('set_stage', { id: 'iemdc-abstract', stage: 'doing' });
    await waitFor(() => expect($('.detail .prop[data-stage]').dataset.stage).toBe('doing'));
    expect(document.activeElement).toBe(link);
  });
});
