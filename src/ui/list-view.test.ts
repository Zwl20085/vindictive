import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyManualOrder } from '../lib/order';
import { NO_FILTER } from '../lib/filter';
import type { BoardState, Tip } from '../types';
import { TASK_MIME } from './drag';
import { ListHeader } from './list-header';
import { renderListBody } from './list-view';
import type { RowHost } from './row-actions';

const now = new Date(2026, 11, 17, 10, 0);
const tip = (id: string, rest: Partial<Tip> = {}): Tip => ({ id, path: `${id}.md`, sha: id, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest });

/** Backend order: two dated tasks first, then three undated (the Inbox). */
const TIPS = [tip('D1', { due_at: '2026-12-18T09:00:00' }), tip('D2', { due_at: '2026-12-19T09:00:00' }), tip('A'), tip('B'), tip('C')];
const board = (tips: Tip[]): BoardState => ({ tips, settings: {} as BoardState['settings'], now: '2026-12-17T10:00:00', can_undo: false });

function drop(on: HTMLElement, id: string): void {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types: [TASK_MIME], getData: (k: string) => (k === TASK_MIME ? id : '') } });
  on.dispatchEvent(event);
}

function mountInbox(tips: Tip[], onOrder: (id: string, order: number) => void, view: 'inbox' | 'pinned' = 'inbox'): HTMLElement {
  const host: RowHost = { actions: {} as RowHost['actions'], now, lang: 'en', open: vi.fn(), datePicker: vi.fn(), reorderable: true };
  const root = document.createElement('div');
  const nodes = renderListBody({ state: board(tips), query: { view }, host, header: new ListHeader({ onFilter: vi.fn() }), filter: NO_FILTER, welcome: false, onDismissWelcome: vi.fn(), focusCapture: vi.fn(), go: vi.fn(), clearFilter: vi.fn(), onOrder, onReschedule: vi.fn() });
  root.append(...nodes);
  document.body.replaceChildren(root);
  return root;
}

const row = (root: HTMLElement, id: string): HTMLElement => root.querySelector<HTMLElement>(`.row[data-id="${id}"]`) as HTMLElement;
/** The view's order after writing `order` on `id`: global keys, as the app displays them. */
const shownAfter = (tips: Tip[], id: string, order: number, keep: (t: Tip) => boolean): string[] =>
  applyManualOrder(tips.map((t) => (t.id === id ? { ...t, order } : t)))
    .filter(keep)
    .map((t) => t.id);

afterEach(() => void document.body.replaceChildren());

describe('drag reorder in Inbox and Pinned', () => {
  it('dropping A on C puts A just before C, with keys that hold among the whole board (dated tasks first)', () => {
    const onOrder = vi.fn();
    const root = mountInbox(TIPS, onOrder);
    drop(row(root, 'C'), 'A');
    expect(onOrder).toHaveBeenCalledTimes(1);
    const [id, order] = onOrder.mock.calls[0] as [string, number];
    expect(id).toBe('A');
    expect(shownAfter(TIPS, id, order, (t) => !t.due_at)).toEqual(['B', 'A', 'C']);
  });

  it('dropping C on A moves C to the top of the Inbox', () => {
    const onOrder = vi.fn();
    const root = mountInbox(TIPS, onOrder);
    drop(row(root, 'A'), 'C');
    const [id, order] = onOrder.mock.calls[0] as [string, number];
    expect(shownAfter(TIPS, id, order, (t) => !t.due_at)).toEqual(['C', 'A', 'B']);
  });

  it('Pinned: global keys again, with unpinned tasks between the pinned ones', () => {
    const tips = [tip('P1', { pinned: true }), tip('X'), tip('P2', { pinned: true }), tip('Y'), tip('P3', { pinned: true })];
    const onOrder = vi.fn();
    const root = mountInbox(tips, onOrder, 'pinned');
    drop(row(root, 'P2'), 'P3');
    const [id, order] = onOrder.mock.calls[0] as [string, number];
    expect(shownAfter(tips, id, order, (t) => t.pinned === true)).toEqual(['P1', 'P3', 'P2']);
  });

  it('a drop on itself or where it already is writes nothing', () => {
    const onOrder = vi.fn();
    const root = mountInbox(TIPS, onOrder);
    drop(row(root, 'A'), 'A');
    drop(row(root, 'B'), 'A');
    expect(onOrder).not.toHaveBeenCalled();
  });
});
