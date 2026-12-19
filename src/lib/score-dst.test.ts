// @vitest-environment node
/**
 * Score across a daylight-saving change. Runs in Europe/London, where clocks
 * go forward on Sunday 2026-03-29 (a 23-hour day) and back on Sunday
 * 2026-10-25 (a 25-hour day). The file runs in its own process, so setting TZ
 * here does not leak into other test files.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Tip } from '../types';
import { onTimeStreak, weekCompare } from './score';
import { scoreWeeks } from './score-grid';

// No node typings in the browser build's type check: reach the environment through globalThis.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const previousTz = env.TZ;
beforeAll(() => {
  env.TZ = 'Europe/London';
});
afterAll(() => {
  if (previousTz === undefined) delete env.TZ;
  else env.TZ = previousTz;
});

const tip = (id: string, rest: Partial<Tip>): Tip => ({ id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'done', stage: 'todo', remind_at: [], body: '', ...rest });

describe('score on DST days (Europe/London)', () => {
  it('runs with a zone that changes its offset', () => {
    expect(new Date(2026, 2, 28, 12).getTimezoneOffset()).not.toBe(new Date(2026, 2, 30, 12).getTimezoneOffset());
  });

  it('the 23-hour Sunday is one cell and closes its week', () => {
    const now = new Date(2026, 3, 1, 12); // Wed 1 April
    const weeks = scoreWeeks([tip('late-sun', { done_at: '2026-03-29 23:30', due_at: '2026-03-29T12:00:00' })], now);
    const keys = weeks.flat().map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(weeks[10]?.[6]).toMatchObject({ key: '2026-03-29', done: 1, late: 1 });
    expect(weeks[11]?.[0]?.key).toBe('2026-03-30');
  });

  it('a finish late on the short Sunday belongs to last week', () => {
    const now = new Date(2026, 3, 1, 12);
    const { current, previous } = weekCompare([tip('a', { done_at: '2026-03-29 23:30', due_at: '2026-03-29T23:59:00' })], now);
    expect(previous.done).toBe(1);
    expect(current.done).toBe(0);
  });

  it('counts the 25-hour Sunday as one day of the streak', () => {
    const now = new Date(2026, 9, 27, 12); // Tue 27 Oct
    expect(onTimeStreak([tip('start', { status: 'open', created: '2026-10-24 09:00' })], now)).toBe(4);
  });
});
