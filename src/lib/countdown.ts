/** The Next-up countdown: time left (or past) a due moment in one whole unit. */
import { DAY_MS, HOUR_MS } from './time';

export type CountdownUnit = 'm' | 'h' | 'd' | 'w';

export interface Countdown {
  value: number;
  unit: CountdownUnit;
  /** The due moment has come (same rule as the overdue urgency: no time left). */
  late: boolean;
}

const MINUTE_MS = 60_000;
/** Hours up to the critical window, days up to two weeks, then weeks. */
const HOURS_UNTIL = 48 * HOUR_MS;
const DAYS_UNTIL = 14 * DAY_MS;

/** Whole units, rounded down so the count never promises more time than there is. */
export function countdown(due: Date | undefined, now: Date): Countdown | undefined {
  if (!due) return undefined;
  const left = due.getTime() - now.getTime();
  const late = left <= 0;
  const span = Math.abs(left);
  if (span < HOUR_MS) return { value: Math.max(1, Math.floor(span / MINUTE_MS)), unit: 'm', late };
  if (span < HOURS_UNTIL) return { value: Math.floor(span / HOUR_MS), unit: 'h', late };
  if (span < DAYS_UNTIL) return { value: Math.floor(span / DAY_MS), unit: 'd', late };
  return { value: Math.floor(span / (7 * DAY_MS)), unit: 'w', late };
}
