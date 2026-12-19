import { describe, expect, it } from 'vitest';
import type { Tip } from '../types';
import { finishedOn, levelOf, scoreWeeks, stepCell, tagScores } from './score-grid';

/** Thursday 2026-12-17 15:00 local. */
const NOW = new Date(2026, 11, 17, 15, 0);

function tip(id: string, rest: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest };
}
const done = (id: string, at: string, rest: Partial<Tip> = {}): Tip => tip(id, { status: 'done', done_at: at, ...rest });

describe('levelOf', () => {
  it('steps hollow, 1, 2 to 3, 4 and up', () => {
    expect([0, 1, 2, 3, 4, 9].map(levelOf)).toEqual([0, 1, 2, 2, 3, 3]);
  });
});

describe('scoreWeeks', () => {
  it('lays out 12 Monday-first weeks ending with the current one', () => {
    const weeks = scoreWeeks([], NOW);
    expect(weeks).toHaveLength(12);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[11]?.[0]?.key).toBe('2026-12-14');
    expect(weeks[11]?.[6]?.key).toBe('2026-12-20');
    expect(weeks[0]?.[0]?.key).toBe('2026-09-28');
  });

  it('marks today and the days after it', () => {
    const last = scoreWeeks([], NOW)[11] ?? [];
    expect(last.map((d) => d.future)).toEqual([false, false, false, false, true, true, true]);
    expect(last.find((d) => d.isToday)?.key).toBe('2026-12-17');
  });

  it('counts each day\'s finishes and late ones, and sets the level', () => {
    const tips = [
      done('a', '2026-12-15 09:00', { due_at: '2026-12-14T23:59:00' }),
      done('b', '2026-12-15 10:00'),
      done('c', '2026-12-15 11:00', { due_at: '2026-12-16T23:59:00' }),
      done('d', '2026-12-16 23:59'),
    ];
    const week = scoreWeeks(tips, NOW)[11] ?? [];
    expect(week[1]).toMatchObject({ done: 3, late: 1, level: 2 });
    expect(week[2]).toMatchObject({ done: 1, late: 0, level: 1 });
    expect(week[0]).toMatchObject({ done: 0, late: 0, level: 0 });
  });

  it('drops finishes outside the 12 weeks', () => {
    const cells = scoreWeeks([done('old', '2026-09-27 12:00')], NOW).flat();
    expect(cells.reduce((n, c) => n + c.done, 0)).toBe(0);
  });

  it('honours a smaller week count', () => {
    expect(scoreWeeks([], NOW, 4)).toHaveLength(4);
  });
});

describe('finishedOn', () => {
  it('lists the tasks finished on a day, in order', () => {
    const tips = [done('b', '2026-12-15 18:00'), done('a', '2026-12-15 08:00'), done('c', '2026-12-16 08:00')];
    expect(finishedOn(tips, '2026-12-15').map((c) => c.tip.id)).toEqual(['a', 'b']);
    expect(finishedOn(tips, 'nope')).toEqual([]);
  });
});

describe('stepCell', () => {
  it('moves by a day up and down, by a week left and right, inside the grid', () => {
    expect(stepCell({ week: 3, day: 2 }, 'ArrowUp', 12)).toEqual({ week: 3, day: 1 });
    expect(stepCell({ week: 3, day: 2 }, 'ArrowDown', 12)).toEqual({ week: 3, day: 3 });
    expect(stepCell({ week: 3, day: 2 }, 'ArrowLeft', 12)).toEqual({ week: 2, day: 2 });
    expect(stepCell({ week: 3, day: 2 }, 'ArrowRight', 12)).toEqual({ week: 4, day: 2 });
  });

  it('stops at the edges and jumps with Home / End', () => {
    expect(stepCell({ week: 0, day: 0 }, 'ArrowLeft', 12)).toEqual({ week: 0, day: 0 });
    expect(stepCell({ week: 11, day: 6 }, 'ArrowDown', 12)).toEqual({ week: 11, day: 6 });
    expect(stepCell({ week: 5, day: 4 }, 'Home', 12)).toEqual({ week: 5, day: 0 });
    expect(stepCell({ week: 5, day: 4 }, 'End', 12)).toEqual({ week: 5, day: 6 });
  });

  it('ignores other keys', () => {
    expect(stepCell({ week: 1, day: 1 }, 'x', 12)).toBeUndefined();
  });
});

describe('tagScores', () => {
  const tips = [
    done('a', '2026-12-15 09:00', { tags: ['Lab'] }),
    done('b', '2026-11-24 09:00', { tags: ['lab', 'paper'] }),
    done('old', '2026-11-22 09:00', { tags: ['paper', 'old'] }),
    tip('c', { tags: ['LAB'], due_at: '2026-12-10T10:00:00' }),
    tip('d', { tags: ['paper'], due_at: '2026-12-30T10:00:00' }),
    tip('e', { tags: ['admin'] }),
    tip('lost', { status: 'done', tags: ['admin'] }),
  ];

  it('counts finishes in the last 4 weeks (from Monday 3 weeks back) and open tasks now, spelled as first seen', () => {
    expect(tagScores(tips, NOW)).toEqual([
      { tag: 'lab', done: 2, open: 1, overdue: 1 },
      { tag: 'paper', done: 1, open: 1, overdue: 0 },
      { tag: 'admin', done: 0, open: 1, overdue: 0 },
    ]);
  });

  it('keeps the top rows only', () => {
    expect(tagScores(tips, NOW, 1).map((r) => r.tag)).toEqual(['lab']);
  });

  it('is empty with no tags', () => {
    expect(tagScores([done('a', '2026-12-15 09:00'), tip('b')], NOW)).toEqual([]);
  });
});
