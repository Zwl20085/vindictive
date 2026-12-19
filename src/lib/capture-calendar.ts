/** Calendar arithmetic and phrase effects for quick capture (mirror of `core/plainword/mod.rs`). Split out of `capture-hint.ts`. */


/* ----------------------------------------------------------------- calendar */

export interface Ymd {
  readonly y: number;
  readonly m: number;
  readonly d: number;
}
export interface Hm {
  readonly h: number;
  readonly m: number;
}

export const DAY_MS = 86_400_000;
const MAX_OFFSET_DAYS = 3650;
const MONTH_DAY_YEARS = 8;
export const EVENING: Hm = { h: 20, m: 0 };
export const END_OF_DAY: Hm = { h: 23, m: 59 };
export const DAY_CODES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

function utc(y: number, m: number, d: number): number {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return t.getTime();
}
export const msOf = (x: Ymd): number => utc(x.y, x.m, x.d);
export function ymdAt(ms: number): Ymd {
  const t = new Date(ms);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
export function makeDate(y: number, m: number, d: number): Ymd | undefined {
  if (![y, m, d].every(Number.isInteger)) return undefined;
  const r = ymdAt(utc(y, m, d));
  return r.y === y && r.m === m && r.d === d ? r : undefined;
}
export function hm(h: number, m: number): Hm | undefined {
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59 ? { h, m } : undefined;
}
export function plusDays(x: Ymd, n: number): Ymd | undefined {
  return n < 0 || n > MAX_OFFSET_DAYS ? undefined : ymdAt(msOf(x) + n * DAY_MS);
}
/** 0 = Monday … 6 = Sunday. */
export const mondayIndex = (x: Ymd): number => (new Date(msOf(x)).getUTCDay() + 6) % 7;
export const upcoming = (today: Ymd, wd: number): Ymd | undefined => plusDays(today, (((wd - mondayIndex(today)) % 7) + 7) % 7);
export const nextMonday = (today: Ymd): Ymd | undefined => plusDays(today, 7 - mondayIndex(today));
export function inNextWeek(today: Ymd, wd: number): Ymd | undefined {
  const monday = nextMonday(today);
  return monday && plusDays(monday, wd);
}
export const thisWeekend = (today: Ymd): Ymd | undefined => (mondayIndex(today) === 6 ? today : upcoming(today, 5));
export const nextWeekend = (today: Ymd): Ymd | undefined => inNextWeek(today, 5);
export function monthDay(today: Ymd, month: number, day: number, year?: number): Ymd | undefined {
  if (year !== undefined) return makeDate(year, month, day);
  for (let k = 0; k <= MONTH_DAY_YEARS; k += 1) {
    const c = makeDate(today.y + k, month, day);
    if (c && msOf(c) >= msOf(today)) return c;
  }
  return undefined;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
export const fmtDate = (x: Ymd): string => `${String(x.y).padStart(4, '0')}-${pad2(x.m)}-${pad2(x.d)}`;
export const fmtTime = (t: Hm): string => `${pad2(t.h)}:${pad2(t.m)}`;
export const ymdOf = (now: Date): Ymd => ({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() });
/** Wall-clock milliseconds, comparable with `naiveAt`. */
export const naiveNow = (now: Date): number => msOf(ymdOf(now)) + ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();
export const naiveAt = (x: Ymd, t: Hm): number => msOf(x) + (t.h * 60 + t.m) * 60_000;

/* ------------------------------------------------------------------ effects */

export type Effect =
  | { readonly type: 'date'; readonly date: Ymd }
  | { readonly type: 'time'; readonly time: Hm }
  | { readonly type: 'evening'; readonly date: Ymd }
  | { readonly type: 'repeat'; readonly rule: string }
  /** `every week` / `every month` / `every year`: a repeat whose day comes from the due date (else today). */
  | { readonly type: 'repeatEvery'; readonly unit: EveryUnit };

export type EveryUnit = 'week' | 'month' | 'year';

export const dateFx = (date: Ymd | undefined): Effect[] | undefined => (date ? [{ type: 'date', date }] : undefined);
export const timeFx = (time: Hm | undefined): Effect[] | undefined => (time ? [{ type: 'time', time }] : undefined);
export const repeatFx = (rule: string): Effect[] => [{ type: 'repeat', rule }];
export const weeklyFx = (wd: number | undefined): Effect[] | undefined => (wd === undefined ? undefined : repeatFx(`weekly on ${DAY_CODES[wd]}`));
export const monthlyFx = (day: number | undefined): Effect[] | undefined => (day !== undefined && day >= 1 && day <= 31 ? repeatFx(`monthly on ${day}`) : undefined);
/** The rule `every <unit>` stands for, on the day `d`: `weekly on fri`, `monthly on 25`, `yearly on 12-25`. */
export function everyRule(unit: EveryUnit, d: Ymd): string {
  if (unit === 'week') return `weekly on ${DAY_CODES[mondayIndex(d)]}`;
  if (unit === 'month') return `monthly on ${d.d}`;
  return `yearly on ${pad2(d.m)}-${pad2(d.d)}`;
}
/** Checked against a leap year, as `core/recur.rs` does. */
export const yearlyFx = (month: number | undefined, day: number | undefined): Effect[] | undefined =>
  month !== undefined && day !== undefined && makeDate(2024, month, day) ? repeatFx(`yearly on ${pad2(month)}-${pad2(day)}`) : undefined;


/** Rust's `char::is_whitespace`, so both sides split the line identically. */
export const WHITESPACE = /[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;

/** `table[key]` for own keys only (no prototype lookups). */
export const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined);
