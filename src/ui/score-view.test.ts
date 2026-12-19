import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../lib/i18n';
import { mockInvoke, resetMock } from '../mock/backend';
import type { BoardState, Tip } from '../types';
import { App } from './app';
import type { Controller } from './controller';
import type { RowHost } from './row-actions';
import { cellSummary } from './score-calendar';
import { deltaText, renderScore, type ScoreOptions } from './score-view';

/** Thursday 2026-12-17 15:00. */
const NOW = new Date(2026, 11, 17, 15, 0);

function tip(id: string, rest: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title: `Task ${id}`, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest };
}
const done = (id: string, at: string, rest: Partial<Tip> = {}): Tip => tip(id, { status: 'done', done_at: at, ...rest });

const board = (tips: Tip[]): BoardState => ({ tips, settings: {} as BoardState['settings'], now: '2026-12-17T15:00:00', can_undo: false });

const TIPS = [
  done('mon', '2026-12-14 10:00', { due_at: '2026-12-14T23:59:00', tags: ['lab'] }),
  done('tue-late', '2026-12-15 10:00', { due_at: '2026-12-13T23:59:00', tags: ['lab', 'paper'] }),
  done('tue', '2026-12-15 12:00', { tags: ['paper'] }),
  done('last-week', '2026-12-09 12:00', { due_at: '2026-12-10T23:59:00' }),
  tip('late-open', { due_at: '2026-12-12T09:00:00', tags: ['lab'] }),
  tip('later', { due_at: '2026-12-30T09:00:00' }),
];

function options(tips: Tip[], rest: Partial<ScoreOptions> = {}): ScoreOptions {
  const host: RowHost = { actions: {} as Controller, now: NOW, lang: 'en', open: vi.fn(), datePicker: vi.fn(), reorderable: false };
  return { board: board(tips), host, onDay: vi.fn(), go: vi.fn(), focusCapture: vi.fn(), ...rest };
}

function mountScore(o: ScoreOptions): HTMLElement {
  (document.activeElement as HTMLElement | null)?.blur();
  const root = document.createElement('div');
  root.append(...renderScore(o));
  document.body.replaceChildren(root);
  return root;
}

const cell = (root: HTMLElement, day: string): HTMLElement => root.querySelector<HTMLElement>(`.score-cell[data-day="${day}"]`) as HTMLElement;
const key = (target: HTMLElement, name: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

afterEach(() => setLocale('en'));

describe('deltaText', () => {
  it('marks up, down and level in ink, with words for screen readers', () => {
    expect(deltaText(5, 3)).toEqual({ mark: '↑2', spoken: '2 more than last week' });
    expect(deltaText(1, 4)).toEqual({ mark: '↓3', spoken: '3 fewer than last week' });
    expect(deltaText(2, 2)).toEqual({ mark: '±0', spoken: 'Same as last week' });
  });
});

describe('renderScore', () => {
  it('shows an empty state with one action for a new user', () => {
    const o = options([tip('a'), tip('b', { due_at: '2026-12-20T10:00:00' })]);
    const root = mountScore(o);
    expect(root.querySelector('.empty-title')?.textContent).toBe('Nothing to score yet');
    root.querySelector<HTMLButtonElement>('.empty button')?.click();
    expect(o.focusCapture).toHaveBeenCalled();
  });

  it('this week against last week: four figures, deltas and spoken labels', () => {
    const root = mountScore(options(TIPS));
    const stats = Array.from(root.querySelectorAll<HTMLElement>('.score-stat'));
    expect(stats.map((s) => s.querySelector('.score-stat-num')?.textContent)).toEqual(['3', '1', '1', '1']);
    expect(stats.map((s) => s.querySelector('.score-delta')?.textContent)).toEqual(['↑2', '±0', '↑1', '↓1']);
    expect(stats[0]?.getAttribute('aria-label')).toBe('Done: 3. 2 more than last week (1 last week).');
    expect(stats[2]?.dataset.lit).toBe('true');
    expect(root.querySelector('.score-week h2')?.textContent).toBe('This week · DEC 14–20');
  });

  it('draws twelve weeks of seven days with named cells, today and future days marked', () => {
    const root = mountScore(options(TIPS));
    expect(root.querySelectorAll('.score-grid [role="row"]')).toHaveLength(7);
    expect(root.querySelectorAll('.score-cell')).toHaveLength(84);
    expect(cell(root, '2026-12-15').getAttribute('aria-label')).toBe('Tuesday, December 15, 2 finished, 1 late');
    expect(cell(root, '2026-12-15').querySelector('.score-tick')?.getAttribute('data-late')).toBe('true');
    expect(cell(root, '2026-12-15').querySelector<HTMLElement>('.score-tick')?.dataset.level).toBe('2');
    expect(cell(root, '2026-12-17').getAttribute('aria-current')).toBe('date');
    expect(cell(root, '2026-12-17').tabIndex).toBe(0);
    expect(cell(root, '2026-12-18').getAttribute('aria-disabled')).toBe('true');
    expect(root.querySelector('.score-months')?.textContent).toContain('DEC');
  });

  it('arrow keys move the single tab stop and stay inside the grid', () => {
    const root = mountScore(options(TIPS));
    const today = cell(root, '2026-12-17');
    today.focus();
    const event = key(today, 'ArrowUp');
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cell(root, '2026-12-16'));
    expect(today.tabIndex).toBe(-1);
    key(document.activeElement as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(cell(root, '2026-12-09'));
    key(document.activeElement as HTMLElement, 'End');
    expect(document.activeElement).toBe(cell(root, '2026-12-13'));
    expect(key(document.activeElement as HTMLElement, 'x').defaultPrevented).toBe(false);
  });

  it('Enter and click list a day; the listed day can be closed again; future days do nothing', () => {
    const o = options(TIPS);
    const root = mountScore(o);
    key(cell(root, '2026-12-15'), 'Enter');
    expect(o.onDay).toHaveBeenLastCalledWith('2026-12-15');
    cell(root, '2026-12-14').click();
    expect(o.onDay).toHaveBeenLastCalledWith('2026-12-14');
    cell(root, '2026-12-19').click();
    expect(o.onDay).toHaveBeenCalledTimes(2);
  });

  it('lists the finished tasks of the chosen day as rows, or says there were none', () => {
    const o = options(TIPS, { day: '2026-12-15' });
    const root = mountScore(o);
    expect(cell(root, '2026-12-15').getAttribute('aria-selected')).toBe('true');
    expect(cell(root, '2026-12-15').tabIndex).toBe(0);
    expect(Array.from(root.querySelectorAll('.score-day .row-title')).map((n) => n.textContent)).toEqual(['Task tue-late', 'Task tue']);
    root.querySelector<HTMLButtonElement>('.score-day-head .ctl')?.click();
    expect(o.onDay).toHaveBeenLastCalledWith(undefined);
    cell(root, '2026-12-15').click();
    expect(o.onDay).toHaveBeenLastCalledWith(undefined);
    expect(mountScore(options(TIPS, { day: '2026-12-16' })).querySelector('.score-day .score-note')?.textContent).toBe('Nothing was finished that day.');
    expect(mountScore(options(TIPS, { day: 'bogus' })).querySelector('.score-day')).toBeNull();
  });

  it('shows a tooltip with the date and counts on hover and focus', () => {
    const root = mountScore(options(TIPS));
    const tipNode = root.querySelector<HTMLElement>('.score-tip') as HTMLElement;
    expect(tipNode.hidden).toBe(true);
    cell(root, '2026-12-15').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(tipNode.hidden).toBe(false);
    expect(tipNode.textContent).toBe('Tuesday, December 152 finished, 1 late');
    root.querySelector('.score-grid')?.dispatchEvent(new MouseEvent('mouseleave'));
    expect(tipNode.hidden).toBe(true);
    cell(root, '2026-12-18').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(tipNode.textContent).toContain('Still ahead');
  });

  it('a keyboard tooltip sits above the grid, so it never covers the cells the arrows move to', () => {
    const root = mountScore(options(TIPS));
    const tipNode = root.querySelector<HTMLElement>('.score-tip') as HTMLElement;
    const grid = root.querySelector<HTMLElement>('.score-grid') as HTMLElement;
    const target = cell(root, '2026-12-15');
    Object.defineProperty(grid, 'offsetTop', { configurable: true, value: 20 });
    Object.defineProperty(target, 'offsetTop', { configurable: true, value: 90 });
    target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(tipNode.style.top).toBe('110px');
    expect(tipNode.dataset.place).toBe('cell');
    target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(tipNode.style.top).toBe('20px');
    expect(tipNode.dataset.place).toBe('grid');
  });

  it('streak and oldest overdue; the oldest opens the task', () => {
    const o = options(TIPS);
    const root = mountScore(o);
    expect(root.querySelector('.score-big-num')?.textContent).toBe('0');
    expect(root.querySelector('.score-streak .score-note')?.textContent).toBe('Starts again with the next clean day');
    const oldest = root.querySelector<HTMLButtonElement>('.score-oldest-task') as HTMLButtonElement;
    expect(oldest.getAttribute('aria-label')).toBe('Task late-open, 5d late');
    oldest.click();
    expect(o.host.open).toHaveBeenCalledWith('late-open');
  });

  it('a clean record shows the streak in filled ticks and "nothing overdue"', () => {
    const root = mountScore(options([done('a', '2026-12-15 10:00', { created: '2026-12-14 09:00' })]));
    expect(root.querySelector('.score-big-num')?.textContent).toBe('4');
    expect(root.querySelector('.score-big-unit')?.textContent).toBe('days');
    expect(root.querySelectorAll('.score-strip .tick.is-filled')).toHaveLength(4);
    expect(root.querySelector('.score-oldest .score-note')?.textContent).toBe('Nothing is overdue');
    expect(root.querySelector('.score-bytag .score-note + .score-note')?.textContent).toBe('Tag tasks with #name to see them here.');
  });

  it('tag rows: done ticks against open ticks, overdue first, capped with +n; a row opens the tag', () => {
    const many = Array.from({ length: 12 }, (_, i) => done(`d${i}`, '2026-12-16 10:00', { tags: ['bulk'] }));
    const o = options([...TIPS, ...many]);
    const root = mountScore(o);
    const rows = Array.from(root.querySelectorAll<HTMLButtonElement>('.score-tag'));
    expect(rows.map((r) => r.querySelector('.score-tag-name')?.textContent)).toEqual(['#bulk', '#lab', '#paper']);
    expect(rows[0]?.querySelectorAll('.tick.is-filled')).toHaveLength(10);
    expect(rows[0]?.querySelector('.score-more')?.textContent).toBe('+2');
    expect(rows[1]?.querySelectorAll('.score-tick-overdue')).toHaveLength(1);
    expect(rows[1]?.getAttribute('aria-label')).toBe('#lab: 2 done, 1 open, 1 overdue');
    rows[1]?.click();
    expect(o.go).toHaveBeenCalledWith({ view: 'tag', tag: 'lab' });
  });

  it('cellSummary covers every kind of day', () => {
    const base = { key: 'k', date: NOW, level: 0 as const, isToday: false };
    expect(cellSummary({ ...base, done: 0, late: 0, future: true })).toBe('Still ahead');
    expect(cellSummary({ ...base, done: 0, late: 0, future: false })).toBe('Nothing finished');
    expect(cellSummary({ ...base, done: 1, late: 0, future: false })).toBe('1 finished');
  });
});

describe('Score in the app', () => {
  const originalDoc = document.addEventListener.bind(document);
  const listeners: [string, EventListenerOrEventListenerObject][] = [];
  beforeEach(() => {
    vi.spyOn(document, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      if (opts === undefined) listeners.push([type, fn]);
      originalDoc(type, fn, opts);
    });
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    resetMock();
  });
  afterEach(() => {
    for (const [type, fn] of listeners.splice(0)) document.removeEventListener(type, fn);
    vi.restoreAllMocks();
  });

  it('is reachable by key 9, keeps its listed day in the store and keeps focus across a re-render', async () => {
    history.replaceState(null, '', '#today');
    const app = new App(document.getElementById('app') as HTMLElement);
    await app.start();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '9', bubbles: true }));
    expect(location.hash).toBe('#score');
    expect(document.querySelector('.view-title')?.textContent).toBe('Score');
    expect(document.querySelector('.side-nav-item[aria-current="page"]')?.getAttribute('aria-label')).toBe('Score');
    const target = Array.from(document.querySelectorAll<HTMLElement>('.score-cell')).find((c) => c.querySelector('.score-tick[data-level="1"], .score-tick[data-level="2"], .score-tick[data-level="3"]')) as HTMLElement;
    target.focus();
    key(target, 'Enter');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelectorAll('.score-day .row').length).toBeGreaterThan(0);
    expect((document.activeElement as HTMLElement).dataset.day).toBe(target.dataset.day);
    expect(await mockInvoke('get_state')).toBeTruthy();
  });

  it('reuses the listed day\'s rows across renders and moves the selection mark without rebuilding them', async () => {
    history.replaceState(null, '', '#score');
    const app = new App(document.getElementById('app') as HTMLElement);
    await app.start();
    const target = Array.from(document.querySelectorAll<HTMLElement>('.score-cell')).find((c) => c.querySelector('.score-tick[data-level="1"], .score-tick[data-level="2"], .score-tick[data-level="3"]')) as HTMLElement;
    target.click();
    const row = document.querySelector<HTMLElement>('.score-day .row') as HTMLElement;
    const id = row.dataset.id as string;
    app.store.set({ weekOffset: 1 });
    expect(document.querySelector(`.score-day .row[data-id="${id}"]`)).toBe(row);
    app.store.set({ selected: id });
    expect(document.querySelector(`.score-day .row[data-id="${id}"]`)).toBe(row);
    expect(row.classList.contains('is-selected')).toBe(true);
    app.store.set({ selected: undefined, scoreDay: undefined });
    app.store.set({ scoreDay: target.dataset.day });
    expect(document.querySelector(`.score-day .row[data-id="${id}"]`)).toBe(row);
    expect(row.classList.contains('is-selected')).toBe(false);
  });
});
