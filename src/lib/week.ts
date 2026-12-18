/** Monday-first weeks for the sidebar's week ledger. */
import { addDays, startOfDay } from './reldate';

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
