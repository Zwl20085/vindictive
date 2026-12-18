import { describe, expect, it } from 'vitest';
import type { Tip } from '../types';
import { toneOf, urgencyOf, urgencyOfNaive } from './urgency';
import { DAY_MS, HOUR_MS } from './time';

const now = new Date(2026, 9, 1, 12, 0, 0);
const at = (ms: number): Date => new Date(now.getTime() + ms);

describe('urgencyOf', () => {
  it('classifies like the Rust side', () => {
    expect(urgencyOf(undefined, now)).toBe('none');
    expect(urgencyOf(at(20 * DAY_MS), now)).toBe('later');
    expect(urgencyOf(at(7 * DAY_MS), now)).toBe('soon');
    expect(urgencyOf(at(7 * DAY_MS + 1), now)).toBe('later');
    expect(urgencyOf(at(48 * HOUR_MS), now)).toBe('critical');
    expect(urgencyOf(at(0), now)).toBe('overdue');
    expect(urgencyOf(at(-DAY_MS), now)).toBe('overdue');
  });
  it('accepts naive strings', () => {
    expect(urgencyOfNaive('2026-10-01T13:00:00', now)).toBe('critical');
    expect(urgencyOfNaive(undefined, now)).toBe('none');
  });
});

describe('toneOf', () => {
  const now = new Date(2026, 8, 21, 12, 0);
  const tip = (rest: Partial<Tip>): Tip => ({ id: 'a', path: 'a.md', title: 'a', kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', ...rest });
  it('puts pressing urgency before priority', () => {
    expect(toneOf(tip({ due_at: '2026-09-20T10:00:00', priority: 'low' }), now)).toBe('overdue');
    expect(toneOf(tip({ due_at: '2026-09-22T10:00:00' }), now)).toBe('critical');
    expect(toneOf(tip({ due_at: '2026-10-22T10:00:00', priority: 'high' }), now)).toBe('high');
    expect(toneOf(tip({ priority: 'low' }), now)).toBe('low');
    expect(toneOf(tip({ status: 'done' }), now)).toBe('done');
  });
});
