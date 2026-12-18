/**
 * Syntax hint and parser for the quick-capture bar: a line-by-line mirror of
 * `core/capture.rs` and `core/plainword` (en + zh), held to the same
 * `capture-vectors.json`. The rules for when a plain word counts are in
 * docs/TIP-FORMAT.md. Pure functions; `now` is always a parameter.
 */
import type { Kind, Priority, TipEdit } from '../types';

export const CAPTURE_HINT = '#tag  !high/p1  @2026-10-15 09:00  tomorrow 5pm  every monday  明天下午3点  ^"Lab 302"  >note  arXiv/DOI';

export const CAPTURE_PLACEHOLDER = 'What next?';

/* ----------------------------------------------------------------- calendar */

interface Ymd {
  readonly y: number;
  readonly m: number;
  readonly d: number;
}
interface Hm {
  readonly h: number;
  readonly m: number;
}

const DAY_MS = 86_400_000;
const MAX_OFFSET_DAYS = 3650;
const MONTH_DAY_YEARS = 8;
const EVENING: Hm = { h: 20, m: 0 };
const END_OF_DAY: Hm = { h: 23, m: 59 };
const DAY_CODES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

function utc(y: number, m: number, d: number): number {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return t.getTime();
}
const msOf = (x: Ymd): number => utc(x.y, x.m, x.d);
function ymdAt(ms: number): Ymd {
  const t = new Date(ms);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
function makeDate(y: number, m: number, d: number): Ymd | undefined {
  if (![y, m, d].every(Number.isInteger)) return undefined;
  const r = ymdAt(utc(y, m, d));
  return r.y === y && r.m === m && r.d === d ? r : undefined;
}
function hm(h: number, m: number): Hm | undefined {
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59 ? { h, m } : undefined;
}
function plusDays(x: Ymd, n: number): Ymd | undefined {
  return n < 0 || n > MAX_OFFSET_DAYS ? undefined : ymdAt(msOf(x) + n * DAY_MS);
}
/** 0 = Monday … 6 = Sunday. */
const mondayIndex = (x: Ymd): number => (new Date(msOf(x)).getUTCDay() + 6) % 7;
const upcoming = (today: Ymd, wd: number): Ymd | undefined => plusDays(today, (((wd - mondayIndex(today)) % 7) + 7) % 7);
const nextMonday = (today: Ymd): Ymd | undefined => plusDays(today, 7 - mondayIndex(today));
function inNextWeek(today: Ymd, wd: number): Ymd | undefined {
  const monday = nextMonday(today);
  return monday && plusDays(monday, wd);
}
const thisWeekend = (today: Ymd): Ymd | undefined => (mondayIndex(today) === 6 ? today : upcoming(today, 5));
const nextWeekend = (today: Ymd): Ymd | undefined => inNextWeek(today, 5);
function monthDay(today: Ymd, month: number, day: number, year?: number): Ymd | undefined {
  if (year !== undefined) return makeDate(year, month, day);
  for (let k = 0; k <= MONTH_DAY_YEARS; k += 1) {
    const c = makeDate(today.y + k, month, day);
    if (c && msOf(c) >= msOf(today)) return c;
  }
  return undefined;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
const fmtDate = (x: Ymd): string => `${String(x.y).padStart(4, '0')}-${pad2(x.m)}-${pad2(x.d)}`;
const fmtTime = (t: Hm): string => `${pad2(t.h)}:${pad2(t.m)}`;
const ymdOf = (now: Date): Ymd => ({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() });
/** Wall-clock milliseconds, comparable with `naiveAt`. */
const naiveNow = (now: Date): number => msOf(ymdOf(now)) + ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();
const naiveAt = (x: Ymd, t: Hm): number => msOf(x) + (t.h * 60 + t.m) * 60_000;

/* ------------------------------------------------------------------ effects */

type Effect =
  | { readonly type: 'date'; readonly date: Ymd }
  | { readonly type: 'time'; readonly time: Hm }
  | { readonly type: 'evening'; readonly date: Ymd }
  | { readonly type: 'repeat'; readonly rule: string };

const dateFx = (date: Ymd | undefined): Effect[] | undefined => (date ? [{ type: 'date', date }] : undefined);
const timeFx = (time: Hm | undefined): Effect[] | undefined => (time ? [{ type: 'time', time }] : undefined);
const repeatFx = (rule: string): Effect[] => [{ type: 'repeat', rule }];
const weeklyFx = (wd: number | undefined): Effect[] | undefined => (wd === undefined ? undefined : repeatFx(`weekly on ${DAY_CODES[wd]}`));
const monthlyFx = (day: number | undefined): Effect[] | undefined => (day !== undefined && day >= 1 && day <= 31 ? repeatFx(`monthly on ${day}`) : undefined);
/** Checked against a leap year, as `core/recur.rs` does. */
const yearlyFx = (month: number | undefined, day: number | undefined): Effect[] | undefined =>
  month !== undefined && day !== undefined && makeDate(2024, month, day) ? repeatFx(`yearly on ${pad2(month)}-${pad2(day)}`) : undefined;

/* ------------------------------------------------------------------ English */

const MAX_WORDS = 5;
interface EnHit {
  len: number;
  effects: Effect[];
  strong: boolean;
}

const enNorm = (word: string): string => word.replace(/[,.;:!?]+$/, '').toLowerCase();
const isConnector = (w: string | undefined): boolean => w === 'at' || w === 'on' || w === 'by';

const CLOCK_24 = /^([0-9]{1,2})[:：]([0-9]{2})$/;
const AMPM_ONE = /^([0-9]{1,2})(?:[:：]([0-9]{2}))?([ap])\.?m\.?$/;
const HOUR_MIN = /^([0-9]{1,2})(?:[:：]([0-9]{2}))?$/;
const AMPM_WORD = /^([ap])\.?m\.?$/;
const ISO = /^([0-9]{4})[-/]([0-9]{2})[-/]([0-9]{2})$/;
const SLASH = /^([0-9]{1,2})\/([0-9]{1,2})$/;
const DAY = /^([0-9]{1,2})(?:st|nd|rd|th)?$/;
const YEAR = /^([0-9]{4})$/;
const COUNT = /^[0-9]{1,4}$/;

const num = (s: string | undefined): number | undefined => (s === undefined ? undefined : Number(s));

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const WEEKDAYS: Readonly<Record<string, number>> = {
  mon: 0, monday: 0, tue: 1, tues: 1, tuesday: 1, wed: 2, weds: 2, wednesday: 2, thu: 3, thur: 3, thurs: 3, thursday: 3,
  fri: 4, friday: 4, sat: 5, saturday: 5, sun: 6, sunday: 6,
};
const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined);

function twelveHour(h: number | undefined, m: number, pm: boolean): Hm | undefined {
  if (h === undefined || h < 1 || h > 12) return undefined;
  return hm((h % 12) + (pm ? 12 : 0), m);
}
function clock24(w: string): Hm | undefined {
  const c = CLOCK_24.exec(w);
  return c ? hm(Number(c[1]), Number(c[2])) : undefined;
}
function ampmOne(w: string): Hm | undefined {
  const c = AMPM_ONE.exec(w);
  return c ? twelveHour(num(c[1]), num(c[2]) ?? 0, c[3] === 'p') : undefined;
}
/** After `at`: a one-digit hour 1–7 without am/pm is the afternoon. A bare hour is weak, with minutes strong. */
function atTime(w: string): [Hm, boolean] | undefined {
  const c = HOUR_MIN.exec(w);
  if (!c || c[1] === undefined) return undefined;
  const h = Number(c[1]);
  const hour = c[1].length === 1 && h >= 1 && h <= 7 ? h + 12 : h;
  const t = hm(hour, num(c[2]) ?? 0);
  return t ? [t, c[2] !== undefined] : undefined;
}
function iso(w: string): Ymd | undefined {
  const c = ISO.exec(w);
  return c ? makeDate(Number(c[1]), Number(c[2]), Number(c[3])) : undefined;
}
/** `a/b` only when exactly one number is above 12. */
function slashDate(w: string, today: Ymd): Ymd | undefined {
  const c = SLASH.exec(w);
  if (!c) return undefined;
  const [a, b] = [Number(c[1]), Number(c[2])];
  if (a > 12 === b > 12) return undefined;
  return a > 12 ? monthDay(today, b, a) : monthDay(today, a, b);
}
function dayNumber(w: string | undefined): number | undefined {
  const c = w === undefined ? null : DAY.exec(w);
  const d = c ? Number(c[1]) : undefined;
  return d !== undefined && d >= 1 && d <= 31 ? d : undefined;
}
function monthAndDay(a: string | undefined, b: string | undefined): [number, number] | undefined {
  if (a === undefined || b === undefined) return undefined;
  const [ma, mb] = [own(MONTHS, a), own(MONTHS, b)];
  if (ma !== undefined && mb === undefined) {
    const d = dayNumber(b);
    return d === undefined ? undefined : [ma, d];
  }
  if (ma === undefined && mb !== undefined) {
    const d = dayNumber(a);
    return d === undefined ? undefined : [mb, d];
  }
  return undefined;
}
function count(w: string): number | undefined {
  if (w === 'a' || w === 'an' || w === 'one') return 1;
  return COUNT.test(w) ? Number(w) : undefined;
}

type Found = [Effect[], boolean] | undefined;

function oneWord(w: string, prev: string | undefined, today: Ymd): Found {
  const weak = (fx: Effect[] | undefined): Found => (fx ? [fx, false] : undefined);
  const strong = (fx: Effect[] | undefined): Found => (fx ? [fx, true] : undefined);
  if (w === 'today') return strong(dateFx(today));
  if (w === 'tomorrow') return strong(dateFx(plusDays(today, 1)));
  if (w === 'tonight') return strong([{ type: 'evening', date: today }]);
  if (w === 'noon') return weak(timeFx(hm(12, 0)));
  if (w === 'midnight') return weak(timeFx(hm(0, 0)));
  const d = iso(w);
  if (d) return strong(dateFx(d));
  const t = clock24(w) ?? ampmOne(w);
  if (t) return strong(timeFx(t));
  const wd = own(WEEKDAYS, w);
  if (wd !== undefined) {
    const guarded = w === 'sat' || w === 'sun' || w === 'wed';
    if (guarded && prev !== 'on' && prev !== 'by') return undefined;
    return weak(dateFx(upcoming(today, wd)));
  }
  return weak(dateFx(slashDate(w, today)));
}

function twoWords(w0: string, w1: string, today: Ymd): Found {
  const weak = (fx: Effect[] | undefined): Found => (fx ? [fx, false] : undefined);
  const hmw = HOUR_MIN.exec(w0);
  if (hmw && AMPM_WORD.test(w1)) {
    const t = twelveHour(num(hmw[1]), num(hmw[2]) ?? 0, w1.startsWith('p'));
    return t ? [timeFx(t) as Effect[], true] : undefined;
  }
  const wd = own(WEEKDAYS, w1);
  if (w0 === 'at') {
    const at = atTime(w1);
    return at ? [timeFx(at[0]) as Effect[], at[1]] : undefined;
  }
  if (w0 === 'next' && w1 === 'week') return weak(dateFx(nextMonday(today)));
  if (w0 === 'next' && w1 === 'weekend') return weak(dateFx(nextWeekend(today)));
  if (w0 === 'this' && w1 === 'weekend') return weak(dateFx(thisWeekend(today)));
  if (w0 === 'next') return weak(wd === undefined ? undefined : dateFx(inNextWeek(today, wd)));
  if (w0 === 'this') return weak(wd === undefined ? undefined : dateFx(upcoming(today, wd)));
  if (w0 === 'every' && w1 === 'day') return weak(repeatFx('daily'));
  if (w0 === 'every' && w1 === 'weekday') return weak(repeatFx('weekdays'));
  if (w0 === 'every') return weak(weeklyFx(wd));
  const md = monthAndDay(w0, w1);
  return weak(md ? dateFx(monthDay(today, md[0], md[1])) : undefined);
}

function threeWords(w0: string, w1: string, w2: string, today: Ymd): Effect[] | undefined {
  if (w0 === 'in') {
    const n = count(w1);
    if (n === undefined) return undefined;
    const days = w2 === 'day' || w2 === 'days' ? n : w2 === 'week' || w2 === 'weeks' ? n * 7 : undefined;
    return days === undefined ? undefined : dateFx(plusDays(today, days));
  }
  const md = monthAndDay(w0, w1);
  const y = YEAR.exec(w2);
  return md && y ? dateFx(monthDay(today, md[0], md[1], Number(y[1]))) : undefined;
}

/** `every month on [the] 15th`, `every year on mar 15`: the words after `every <unit> on`. */
function everyOn(unit: string, a: string | undefined, b: string | undefined): [number, Effect[]] | undefined {
  if (unit === 'month' && a !== undefined) {
    const fx = a === 'the' && b !== undefined ? monthlyFx(dayNumber(b)) : monthlyFx(dayNumber(a));
    return fx ? [a === 'the' ? 5 : 4, fx] : undefined;
  }
  if (unit === 'year') {
    const md = monthAndDay(a, b);
    const fx = md ? yearlyFx(md[0], md[1]) : undefined;
    return fx ? [5, fx] : undefined;
  }
  return undefined;
}

function enCandidates(words: readonly (string | undefined)[], j: number, today: Ymd): EnHit[] {
  const w = (k: number): string | undefined => words[j + k];
  const out: EnHit[] = [];
  const w0 = w(0);
  if (w0 === undefined) return out;
  const push = (len: number, found: Found): void => {
    if (found) out.push({ len, effects: found[0], strong: found[1] });
  };
  push(1, oneWord(w0, j > 0 ? words[j - 1] : undefined, today));
  const [w1, w2] = [w(1), w(2)];
  if (w1 !== undefined) {
    push(2, twoWords(w0, w1, today));
    if (w2 !== undefined) {
      const fx = threeWords(w0, w1, w2, today);
      push(3, fx ? [fx, false] : undefined);
    }
  }
  if (w0 === 'every' && w1 !== undefined && w2 === 'on') {
    const e = everyOn(w1, w(3), w(4));
    if (e) push(e[0], [e[1], false]);
  }
  return out;
}

function longestAt(words: readonly (string | undefined)[], j: number, today: Ymd, strongOnly: boolean): EnHit | undefined {
  let best: EnHit | undefined;
  for (const h of enCandidates(words, j, today)) {
    if (strongOnly && !h.strong) continue;
    if (!best || h.len > best.len) best = h;
  }
  return best;
}

/* ------------------------------------------------------------------ Chinese */

interface ZhHit {
  start: number;
  end: number;
  effects: Effect[];
}

const isCjk = (c: string): boolean => {
  const cp = c.codePointAt(0) ?? 0;
  return cp === 0x3007 || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff);
};
const hasCjk = (s: string): boolean => Array.from(s).some(isCjk);

const LEFTOVER_PUNCTUATION = ',.;:!?，。；：！？、';
const NUMERALS = '0123456789零〇一二两三四五六七八九十百几';
const WEEK_PREV = '0123456789零〇一二两三四五六七八九十百几每上这本个下';
const WEEK_NEXT = '次遍回趟共个';
const BLOCKED_AFTER: Readonly<Record<string, string>> = {
  明: '说证表声发透聪文光鲜简英查阐指标注写讲申清黎失神昆精',
  今: '如至迄当而现古',
  后: '然最先之以前背落午随此日往',
  下: '以之一上底留放剩地手部',
  周: WEEK_PREV,
  星: WEEK_PREV,
  礼: WEEK_PREV,
};

function blocked(first: string, prev: string | undefined): boolean {
  if (prev === undefined) return false;
  const list = own(BLOCKED_AFTER, first) ?? (NUMERALS.includes(first) ? NUMERALS : '');
  return list.includes(prev);
}

function leftover(word: string, hits: readonly ZhHit[]): string | undefined {
  let out = '';
  let at = 0;
  for (const h of hits) {
    out += word.slice(at, h.start);
    at = h.end;
  }
  out += word.slice(at);
  return Array.from(out).some((c) => !WHITESPACE.test(c) && !LEFTOVER_PUNCTUATION.includes(c)) ? out : undefined;
}

const NUM = '([0-9]{1,2}|[零〇一二两三四五六七八九十]{1,3})';
const WEEKDAY = '([一二三四五六日天])';
const WEEK = '(?:周|星期|礼拜)';
const EVERY_DAY = /^每(?:天|日)/;
const EVERY_WORKDAY = /^每个?工作日/;
const EVERY_WEEKDAY = new RegExp(`^每个?${WEEK}${WEEKDAY}`);
const EVERY_MONTH = new RegExp(`^每个?月${NUM}(?:号|日)`);
const EVERY_YEAR = new RegExp(`^每年${NUM}月${NUM}(?:号|日)`);
const PERIOD = /^(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|今晚)/;
const TONIGHT = /^今晚/;
const DAY_WORD = /^(大后天|后天|今天|今日|明天|明日)/;
const NEXT_WEEKDAY = new RegExp(`^下个?${WEEK}${WEEKDAY}`);
const NEXT_WEEKEND = /^下个?周末/;
const WEEKEND = /^(?:这个?|本)?周末/;
const NEXT_WEEK = new RegExp(`^下个?${WEEK}`);
const WEEKDAY_RE = new RegExp(`^${WEEK}${WEEKDAY}`);
const DAYS_LATER = new RegExp(`^${NUM}(?:天|日)(?:以后|之后|后)`);
const WEEKS_LATER = new RegExp(`^${NUM}个?${WEEK}(?:以后|之后|后)`);
const MONTH_DAY = new RegExp(`^(?:([0-9]{4})年)?${NUM}月${NUM}(?:日|号)`);
const CLOCK = new RegExp(`^(?:${NUM}点(?:(半)|([0-9]{1,2})分?|([零〇一二两三四五六七八九十]{1,3})分|整|钟)?|([0-9]{1,2})[:：]([0-9]{2}))`);

/** `15`, `五`, `十五`, `二十三`, `两` → the number; up to 99. */
function cnNumber(s: string | undefined): number | undefined {
  if (s === undefined || s === '') return undefined;
  if (/^[0-9]+$/.test(s)) return Number(s);
  const digit = (c: string | undefined): number | undefined => {
    if (c === '〇') return 0;
    if (c === '两') return 2;
    const i = c === undefined ? -1 : '零一二三四五六七八九'.indexOf(c);
    return i >= 0 ? i : undefined;
  };
  const chars = Array.from(s);
  const at = chars.indexOf('十');
  if (at < 0) return chars.length === 1 ? digit(chars[0]) : undefined;
  const [tens, units] = [chars.slice(0, at), chars.slice(at + 1)];
  if (tens.length > 1 || units.length > 1) return undefined;
  const t = tens.length ? digit(tens[0]) : 1;
  const u = units.length ? digit(units[0]) : 0;
  return t === undefined || u === undefined ? undefined : t * 10 + u;
}
/** 一 … 六 → Monday … Saturday; 日 / 天 → Sunday. */
function zhWeekday(c: string | undefined): number {
  const i = c ? '一二三四五六'.indexOf(c) : -1;
  return i >= 0 ? i : 6;
}
const followedByCount = (rest: string, end: number): boolean => rest.length > end && WEEK_NEXT.includes(rest.charAt(end));

type ZhFound = [number, Effect[]] | undefined;
const zhOne = (len: number, fx: Effect[] | undefined): ZhFound => (fx ? [len, fx] : undefined);

function zhRepeat(rest: string): ZhFound {
  let c = EVERY_DAY.exec(rest);
  if (c) return zhOne(c[0].length, repeatFx('daily'));
  c = EVERY_WORKDAY.exec(rest);
  if (c) return zhOne(c[0].length, repeatFx('weekdays'));
  c = EVERY_WEEKDAY.exec(rest);
  if (c) return followedByCount(rest, c[0].length) ? undefined : zhOne(c[0].length, weeklyFx(zhWeekday(c[1])));
  c = EVERY_MONTH.exec(rest);
  if (c) return zhOne(c[0].length, monthlyFx(cnNumber(c[1])));
  c = EVERY_YEAR.exec(rest);
  if (c) return zhOne(c[0].length, yearlyFx(cnNumber(c[1]), cnNumber(c[2])));
  return undefined;
}

function periodHour(period: string, h: number): number | undefined {
  if (period === '凌晨') return h <= 6 ? h : undefined;
  if (period === '早上' || period === '早晨' || period === '上午') return h <= 12 ? h : undefined;
  if (period === '中午') return h >= 11 && h <= 14 ? h : h >= 1 && h <= 2 ? h + 12 : undefined;
  if (period === '下午' || period === '傍晚') return h >= 1 && h <= 11 ? h + 12 : h >= 12 && h <= 23 ? h : undefined;
  return h >= 6 && h <= 11 ? h + 12 : h >= 18 && h <= 23 ? h : undefined;
}

/** `3点`, `3点半`, `3点15分`, `三点`, `15:30` → [length, hour, minute]. */
function zhClock(rest: string): [number, number, number] | undefined {
  const c = CLOCK.exec(rest);
  if (!c) return undefined;
  const len = c[0].length;
  if (c[5] !== undefined && c[6] !== undefined) return [len, Number(c[5]), Number(c[6])];
  const h = cnNumber(c[1]);
  const m = c[2] !== undefined ? 30 : c[3] !== undefined || c[4] !== undefined ? cnNumber(c[3] ?? c[4]) : 0;
  return h === undefined || m === undefined || m > 59 ? undefined : [len, h, m];
}

function zhPeriodTime(rest: string, today: Ymd): ZhFound {
  const p = PERIOD.exec(rest);
  if (!p || p[1] === undefined) return undefined;
  const clock = zhClock(rest.slice(p[0].length));
  if (!clock) return undefined;
  const h = periodHour(p[1], clock[1]);
  const t = h === undefined ? undefined : hm(h, clock[2]);
  if (!t) return undefined;
  const fx: Effect[] = [{ type: 'time', time: t }];
  return [p[0].length + clock[0], p[1] === '今晚' ? [{ type: 'date', date: today }, ...fx] : fx];
}

function zhDay(rest: string, today: Ymd): ZhFound {
  const e = TONIGHT.exec(rest);
  if (e) return [e[0].length, [{ type: 'evening', date: today }]];
  const c = DAY_WORD.exec(rest);
  if (!c) return undefined;
  const offset = c[1] === '今天' || c[1] === '今日' ? 0 : c[1] === '明天' || c[1] === '明日' ? 1 : c[1] === '后天' ? 2 : 3;
  return zhOne(c[0].length, dateFx(plusDays(today, offset)));
}

function zhWeek(rest: string, today: Ymd): ZhFound {
  let c = NEXT_WEEKDAY.exec(rest);
  if (c) return followedByCount(rest, c[0].length) ? undefined : zhOne(c[0].length, dateFx(inNextWeek(today, zhWeekday(c[1]))));
  c = NEXT_WEEKEND.exec(rest);
  if (c) return zhOne(c[0].length, dateFx(nextWeekend(today)));
  c = WEEKEND.exec(rest);
  if (c) return zhOne(c[0].length, dateFx(thisWeekend(today)));
  c = NEXT_WEEK.exec(rest);
  if (c) {
    const next = rest.charAt(c[0].length);
    return next !== '' && '一二三四五六日天末'.includes(next) ? undefined : zhOne(c[0].length, dateFx(nextMonday(today)));
  }
  c = WEEKDAY_RE.exec(rest);
  if (!c) return undefined;
  return followedByCount(rest, c[0].length) ? undefined : zhOne(c[0].length, dateFx(upcoming(today, zhWeekday(c[1]))));
}

function zhLater(rest: string, today: Ymd): ZhFound {
  let c = DAYS_LATER.exec(rest);
  if (c) {
    const n = cnNumber(c[1]);
    return zhOne(c[0].length, n === undefined ? undefined : dateFx(plusDays(today, n)));
  }
  c = WEEKS_LATER.exec(rest);
  if (c) {
    const n = cnNumber(c[1]);
    return zhOne(c[0].length, n === undefined ? undefined : dateFx(plusDays(today, n * 7)));
  }
  c = MONTH_DAY.exec(rest);
  if (!c) return undefined;
  const [month, day] = [cnNumber(c[2]), cnNumber(c[3])];
  if (month === undefined || day === undefined) return undefined;
  return zhOne(c[0].length, dateFx(monthDay(today, month, day, c[1] === undefined ? undefined : Number(c[1]))));
}

/** No period word: `15:30` as written; `N点` only for 0 and 13–23. */
function zhBareTime(rest: string): ZhFound {
  const clock = zhClock(rest);
  if (!clock) return undefined;
  const [len, h, m] = clock;
  const colon = /[:：]/.test(rest.slice(0, len));
  const unambiguous = colon || h === 0 || (h >= 13 && h <= 23);
  return unambiguous ? zhOne(len, timeFx(hm(h, m))) : undefined;
}

function zhPhrase(rest: string, today: Ymd): ZhFound {
  return zhRepeat(rest) ?? zhPeriodTime(rest, today) ?? zhDay(rest, today) ?? zhWeek(rest, today) ?? zhLater(rest, today) ?? zhBareTime(rest);
}

/** All Chinese phrases in `word`, left to right (UTF-16 offsets). */
function zhScan(word: string, today: Ymd): ZhHit[] {
  const out: ZhHit[] = [];
  let at = 0;
  while (at < word.length) {
    const cp = word.codePointAt(at) ?? 0;
    const step = cp > 0xffff ? 2 : 1;
    const first = word.slice(at, at + step);
    const prev = at > 0 ? word.charAt(at - 1) : undefined;
    const found = blocked(first, prev) ? undefined : zhPhrase(word.slice(at), today);
    if (found) {
      out.push({ start: at, end: at + found[0], effects: found[1] });
      at += found[0];
    } else at += step;
  }
  return out;
}

/* ------------------------------------------------------------------- tokens */

/** Rust's `char::is_whitespace`, so both sides split the line identically. */
const WHITESPACE = /[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const QUOTES = '"“”';

interface Token {
  /** As read: quote marks dropped. */
  text: string;
  /** UTF-16 span in the input, quotes included. */
  start: number;
  end: number;
  leadQuote: boolean;
  hasQuote: boolean;
}

function tokenize(input: string): Token[] {
  const out: Token[] = [];
  let cur: Token = { text: '', start: 0, end: 0, leadQuote: false, hasQuote: false };
  let quoted = false;
  let at = 0;
  for (const c of input) {
    const next = at + c.length;
    if (WHITESPACE.test(c) && !quoted) {
      if (cur.text) out.push(cur);
      cur = { text: '', start: next, end: next, leadQuote: false, hasQuote: false };
    } else {
      if (QUOTES.includes(c)) {
        quoted = !quoted;
        cur = { ...cur, hasQuote: true, leadQuote: cur.leadQuote || cur.end === cur.start };
      } else cur = { ...cur, text: cur.text + c };
      cur = { ...cur, end: next };
    }
    at = next;
  }
  if (cur.text) out.push(cur);
  return out;
}

/** Full-width forms typed under a Chinese IME are treated as their ASCII marker. */
function normaliseMarker(tok: string): string {
  const map: Record<string, string> = { '＃': '#', '！': '!', '＠': '@', '＾': '^', '＞': '>' };
  const first = tok.charAt(0);
  return map[first] ? map[first] + tok.slice(1) : tok;
}

/** `>kind` words and the kind each one means. */
const KIND_WORDS: Readonly<Record<string, Kind>> = {
  task: 'task',
  deadline: 'deadline',
  due: 'deadline',
  note: 'note',
  reading: 'reading',
  read: 'reading',
  paper: 'reading',
  event: 'event',
  meeting: 'event',
};

function priorityOf(text: string): Priority | undefined {
  const lower = text.toLowerCase();
  if (['!high', '!h', '!!', '!！', 'p1'].includes(lower)) return 'high';
  if (['!low', '!l', 'p3'].includes(lower)) return 'low';
  return lower === 'p2' ? 'normal' : undefined;
}

/** `@` words: `today`/`tomorrow`/`nextweek` (and short forms), or an absolute date, optionally with a time (`@\"2026-10-15 10:00\"`). */
function atDate(word: string, today: Ymd): [Ymd, Hm | undefined] | undefined {
  const w = word.toLowerCase();
  const offset = w === 'today' || w === 'tod' ? 0 : w === 'tomorrow' || w === 'tom' || w === 'tmr' ? 1 : w === 'nextweek' ? 7 : undefined;
  if (offset !== undefined) {
    const d = plusDays(today, offset);
    return d && [d, undefined];
  }
  const m = /^([0-9]{4})[-/]([0-9]{1,2})[-/]([0-9]{1,2})(?:[t ]([0-9]{1,2}):([0-9]{2})(?::[0-9]{2})?)?$/.exec(w);
  const d = m ? makeDate(Number(m[1]), Number(m[2]), Number(m[3])) : undefined;
  if (!m || !d) return undefined;
  if (m[4] === undefined) return [d, undefined];
  const t = hm(Number(m[4]), Number(m[5]));
  return t && [d, t];
}

/** An arXiv identifier from a bare id or an arxiv.org URL (as `core/capture.rs`). */
function arxivId(tok: string): string | undefined {
  const m = /(?:arxiv\.org\/(?:abs|pdf)\/|arxiv:)?(\d{4}\.\d{4,5})(v\d+)?(?:\.pdf)?$/i.exec(tok);
  if (!m) return undefined;
  const isBare = !tok.includes('/') && !tok.includes(':');
  return isBare || /arxiv/i.test(tok) ? m[1] : undefined;
}
function doiOf(tok: string): string | undefined {
  const m = /(10\.\d{4,9}\/[^\s\])>]+)/i.exec(tok);
  return m?.[1]?.replace(/[.,;]+$/, '');
}

/* ------------------------------------------------------------------- parser */

/** One `[start, end)` UTF-16 range of the input. */
export type Span = readonly [number, number];

export type PartKind = 'tag' | 'priority' | 'due' | 'place' | 'type' | 'repeat' | 'paper';

/** A recognised part of the capture line: what it is, what it means, and where it was typed. */
export interface CapturePart {
  kind: PartKind;
  /** `lab`, `high`, `2026-10-15 09:00` (or `2026-10-15` without a time), `Lab 302`, `note`, `weekly on mon`, `arXiv 2401.12345`. */
  value: string;
  /** Where in the input it was typed; removing these removes the part. */
  spans: readonly Span[];
}

/** The line as `core/capture.rs` reads it, plus the parts for chips. */
export interface CaptureLine {
  /** The title the backend writes (quote marks and recognised parts removed). */
  title: string;
  tags: string[];
  priority: Priority;
  /** The line names a priority (`p2` names `normal`). */
  prioritySet: boolean;
  /** With the backend's rule: a task with a due date is a deadline. */
  kind: Kind;
  /** The last `>kind` marker, if any. */
  explicitKind?: Kind;
  /** `YYYY-MM-DD HH:MM`; 23:59 when no time was given. */
  due?: string;
  /** The due time was given (or comes from `tonight` or a repeat). */
  dueHasTime: boolean;
  /** A rule in the `core/recur.rs` grammar. */
  repeat?: string;
  location?: string;
  arxiv?: string;
  doi?: string;
  parts: CapturePart[];
}

interface Hit {
  pos: readonly [number, number];
  effects: Effect[];
  spans: Span[];
  /** What was typed, for `describeCapture`. */
  source: string;
}

interface Event {
  pos: readonly [number, number];
  kind: PartKind;
  value: string;
  span: Span;
}

interface State {
  title: (string | undefined)[];
  /** Like `title`, but arXiv ids and DOIs kept (the form fields keep them for the backend). */
  paperTitle: (string | undefined)[];
  slots: [number, string | undefined][];
  hits: Hit[];
  events: Event[];
  tags: string[];
  priority?: Priority;
  location?: string;
  kind: Kind;
  explicitKind?: Kind;
  arxiv?: string;
  doi?: string;
}

/** Returns true if the token was a marker (it then adds nothing to the title). */
function readMarker(s: State, i: number, tok: Token, today: Ymd): boolean {
  const text = normaliseMarker(tok.text);
  const rest = text.slice(1);
  const marker = text.charAt(0);
  const span: Span = [tok.start, tok.end];
  const event = (kind: PartKind, value: string): true => {
    s.events.push({ pos: [i, 0], kind, value, span });
    return true;
  };
  if (marker === '#' && rest) {
    s.tags.push(rest);
    return event('tag', rest);
  }
  const p = priorityOf(text);
  if (p) {
    s.priority = p;
    return event('priority', p);
  }
  if (marker === '^' && rest) {
    s.location = rest;
    return event('place', rest);
  }
  const kind = marker === '>' ? own(KIND_WORDS, rest.toLowerCase()) : undefined;
  if (kind) {
    s.kind = kind;
    s.explicitKind = kind;
    return event('type', kind);
  }
  const at = marker === '@' ? atDate(rest, today) : undefined;
  if (at) {
    const fx: Effect[] = [{ type: 'date', date: at[0] }];
    if (at[1] && !(at[1].h === END_OF_DAY.h && at[1].m === END_OF_DAY.m)) fx.push({ type: 'time', time: at[1] });
    s.hits.push({ pos: [i, 0], effects: fx, spans: [span], source: rest });
    return true;
  }
  const arxiv = arxivId(text);
  const doi = arxiv ? undefined : doiOf(text);
  if (arxiv || doi) {
    if (arxiv) s.arxiv = arxiv;
    else s.doi = doi;
    s.kind = 'reading';
    s.paperTitle[i] = tok.text;
    return event('paper', arxiv ? `arXiv ${arxiv}` : `DOI ${doi}`);
  }
  return false;
}

function readToken(s: State, i: number, tok: Token, today: Ymd): void {
  const literal = (text: string): void => {
    s.title[i] = text;
    s.paperTitle[i] = text;
    s.slots.push([i, undefined]);
  };
  if (tok.text.startsWith('\\') && tok.text.length > 1) return literal(tok.text.slice(1));
  if (tok.leadQuote) return literal(tok.text);
  if (readMarker(s, i, tok, today)) return;
  if (tok.hasQuote) return literal(tok.text);
  if (hasCjk(tok.text)) {
    const found = zhScan(tok.text, today);
    for (const h of found) {
      const span: Span = [tok.start + h.start, tok.start + h.end];
      s.hits.push({ pos: [i, h.start], effects: h.effects, spans: [span], source: tok.text.slice(h.start, h.end) });
    }
    const rest = leftover(tok.text, found);
    if (rest !== undefined) literal(rest);
    return;
  }
  s.title[i] = tok.text;
  s.paperTitle[i] = tok.text;
  s.slots.push([i, enNorm(tok.text)]);
}

function phraseEndingAt(words: readonly (string | undefined)[], today: Ymd): [number, EnHit] | undefined {
  const end = words.length;
  for (let start = Math.max(0, end - MAX_WORDS); start < end; start += 1) {
    const h = longestAt(words, start, today, false);
    if (h && start + h.len === end) return [start, h];
  }
  return undefined;
}

/** Plain English phrases: the run that ends the line (weak ones count), then strong ones before it. */
function readEnglish(s: State, tokens: readonly Token[], today: Ymd): void {
  const words = s.slots.map(([, w]) => w);
  const taken = words.map(() => false);
  const tokenOf = (k: number): number => s.slots[k]?.[0] ?? 0;
  const record = (start: number, stop: number, connector: number | undefined, effects: Effect[]): void => {
    const ks = [...(connector === undefined ? [] : [connector]), ...Array.from({ length: stop - start }, (_, n) => start + n)];
    ks.forEach((k) => (taken[k] = true));
    const spans = ks.map((k): Span => {
      const t = tokens[tokenOf(k)];
      return [t?.start ?? 0, t?.end ?? 0];
    });
    const source = Array.from({ length: stop - start }, (_, n) => tokens[tokenOf(start + n)]?.text ?? '').join(' ');
    s.hits.push({ pos: [tokenOf(start), 0], effects, spans, source });
  };
  let end = words.length;
  for (let found = phraseEndingAt(words.slice(0, end), today); found; found = phraseEndingAt(words.slice(0, end), today)) {
    const [start, hit] = found;
    const connector = start > 0 && isConnector(words[start - 1]) ? start - 1 : undefined;
    record(start, end, connector, hit.effects);
    end = connector ?? start;
  }
  const head = words.slice(0, end);
  for (let j = 0; j < end; ) {
    const hit = longestAt(head, j, today, true);
    if (!hit) {
      j += 1;
      continue;
    }
    const connector = j > 0 && !taken[j - 1] && isConnector(words[j - 1]) ? j - 1 : undefined;
    record(j, j + hit.len, connector, hit.effects);
    j += hit.len;
  }
  taken.forEach((t, k) => {
    if (!t) return;
    s.title[tokenOf(k)] = undefined;
    s.paperTitle[tokenOf(k)] = undefined;
  });
}

const RULE_RE = /^(daily|weekdays|weekly on (mon|tue|wed|thu|fri|sat|sun)|monthly on ([0-9]{1,2})|yearly on ([0-9]{2})-([0-9]{2}))(?: at ([0-9]{2}):([0-9]{2}))?$/;

/** The first occurrence of a rule this parser writes, strictly after `now` (as `core/recur.rs`). */
function nextOccurrence(rule: string, now: Date): [Ymd, Hm] | undefined {
  const r = RULE_RE.exec(rule);
  if (!r || r[1] === undefined) return undefined;
  const at = r[6] !== undefined ? hm(Number(r[6]), Number(r[7])) : hm(9, 0);
  if (!at) return undefined;
  const lastDay = (x: Ymd): number => [31, 30, 29, 28].find((d) => makeDate(x.y, x.m, d)) ?? 28;
  const matches = (x: Ymd): boolean => {
    if (r[1] === 'daily') return true;
    if (r[1] === 'weekdays') return mondayIndex(x) < 5;
    if (r[2] !== undefined) return DAY_CODES[mondayIndex(x)] === r[2];
    if (r[3] !== undefined) return x.d === Math.min(Number(r[3]), lastDay(x));
    return x.m === Number(r[4]) && x.d === Math.min(Number(r[5]), lastDay(x));
  };
  const after = naiveNow(now);
  let date: Ymd | undefined = ymdOf(now);
  for (let n = 0; n < 366 * 4 && date; n += 1) {
    if (matches(date) && naiveAt(date, at) > after) return [date, at];
    date = ymdAt(msOf(date) + DAY_MS);
  }
  return undefined;
}

interface Resolved {
  due?: [Ymd, Hm];
  hasTime: boolean;
  repeat?: string;
  dateHit?: Hit;
  timeHit?: Hit;
}

/** The last date and the last time win, separately; a repeat takes the time and, without a date, starts at its first occurrence. */
function resolve(hits: readonly Hit[], now: Date): Resolved {
  let date: Ymd | undefined;
  let time: Hm | undefined;
  let evening = false;
  let rule: string | undefined;
  let dateHit: Hit | undefined;
  let timeHit: Hit | undefined;
  for (const h of hits) {
    for (const e of h.effects) {
      if (e.type === 'date' || e.type === 'evening') {
        date = e.date;
        evening = e.type === 'evening';
        dateHit = h;
      } else if (e.type === 'time') {
        time = e.time;
        timeHit = h;
      } else rule = e.rule;
    }
  }
  const at = time ?? (evening ? EVENING : undefined);
  if (rule !== undefined) {
    const repeat = at ? `${rule} at ${fmtTime(at)}` : rule;
    const due: [Ymd, Hm] | undefined = date ? [date, at ?? END_OF_DAY] : nextOccurrence(repeat, now);
    return { due, hasTime: !date || at !== undefined, repeat, dateHit, timeHit };
  }
  if (date) return { due: [date, at ?? END_OF_DAY], hasTime: at !== undefined, dateHit, timeHit };
  if (!at) return { hasTime: false };
  const today = ymdOf(now);
  const day = naiveAt(today, at) > naiveNow(now) ? today : plusDays(today, 1);
  return { due: day && [day, at], hasTime: true, timeHit };
}

const sortByPos = <T extends { pos: readonly [number, number] }>(xs: readonly T[]): T[] =>
  [...xs].sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1]);

/** Tags in order, then one part per single-valued kind, placed where it first appeared (the last value wins). */
function buildParts(s: State, hits: readonly Hit[], r: Resolved, dueValue: string | undefined): CapturePart[] {
  const tags: CapturePart[] = [];
  const single = new Map<PartKind, CapturePart>();
  const set = (kind: PartKind, value: string, spans: readonly Span[]): void => {
    const old = single.get(kind);
    single.set(kind, { kind, value, spans: [...(old?.spans ?? []), ...spans] });
  };
  const items = sortByPos([...s.events.map((e) => ({ pos: e.pos, event: e as Event | undefined, hit: undefined as Hit | undefined })), ...hits.map((h) => ({ pos: h.pos, event: undefined, hit: h }))]);
  for (const { event, hit } of items) {
    if (event?.kind === 'tag') tags.push({ kind: 'tag', value: event.value, spans: [event.span] });
    else if (event) set(event.kind, event.value, [event.span]);
    else if (hit) {
      const isRepeat = hit.effects.some((e) => e.type === 'repeat');
      const isDue = hit.effects.some((e) => e.type !== 'repeat');
      if (isRepeat && r.repeat) set('repeat', r.repeat, hit.spans);
      if ((isDue || (isRepeat && !r.dateHit)) && dueValue) set('due', dueValue, hit.spans);
    }
  }
  return [...tags, ...single.values()];
}

/** A read line plus what only the hint needs: the title without the arXiv/DOI fallback and with papers kept, and what was typed for the winning date and time. */
interface ReadLine {
  line: CaptureLine;
  ownTitle: string;
  paperTitle: string;
  dateSource?: string;
  timeSource?: string;
}

function readLine(text: string, now: Date): ReadLine {
  const today = ymdOf(now);
  const tokens = tokenize(text);
  const s: State = { title: tokens.map(() => undefined), paperTitle: tokens.map(() => undefined), slots: [], hits: [], events: [], tags: [], kind: 'task' };
  tokens.forEach((tok, i) => readToken(s, i, tok, today));
  readEnglish(s, tokens, today);
  const hits = sortByPos(s.hits);
  const r = resolve(hits, now);
  const due = r.due ? `${fmtDate(r.due[0])} ${fmtTime(r.due[1])}` : undefined;
  const dueValue = due && r.due ? (r.hasTime ? due : fmtDate(r.due[0])) : undefined;
  const join = (xs: readonly (string | undefined)[]): string =>
    xs
      .filter((x): x is string => x !== undefined)
      .join(' ')
      .trim();
  const ownTitle = join(s.title);
  const line: CaptureLine = {
    title: ownTitle || (s.arxiv ? `arXiv ${s.arxiv}` : (s.doi ?? '')),
    tags: s.tags,
    priority: s.priority ?? 'normal',
    prioritySet: s.priority !== undefined,
    kind: due && s.kind === 'task' ? 'deadline' : s.kind,
    ...(s.explicitKind ? { explicitKind: s.explicitKind } : {}),
    ...(due ? { due } : {}),
    dueHasTime: r.hasTime,
    ...(r.repeat ? { repeat: r.repeat } : {}),
    ...(s.location !== undefined ? { location: s.location } : {}),
    ...(s.arxiv ? { arxiv: s.arxiv } : {}),
    ...(s.doi ? { doi: s.doi } : {}),
    parts: buildParts(s, hits, r, dueValue),
  };
  const timeSource = r.timeHit === r.dateHit ? undefined : r.timeHit?.source;
  return { line, ownTitle, paperTitle: join(s.paperTitle), dateSource: r.dateHit?.source, timeSource };
}

/** Read a capture line exactly as `core/capture.rs` does, with the parts it found. */
export function parseCaptureLine(text: string, now: Date = new Date()): CaptureLine {
  return readLine(text, now).line;
}

/* -------------------------------------------------------------- public API */

/** Every part the backend will read, with spans, the `repeat` part included. */
export function captureParts(text: string, now: Date = new Date()): CapturePart[] {
  return parseCaptureLine(text, now).parts;
}

export type ChipKind = 'tag' | 'priority' | 'due' | 'place' | 'type';

/** A recognised part of the capture line, shown as a removable chip. */
export interface CaptureChip {
  kind: ChipKind;
  /** What the chip says: `lab`, `high`, `2026-10-15 09:00`, `Lab 302`, `note`. */
  value: string;
  /** Indices of the whitespace-separated tokens it came from. */
  tokens: readonly number[];
  /** Where in the input it was typed (see `removeChip`). */
  spans: readonly Span[];
}

const CHIP_KINDS: ReadonlySet<PartKind> = new Set<PartKind>(['tag', 'priority', 'due', 'place', 'type']);

/**
 * The parts of a capture line the backend will read, by the same rules as
 * `core/capture.rs`; the last date, time, priority, place and type win. A
 * repeat shows here as the due date of its first occurrence; `captureParts`
 * also returns the repeat itself.
 */
export function captureChips(text: string, now: Date = new Date()): CaptureChip[] {
  const tokens = tokenize(text);
  const tokenIndices = (spans: readonly Span[]): number[] =>
    tokens.flatMap((t, i) => (spans.some(([a, b]) => a < t.end && t.start < b) ? [i] : []));
  return captureParts(text, now)
    .filter((p) => CHIP_KINDS.has(p.kind))
    .map((p) => ({ kind: p.kind as ChipKind, value: p.value, tokens: tokenIndices(p.spans), spans: p.spans }));
}

/** `text` without the spans of `part`; whitespace where a word was removed is single-spaced. */
export function removeChip(text: string, part: Pick<CapturePart, 'spans'>): string {
  const spans = [...part.spans].sort((a, b) => a[0] - b[0]);
  const pieces: string[] = [];
  let at = 0;
  for (const [start, end] of spans) {
    if (start < at) {
      at = Math.max(at, end);
      continue;
    }
    pieces.push(text.slice(at, start));
    at = end;
  }
  pieces.push(text.slice(at));
  const joinAtCut = (left: string, right: string): string => {
    const spaced = /\s$/.test(left) || /^\s/.test(right);
    const [l, r] = [left.trimEnd(), right.trimStart()];
    if (!spaced) return l + r;
    if (!l) return r;
    return r ? `${l} ${r}` : `${l} `;
  };
  return pieces.reduce(joinAtCut).trim();
}

/**
 * A one-line preview of how the backend will interpret the capture text,
 * e.g. `Check coil · #lab · high · due tomorrow 09:30 · @ Lab 302`.
 */
export function describeCapture(input: string, now: Date = new Date()): string {
  const { line, ownTitle, dateSource, timeSource } = readLine(input, now);
  const paper = line.arxiv ? `arXiv ${line.arxiv}` : line.doi ? `DOI ${line.doi}` : undefined;
  const parts: string[] = [];
  if (ownTitle) parts.push(ownTitle);
  else if (paper) parts.push(paper);
  if (line.explicitKind) parts.push(line.explicitKind);
  if (line.tags.length) parts.push(line.tags.map((t) => `#${t}`).join(' '));
  if (line.prioritySet) parts.push(line.priority);
  const when = [dateSource, timeSource].filter(Boolean).join(' ');
  if (when && (dateSource || !line.repeat)) parts.push(`due ${when}`);
  if (line.repeat) parts.push(`repeat ${line.repeat}`);
  if (line.location) parts.push(`@ ${line.location}`);
  if (paper && ownTitle) parts.push(paper);
  return parts.join(' · ');
}

/** `today` / `tomorrow` / `nextweek` (and short forms) or `YYYY-MM-DD` / `YYYY/MM/DD` as `YYYY-MM-DD`; `undefined` if not a real date. */
export function resolveCaptureDate(word: string, now: Date = new Date()): string | undefined {
  if (!/^[a-z]+$/i.test(word) && !/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(word)) return undefined;
  const at = atDate(word, ymdOf(now));
  return at ? fmtDate(at[0]) : undefined;
}

/**
 * The capture line as form fields, read as `core/capture.rs` reads it. Date
 * words resolve against `now`; a due date without a time is `YYYY-MM-DD`.
 * arXiv ids and DOIs stay in the title, where the backend finds them. Only
 * the fields the line sets are present.
 */
export function parseCapture(text: string, now: Date = new Date()): Partial<TipEdit> & { title: string } {
  const { line, paperTitle } = readLine(text, now);
  const out: Partial<TipEdit> = {};
  if (line.prioritySet) out.priority = line.priority;
  if (line.location !== undefined) out.location = line.location;
  if (line.explicitKind) out.kind = line.explicitKind;
  if (line.due) out.due = line.dueHasTime ? line.due : line.due.slice(0, 10);
  if (line.repeat) out.repeat = line.repeat;
  const tags = [...new Set(line.tags)];
  if (tags.length) out.tags = tags;
  return { ...out, title: paperTitle };
}
