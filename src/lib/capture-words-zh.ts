/** Chinese plain-word phrases for quick capture (mirror of `core/plainword/zh.rs`). Split out of `capture-hint.ts`. */
import { WHITESPACE, dateFx, own, hm, inNextWeek, monthDay, monthlyFx, nextMonday, nextWeekend, plusDays, repeatFx, thisWeekend, timeFx, upcoming, weeklyFx, yearlyFx } from './capture-calendar';
import type { Effect, Ymd } from './capture-calendar';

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
export const hasCjk = (s: string): boolean => Array.from(s).some(isCjk);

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

export function leftover(word: string, hits: readonly ZhHit[]): string | undefined {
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
export function zhScan(word: string, today: Ymd): ZhHit[] {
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
