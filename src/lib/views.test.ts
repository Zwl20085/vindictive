import { describe, expect, it } from 'vitest';
import type { BoardState, Tip } from '../types';
import { filterSections, isManualOrder, listSections, nextUpFor, openTips, tagCounts, viewTips } from './views';
import { dueCounts, weekDays, weekStart } from './week';

const now = new Date(2026, 8, 21, 11, 0); // Monday
const naive = (days: number, time = '23:59'): string => {
  const d = new Date(2026, 8, 21 + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${time}:00`;
};

function tip(id: string, rest: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest };
}

const tips: Tip[] = [
  tip('late2', { due_at: naive(-2) }),
  tip('late1', { due_at: naive(-1, '09:00'), tags: ['lab'] }),
  tip('today-pm', { due_at: naive(0, '16:00') }),
  tip('today-am', { due_at: naive(0, '08:00'), pinned: true }),
  tip('tomorrow', { due_at: naive(1, '10:00'), tags: ['lab', 'paper'] }),
  tip('in3', { due_at: naive(3) }),
  tip('in3b', { due_at: naive(3, '07:00') }),
  tip('nodate-b', { order: 2, tags: ['Lab'] }),
  tip('nodate-a', { order: 1, pinned: true }),
  tip('snoozed', { snoozed_until_at: naive(1, '09:00') }),
  tip('done-today', { status: 'done', done_at: naive(0, '09:00'), due_at: naive(0) }),
  tip('done-old', { status: 'done', done_at: naive(-3, '09:00') }),
];
const state: BoardState = { tips, next_up: 'late1', settings: {} as BoardState['settings'], now: naive(0, '11:00'), can_undo: false };
const ids = (list: readonly Tip[]): string[] => list.map((t) => t.id);

describe('openTips', () => {
  it('drops done and snoozed tasks', () => {
    expect(ids(openTips(state, now))).not.toContain('snoozed');
    expect(ids(openTips(state, now))).not.toContain('done-today');
  });
});

describe('listSections', () => {
  it('Today: overdue by day before today, then today, soonest first', () => {
    const sections = listSections(state, { view: 'today' }, now, 'en');
    expect(sections.map((s) => [s.key, s.label, ids(s.tips)])).toEqual([
      ['overdue', 'Overdue', ['late2', 'late1']],
      ['today', 'Today', ['today-am', 'today-pm']],
    ]);
    expect(sections[0]?.tone).toBe('overdue');
  });

  it('Upcoming: one section per day after today', () => {
    const sections = listSections(state, { view: 'upcoming' }, now, 'en');
    expect(sections.map((s) => [s.label, ids(s.tips)])).toEqual([
      ['Tomorrow', ['tomorrow']],
      ['Thursday', ['in3b', 'in3']],
    ]);
  });

  it('Inbox: undated tasks in manual order, one section without a heading', () => {
    const sections = listSections(state, { view: 'inbox' }, now, 'en');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe('');
    expect(ids(sections[0]?.tips ?? [])).toEqual(['nodate-a', 'nodate-b']);
  });

  it('Pinned, a day, and a tag', () => {
    expect(ids(viewTips(state, { view: 'pinned' }, now))).toEqual(['nodate-a', 'today-am']);
    expect(ids(viewTips(state, { view: 'day', date: '2026-09-24' }, now))).toEqual(['in3b', 'in3']);
    expect(ids(viewTips(state, { view: 'day', date: 'bad' }, now))).toEqual([]);
    expect(ids(viewTips(state, { view: 'tag', tag: 'lab' }, now))).toEqual(['late1', 'tomorrow', 'nodate-b']);
  });

  it('Completed: grouped by the day they were done, newest first', () => {
    const sections = listSections(state, { view: 'completed' }, now, 'zh');
    expect(sections.map((s) => [s.label, ids(s.tips)])).toEqual([
      ['今天', ['done-today']],
      ['周五', ['done-old']],
    ]);
  });
});

describe('filters and next up', () => {
  it('filters sections and drops the empty ones', () => {
    const sections = listSections(state, { view: 'today' }, now, 'en');
    const filtered = filterSections(sections, { text: 'late1' });
    expect(filtered.map((s) => ids(s.tips))).toEqual([['late1']]);
  });

  it('prefers the backend next-up when the view shows it, else the first task', () => {
    expect(nextUpFor(state, { view: 'today' }, now)?.id).toBe('late1');
    expect(nextUpFor(state, { view: 'upcoming' }, now)?.id).toBe('tomorrow');
    expect(nextUpFor(state, { view: 'completed' }, now)).toBeUndefined();
    expect(nextUpFor({ ...state, tips: [] }, { view: 'today' }, now)).toBeUndefined();
  });

  it('knows which views follow manual order', () => {
    expect(isManualOrder('inbox')).toBe(true);
    expect(isManualOrder('today')).toBe(false);
  });

  it('counts open tasks per tag, folding case', () => {
    expect(tagCounts(state)).toEqual([
      { tag: 'lab', count: 3 },
      { tag: 'paper', count: 1 },
    ]);
  });
});

describe('week', () => {
  it('starts on Monday and lists seven days', () => {
    expect(weekStart(new Date(2026, 8, 27)).getDate()).toBe(21);
    const days = weekDays(now, 1);
    expect(days).toHaveLength(7);
    expect(days[0]?.getDate()).toBe(28);
  });

  it('counts open dated tasks per day, overdue included on their day', () => {
    const counts = dueCounts(state, now);
    expect(counts.get('2026-09-21')).toBe(2);
    expect(counts.get('2026-09-24')).toBe(2);
    expect(counts.get('2026-09-19')).toBe(1);
  });
});
