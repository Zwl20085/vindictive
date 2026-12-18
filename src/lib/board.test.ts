import { describe, expect, it } from 'vitest';
import type { BoardState, Tip } from '../types';
import { boardColumns, columnNeighbour, columnOf, inScope, moveCommand, neighbourColumn, orderNear, DONE_RECENT_DAYS } from './board';
import { NO_FILTER } from './filter';

const now = new Date(2026, 8, 23, 11, 0); // Wednesday 23 Sep 2026; the week is Mon 21 .. Sun 27
const naive = (days: number, time = '23:59'): string => {
  const d = new Date(2026, 8, 23 + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${time}:00`;
};
const front = (days: number, time = '09:00'): string => naive(days, time).slice(0, 16).replace('T', ' ');

function tip(id: string, rest: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest };
}

const tips: Tip[] = [
  tip('late', { due_at: naive(-3) }),
  tip('today', { due_at: naive(0, '15:00'), stage: 'doing' }),
  tip('sunday', { due_at: naive(4), stage: 'blocked' }),
  tip('next-week', { due_at: naive(6) }),
  tip('undated-b', { order: 2 }),
  tip('undated-a', { order: 1, stage: 'doing', tags: ['lab'] }),
  tip('snoozed', { snoozed_until_at: naive(1, '09:00') }),
  tip('done-today', { status: 'done', done_at: front(0), stage: 'doing' }),
  tip('done-monday', { status: 'done', done_at: front(-2) }),
  tip('done-old', { status: 'done', done_at: front(-DONE_RECENT_DAYS - 1) }),
];
const state: BoardState = { tips, settings: {} as BoardState['settings'], now: naive(0, '11:00'), can_undo: false };
const ids = (list: readonly Tip[]): string[] => list.map((t) => t.id);

describe('columnOf', () => {
  it('done tasks are in Done whatever their stored stage; open ones by stage', () => {
    expect(columnOf(tip('a', { stage: 'blocked' }))).toBe('blocked');
    expect(columnOf(tip('b', { status: 'done', stage: 'doing' }))).toBe('done');
  });
});

describe('boardColumns', () => {
  it('All: open tasks by stage in manual order, snoozed left out; Done shows recent ones, newest first', () => {
    const cols = boardColumns(state, 'all', NO_FILTER, now);
    expect(ids(cols.todo)).toEqual(['late', 'undated-b', 'next-week']);
    expect(ids(cols.doing)).toEqual(['today', 'undated-a']);
    expect(ids(cols.blocked)).toEqual(['sunday']);
    expect(ids(cols.done)).toEqual(['done-today', 'done-monday']);
  });

  it('Today: due today or overdue; done today', () => {
    const cols = boardColumns(state, 'today', NO_FILTER, now);
    expect(ids(cols.todo)).toEqual(['late']);
    expect(ids(cols.doing)).toEqual(['today']);
    expect(ids(cols.blocked)).toEqual([]);
    expect(ids(cols.done)).toEqual(['done-today']);
  });

  it('This week: due by Sunday (overdue included); done since Monday', () => {
    const cols = boardColumns(state, 'week', NO_FILTER, now);
    expect(ids(cols.todo)).toEqual(['late']);
    expect(ids(cols.blocked)).toEqual(['sunday']);
    expect(ids(cols.done)).toEqual(['done-today', 'done-monday']);
  });

  it('search text and tag filter apply to every column', () => {
    expect(ids(boardColumns(state, 'all', { text: 'LAB' }, now).doing)).toEqual(['undated-a']);
    expect(ids(boardColumns(state, 'all', { text: '', tag: 'lab' }, now).todo)).toEqual([]);
  });
});

describe('inScope', () => {
  it('undated open tasks only show under All', () => {
    expect(inScope(tip('x'), 'all', now)).toBe(true);
    expect(inScope(tip('x'), 'today', now)).toBe(false);
    expect(inScope(tip('x'), 'week', now)).toBe(false);
  });
});

describe('moveCommand: what a drop or a key move asks the backend for', () => {
  it('between open columns: set_stage; to the same column: nothing', () => {
    expect(moveCommand(tip('a'), 'doing')).toEqual({ kind: 'stage', stage: 'doing' });
    expect(moveCommand(tip('a', { stage: 'doing' }), 'doing')).toEqual({ kind: 'none' });
  });
  it('into Done: mark_done; out of Done: reopen into that column', () => {
    expect(moveCommand(tip('a', { stage: 'blocked' }), 'done')).toEqual({ kind: 'done' });
    expect(moveCommand(tip('a', { status: 'done', stage: 'doing' }), 'todo')).toEqual({ kind: 'reopen', stage: 'todo' });
    expect(moveCommand(tip('a', { status: 'done', stage: 'doing' }), 'doing')).toEqual({ kind: 'reopen', stage: 'doing' });
    expect(moveCommand(tip('a', { status: 'done' }), 'done')).toEqual({ kind: 'none' });
  });
});

describe('neighbourColumn', () => {
  it('steps left and right and stops at the ends', () => {
    expect(neighbourColumn('todo', 1)).toBe('doing');
    expect(neighbourColumn('blocked', 1)).toBe('done');
    expect(neighbourColumn('todo', -1)).toBeUndefined();
    expect(neighbourColumn('done', 1)).toBeUndefined();
    expect(neighbourColumn('done', -1)).toBe('blocked');
  });
});

describe('manual order on the board', () => {
  it('orderNear puts a card just before or after another, with keys relative to the backend ranking', () => {
    // Shown open order: late, today, undated-a, sunday, undated-b, next-week (see the All test).
    const before = orderNear(state, 'next-week', 'late', 'before', now) as number;
    expect(before).toBeLessThan(0);
    const after = orderNear(state, 'late', 'undated-b', 'after', now) as number;
    expect(after).toBeGreaterThan(2);
    expect(after).toBeLessThan(3);
    expect(orderNear(state, 'late', 'today', 'before', now)).toBeUndefined();
    expect(orderNear(state, 'late', 'late', 'after', now)).toBeUndefined();
  });

  it('columnNeighbour finds the card above or below in the same column only', () => {
    const cols = boardColumns(state, 'all', NO_FILTER, now);
    expect(columnNeighbour(cols, 'undated-b', -1)?.id).toBe('late');
    expect(columnNeighbour(cols, 'undated-b', 1)?.id).toBe('next-week');
    expect(columnNeighbour(cols, 'late', -1)).toBeUndefined();
    expect(columnNeighbour(cols, 'nope', 1)).toBeUndefined();
  });
});
