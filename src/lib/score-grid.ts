/**
 * The Score view's tick calendar and tag rows, built on the definitions in
 * `score.ts` (local days, Monday-first weeks, what counts as a finish).
 */
import type { Tip } from '../types';
import { completions, type Completion } from './score';
import { addDays, dayKey, startOfDay } from './reldate';
import { parseNaive } from './time';
import { DAYS_IN_WEEK, weekStart } from './week';

/** Columns in the tick calendar. */
export const SCORE_WEEKS = 12;
/** Weeks the tag rows look back over, this one included. */
export const TAG_WEEKS = 4;
/** Tag rows shown. */
export const TAG_ROWS = 5;

/** Fill step of a day: hollow, 1, 2 to 3, 4 and more. */
export type Level = 0 | 1 | 2 | 3;

export interface DayCell {
  key: string;
  date: Date;
  done: number;
  /** Finishes that day that came after their deadline. */
  late: number;
  level: Level;
  isToday: boolean;
  /** After today: shown as a blank, not a zero. */
  future: boolean;
}

/** Where a cell sits: column (week, oldest first) and row (0 = Monday). */
export interface CellPos {
  week: number;
  day: number;
}

export interface TagScore {
  tag: string;
  /** Finished in the last `TAG_WEEKS` weeks. */
  done: number;
  /** Open now. */
  open: number;
  /** The open ones whose deadline has passed. */
  overdue: number;
}

export function levelOf(done: number): Level {
  if (done <= 0) return 0;
  if (done === 1) return 1;
  return done <= 3 ? 2 : 3;
}

/** `weeks` columns of seven days, oldest first, the last holding today. */
export function scoreWeeks(tips: readonly Tip[], now: Date, weeks = SCORE_WEEKS): DayCell[][] {
  const byDay = new Map<string, { done: number; late: number }>();
  for (const c of completions(tips)) {
    const entry = byDay.get(c.day) ?? { done: 0, late: 0 };
    byDay.set(c.day, { done: entry.done + 1, late: entry.late + (c.late ? 1 : 0) });
  }
  const first = addDays(weekStart(now), -DAYS_IN_WEEK * (weeks - 1));
  const today = startOfDay(now);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: DAYS_IN_WEEK }, (_, d): DayCell => {
      const date = addDays(first, w * DAYS_IN_WEEK + d);
      const key = dayKey(date);
      const { done, late } = byDay.get(key) ?? { done: 0, late: 0 };
      return { key, date, done, late, level: levelOf(done), isToday: date.getTime() === today.getTime(), future: date > today };
    }),
  );
}

/** The finishes on day `key`, in the order they happened. */
export function finishedOn(tips: readonly Tip[], key: string): Completion[] {
  return completions(tips).filter((c) => c.day === key);
}

const MOVES: Readonly<Record<string, (p: CellPos) => CellPos>> = {
  ArrowUp: (p) => ({ ...p, day: p.day - 1 }),
  ArrowDown: (p) => ({ ...p, day: p.day + 1 }),
  ArrowLeft: (p) => ({ ...p, week: p.week - 1 }),
  ArrowRight: (p) => ({ ...p, week: p.week + 1 }),
  Home: (p) => ({ ...p, day: 0 }),
  End: (p) => ({ ...p, day: DAYS_IN_WEEK - 1 }),
};

/** The cell an arrow key (or Home / End within a week) moves to, clamped to the grid. */
export function stepCell(at: CellPos, key: string, weeks: number): CellPos | undefined {
  const move = MOVES[key];
  if (!move) return undefined;
  const next = move(at);
  return { week: Math.max(0, Math.min(weeks - 1, next.week)), day: Math.max(0, Math.min(DAYS_IN_WEEK - 1, next.day)) };
}

type Tally = Map<string, TagScore>;

function bump(tally: Tally, tags: readonly string[] | undefined, field: 'done' | 'open' | 'overdue'): void {
  for (const folded of new Set((tags ?? []).map((x) => x.toLowerCase()))) {
    const spelled = tags?.find((x) => x.toLowerCase() === folded) ?? folded;
    const entry = tally.get(folded) ?? { tag: spelled, done: 0, open: 0, overdue: 0 };
    tally.set(folded, { ...entry, [field]: entry[field] + 1 });
  }
}

/**
 * Tags by activity: finishes since Monday `weeks - 1` weeks ago, plus open
 * tasks now (case folded to the first spelling seen). Busiest first.
 */
export function tagScores(tips: readonly Tip[], now: Date, max = TAG_ROWS, weeks = TAG_WEEKS): TagScore[] {
  const from = addDays(weekStart(now), -DAYS_IN_WEEK * (weeks - 1));
  const tally: Tally = new Map();
  for (const c of completions(tips)) if (c.at >= from) bump(tally, c.tip.tags, 'done');
  for (const tip of tips) {
    if (tip.status !== 'open') continue;
    bump(tally, tip.tags, 'open');
    const due = parseNaive(tip.due_at);
    if (due && due < now) bump(tally, tip.tags, 'overdue');
  }
  return [...tally.values()]
    .filter((r) => r.done + r.open > 0)
    .sort((a, b) => b.done + b.open - (a.done + a.open) || b.done - a.done || a.tag.localeCompare(b.tag))
    .slice(0, max);
}
