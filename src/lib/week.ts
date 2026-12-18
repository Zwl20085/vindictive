/** The sidebar's week strip and daily plan: Monday-first weeks and per-day due counts. */
import type { BoardState } from '../types';
import { addDays, dayKey, startOfDay } from './reldate';
import { parseNaive } from './time';
import { openTips } from './views';

export const DAYS_IN_WEEK = 7;

/** Monday of the week `date` is in. */
export function weekStart(date: Date): Date {
  const day = startOfDay(date);
  const back = (day.getDay() + 6) % DAYS_IN_WEEK;
  return addDays(day, -back);
}

/** The seven days of the week `offset` weeks from the one `now` is in. */
export function weekDays(now: Date, offset: number): Date[] {
  const first = addDays(weekStart(now), offset * DAYS_IN_WEEK);
  return Array.from({ length: DAYS_IN_WEEK }, (_, i) => addDays(first, i));
}

/** Open, not snoozed tasks due on each day (`YYYY-MM-DD` key). */
export function dueCounts(state: BoardState, now: Date): Map<string, number> {
  const counts = new Map<string, number>();
  for (const tip of openTips(state, now)) {
    const at = parseNaive(tip.due_at);
    if (!at) continue;
    const key = dayKey(at);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
