/**
 * The sidebar's week ledger: ISO week numbers and each day's load as ticks,
 * one square per task due that day (open ones in their urgency, done ones hollow).
 */
import type { BoardState, Tip, Urgency } from '../types';
import { DAY_MS, parseNaive } from './time';
import { urgencyOf } from './urgency';
import { dayKey, startOfDay } from './reldate';
import { openTips } from './views';

/** Ticks a ledger row shows before the rest become "+n". */
export const LEDGER_TICKS = 8;

export type TickTone = Urgency | 'done';

export interface DayLoad {
  /** Open, not snoozed tasks due that day. */
  open: number;
  /** Most pressing first, done last; at most the limit. */
  ticks: TickTone[];
  /** Ticks left out past the limit. */
  more: number;
}

const SEVERITY: Readonly<Record<TickTone, number>> = { overdue: 0, critical: 1, soon: 2, later: 3, none: 4, done: 5 };

/** ISO 8601 week number: weeks start on Monday, week 1 holds the year's first Thursday. */
export function isoWeek(date: Date): number {
  const day = startOfDay(date);
  const thursday = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 3 - ((day.getDay() + 6) % 7));
  const firstThursday = new Date(thursday.getFullYear(), 0, 4);
  const firstMonday = new Date(firstThursday.getFullYear(), 0, 4 - ((firstThursday.getDay() + 6) % 7));
  return 1 + Math.round((startOfDay(thursday).getTime() - firstMonday.getTime()) / (7 * DAY_MS));
}

function tonesByDay(state: BoardState, now: Date): Map<string, TickTone[]> {
  const done = state.tips.filter((tip) => tip.status === 'done');
  const entries: Array<[Tip, TickTone]> = [
    ...openTips(state, now).map((tip): [Tip, TickTone] => [tip, urgencyOf(parseNaive(tip.due_at), now)]),
    ...done.map((tip): [Tip, TickTone] => [tip, 'done']),
  ];
  const byDay = new Map<string, TickTone[]>();
  for (const [tip, tone] of entries) {
    const at = parseNaive(tip.due_at);
    if (!at) continue;
    const key = dayKey(at);
    byDay.set(key, [...(byDay.get(key) ?? []), tone]);
  }
  return byDay;
}

/** Each day's load (`YYYY-MM-DD` key); days with nothing due are absent. */
export function dayLoads(state: BoardState, now: Date, max = LEDGER_TICKS): Map<string, DayLoad> {
  const loads = new Map<string, DayLoad>();
  for (const [key, tones] of tonesByDay(state, now)) {
    const sorted = [...tones].sort((a, b) => SEVERITY[a] - SEVERITY[b]);
    loads.set(key, { open: tones.filter((x) => x !== 'done').length, ticks: sorted.slice(0, max), more: Math.max(0, sorted.length - max) });
  }
  return loads;
}
