/** The quick-capture parser proper (mirror of `core/capture.rs`). Split out of `capture-hint.ts`; public API in `capture-hint.ts`. */
import type { Kind, Priority } from '../types';
import { DAY_CODES, DAY_MS, END_OF_DAY, EVENING, everyRule, fmtDate, fmtTime, hm, makeDate, mondayIndex, msOf, naiveAt, naiveNow, own, plusDays, ymdAt, ymdOf } from './capture-calendar';
import type { Effect, EveryUnit, Hm, Ymd } from './capture-calendar';
import { MAX_WORDS, TITLE_RUN, enNorm, isConnector, isLabelNoun, isSlashWord, isTitleCased, longestAt } from './capture-words-en';
import type { EnHit } from './capture-words-en';
import { hasCjk, leftover, zhScan } from './capture-words-zh';
import { KIND_WORDS, arxivId, atDate, doiOf, normaliseMarker, priorityOf, tokenize } from './capture-tokens';
import type { Token } from './capture-tokens';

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

/**
 * The phrase `[start, end)` that ends the line is title text after all: a
 * bare `n/m` after a label noun (`Room 1/13`), or a Title-Cased run of
 * `TITLE_RUN` words or more that ends with the phrase (`Watch The Day After
 * Tomorrow`; not `Call Mom Tomorrow`).
 */
function endIsTitle(words: readonly (string | undefined)[], cased: readonly boolean[], start: number, end: number): boolean {
  if (end - start === 1 && isSlashWord(words[start]) && start > 0 && isLabelNoun(words[start - 1])) return true;
  for (let k = start; k < end; k += 1) if (!cased[k]) return false;
  let run = 0;
  for (let k = end - 1; k >= 0 && cased[k] && words[k] !== undefined; k -= 1) run += 1;
  return run >= TITLE_RUN;
}

/**
 * Plain English phrases, read only where a date belongs: the run of phrases
 * that ends the line (weak ones count; markers are not words, so a trailing
 * `#tag` or `!high` does not hide the end), then the run of strong phrases
 * that starts it. A phrase in the middle, with title words after it, stays in
 * the title (`Fix the 10:30 bug`), except a clock time introduced by `at`
 * (`Meet Sam at 17:00 about budget`). `at` / `on` / `by` just before a phrase go with it.
 */
function readEnglish(s: State, tokens: readonly Token[], today: Ymd): void {
  const words = s.slots.map(([, w]) => w);
  const cased = s.slots.map(([i, w]) => w !== undefined && isTitleCased(tokens[i]?.text ?? ''));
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
    if (endIsTitle(words, cased, start, end)) break;
    const connector = start > 0 && isConnector(words[start - 1]) ? start - 1 : undefined;
    record(start, end, connector, hit.effects);
    end = connector ?? start;
  }
  const head = words.slice(0, end);
  for (let j = readLeading(head, today, record); j < end; ) {
    const clock = atClock(head, j, today);
    if (!clock) {
      j += 1;
      continue;
    }
    const [start, hit] = clock;
    record(start, start + hit.len, start > j ? j : undefined, hit.effects);
    j = start + hit.len;
  }
  taken.forEach((t, k) => {
    if (!t) return;
    s.title[tokenOf(k)] = undefined;
    s.paperTitle[tokenOf(k)] = undefined;
  });
}

/**
 * In the middle of the line: a strong clock time right after the `at` at word
 * `j`, as [first word of the phrase, hit]. The reading that covers more
 * words wins (`at 10:30 pm` is 22:30); on a tie the `at` phrase itself, so
 * `at 5:30` is 17:30, as at the end of a line.
 */
function atClock(words: readonly (string | undefined)[], j: number, today: Ymd): [number, EnHit] | undefined {
  if (words[j] !== 'at') return undefined;
  const clock = (h: EnHit | undefined): h is EnHit => h !== undefined && h.effects.every((e) => e.type === 'time');
  const found = longestAt(words, j, today, true);
  const phrase = clock(found) && found.len > 1 ? found : undefined;
  const after = longestAt(words, j + 1, today, true);
  const next = clock(after) ? after : undefined;
  if (next && (!phrase || next.len + 1 > phrase.len)) return [j + 1, next];
  return phrase ? [j, phrase] : undefined;
}

/** The run of strong phrases that starts the line (`tomorrow 9am call mum`, `at 9am call mum`); returns where it stops. */
function readLeading(head: readonly (string | undefined)[], today: Ymd, record: (start: number, stop: number, connector: number | undefined, effects: Effect[]) => void): number {
  let j = 0;
  while (j < head.length) {
    const afterConnector = isConnector(head[j]) ? longestAt(head, j + 1, today, true) : undefined;
    const hit = afterConnector ?? longestAt(head, j, today, true);
    if (!hit) return j;
    const start = afterConnector ? j + 1 : j;
    record(start, start + hit.len, afterConnector ? j : undefined, hit.effects);
    j = start + hit.len;
  }
  return j;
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

/**
 * The last date and the last time win, separately; a repeat takes the time
 * and, without a date, starts at its first occurrence. `every <unit>` takes
 * its day from the date (else today).
 */
function resolve(hits: readonly Hit[], now: Date): Resolved {
  let date: Ymd | undefined;
  let time: Hm | undefined;
  let evening = false;
  let rule: string | { every: EveryUnit } | undefined;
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
      } else rule = e.type === 'repeat' ? e.rule : { every: e.unit };
    }
  }
  const at = time ?? (evening ? EVENING : undefined);
  const ruleText = typeof rule === 'object' ? everyRule(rule.every, date ?? ymdOf(now)) : rule;
  if (ruleText !== undefined) {
    const repeat = at ? `${ruleText} at ${fmtTime(at)}` : ruleText;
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
      const isRepeat = hit.effects.some((e) => e.type === 'repeat' || e.type === 'repeatEvery');
      const isDue = hit.effects.some((e) => e.type !== 'repeat' && e.type !== 'repeatEvery');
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

export function readLine(text: string, now: Date): ReadLine {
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
