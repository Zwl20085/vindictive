import { describe, expect, it } from 'vitest';
import type { BoardState, Tip } from '../types';
import { daySummary, navCounts } from './day-summary';

const now = new Date(2026, 11, 18, 11, 0);
const naive = (days: number, time = '23:59'): string => {
  const d = new Date(2026, 11, 18 + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${time}:00`;
};
const tip = (id: string, rest: Partial<Tip> = {}): Tip => ({ id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest });
const board = (tips: Tip[]): BoardState => ({ tips, settings: {} as BoardState['settings'], now: naive(0, '11:00'), can_undo: false });

const tips = [
  tip('late2', { due_at: naive(-2) }),
  tip('late1', { due_at: naive(-1, '09:00'), tags: ['lab'] }),
  tip('today-am', { due_at: naive(0, '08:00'), pinned: true }),
  tip('today-pm', { due_at: naive(0, '16:00') }),
  tip('tomorrow', { due_at: naive(1), tags: ['lab', 'paper'] }),
  tip('inbox', { pinned: true }),
  tip('snoozed', { due_at: naive(0), snoozed_until_at: naive(1, '09:00') }),
  tip('done-today', { status: 'done', done_at: '2026-12-18 09:30', due_at: naive(0) }),
  tip('done-old', { status: 'done', done_at: naive(-3, '09:00') }),
];

describe('daySummary', () => {
  it('counts what the Today list shows: overdue from earlier days, due today, and done today', () => {
    expect(daySummary(board(tips), now)).toEqual({ overdue: 2, today: 2, done: 1 });
  });

  it('is all zero on an empty board', () => {
    expect(daySummary(board([]), now)).toEqual({ overdue: 0, today: 0, done: 0 });
  });
});

describe('navCounts', () => {
  it('counts each list view as it is shown, plus the overdue part of Today and the number of tags', () => {
    expect(navCounts(board(tips), now)).toEqual({ today: 4, overdue: 2, upcoming: 1, inbox: 1, pinned: 2, tags: 2 });
  });
});
