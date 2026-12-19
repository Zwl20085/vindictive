/**
 * Human dates: "Tomorrow 10:00", "in 3 days", "2 days ago", and the real date
 * beyond a week, in English and Chinese. Days are calendar days in local time.
 */
import type { Language, Tip } from '../types';
import { monthDay, t, tf, weekday, weekdayLong } from './i18n';
import { formatClock, parseNaive } from './time';

/** Within this many days the date is counted ("in 3 days"); beyond, it is named. */
export const COUNTED_DAYS = 6;
/** The backend's end-of-day time for a bare date. */
const END_OF_DAY = '23:59';

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, date.getHours(), date.getMinutes());
}

/** Calendar days from `from` to `to` (positive when `to` is later). */
export function dayDiff(to: Date, from: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86_400_000);
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of the local day. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The local day a `YYYY-MM-DD` key names; `undefined` when it is not a real date. */
export function fromDayKey(key: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return undefined;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dayKey(date) === key ? date : undefined;
}

/** "Today 10:00", "in 3 days", "Sep 30 14:00"… `withTime` adds the time of day where a day is named. */
export function relativeDate(at: Date, now: Date, lang: Language, withTime: boolean): string {
  const days = dayDiff(at, now);
  const time = withTime ? ` ${formatClock(at)}` : '';
  if (days === 0) return `${t('today', lang)}${time}`;
  if (days === 1) return `${t('tomorrow', lang)}${time}`;
  if (days === -1) return `${t('yesterday', lang)}${time}`;
  if (days > 1 && days <= COUNTED_DAYS) return tf('inDays', { n: days }, lang);
  if (days < -1 && days >= -COUNTED_DAYS) return tf('daysAgo', { n: -days }, lang);
  return `${monthDay(at, lang, now.getFullYear())}${time}`;
}

/** Whether a task's due carries a time of day (a bare date resolves to 23:59). */
export function dueHasTime(tip: Pick<Tip, 'due' | 'due_at'>): boolean {
  if (tip.due !== undefined) return /\d:\d{2}/.test(tip.due);
  const at = parseNaive(tip.due_at);
  return !!at && formatClock(at) !== END_OF_DAY;
}

/** A task's due as human text; `undefined` without one. */
export function relativeDue(tip: Pick<Tip, 'due' | 'due_at'>, now: Date, lang: Language): string | undefined {
  const at = parseNaive(tip.due_at);
  return at ? relativeDate(at, now, lang, dueHasTime(tip)) : undefined;
}

/** A list-section heading for a day: Today, Tomorrow, Wednesday, or "Thu, Oct 1". */
export function dayLabel(date: Date, now: Date, lang: Language): string {
  const days = dayDiff(date, now);
  if (days === 0) return t('today', lang);
  if (days === 1) return t('tomorrow', lang);
  if (days === -1) return t('yesterday', lang);
  if (Math.abs(days) <= COUNTED_DAYS) return weekdayLong(date, lang);
  if (lang === 'zh') return `${monthDay(date, lang, now.getFullYear())} ${weekday(date, lang)}`;
  return `${weekdayLong(date, lang).slice(0, 3)}, ${monthDay(date, lang, now.getFullYear())}`;
}

/** English day words start lower case inside a sentence ("Deleted today 05:32"); names and Chinese keep theirs. */
function inSentence(text: string, lang: Language): string {
  if (lang !== 'en') return text;
  const word = (['today', 'tomorrow', 'yesterday'] as const).map((key) => t(key, lang)).find((w) => text.startsWith(w));
  return word ? word.toLowerCase() + text.slice(word.length) : text;
}

/** `relativeDate` for use inside a sentence: "Deleted today 05:32", "Created 2 days ago". */
export function relativePhrase(at: Date, now: Date, lang: Language, withTime: boolean): string {
  return inSentence(relativeDate(at, now, lang, withTime), lang);
}

/** A target day named inside a sentence: "Moved to tomorrow", "Moved to Thursday", never "Moved to in 3 days". */
export function dayPhrase(date: Date, now: Date, lang: Language): string {
  return inSentence(dayLabel(date, now, lang), lang);
}
