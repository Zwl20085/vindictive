import { describe, expect, it } from 'vitest';
import type { BoardState, Tip } from '../types';
import { dayLoads, isoWeek, LEDGER_TICKS } from './ledger';

const now = new Date(2026, 11, 18, 11, 0); // Friday 18 Dec 2026
const naive = (days: number, time = '23:59'): string => {
  const d = new Date(2026, 11, 18 + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${time}:00`;
};
const tip = (id: string, rest: Partial<Tip> = {}): Tip => ({ id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest });
const board = (tips: Tip[]): BoardState => ({ tips, settings: {} as BoardState['settings'], now: naive(0, '11:00'), can_undo: false });

describe('isoWeek', () => {
  it('numbers weeks the ISO 8601 way (Monday first, week 1 holds the first Thursday)', () => {
    expect(isoWeek(new Date(2026, 11, 18))).toBe(51);
    expect(isoWeek(new Date(2026, 11, 14))).toBe(51);
    expect(isoWeek(new Date(2026, 11, 20))).toBe(51);
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1); // Thursday
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53); // Friday: still 2026-W53
    expect(isoWeek(new Date(2024, 11, 30))).toBe(1); // Monday of 2025-W01
  });
});

describe('dayLoads', () => {
  it('gives one tick per task due that day, open ones in their urgency, done ones hollow, and counts the open ones', () => {
    const loads = dayLoads(
      board([
        tip('late', { due_at: naive(-1, '09:00') }),
        tip('soon', { due_at: naive(0, '15:00') }),
        tip('done', { due_at: naive(0, '08:00'), status: 'done', done_at: naive(0, '09:00') }),
        tip('far', { due_at: naive(10) }),
        tip('nodate'),
      ]),
      now,
    );
    expect(loads.get(naive(-1).slice(0, 10))).toEqual({ open: 1, ticks: ['overdue'], more: 0 });
    expect(loads.get(naive(0).slice(0, 10))).toEqual({ open: 1, ticks: ['critical', 'done'], more: 0 });
    expect(loads.get(naive(10).slice(0, 10))).toEqual({ open: 1, ticks: ['later'], more: 0 });
    expect(loads.size).toBe(3);
  });

  it('orders the open ticks most pressing first and leaves snoozed tasks out', () => {
    const loads = dayLoads(
      board([
        tip('a', { due_at: naive(0, '23:00'), status: 'done' }),
        tip('b', { due_at: naive(0, '10:00') }),
        tip('c', { due_at: naive(0, '20:00') }),
        tip('z', { due_at: naive(0, '21:00'), snoozed_until_at: naive(1, '09:00') }),
      ]),
      now,
    );
    expect(loads.get(naive(0).slice(0, 10))).toEqual({ open: 2, ticks: ['overdue', 'critical', 'done'], more: 0 });
  });

  it(`shows at most ${LEDGER_TICKS} ticks and counts the rest as more`, () => {
    const many = Array.from({ length: 11 }, (_, i) => tip(`t${i}`, { due_at: naive(3, `0${i % 10}:00`) }));
    const load = dayLoads(board(many), now).get(naive(3).slice(0, 10));
    expect(load?.ticks).toHaveLength(LEDGER_TICKS);
    expect(load?.more).toBe(3);
    expect(load?.open).toBe(11);
    expect(dayLoads(board(many), now, 4).get(naive(3).slice(0, 10))?.more).toBe(7);
  });
});
