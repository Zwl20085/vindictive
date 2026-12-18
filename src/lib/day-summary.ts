/** Counts for the Today summary line and the sidebar navigation. */
import type { BoardState } from '../types';
import { dayDiff } from './reldate';
import { parseNaive } from './time';
import { listSections, tagCounts, viewTips } from './views';

export interface DaySummary {
  overdue: number;
  today: number;
  done: number;
}

export interface NavCounts {
  today: number;
  /** The part of `today` due on earlier days. */
  overdue: number;
  upcoming: number;
  inbox: number;
  pinned: number;
  tags: number;
}

function todayParts(state: BoardState, now: Date): { overdue: number; today: number } {
  const sections = listSections(state, { view: 'today' }, now, 'en');
  const size = (key: string): number => sections.find((s) => s.key === key)?.tips.length ?? 0;
  return { overdue: size('overdue'), today: size('today') };
}

/** What the Today list holds (overdue from earlier days, due today) and what was done today. */
export function daySummary(state: BoardState, now: Date): DaySummary {
  const doneToday = state.tips.filter((tip) => {
    const at = tip.status === 'done' ? parseNaive(tip.done_at) : undefined;
    return !!at && dayDiff(at, now) === 0;
  });
  return { ...todayParts(state, now), done: doneToday.length };
}

/** The count beside each view in the sidebar. */
export function navCounts(state: BoardState, now: Date): NavCounts {
  const { overdue, today } = todayParts(state, now);
  const count = (view: 'upcoming' | 'inbox' | 'pinned'): number => viewTips(state, { view }, now).length;
  return { today: overdue + today, overdue, upcoming: count('upcoming'), inbox: count('inbox'), pinned: count('pinned'), tags: tagCounts(state).length };
}
