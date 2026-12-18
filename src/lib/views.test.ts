import { describe, expect, it } from 'vitest';
import { SAMPLE_SETTINGS } from '../mock/sample-tips';
import type { BoardState, Tip } from '../types';
import { viewCounts, viewTips } from './views';

const NOW = new Date(2026, 10, 4, 10, 0, 0); // Wed 4 Nov 2026, 10:00

function tip(id: string, extra: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', body: '', remind_at: [], ...extra };
}

const state: BoardState = {
  settings: SAMPLE_SETTINGS,
  now: '2026-11-04T10:00:00',
  tips: [
    tip('no-due', { order: -1 }),
    tip('tonight', { due_at: '2026-11-04T23:59:00' }),
    tip('overdue', { due_at: '2026-11-01T09:00:00' }),
    tip('next-week', { due_at: '2026-11-11T09:00:00', pinned: true }),
    tip('tomorrow', { due_at: '2026-11-05T09:00:00' }),
    tip('snoozed', { due_at: '2026-11-04T12:00:00', snoozed_until_at: '2026-11-04T18:00:00' }),
    tip('done-old', { status: 'done', done_at: '2026-10-01 09:00', pinned: true }),
    tip('done-new', { status: 'done', done_at: '2026-11-03 18:00' }),
  ],
};

const ids = (tips: Tip[]): string[] => tips.map((t) => t.id);

describe('board views', () => {
  it('all is the board: open, unsnoozed, manual order applied', () => {
    expect(ids(viewTips(state, 'all', NOW))).toEqual(['no-due', 'tonight', 'overdue', 'next-week', 'tomorrow']);
  });

  it('today is due today or overdue, soonest first; upcoming is later, soonest first', () => {
    expect(ids(viewTips(state, 'today', NOW))).toEqual(['overdue', 'tonight']);
    expect(ids(viewTips(state, 'upcoming', NOW))).toEqual(['tomorrow', 'next-week']);
  });

  it('pinned is open pinned tips; done is done tips newest first', () => {
    expect(ids(viewTips(state, 'pinned', NOW))).toEqual(['next-week']);
    expect(ids(viewTips(state, 'done', NOW))).toEqual(['done-new', 'done-old']);
  });

  it('counts every view', () => {
    expect(viewCounts(state, NOW)).toEqual({ all: 5, today: 2, upcoming: 2, pinned: 1, done: 2 });
  });
});
