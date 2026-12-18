import { describe, expect, it } from 'vitest';
import type { BoardState, Tip } from '../types';
import { addMonths, chipTone, monthGrid, monthKeyOf, monthOfDay, splitChips, stepDay, stepMonthDay, tasksByDay } from './month';

const now = new Date(2026, 11, 18, 10, 0); // Friday 18 Dec 2026

function tip(id: string, rest: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest };
}

describe('month keys', () => {
  it('names a month YYYY-MM and steps across years', () => {
    expect(monthKeyOf(now)).toBe('2026-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-03', -14)).toBe('2025-01');
    expect(monthOfDay('2026-12-31')).toBe('2026-12');
  });
});

describe('monthGrid: Monday-first weeks covering the month', () => {
  it('December 2026 starts on Monday 30 Nov and ends on Sunday 3 Jan: five weeks', () => {
    const weeks = monthGrid('2026-12', now);
    expect(weeks).toHaveLength(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]?.[0]?.key).toBe('2026-11-30');
    expect(weeks[0]?.[0]?.inMonth).toBe(false);
    expect(weeks[0]?.[1]?.key).toBe('2026-12-01');
    expect(weeks[4]?.[6]?.key).toBe('2027-01-03');
    expect(weeks.flat().filter((c) => c.isToday).map((c) => c.key)).toEqual(['2026-12-18']);
    expect(weeks.flat().filter((c) => c.inMonth)).toHaveLength(31);
  });

  it('February 2027 (starts Monday, 28 days) is exactly four weeks; a month starting on Sunday takes six', () => {
    expect(monthGrid('2027-02', now)).toHaveLength(4);
    const august = monthGrid('2027-08', now); // 1 Aug 2027 is a Sunday
    expect(august).toHaveLength(6);
    expect(august[0]?.[6]?.key).toBe('2027-08-01');
  });

  it('survives daylight-saving changes (days stay whole)', () => {
    const march = monthGrid('2026-03', now).flat().map((c) => c.key);
    expect(new Set(march).size).toBe(march.length);
    expect(march).toContain('2026-03-29');
    expect(march).toContain('2026-03-30');
  });
});

describe('stepDay', () => {
  it('moves by days and weeks across month ends', () => {
    expect(stepDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(stepDay('2026-12-01', -7)).toBe('2026-11-24');
  });
  it('stepMonthDay keeps the day number, clamped to the shorter month', () => {
    expect(stepMonthDay('2026-12-18', 1)).toBe('2027-01-18');
    expect(stepMonthDay('2027-01-31', 1)).toBe('2027-02-28');
    expect(stepMonthDay('2026-03-31', -1)).toBe('2026-02-28');
  });
});

describe('tasksByDay and chips', () => {
  const state: BoardState = {
    tips: [
      tip('pm', { due_at: '2026-12-18T16:00:00', due: '2026-12-18 16:00' }),
      tip('am', { due_at: '2026-12-18T08:00:00', due: '2026-12-18 08:00' }),
      tip('late', { due_at: '2026-12-10T23:59:00', due: '2026-12-10' }),
      tip('done', { due_at: '2026-12-18T09:00:00', status: 'done' }),
      tip('snoozed', { due_at: '2026-12-20T09:00:00', snoozed_until_at: '2026-12-19T09:00:00' }),
      tip('undated'),
    ],
    settings: {} as BoardState['settings'],
    now: '2026-12-18T10:00:00',
    can_undo: false,
  };

  it('groups open, unsnoozed tasks by due day, earliest first', () => {
    const days = tasksByDay(state, now);
    expect(days.get('2026-12-18')?.map((t) => t.id)).toEqual(['am', 'pm']);
    expect(days.get('2026-12-10')?.map((t) => t.id)).toEqual(['late']);
    expect(days.has('2026-12-20')).toBe(false);
    expect([...days.values()].flat().map((t) => t.id)).not.toContain('done');
  });

  it('splitChips keeps a whole "+n more" line: n shown, the rest counted', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => tip(id));
    expect(splitChips(five, 3)).toEqual({ shown: five.slice(0, 2), more: 3 });
    expect(splitChips(five.slice(0, 3), 3)).toEqual({ shown: five.slice(0, 3), more: 0 });
    expect(splitChips([], 3)).toEqual({ shown: [], more: 0 });
  });

  it('chip tone: colour means time, so the urgency (whatever the type), and done when done', () => {
    expect(chipTone(tip('x', { due_at: '2026-12-10T23:59:00' }), now)).toBe('overdue');
    expect(chipTone(tip('x', { due_at: '2026-12-18T16:00:00' }), now)).toBe('critical');
    expect(chipTone(tip('x', { due_at: '2026-12-30T10:00:00', kind: 'event' }), now)).toBe('later');
    expect(chipTone(tip('x', { due_at: '2026-12-30T10:00:00' }), now)).toBe('later');
    expect(chipTone(tip('x', { due_at: '2026-12-10T23:59:00', status: 'done' }), now)).toBe('done');
  });
});
