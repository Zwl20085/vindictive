import { describe, expect, it } from 'vitest';
import type { Tip } from '../types';
import { filterChips, isFiltering, matchesFilter, NO_FILTER } from './filter';

function tip(over: Partial<Tip>): Tip {
  return { id: 'x', path: 'x.md', title: 'Title', kind: 'task', priority: 'normal', status: 'open', stage: 'todo', body: '', remind_at: [], ...over };
}

describe('board filter', () => {
  it('matches title, body, tags and location without case', () => {
    const t = tip({ title: 'Calibrate sensor', body: 'Use the **torque** rig', tags: ['Lab'], location: 'Bench 4' });
    for (const text of ['calibrate', 'TORQUE', 'lab', 'bench 4']) expect(matchesFilter(t, { text })).toBe(true);
    expect(matchesFilter(t, { text: 'zzz' })).toBe(false);
    expect(matchesFilter(t, { text: '  ' })).toBe(true);
  });

  it('kind and tag chips combine with the text', () => {
    const t = tip({ kind: 'deadline', tags: ['ecce'] });
    expect(matchesFilter(t, { text: '', kind: 'deadline' })).toBe(true);
    expect(matchesFilter(t, { text: '', kind: 'note' })).toBe(false);
    expect(matchesFilter(t, { text: '', tag: 'ECCE' })).toBe(true);
    expect(matchesFilter(t, { text: 'title', tag: 'other' })).toBe(false);
  });

  it('knows when it filters', () => {
    expect(isFiltering(undefined)).toBe(false);
    expect(isFiltering(NO_FILTER)).toBe(false);
    expect(isFiltering({ text: ' ' })).toBe(false);
    expect(isFiltering({ text: '', tag: 'a' })).toBe(true);
  });

  it('offers the kinds and the most used tags present', () => {
    const tips = [tip({ kind: 'note', tags: ['b', 'a'] }), tip({ kind: 'deadline', tags: ['a'] }), tip({ tags: ['c'] })];
    expect(filterChips(tips)).toEqual({ kinds: ['deadline', 'task', 'note'], tags: ['a', 'b', 'c'] });
    expect(filterChips(tips, 1).tags).toEqual(['a']);
  });
});
