import { describe, expect, it } from 'vitest';
import { toNaive } from '../lib/time';
import type { TipEdit } from '../types';
import { mockInvoke, mockListen, nextOccurrence, parseCaptureText, resetMock, setMockTiming } from './backend';

const now = new Date(2026, 9, 14, 12, 0, 0); // Wed 14 Oct 2026

describe('mock capture parsing', () => {
  it('reads priority, kind, tags, place and a date with an optional time', () => {
    const tip = parseCaptureText('Check coil !high #lab >deadline @tomorrow 9:30 ^Lab302', now);
    expect(tip).toMatchObject({
      title: 'Check coil',
      priority: 'high',
      kind: 'deadline',
      tags: ['lab'],
      location: 'Lab302',
      due: '2026-10-15 09:30',
      due_at: '2026-10-15T09:30:00',
    });
  });
  it('a bare date is the end of that day; full-width markers count', () => {
    const tip = parseCaptureText('Submit ＠2026-11-02 ！low', now);
    expect(tip).toMatchObject({ title: 'Submit', priority: 'low', due: '2026-11-02', due_at: '2026-11-02T23:59:00' });
  });
  it('keeps the repeat of a plain-word line, as the app does', () => {
    const tip = parseCaptureText('Standup every weekday at 9:30', now);
    expect(tip).toMatchObject({ title: 'Standup', repeat: 'weekdays at 09:30', due: '2026-10-15 09:30' });
    expect(parseCaptureText('pay rent friday 5pm', now).repeat).toBeUndefined();
  });
  it('keeps unknown @words in the title and needs a title', () => {
    expect(parseCaptureText('ping @alice', now).title).toBe('ping @alice');
    expect(parseCaptureText('ping @alice', now).due).toBeUndefined();
    expect(() => parseCaptureText('#only !high', now)).toThrow(/no title/);
  });
});

describe('mock create_tip', () => {
  it('never reuses an id', async () => {
    const text = 'Unique id probe';
    await mockInvoke('create_tip', { text });
    await mockInvoke('create_tip', { text });
    const state = await mockInvoke('create_tip', { text });
    const ids = state.tips.filter((t) => t.title === text).map((t) => t.id);
    expect(new Set(ids).size).toBe(3);
    const base = ids.find((id) => !/-\d$/.test(id));
    expect(base).toBeDefined();
    expect(ids.sort()).toEqual([base, `${base}-2`, `${base}-3`].sort());
  });
});

describe('mock mark_done', () => {
  it('rolls a repeating tip forward instead of closing it', async () => {
    // The sample "Group meeting" repeats weekly.
    const before = (await mockInvoke('get_state')).tips.find((t) => t.repeat?.startsWith('weekly'));
    if (!before?.due_at) throw new Error('sample has no weekly tip with a due time');
    const after = await mockInvoke('mark_done', { id: before.id });
    const rolled = after.tips.find((t) => t.id === before.id);
    const expected = new Date(new Date(before.due_at).getTime());
    expected.setDate(expected.getDate() + 7);
    expect(rolled?.status).toBe('open');
    expect(rolled?.due_at).toBe(toNaive(expected));
    expect(rolled?.due).toBe(toNaive(expected).slice(0, 16).replace('T', ' '));
  });
  it('records the finish of a repeating tip in done_at, as Rust does (Score counts it)', async () => {
    const before = (await mockInvoke('get_state')).tips.find((t) => t.repeat?.startsWith('weekly'));
    if (!before) throw new Error('sample has no weekly tip');
    const stamp = toNaive(new Date()).slice(0, 16).replace('T', ' ');
    const after = await mockInvoke('mark_done', { id: before.id });
    const rolled = after.tips.find((t) => t.id === before.id);
    expect(rolled?.status).toBe('open');
    expect(rolled?.done_at?.slice(0, 13)).toBe(stamp.slice(0, 13));
    expect(rolled?.done_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
  it('closes a one-off tip', async () => {
    const created = await mockInvoke('create_tip', { text: 'One-off thing' });
    const tip = created.tips.find((t) => t.title === 'One-off thing');
    const after = await mockInvoke('mark_done', { id: tip?.id ?? '' });
    expect(after.tips.find((t) => t.id === tip?.id)?.status).toBe('done');
  });
});

describe('nextOccurrence', () => {
  it('steps one interval', () => {
    const at = (d: Date | undefined): string | undefined => (d ? toNaive(d) : undefined);
    expect(at(nextOccurrence('daily', now))).toBe('2026-10-15T12:00:00');
    expect(at(nextOccurrence('weekly on mon', now))).toBe('2026-10-21T12:00:00');
    expect(at(nextOccurrence('monthly on 1', now))).toBe('2026-11-14T12:00:00');
    expect(at(nextOccurrence('yearly on 03-15', now))).toBe('2027-10-14T12:00:00');
    // Friday → Monday.
    expect(at(nextOccurrence('weekdays', new Date(2026, 9, 16, 9, 0)))).toBe('2026-10-19T09:00:00');
    expect(nextOccurrence('every blue moon', now)).toBeUndefined();
  });
});

describe('mock create_tip_full', () => {
  const edit = (patch: Partial<TipEdit> = {}): TipEdit => ({
    title: 'Form-made tip',
    kind: 'event',
    priority: 'high',
    due: '2026-10-20 10:00',
    location: 'Room 4.12',
    tags: ['group'],
    remind: ['-1h', '2026-10-19 09:00'],
    repeat: 'weekly on tue',
    links: ['https://example.org'],
    images: ['figures/a.png'],
    color: '#4A3B6B',
    size: 'wide',
    highlight: ['agenda'],
    body: '',
    ...patch,
  });

  it('creates every form field, a template body when empty and a fresh id each time', async () => {
    const first = await mockInvoke('create_tip_full', { edit: edit() });
    const second = await mockInvoke('create_tip_full', { edit: edit({ body: 'My own notes' }) });
    const made = second.tips.filter((t) => t.title === 'Form-made tip');
    expect(new Set(made.map((t) => t.id)).size).toBe(2);
    const tip = first.tips.find((t) => t.title === 'Form-made tip');
    expect(tip).toMatchObject({
      kind: 'event',
      priority: 'high',
      status: 'open',
      due: '2026-10-20 10:00',
      due_at: '2026-10-20T10:00:00',
      location: 'Room 4.12',
      remind: ['-1h', '2026-10-19 09:00'],
      remind_at: ['2026-10-20T09:00:00', '2026-10-19T09:00:00'],
      repeat: 'weekly on tue',
      links: ['https://example.org'],
      images: ['figures/a.png'],
      color: '#4A3B6B',
      size: 'wide',
      highlight: ['agenda'],
    });
    expect(tip?.body).toMatch(/Agenda/);
    expect(made.find((t) => t.body === 'My own notes')).toBeDefined();
  });

  it('rejects what the backend would reject', async () => {
    await expect(mockInvoke('create_tip_full', { edit: edit({ title: '  ' }) })).rejects.toThrow(/title/);
    await expect(mockInvoke('create_tip_full', { edit: edit({ color: 'red' }) })).rejects.toThrow(/colour/);
    await expect(mockInvoke('create_tip_full', { edit: edit({ size: 'huge' }) })).rejects.toThrow(/size/);
    await expect(mockInvoke('create_tip_full', { edit: edit({ due: 'someday' }) })).rejects.toThrow(/not a date/);
  });

  it('update_tip writes the new fields too', async () => {
    const state = await mockInvoke('create_tip_full', { edit: edit({ title: 'To be edited' }) });
    const tip = state.tips.find((t) => t.title === 'To be edited');
    if (!tip) throw new Error('not created');
    const after = await mockInvoke('update_tip', { id: tip.id, base: tip.sha ?? null, edit: edit({ title: 'To be edited', highlight: [], color: null, size: null, links: [] }) });
    const edited = after.tips.find((t) => t.id === tip.id);
    expect(edited?.highlight).toBeUndefined();
    expect(edited?.color).toBeUndefined();
    expect(edited?.size).toBeUndefined();
    expect(edited?.links).toBeUndefined();
    expect(edited?.repeat).toBe('weekly on tue');
  });
});

describe('mock sample data', () => {
  it('shows highlight words in the settings and on two tips', async () => {
    const state = await mockInvoke('get_state');
    expect(state.settings.highlight_words.length).toBeGreaterThan(0);
    expect(state.tips.filter((t) => (t.highlight?.length ?? 0) > 0).length).toBeGreaterThanOrEqual(2);
  });
});

describe('mock pin and checklist', () => {
  it('a pinned tip sorts right after the next one; unpinning drops the key', async () => {
    const state = await mockInvoke('get_state');
    const open = state.tips.filter((t) => t.status === 'open');
    const last = open[open.length - 1];
    if (!last) throw new Error('no open tips in the sample');
    const pinned = await mockInvoke('set_pinned', { id: last.id, pinned: true });
    expect(pinned.tips[0]?.id).toBe(pinned.next_up);
    const firstUnpinned = pinned.tips.findIndex((t, i) => i > 0 && !t.pinned);
    const at = pinned.tips.findIndex((t) => t.id === last.id);
    expect(pinned.tips[at]?.pinned).toBe(true);
    expect(at).toBeLessThan(firstUnpinned);
    const unpinned = await mockInvoke('set_pinned', { id: last.id, pinned: false });
    expect(unpinned.tips.find((t) => t.id === last.id)?.pinned).toBeUndefined();
  });

  it('check_item ticks one item and refuses a stale view', async () => {
    const created = await mockInvoke('create_tip_full', {
      edit: { title: 'Checklist mock', kind: 'task', priority: 'normal', body: '- [ ] a\n- [ ] b\n', due: null, location: null, repeat: null, color: null, size: null, remind: [], tags: [], links: [], images: [], highlight: [] } as TipEdit,
    });
    const tip = created.tips.find((t) => t.title === 'Checklist mock');
    if (!tip) throw new Error('not created');
    const after = await mockInvoke('check_item', { id: tip.id, base: tip.sha ?? null, n: 2, done: true });
    expect(after.tips.find((t) => t.id === tip.id)?.body).toBe('- [ ] a\n- [x] b\n');
    await expect(mockInvoke('check_item', { id: tip.id, base: tip.sha ?? null, n: 1, done: true })).rejects.toThrow(/changed on disk/);
  });
});

describe('mock 0.8 contract: stage, trash, undo', () => {
  const first = async (): Promise<string> => {
    const state = await mockInvoke('get_state');
    const tip = state.tips.find((t) => t.status === 'open' && !t.repeat);
    if (!tip) throw new Error('no open tip');
    return tip.id;
  };

  it('every tip has a stage; set_stage moves it and is undoable', async () => {
    resetMock();
    const start = await mockInvoke('get_state');
    expect(start.can_undo).toBe(false);
    expect(start.tips.every((t) => ['todo', 'doing', 'blocked'].includes(t.stage))).toBe(true);
    const id = await first();
    const moved = await mockInvoke('set_stage', { id, stage: 'blocked' });
    expect(moved.tips.find((t) => t.id === id)?.stage).toBe('blocked');
    expect(moved.can_undo).toBe(true);
    const undone = await mockInvoke('undo');
    expect(undone.undone).toBe('stage');
    expect(undone.state.tips.find((t) => t.id === id)?.stage).not.toBe('blocked');
    await expect(mockInvoke('set_stage', { id, stage: 'later' as never })).rejects.toThrow(/stage/);
  });

  it('done keeps the stage for a later reopen; undo reopens', async () => {
    resetMock();
    const id = await first();
    await mockInvoke('set_stage', { id, stage: 'doing' });
    const done = await mockInvoke('mark_done', { id });
    expect(done.tips.find((t) => t.id === id)).toMatchObject({ status: 'done', stage: 'doing' });
    const back = await mockInvoke('undo');
    expect(back.undone).toBe('done');
    expect(back.state.tips.find((t) => t.id === id)?.status).toBe('open');
  });

  it('delete moves to the trash; undo and restore bring it back; empty_trash clears it', async () => {
    resetMock();
    const id = await first();
    const gone = await mockInvoke('delete_tip', { id });
    expect(gone.tips.some((t) => t.id === id)).toBe(false);
    const trash = await mockInvoke('list_trash');
    expect(trash[0]).toMatchObject({ name: `${id}.md` });
    const undone = await mockInvoke('undo');
    expect(undone.undone).toBe('delete');
    expect(undone.state.tips.some((t) => t.id === id)).toBe(true);
    expect(await mockInvoke('list_trash')).toEqual([]);
    await mockInvoke('delete_tip', { id });
    const restored = await mockInvoke('restore_tip', { name: `${id}.md` });
    expect(restored.tips.some((t) => t.id === id)).toBe(true);
    await mockInvoke('delete_tip', { id });
    expect(await mockInvoke('empty_trash')).toBe(1);
    expect(await mockInvoke('list_trash')).toEqual([]);
    await expect(mockInvoke('restore_tip', { name: 'nope.md' })).rejects.toThrow(/trash/);
  });

  it('undoes the newest entry first; an empty stack undoes nothing', async () => {
    resetMock();
    const id = await first();
    const pinned = await mockInvoke('set_pinned', { id, pinned: true });
    const sha = pinned.tips.find((t) => t.id === id)?.sha ?? null;
    await mockInvoke('check_item', { id, base: sha, n: 1, done: true }).catch(() => undefined);
    await mockInvoke('set_color', { id, color: '#123456' });
    const first1 = await mockInvoke('undo');
    expect(first1.undone).toBe('edit');
    resetMock();
    const empty = await mockInvoke('undo');
    expect(empty).toMatchObject({ undone: null });
    expect(empty.error).toBeUndefined();
  });

  it('undo of an entry whose file changed elsewhere reports an error', async () => {
    resetMock();
    const id = await first();
    await mockInvoke('set_pinned', { id, pinned: true });
    await mockInvoke('delete_tip', { id });
    await mockInvoke('empty_trash');
    // The delete entry was dropped with the trash; the pin entry now points at a missing file.
    const result = await mockInvoke('undo');
    expect(result.undone).toBeNull();
    expect(result.error).toMatch(/changed/);
  });

  it('settings carry window mode, the one-time notice and density', async () => {
    resetMock();
    const state = await mockInvoke('get_state');
    expect(state.settings).toMatchObject({ window_mode: 'app', density: 'comfortable' });
    await mockInvoke('save_settings', { settings: { ...state.settings, window_notice: true } });
    const settings = await mockInvoke('dismiss_window_notice');
    expect(settings.window_notice).toBe(false);
  });
});

describe('mock timing (tests of late and out-of-order IPC)', () => {
  it('answers after latencyMs and delivers board-updated late, every other one later still', async () => {
    resetMock();
    setMockTiming({ latencyMs: 30, emitDelayMs: 20, outOfOrder: true });
    const seen: number[] = [];
    const off = mockListen('board-updated', (b) => seen.push(b.tips.filter((t) => t.title.startsWith('Late ')).length));
    const started = Date.now();
    const both = Promise.all([mockInvoke('create_tip', { text: 'Late one' }), mockInvoke('create_tip', { text: 'Late two' })]);
    await both;
    expect(Date.now() - started).toBeGreaterThanOrEqual(25);
    expect(seen).toEqual([]);
    await new Promise((r) => setTimeout(r, 80));
    // The second board (delay 20) overtook the first (delay 40).
    expect(seen).toEqual([2, 1]);
    off();
    resetMock();
  });
});
