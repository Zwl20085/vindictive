/**
 * The Calendar's month grid: Monday-first weeks (as the sidebar's week
 * strip), open tasks grouped by due day, chips with a "+n more" overflow.
 * Months are `YYYY-MM` keys, days `YYYY-MM-DD` keys, all in local time.
 */
import type { BoardState, Kind, Tip } from '../types';
import { addDays, dayKey, fromDayKey } from './reldate';
import { parseNaive } from './time';
import { urgencyOfNaive } from './urgency';
import { openTips } from './views';
import { DAYS_IN_WEEK, weekStart } from './week';

export interface MonthCell {
  key: string;
  date: Date;
  inMonth: boolean;
  isToday: boolean;
}

/** What colours a chip: urgency when it presses, else the task's type. */
export type ChipTone = 'overdue' | 'critical' | 'soon' | Kind;

const pad = (n: number): string => String(n).padStart(2, '0');

export function monthKeyOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

/** The first day of month `key`; `undefined` when it is not a month key. */
export function monthStart(key: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  const month = Number(m?.[2]);
  return m && month >= 1 && month <= 12 ? new Date(Number(m[1]), month - 1, 1) : undefined;
}

export function addMonths(key: string, n: number): string {
  const start = monthStart(key) ?? new Date();
  return monthKeyOf(new Date(start.getFullYear(), start.getMonth() + n, 1));
}

/** The month a day key falls in. */
export function monthOfDay(day: string): string {
  return day.slice(0, 7);
}

export function stepDay(day: string, days: number): string {
  const date = fromDayKey(day) ?? new Date();
  return dayKey(addDays(date, days));
}

/** The same day of the month `months` away, clamped to that month's length (31 Jan + 1 = 28 Feb). */
export function stepMonthDay(day: string, months: number): string {
  const date = fromDayKey(day) ?? new Date();
  const last = new Date(date.getFullYear(), date.getMonth() + months + 1, 0).getDate();
  return dayKey(new Date(date.getFullYear(), date.getMonth() + months, Math.min(date.getDate(), last)));
}

/** Whole weeks, Monday first, from the week holding the 1st to the week holding the last day. */
export function monthGrid(key: string, now: Date): MonthCell[][] {
  const first = monthStart(key) ?? new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const today = dayKey(now);
  const weeks: MonthCell[][] = [];
  for (let monday = weekStart(first); monday <= last; monday = addDays(monday, DAYS_IN_WEEK)) {
    weeks.push(
      Array.from({ length: DAYS_IN_WEEK }, (_, i) => {
        const date = addDays(monday, i);
        return { key: dayKey(date), date, inMonth: date.getMonth() === first.getMonth(), isToday: dayKey(date) === today };
      }),
    );
  }
  return weeks;
}

const byDue = (a: Tip, b: Tip): number => (a.due_at ?? '').localeCompare(b.due_at ?? '');

/** Open, not snoozed tasks by due day (the sidebar counts the same ones), earliest first. */
export function tasksByDay(state: BoardState, now: Date): Map<string, Tip[]> {
  const days = new Map<string, Tip[]>();
  for (const tip of [...openTips(state, now)].sort(byDue)) {
    const at = parseNaive(tip.due_at);
    if (!at) continue;
    const key = dayKey(at);
    days.set(key, [...(days.get(key) ?? []), tip]);
  }
  return days;
}

/**
 * The chips a cell with room for `lines` shows. When they do not all fit,
 * the last line becomes "+n more", so `lines - 1` chips are shown.
 */
export function splitChips(tips: readonly Tip[], lines: number): { shown: Tip[]; more: number } {
  if (tips.length <= lines) return { shown: [...tips], more: 0 };
  const shown = tips.slice(0, Math.max(0, lines - 1));
  return { shown, more: tips.length - shown.length };
}

export function chipTone(tip: Tip, now: Date): ChipTone {
  const urgency = urgencyOfNaive(tip.due_at, now);
  return urgency === 'overdue' || urgency === 'critical' || urgency === 'soon' ? urgency : tip.kind;
}
