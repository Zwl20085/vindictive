/** Tokens, markers, arXiv ids and DOIs of the quick-capture line (mirror of `core/capture.rs`). Split out of `capture-hint.ts`. */
import type { Kind, Priority } from '../types';
import { WHITESPACE, hm, makeDate, plusDays } from './capture-calendar';
import type { Hm, Ymd } from './capture-calendar';

/* ------------------------------------------------------------------- tokens */

const QUOTES = '"“”';

export interface Token {
  /** As read: quote marks dropped. */
  text: string;
  /** UTF-16 span in the input, quotes included. */
  start: number;
  end: number;
  leadQuote: boolean;
  hasQuote: boolean;
}

export function tokenize(input: string): Token[] {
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
export function normaliseMarker(tok: string): string {
  const map: Record<string, string> = { '＃': '#', '！': '!', '＠': '@', '＾': '^', '＞': '>' };
  const first = tok.charAt(0);
  return map[first] ? map[first] + tok.slice(1) : tok;
}

/** `>kind` words and the kind each one means. */
export const KIND_WORDS: Readonly<Record<string, Kind>> = {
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

export function priorityOf(text: string): Priority | undefined {
  const lower = text.toLowerCase();
  if (['!high', '!h', '!!', '!！', 'p1'].includes(lower)) return 'high';
  if (['!low', '!l', 'p3'].includes(lower)) return 'low';
  return lower === 'p2' ? 'normal' : undefined;
}

/** `@` words: `today`/`tomorrow`/`nextweek` (and short forms), or an absolute date, optionally with a time (`@\"2026-10-15 10:00\"`). */
export function atDate(word: string, today: Ymd): [Ymd, Hm | undefined] | undefined {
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
export function arxivId(tok: string): string | undefined {
  const m = /(?:arxiv\.org\/(?:abs|pdf)\/|arxiv:)?(\d{4}\.\d{4,5})(v\d+)?(?:\.pdf)?$/i.exec(tok);
  if (!m) return undefined;
  const isBare = !tok.includes('/') && !tok.includes(':');
  return isBare || /arxiv/i.test(tok) ? m[1] : undefined;
}
export function doiOf(tok: string): string | undefined {
  const m = /(10\.\d{4,9}\/[^\s\])>]+)/i.exec(tok);
  return m?.[1]?.replace(/[.,;]+$/, '');
}
