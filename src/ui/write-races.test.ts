import { describe, expect, it } from 'vitest';
import { editFromTip } from '../lib/edit';
import { toNaive } from '../lib/time';
import type { TipEdit } from '../types';
import { mockCalls, mockInvoke, resetMock, setMockTiming } from '../mock/backend';
import { $, bootApp, installAppHarness, press } from '../test/app-harness';
import { waitFor } from '../test/wait';
import { TEXT_SAVE_MS } from './detail-panel';

installAppHarness();

const ID = 'iemdc-abstract';
const stored = async (id = ID) => {
  const tip = (await mockInvoke('get_state')).tips.find((t) => t.id === id);
  if (!tip) throw new Error(`no ${id}`);
  return tip;
};
/** Another app (or the CLI) changes the file: the board update reaches this window. */
const outsideEdit = async (patch: Partial<TipEdit>): Promise<void> => {
  const tip = await stored();
  await mockInvoke('update_tip', { id: ID, base: tip.sha ?? null, edit: { ...editFromTip(tip), ...patch } });
};
const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string): void => {
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
};
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const banner = (): string => (document.querySelector<HTMLElement>('.banner-error:not([hidden])')?.textContent ?? '');

describe('autosave against outside edits (finding 6)', () => {
  it('notes: an outside change made after editing began is not overwritten; the conflict shows and my text stays', async () => {
    resetMock();
    await bootApp(`#today&task=${ID}`);
    $<HTMLElement>('.detail .notes-view').click();
    const area = $<HTMLTextAreaElement>('.detail .notes-edit');
    await outsideEdit({ body: 'Outside text' });
    type(area, 'My notes');
    await waitFor(() => expect(banner()).toMatch(/changed on disk/));
    expect((await stored()).body).toBe('Outside text');
    expect($<HTMLTextAreaElement>('.detail .notes-edit').value).toBe('My notes');
  });

  it('notes: blurring after a conflict reopens my text instead of dropping it', async () => {
    resetMock();
    await bootApp(`#today&task=${ID}`);
    $<HTMLElement>('.detail .notes-view').click();
    const area = $<HTMLTextAreaElement>('.detail .notes-edit');
    await outsideEdit({ body: 'Outside text' });
    type(area, 'Mine, typed then left');
    area.blur();
    await waitFor(() => expect(banner()).toMatch(/changed on disk/));
    await waitFor(() => expect($<HTMLTextAreaElement>('.detail .notes-edit').value).toBe('Mine, typed then left'));
    expect((await stored()).body).toBe('Outside text');
  });

  it('title: the conflict keeps my title in the field after blur, and the file keeps the outside version', async () => {
    resetMock();
    await bootApp(`#today&task=${ID}`);
    const before = (await stored()).title;
    const title = $<HTMLTextAreaElement>('.detail-title');
    title.focus();
    await outsideEdit({ priority: 'low' });
    type(title, 'My new title');
    title.blur();
    await waitFor(() => expect(banner()).toMatch(/changed on disk/));
    expect((await stored()).title).toBe(before);
    expect((await stored()).priority).toBe('low');
    await sleep(TEXT_SAVE_MS + 50);
    expect(title.value).toBe('My new title');
  });

  it('my own consecutive saves never conflict with each other, even with slow IPC and late events', async () => {
    resetMock();
    await bootApp(`#today&task=${ID}`);
    setMockTiming({ latencyMs: 30, emitDelayMs: 15, outOfOrder: true });
    $<HTMLElement>('.detail .notes-view').click();
    const area = $<HTMLTextAreaElement>('.detail .notes-edit');
    type(area, 'First draft');
    await waitFor(async () => expect((await stored()).body).toBe('First draft'));
    type(area, 'Second draft');
    await waitFor(async () => expect((await stored()).body).toBe('Second draft'));
    expect(banner()).toBe('');
  });
});

describe('double completion of a repeating task (finding 10)', () => {
  it('a fast double press finishes it once and rolls it forward one step', async () => {
    resetMock();
    setMockTiming({ latencyMs: 40, emitDelayMs: 10 });
    await bootApp('#today');
    const before = await stored('group-meeting');
    mockCalls.clear();
    const row = $<HTMLElement>('.list .row[data-id="group-meeting"]');
    row.focus();
    press('c', {}, row);
    press('c', {}, row);
    await waitFor(async () => expect((await stored('group-meeting')).due_at).not.toBe(before.due_at));
    await sleep(500);
    const next = new Date(before.due_at as string);
    next.setDate(next.getDate() + 7);
    expect((await stored('group-meeting')).due_at?.slice(0, 10)).toBe(toNaive(next).slice(0, 10));
    expect(mockCalls.get('mark_done')).toBe(1);
  });
});
