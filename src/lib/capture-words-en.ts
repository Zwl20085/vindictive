/** English plain-word phrases for quick capture (mirror of `core/plainword/en.rs`). Split out of `capture-hint.ts`. */
import { dateFx, hm, own, inNextWeek, makeDate, monthDay, monthlyFx, nextMonday, nextWeekend, plusDays, repeatFx, thisWeekend, timeFx, upcoming, weeklyFx, yearlyFx } from './capture-calendar';
import type { Effect, Hm, Ymd } from './capture-calendar';

/* ------------------------------------------------------------------ English */

export const MAX_WORDS = 5;
export interface EnHit {
  len: number;
  effects: Effect[];
  strong: boolean;
}

export const enNorm = (word: string): string => word.replace(/[,.;:!?]+$/, '').toLowerCase();
export const isConnector = (w: string | undefined): boolean => w === 'at' || w === 'on' || w === 'by';

/** A Title-Cased run of at least this many words that ends the line with a date word in it is a title ("Watch The Day After Tomorrow"); three are not enough ("Call Mom Tomorrow" is read). */
export const TITLE_RUN = 4;
/** As typed, the word starts with an upper-case letter (Rust: `char::is_uppercase`). */
export const isTitleCased = (word: string): boolean => /^\p{Uppercase}/u.test(word);
/** Nouns after which a bare `n/m` is a label, not a date: `Room 1/13`, `chapter 3/14`. */
const LABEL_NOUNS: ReadonlySet<string> = new Set([
  'room', 'rm', 'bus', 'route', 'chapter', 'ch', 'section', 'sec', 'page', 'pg', 'issue', 'ticket', 'bay', 'gate', 'seat', 'row', 'table',
  'flat', 'apt', 'apartment', 'unit', 'suite', 'platform', 'building', 'bldg', 'floor', 'level', 'lab', 'office', 'house', 'no', 'number',
  'ward', 'bed', 'box', 'shelf', 'locker', 'door', 'block', 'step', 'part', 'figure', 'fig', 'question', 'q', 'exercise', 'ex', 'problem',
]);
export const isLabelNoun = (w: string | undefined): boolean => w !== undefined && LABEL_NOUNS.has(w);
const SLASH_WORD = /^[0-9]{1,2}\/[0-9]{1,2}$/;
export const isSlashWord = (w: string | undefined): boolean => w !== undefined && SLASH_WORD.test(w);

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
  if (w0 === 'every' && (w1 === 'week' || w1 === 'month' || w1 === 'year')) return weak([{ type: 'repeatEvery', unit: w1 }]);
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

export function longestAt(words: readonly (string | undefined)[], j: number, today: Ymd, strongOnly: boolean): EnHit | undefined {
  let best: EnHit | undefined;
  for (const h of enCandidates(words, j, today)) {
    if (strongOnly && !h.strong) continue;
    if (!best || h.len > best.len) best = h;
  }
  return best;
}
