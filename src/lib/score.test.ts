import { describe, expect, it } from 'vitest';
import type { Tip } from '../types';
import { completions, delta, firstKnownDay, isOverdueAt, oldestOverdue, onTimeStreak, tally, weekCompare } from './score';

/** Thursday 2026-12-17 15:00 local; that week runs Mon 14 to Sun 20. */
const NOW = new Date(2026, 11, 17, 15, 0);

function tip(id: string, rest: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest };
}

/** Done at `done` (frontmatter form), due at `due` (naive form) when given. */
const done = (id: string, at: string, due?: string, rest: Partial<Tip> = {}): Tip => tip(id, { status: 'done', done_at: at, due_at: due, ...rest });

describe('completions', () => {
  it('places a done task on its local day and judges it against its due', () => {
    const [onTime, late] = completions([done('a', '2026-12-15 10:00', '2026-12-15T23:59:00'), done('b', '2026-12-16 09:00', '2026-12-15T23:59:00')]);
    expect(onTime).toMatchObject({ day: '2026-12-15', late: false });
    expect(late).toMatchObject({ day: '2026-12-16', late: true });
  });

  it('a finish in the due minute is on time (a bare date is due at 23:59)', () => {
    expect(completions([done('a', '2026-12-15 23:59', '2026-12-15T23:59:00')])[0]?.late).toBe(false);
  });

  it('without a due date it is done but neither on time nor late', () => {
    expect(completions([done('a', '2026-12-15 10:00')])[0]?.late).toBeUndefined();
  });

  it('counts a recurring task that rolled on as one finish with no deadline to judge', () => {
    const rolled = tip('r', { repeat: 'daily', done_at: '2026-12-16 08:00', due_at: '2026-12-17T08:00:00' });
    expect(completions([rolled])).toEqual([expect.objectContaining({ day: '2026-12-16', late: undefined })]);
  });

  it('leaves out done tasks without done_at, open tasks, and unreadable times', () => {
    expect(completions([tip('a', { status: 'done' }), tip('b', { done_at: '2026-12-15 10:00' }), done('c', 'yesterday')])).toEqual([]);
  });

  it('sorts oldest first', () => {
    expect(completions([done('b', '2026-12-16 10:00'), done('a', '2026-12-15 10:00')]).map((c) => c.tip.id)).toEqual(['a', 'b']);
  });
});

describe('isOverdueAt', () => {
  const at = new Date(2026, 11, 16, 0, 0);
  it('open and due before the moment', () => {
    expect(isOverdueAt(tip('a', { due_at: '2026-12-15T23:59:00' }), at)).toBe(true);
    expect(isOverdueAt(tip('a', { due_at: '2026-12-16T00:00:00' }), at)).toBe(false);
    expect(isOverdueAt(tip('a'), at)).toBe(false);
  });

  it('snoozed tasks still count: a snooze does not move the deadline', () => {
    expect(isOverdueAt(tip('a', { due_at: '2026-12-15T10:00:00', snoozed_until_at: '2026-12-20T09:00:00' }), at)).toBe(true);
  });

  it('done later than the moment was still overdue then; done before was not', () => {
    expect(isOverdueAt(done('a', '2026-12-17 10:00', '2026-12-15T10:00:00'), at)).toBe(true);
    expect(isOverdueAt(done('a', '2026-12-15 20:00', '2026-12-15T10:00:00'), at)).toBe(false);
    expect(isOverdueAt(tip('a', { status: 'done', due_at: '2026-12-15T10:00:00' }), at)).toBe(false);
  });
});

describe('tally and weekCompare', () => {
  const tips = [
    done('mon', '2026-12-14 00:00', '2026-12-14T23:59:00'),
    done('late', '2026-12-16 12:00', '2026-12-15T17:00:00'),
    done('free', '2026-12-17 09:00'),
    done('lastSun', '2026-12-13 23:59', '2026-12-12T23:59:00'),
    done('lastMon', '2026-12-07 08:00', '2026-12-08T23:59:00'),
    tip('open-late', { due_at: '2026-12-10T12:00:00' }),
    tip('open-soon', { due_at: '2026-12-18T12:00:00' }),
  ];

  it('counts completions inside the half-open range and overdue at the moment', () => {
    expect(tally(tips, new Date(2026, 11, 14), new Date(2026, 11, 21), NOW)).toEqual({ done: 3, onTime: 1, late: 1, overdue: 1 });
  });

  it('splits weeks at local Monday 00:00 and judges last week as it ended', () => {
    const { current, previous } = weekCompare(tips, NOW);
    expect(current).toEqual({ done: 3, onTime: 1, late: 1, overdue: 1 });
    // At Mon 14 00:00 only the open task was overdue ("late" was due on the 15th).
    expect(previous).toEqual({ done: 2, onTime: 1, late: 1, overdue: 1 });
  });

  it('a task due last week and finished this week was overdue when last week ended', () => {
    const { previous } = weekCompare([done('x', '2026-12-15 09:00', '2026-12-11T09:00:00')], NOW);
    expect(previous.overdue).toBe(1);
  });

  it('no data is all zeros', () => {
    expect(weekCompare([], NOW)).toEqual({ current: { done: 0, onTime: 0, late: 0, overdue: 0 }, previous: { done: 0, onTime: 0, late: 0, overdue: 0 } });
  });

  it('delta is current minus previous', () => {
    expect(delta(5, 3)).toBe(2);
    expect(delta(1, 4)).toBe(-3);
  });
});

describe('onTimeStreak', () => {
  it('is 0 without data', () => {
    expect(onTimeStreak([], NOW)).toBe(0);
    expect(firstKnownDay([])).toBeUndefined();
  });

  it('starts no earlier than the first known day', () => {
    expect(onTimeStreak([tip('a', { created: '2026-12-15 09:00' })], NOW)).toBe(3);
  });

  it('is 0 when something is overdue now', () => {
    expect(onTimeStreak([tip('a', { created: '2026-12-01 09:00', due_at: '2026-12-17T09:00:00' })], NOW)).toBe(0);
  });

  it('a task due later today does not break today', () => {
    expect(onTimeStreak([tip('a', { created: '2026-12-16 09:00', due_at: '2026-12-17T18:00:00' })], NOW)).toBe(2);
  });

  it('stops at a day with a late finish, and at days a task was left overdue', () => {
    const tips = [tip('start', { created: '2026-12-01 09:00' }), done('late', '2026-12-14 10:00', '2026-12-12T12:00:00')];
    // Late on the 14th; overdue at the end of the 12th and 13th: today, 16th, 15th are clean.
    expect(onTimeStreak(tips, NOW)).toBe(3);
  });

  it('ignores finishes with no deadline and done tasks without done_at', () => {
    const tips = [tip('start', { created: '2026-12-10 09:00' }), done('free', '2026-12-12 10:00'), tip('lost', { status: 'done', due_at: '2026-12-11T10:00:00' })];
    expect(onTimeStreak(tips, NOW)).toBe(8);
  });

  it('caps at the limit', () => {
    expect(onTimeStreak([tip('a', { created: '2020-01-01 09:00' })], NOW, 30)).toBe(30);
  });
});

describe('oldestOverdue', () => {
  it('picks the open task late the longest, snoozed included', () => {
    const tips = [tip('a', { due_at: '2026-12-16T10:00:00' }), tip('b', { due_at: '2026-12-10T15:00:00', snoozed_until_at: '2026-12-30T09:00:00' }), done('c', '2026-12-17 09:00', '2026-12-01T09:00:00')];
    expect(oldestOverdue(tips, NOW)).toEqual({ tip: tips[1], lateMs: 7 * 86_400_000 });
  });

  it('is undefined when nothing is overdue', () => {
    expect(oldestOverdue([tip('a', { due_at: '2026-12-18T10:00:00' }), tip('b')], NOW)).toBeUndefined();
  });
});
