/**
 * The Score view's arithmetic: how the week went against its deadlines.
 * Pure functions over the tasks the board already carries; nothing here
 * reads the clock or the DOM.
 *
 * Definitions (docs/DESIGN.md, Score):
 * - **Day and week.** Local calendar days; weeks run Monday to Sunday, as in
 *   the ledger and the calendar. Boundaries are built with the local Date
 *   constructor, so a DST day is one day (23 or 25 hours), never two.
 * - **Completion.** A task with a readable `done_at` that is either done, or
 *   open with a `repeat` rule (finishing a recurring task rolls its due date
 *   forward and keeps it open, so `done_at` is its latest finish; earlier
 *   finishes are not on file). A done task without `done_at` cannot be placed
 *   on a day and is left out of every count.
 * - **On time / late.** A completion is late when `done_at` is after `due_at`
 *   (a bare date is due at 23:59 that day), on time otherwise. Without a due
 *   date there is nothing to be late for: it counts as done but is neither on
 *   time nor late. A recurring finish is the same, because the due date it
 *   was measured against has already rolled on. So done >= on time + late.
 * - **Overdue at a moment.** Due before that moment and not finished by then:
 *   open, or done later. Snoozing hides a task but does not move its deadline,
 *   so snoozed tasks still count. A done task without `done_at` never does.
 * - **Still overdue.** Overdue at the end of the week; for this week, now.
 * - **On-time streak.** Days, ending today, on which nothing finished late
 *   and nothing was left overdue at the end of the day (for today: now). It
 *   starts no earlier than the first day the data knows about.
 */
import type { Tip } from '../types';
import { addDays, dayKey, startOfDay } from './reldate';
import { parseNaive } from './time';
import { weekStart } from './week';

/** One finish of a task. `late` is undefined when there was no deadline to meet. */
export interface Completion {
  tip: Tip;
  at: Date;
  /** `YYYY-MM-DD` of the local day it was finished. */
  day: string;
  late: boolean | undefined;
}

export interface WeekTally {
  done: number;
  onTime: number;
  late: number;
  overdue: number;
}

export interface WeekCompare {
  current: WeekTally;
  previous: WeekTally;
}

export interface OldestOverdue {
  tip: Tip;
  /** How late, in milliseconds (positive). */
  lateMs: number;
}

/** Longest streak the view counts back. */
export const STREAK_LIMIT = 366;

const isRecurringFinish = (tip: Tip): boolean => tip.status === 'open' && !!tip.repeat;

/** Every completion on file, oldest first. */
export function completions(tips: readonly Tip[]): Completion[] {
  return tips
    .flatMap((tip): Completion[] => {
      const at = parseNaive(tip.done_at);
      if (!at || (tip.status !== 'done' && !isRecurringFinish(tip))) return [];
      const due = isRecurringFinish(tip) ? undefined : parseNaive(tip.due_at);
      return [{ tip, at, day: dayKey(at), late: due ? at.getTime() > due.getTime() : undefined }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Overdue at `at`: due before it and not finished by then (see the definitions above). */
export function isOverdueAt(tip: Tip, at: Date): boolean {
  const due = parseNaive(tip.due_at);
  if (!due || due.getTime() >= at.getTime()) return false;
  if (tip.status === 'open') return true;
  const done = parseNaive(tip.done_at);
  return !!done && done.getTime() >= at.getTime();
}

/** Done, on time and late in `[from, to)`, and what was overdue at `at`. */
export function tally(tips: readonly Tip[], from: Date, to: Date, at: Date): WeekTally {
  const inside = completions(tips).filter((c) => c.at >= from && c.at < to);
  return {
    done: inside.length,
    onTime: inside.filter((c) => c.late === false).length,
    late: inside.filter((c) => c.late === true).length,
    overdue: tips.filter((tip) => isOverdueAt(tip, at)).length,
  };
}

/** This week so far (overdue now) against last week (overdue when it ended). */
export function weekCompare(tips: readonly Tip[], now: Date): WeekCompare {
  const start = weekStart(now);
  const previousStart = addDays(start, -7);
  return { current: tally(tips, start, addDays(start, 7), now), previous: tally(tips, previousStart, start, start) };
}

/** `a - b`, for the "↑2" beside each figure. */
export function delta(current: number, previous: number): number {
  return current - previous;
}

/** Spans `[due, finished)` during which each task was overdue; open ones run on. */
function overdueSpans(tips: readonly Tip[]): Array<[number, number]> {
  return tips.flatMap((tip): Array<[number, number]> => {
    const due = parseNaive(tip.due_at)?.getTime();
    if (due === undefined) return [];
    if (tip.status === 'open') return [[due, Infinity]];
    const done = parseNaive(tip.done_at)?.getTime();
    return done !== undefined && done > due ? [[due, done]] : [];
  });
}

/** The earliest local day any date on file falls on (created, due or done). */
export function firstKnownDay(tips: readonly Tip[]): Date | undefined {
  const times = tips.flatMap((tip) => [tip.created, tip.due_at, tip.done_at].map((v) => parseNaive(v)?.getTime()).filter((n): n is number => n !== undefined));
  return times.length ? startOfDay(new Date(Math.min(...times))) : undefined;
}

/** Consecutive clean days ending today (see the definitions); 0 when today is not clean. */
export function onTimeStreak(tips: readonly Tip[], now: Date, limit = STREAK_LIMIT): number {
  const first = firstKnownDay(tips);
  if (!first) return 0;
  const lateDays = new Set(completions(tips).filter((c) => c.late).map((c) => c.day));
  const spans = overdueSpans(tips);
  let streak = 0;
  for (let day = startOfDay(now); streak < limit && day >= first; day = addDays(day, -1)) {
    const moment = Math.min(addDays(day, 1).getTime(), now.getTime());
    if (lateDays.has(dayKey(day)) || spans.some(([from, to]) => from < moment && moment <= to)) break;
    streak += 1;
  }
  return streak;
}

/** The open task whose deadline passed longest ago (snoozed ones included). */
export function oldestOverdue(tips: readonly Tip[], now: Date): OldestOverdue | undefined {
  let oldest: OldestOverdue | undefined;
  for (const tip of tips) {
    const due = parseNaive(tip.due_at);
    if (tip.status !== 'open' || !due || due >= now) continue;
    const lateMs = now.getTime() - due.getTime();
    if (!oldest || lateMs > oldest.lateMs) oldest = { tip, lateMs };
  }
  return oldest;
}
