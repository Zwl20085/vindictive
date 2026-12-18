import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardState, Tip } from '../types';
import { dayDropTarget, dueForDrop, TASK_MIME } from './drag';
import { openDuePopover } from './due-popover';
import { errorLine, errorMessage, hideError, showError } from './errors';
import { closeMenu } from './menu';
import { activeTab, renderNav } from './nav';
import { parseHash, toHash } from './route';
import { renderRow } from './row';
import type { RowHost } from './row-actions';
import { currentToast, hideToast, showToast } from './toast';

afterEach(() => {
  closeMenu();
  hideToast();
  hideError();
  document.body.innerHTML = '';
});

const now = new Date(2026, 8, 21, 11, 0);
const tip = (rest: Partial<Tip> = {}): Tip => ({ id: 'a', path: 'a.md', sha: 's', title: 'Call the lab', kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest });

function host(actions: Partial<RowHost['actions']> = {}): RowHost {
  return {
    actions: { done: vi.fn(), reopen: vi.fn(), pin: vi.fn(), remove: vi.fn(), snooze: vi.fn(), setDue: vi.fn(), setStage: vi.fn(), editLocal: vi.fn(), reveal: vi.fn(), ...actions } as unknown as RowHost['actions'],
    now,
    lang: 'en',
    open: vi.fn(),
    datePicker: vi.fn(),
    reorderable: false,
  };
}

describe('route', () => {
  it('round-trips views, days, tags and an open task', () => {
    expect(parseHash('#upcoming')).toEqual({ route: { view: 'upcoming' }, task: undefined });
    expect(parseHash('#day/2026-09-22&task=a%20b')).toEqual({ route: { view: 'day', date: '2026-09-22' }, task: 'a b' });
    expect(parseHash('#day/2026-02-30').route).toEqual({ view: 'today' });
    expect(parseHash('#tag/%E7%90%86%E8%AE%BA').route).toEqual({ view: 'tag', tag: '理论' });
    expect(parseHash('').route).toEqual({ view: 'today' });
    expect(toHash({ view: 'tag', tag: 'a b' }, 'x')).toBe('#tag/a%20b&task=x');
    expect(toHash({ view: 'day', date: '2026-09-22' })).toBe('#day/2026-09-22');
  });
});

describe('nav', () => {
  it('lights the right tab, labels every icon and names the key in the tooltip', () => {
    const go = vi.fn();
    const openPalette = vi.fn();
    const nav = renderNav({ view: 'day', date: '2026-09-22' }, false, { go, toggleSidebar: vi.fn(), openPalette });
    const tabs = Array.from(nav.querySelectorAll<HTMLButtonElement>('.tab'));
    expect(tabs).toHaveLength(10);
    const find = nav.querySelector<HTMLButtonElement>('.tab-palette') as HTMLButtonElement;
    expect(find.title).toBe('Command palette (Ctrl+K)');
    find.click();
    expect(openPalette).toHaveBeenCalled();
    expect(tabs.every((t) => t.getAttribute('aria-label'))).toBe(true);
    expect(nav.querySelector('[aria-current="page"]')?.getAttribute('aria-label')).toBe('Today');
    expect(tabs[2]?.title).toBe('Inbox (3)');
    tabs[2]?.click();
    expect(go).toHaveBeenCalledWith({ view: 'inbox' });
    expect(activeTab({ view: 'tag', tag: 'x' })).toBe('tags');
    expect(nav.querySelector('.nav-toggle')?.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('task row', () => {
  it('shows tickbox, title, steps, stage and the meta columns', () => {
    const row = renderRow(tip({ priority: 'high', due: '2026-09-22 10:00', due_at: '2026-09-22T10:00:00', tags: ['lab', 'paper', 'x'], body: '- [x] a\n- [ ] b', stage: 'doing', location: 'Lab', pinned: true }), host());
    expect(row.querySelector('.tickbox')?.getAttribute('role')).toBe('checkbox');
    expect(row.querySelector('.tickbox')?.getAttribute('data-tone')).toBe('critical');
    expect(row.querySelector('.row-title')?.getAttribute('title')).toBe('Call the lab');
    expect(row.querySelector('.steps')?.textContent).toBe('1/2');
    expect(row.querySelector('.steps .visually-hidden')?.textContent).toBe('1/2');
    expect(row.querySelectorAll('.steps .progress-ticks .tick')).toHaveLength(2);
    expect(row.querySelectorAll('.steps .tick.is-filled')).toHaveLength(1);
    expect(row.querySelector('.steps .icon')).toBeNull();
    expect(row.querySelector('.stage-chip')?.textContent).toBe('In progress');
    expect(row.querySelector('.stage-chip')?.getAttribute('data-stage')).toBe('doing');
    expect(row.querySelector('.stage-chip .tick')).toBeTruthy();
    expect(row.querySelector('.cell-due')?.textContent).toBe('Tomorrow 10:00');
    expect(row.querySelector('.cell-prio')?.textContent).toBe('High');
    expect(row.querySelector('.cell-tags')?.textContent).toBe('#lab+2');
    expect(row.querySelectorAll('.cell-extras .extra')).toHaveLength(2);
    expect(row.querySelector('.strip-btn[aria-label="Unpin"]')?.getAttribute('title')).toBe('Unpin (P)');
  });

  it('click opens, the strip acts without opening, overdue rows offer Tomorrow', () => {
    const h = host();
    const row = renderRow(tip({ due: '2026-09-19', due_at: '2026-09-19T23:59:00' }), h);
    document.body.append(row);
    row.click();
    expect(h.open).toHaveBeenCalledWith('a');
    row.querySelector<HTMLButtonElement>('.strip-btn[aria-label="Pin"]')?.click();
    expect(h.actions.pin).toHaveBeenCalledWith('a', true);
    row.querySelector<HTMLButtonElement>('.strip-text')?.click();
    expect(h.actions.setDue).toHaveBeenCalledWith('a', '2026-09-22');
    row.querySelector<HTMLButtonElement>('.strip-btn[aria-label="Change date"]')?.click();
    expect(h.datePicker).toHaveBeenCalled();
    row.querySelector<HTMLButtonElement>('.strip-btn[aria-label="Snooze"]')?.click();
    expect(document.querySelector('.menu')?.textContent).toContain('Until tomorrow');
    expect(h.open).toHaveBeenCalledTimes(1);
  });

  it('a done row reopens from its tickbox and drags with the task id', () => {
    const h = host();
    const row = renderRow(tip({ status: 'done', done_at: '2026-09-21T09:00:00' }), h);
    expect(row.classList.contains('is-done')).toBe(true);
    row.querySelector<HTMLButtonElement>('.tickbox')?.click();
    expect(h.actions.reopen).toHaveBeenCalledWith('a');
    const data = new Map<string, string>();
    const event = new Event('dragstart') as DragEvent;
    Object.defineProperty(event, 'dataTransfer', { value: { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' } });
    row.dispatchEvent(event);
    expect(data.get(TASK_MIME)).toBe('a');
    expect(row.classList.contains('is-dragging')).toBe(true);
  });
});

describe('drag to a day', () => {
  it('keeps the time of day and accepts only task drags', () => {
    expect(dueForDrop(tip({ due: '2026-09-21 09:30', due_at: '2026-09-21T09:30:00' }), '2026-09-25')).toBe('2026-09-25 09:30');
    expect(dueForDrop(tip(), '2026-09-25')).toBe('2026-09-25');
    expect(dueForDrop(tip(), 'nope')).toBeNull();
    const target = document.createElement('button');
    const onDrop = vi.fn();
    dayDropTarget(target, '2026-09-25', onDrop);
    const drag = (type: string, types: string[], id = ''): Event => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { types, getData: () => id, dropEffect: '' } });
      target.dispatchEvent(event);
      return event;
    };
    expect(drag('dragover', ['text/plain']).defaultPrevented).toBe(false);
    expect(drag('dragover', [TASK_MIME]).defaultPrevented).toBe(true);
    expect(target.classList.contains('is-drop-target')).toBe(true);
    drag('drop', [TASK_MIME], 'a');
    expect(onDrop).toHaveBeenCalledWith('a', '2026-09-25');
    expect(target.classList.contains('is-drop-target')).toBe(false);
  });
});

describe('due popover', () => {
  it('applies a typed date and time, and closes on Esc with focus back on the anchor', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    anchor.focus();
    const onSet = vi.fn();
    const pop = openDuePopover(tip({ due: '2026-09-22', due_at: '2026-09-22T23:59:00' }), anchor, now, onSet);
    const [date, time] = Array.from(pop.querySelectorAll<HTMLInputElement>('input'));
    expect(date?.value).toBe('2026-09-22');
    expect(time?.value).toBe('');
    if (!date || !time) throw new Error('no fields');
    time.value = '08:15';
    time.dispatchEvent(new Event('change'));
    expect(onSet).toHaveBeenCalledWith('2026-09-22 08:15');
    openDuePopover(tip(), anchor, now, onSet);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.due-popover')).toBeNull();
    expect(document.activeElement).toBe(anchor);
  });
});

describe('errors and toast', () => {
  it('a banner speaks plainly, keeps the detail in its tooltip and offers one action', () => {
    const retry = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    document.body.append(errorLine());
    showError("Couldn't save that change", new Error('update_tip: a.md changed on disk'), { label: 'Try again', run: retry });
    const banner = errorLine();
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain("Couldn't save that change");
    expect(banner.title).toBe('a.md changed on disk');
    banner.querySelector<HTMLButtonElement>('.ctl-outline')?.click();
    expect(retry).toHaveBeenCalled();
    expect(banner.hidden).toBe(true);
    expect(errorMessage('plain')).toBe('plain');
  });

  it('one toast at a time, with its action', () => {
    const undo = vi.fn();
    showToast('first');
    showToast('Completed', { label: 'Undo', run: undo });
    expect(document.querySelectorAll('.toast')).toHaveLength(0); // the region is not mounted here
    expect(currentToast()?.textContent).toContain('Completed');
    currentToast()?.querySelector<HTMLButtonElement>('.toast-action')?.click();
    expect(undo).toHaveBeenCalled();
    expect(currentToast()).toBeNull();
  });
});

describe('controller rollback', () => {
  it('puts the task back and reports plainly when the write fails', async () => {
    vi.resetModules();
    vi.doMock('../api', () => ({
      call: vi.fn(async (cmd: string) => {
        if (cmd === 'get_state') throw new Error('offline');
        throw new Error(`${cmd}: disk full`);
      }),
      openExternal: vi.fn(),
    }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { Controller } = await import('./controller');
    const errors = await import('./errors');
    const start: BoardState = { tips: [tip()], settings: {} as BoardState['settings'], now: '2026-09-21T11:00:00', can_undo: false };
    let board = start;
    const seen: string[] = [];
    const controller = new Controller({ board: () => board, apply: (b) => ((board = b), seen.push(b.tips[0]?.status ?? 'gone')), shows: () => true });
    expect(await controller.done('a')).toBe(false);
    expect(seen).toEqual(['done', 'open']);
    expect(board).toBe(start);
    expect(errors.errorLine().textContent).toContain("That didn't work");
    expect(await controller.edit('a', { title: 'x' })).toBe(false);
    expect(board.tips[0]?.title).toBe('Call the lab');
    vi.doUnmock('../api');
  });
});
