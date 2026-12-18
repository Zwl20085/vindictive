/** The due popover's quick choices: Today, Tomorrow, This weekend, Next week, No date. */
import { addDays, dayKey, startOfDay } from './reldate';

export type DueChoice = 'today' | 'tomorrow' | 'weekend' | 'nextweek' | 'none';
export const DUE_CHOICES: readonly DueChoice[] = ['today', 'tomorrow', 'weekend', 'nextweek', 'none'];

const SATURDAY = 6;
const SUNDAY = 0;
const MONDAY = 1;

/** The day a choice means, or `null` for No date. Weekend is the coming Saturday (today on a weekend). */
export function choiceDate(choice: DueChoice, now: Date): Date | null {
  const today = startOfDay(now);
  switch (choice) {
    case 'today':
      return today;
    case 'tomorrow':
      return addDays(today, 1);
    case 'weekend':
      return today.getDay() === SATURDAY || today.getDay() === SUNDAY ? today : addDays(today, SATURDAY - today.getDay());
    case 'nextweek':
      return addDays(today, ((MONDAY - today.getDay() + 7) % 7) || 7);
    case 'none':
      return null;
  }
}

/** `HH:MM` of a form due, or `null` for a bare date. */
export function timeOf(due: string | null | undefined): string | null {
  return /\b(\d{2}:\d{2})$/.exec(due?.trim() ?? '')?.[1] ?? null;
}

/** A form due from a day and an optional `HH:MM`. */
export function dueString(date: Date | null, time: string | null): string | null {
  if (!date) return null;
  return time ? `${dayKey(date)} ${time}` : dayKey(date);
}

/** A quick choice as a form due, keeping the time of day the task already had. */
export function quickDue(choice: DueChoice, now: Date, current: string | null): string | null {
  return dueString(choiceDate(choice, now), timeOf(current));
}
