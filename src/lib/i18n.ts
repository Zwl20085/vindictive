/**
 * The two UI languages. `setLocale` is called whenever settings arrive; every
 * renderer reads through `t()` so a language switch takes effect on the next
 * render. The tables live in `strings-en.ts` / `strings-zh.ts`; the Chinese
 * one is typed against the English keys, so a missing string fails the build.
 */
import type { Kind, Language } from '../types';
import { EN, type StringKey } from './strings-en';
import { ZH } from './strings-zh';

export type { StringKey } from './strings-en';
export const LOCALES: readonly Language[] = ['en', 'zh'];

const STRINGS: Readonly<Record<Language, Readonly<Record<StringKey, string>>>> = { en: EN, zh: ZH };

let current: Language = 'en';

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function setLocale(lang: Language | undefined): void {
  current = isLanguage(lang) ? lang : 'en';
  if (typeof document !== 'undefined') document.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en';
}

export function locale(): Language {
  return current;
}

/** Look up a UI string in the active language, falling back to English. */
export function t(key: StringKey, lang: Language = current): string {
  return STRINGS[lang][key] || EN[key];
}

/** `t` with `{name}` placeholders filled in. */
export function tf(key: StringKey, vars: Readonly<Record<string, string | number>>, lang: Language = current): string {
  return t(key, lang).replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** "1 task" / "3 tasks" (任务 has no plural). */
export function countTasks(n: number, lang: Language = current): string {
  return n === 1 ? t('oneTask', lang) : tf('nTasks', { n }, lang);
}

/** Every key of one language's table (for the parity test). */
export function stringKeys(lang: Language): string[] {
  return Object.keys(STRINGS[lang]);
}

/** Translate `key` if it is in the table, else return it unchanged (e.g. a raw option value). */
export function tOr(key: string, lang: Language = current): string {
  const table = STRINGS[lang] as Readonly<Record<string, string>>;
  return Object.prototype.hasOwnProperty.call(table, key) ? (table[key] ?? key) : key;
}

export function kindLabel(kind: Kind, lang: Language = current): string {
  return t(`kind_${kind}` as StringKey, lang);
}

const WEEKDAYS = {
  en: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
  zh: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
} as const;
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n: number): string => String(n).padStart(2, '0');

/** `MON` / `周一`. */
export function weekday(date: Date, lang: Language = current): string {
  return WEEKDAYS[lang][date.getDay()] ?? '';
}

/** `Monday` / `周一`. */
export function weekdayLong(date: Date, lang: Language = current): string {
  return lang === 'zh' ? weekday(date, lang) : (WEEKDAYS_LONG[date.getDay()] ?? '');
}

/** One-letter week strip label: `M` / `一`. */
export function weekdayInitial(date: Date, lang: Language = current): string {
  return lang === 'zh' ? weekday(date, lang).slice(1) : (WEEKDAYS_SHORT[date.getDay()] ?? '').charAt(0);
}

/** `Oct 15` / `10月15日`, with the year when it is not `thisYear`. */
export function monthDay(date: Date, lang: Language = current, thisYear?: number): string {
  const year = thisYear !== undefined && date.getFullYear() !== thisYear ? date.getFullYear() : undefined;
  if (lang === 'zh') return `${year ? `${year}年` : ''}${date.getMonth() + 1}月${date.getDate()}日`;
  return `${MONTHS_EN[date.getMonth()]} ${date.getDate()}${year ? `, ${year}` : ''}`;
}

/** `SEP` / `9月` for the date badges in the sidebar. */
export function monthShort(date: Date, lang: Language = current): string {
  return lang === 'zh' ? `${date.getMonth() + 1}月` : (MONTHS_EN[date.getMonth()] ?? '').toUpperCase();
}

/** View heading for a day: `Monday, September 21` / `9月21日 周一`. */
export function longDate(date: Date, lang: Language = current): string {
  if (lang === 'zh') return `${date.getMonth() + 1}月${date.getDate()}日 ${weekday(date, lang)}`;
  return `${WEEKDAYS_LONG[date.getDay()]}, ${MONTHS_LONG[date.getMonth()]} ${date.getDate()}`;
}

/** `September 15–21, 2026` / `2026年9月15日–21日` for the week strip. */
export function weekRange(first: Date, last: Date, lang: Language = current): string {
  if (lang === 'zh') {
    const end = first.getMonth() === last.getMonth() ? `${last.getDate()}日` : `${last.getMonth() + 1}月${last.getDate()}日`;
    return `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日–${end}`;
  }
  const end = first.getMonth() === last.getMonth() ? `${last.getDate()}` : `${MONTHS_LONG[last.getMonth()]} ${last.getDate()}`;
  return `${MONTHS_LONG[first.getMonth()]} ${first.getDate()}–${end}, ${last.getFullYear()}`;
}

/** Short week span for the ledger header: `DEC 14–20`, `DEC 28 – JAN 3` / `12月14日–20日`. */
export function weekSpan(first: Date, last: Date, lang: Language = current): string {
  const sameMonth = first.getMonth() === last.getMonth();
  if (lang === 'zh') return `${first.getMonth() + 1}月${first.getDate()}日–${sameMonth ? '' : `${last.getMonth() + 1}月`}${last.getDate()}日`;
  const start = `${monthShort(first, lang)} ${first.getDate()}`;
  return sameMonth ? `${start}–${last.getDate()}` : `${start} – ${monthShort(last, lang)} ${last.getDate()}`;
}

/** Calendar heading: `December 2026` / `2026年12月`. */
export function monthYear(date: Date, lang: Language = current): string {
  return lang === 'zh' ? `${date.getFullYear()}年${date.getMonth() + 1}月` : `${MONTHS_LONG[date.getMonth()]} ${date.getFullYear()}`;
}

/** Panel date line: `2026-09-28 MON` or `2026年9月28日 周一`. */
export function formatPanelDate(date: Date, lang: Language = current): string {
  const y = date.getFullYear();
  if (lang === 'zh') return `${y}年${date.getMonth() + 1}月${date.getDate()}日 ${weekday(date, lang)}`;
  return `${y}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${weekday(date, lang)}`;
}

/** `Oct 15, 23:59` or `10月15日 23:59`. */
export function formatDateTime(date: Date, lang: Language = current): string {
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (lang === 'zh') return `${date.getMonth() + 1}月${date.getDate()}日 ${hm}`;
  return `${MONTHS_EN[date.getMonth()]} ${date.getDate()}, ${hm}`;
}

/** Duration units for countdowns. */
export function spanUnits(lang: Language = current): { w: string; d: string; h: string; m: string; sep: string } {
  return lang === 'zh' ? { w: '周', d: '天', h: '时', m: '分', sep: '' } : { w: 'w', d: 'd', h: 'h', m: 'm', sep: ' ' };
}
