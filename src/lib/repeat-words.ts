/**
 * A `repeat` rule in human words, en + zh: `weekdays at 09:30` reads
 * "Every weekday 09:30" / "每个工作日 09:30". Reads the grammar of
 * `core/recur.rs` (and its aliases) the same way; a rule it does not read
 * gives `undefined`, so the caller can show the rule as written. The time
 * shows only when the rule names one. Pure.
 */
import type { Language } from '../types';

type Rule =
  | { type: 'daily' | 'weekdays'; at?: string }
  | { type: 'weekly'; days: number[]; at?: string }
  | { type: 'monthly'; day: number; at?: string }
  | { type: 'yearly'; month: number; day: number; at?: string };

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const EN_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ZH_DAYS = ['一', '二', '三', '四', '五', '六', '日'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Days per month in a leap year, as `recur.rs` checks `yearly` against 2024. */
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const pad2 = (n: number): string => String(n).padStart(2, '0');

function parseTime(text: string): string | undefined {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (!m) return undefined;
  const [h, min, s] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  return h < 24 && min < 60 && s < 60 ? `${pad2(h)}:${pad2(min)}` : undefined;
}

function parseDays(text: string): number[] | undefined {
  const days = text.split(',').map((d) => DAY_KEYS.indexOf(d.trim().replace(/s+$/, '').slice(0, 3) as (typeof DAY_KEYS)[number]));
  if (days.some((d) => d < 0)) return undefined;
  return [...new Set(days)].sort((a, b) => a - b);
}

function parseMonthDay(text: string): Omit<Extract<Rule, { type: 'yearly' }>, 'type'> | undefined {
  const m = /^(\d+)-(\d+)$/.exec(text);
  if (!m) return undefined;
  const [month, day] = [Number(m[1]), Number(m[2])];
  return month >= 1 && month <= 12 && day >= 1 && day <= (MONTH_DAYS[month - 1] ?? 0) ? { month, day } : undefined;
}

function parseSpec(words: readonly string[], at: string | undefined): Rule | undefined {
  const spec = words.join(' ');
  if (spec === 'daily' || spec === 'every day') return { type: 'daily', at };
  if (spec === 'weekdays' || spec === 'every weekday') return { type: 'weekdays', at };
  const last = words[words.length - 1] ?? '';
  const lead = words.slice(0, -1).join(' ');
  if (lead === 'weekly on' || lead === 'every' || lead === 'every week on') {
    const days = parseDays(last);
    return days ? { type: 'weekly', days, at } : undefined;
  }
  if (lead === 'monthly on' || lead === 'every month on') {
    const day = /^\d+$/.test(last.replace(/[sthndr]+$/, '')) ? Number(last.replace(/[sthndr]+$/, '')) : NaN;
    return day >= 1 && day <= 31 ? { type: 'monthly', day, at } : undefined;
  }
  if (lead === 'yearly on' || lead === 'every year on') {
    const md = parseMonthDay(last);
    return md ? { type: 'yearly', ...md, at } : undefined;
  }
  return undefined;
}

function parseRule(rule: string): Rule | undefined {
  const text = rule.trim().toLowerCase();
  const cut = text.indexOf(' at ');
  const spec = cut < 0 ? text : text.slice(0, cut);
  const at = cut < 0 ? undefined : parseTime(text.slice(cut + 4).trim());
  if (cut >= 0 && !at) return undefined;
  return parseSpec(spec.split(/\s+/).filter(Boolean), at);
}

const ordinal = (n: number): string => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};

function enWords(r: Rule): string {
  switch (r.type) {
    case 'daily':
      return 'Every day';
    case 'weekdays':
      return 'Every weekday';
    case 'weekly':
      return r.days.length === 1 ? `Every ${EN_DAYS[r.days[0] ?? 0]}` : `Every ${r.days.map((d) => (EN_DAYS[d] ?? '').slice(0, 3)).join(', ')}`;
    case 'monthly':
      return `Every month on the ${ordinal(r.day)}`;
    case 'yearly':
      return `Every year on ${EN_MONTHS[r.month - 1]} ${r.day}`;
  }
}

function zhWords(r: Rule): string {
  switch (r.type) {
    case 'daily':
      return '每天';
    case 'weekdays':
      return '每个工作日';
    case 'weekly':
      return `每${r.days.map((d) => `周${ZH_DAYS[d]}`).join('、')}`;
    case 'monthly':
      return `每月${r.day}日`;
    case 'yearly':
      return `每年${r.month}月${r.day}日`;
  }
}

/** `rule` in words for `lang`, or `undefined` if the rule does not read. */
export function repeatWords(rule: string, lang: Language): string | undefined {
  const r = parseRule(rule);
  if (!r) return undefined;
  const words = lang === 'zh' ? zhWords(r) : enWords(r);
  return r.at ? `${words} ${r.at}` : words;
}
