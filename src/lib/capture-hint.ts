/**
 * Syntax hint and parser for the quick-capture bar: a line-by-line mirror of
 * `core/capture.rs` and `core/plainword` (en + zh), held to the same
 * `capture-vectors.json`. The rules for when a plain word counts are in
 * docs/TIP-FORMAT.md. Pure functions; `now` is always a parameter.
 */
import type { TipEdit } from '../types';
import { fmtDate, ymdOf } from './capture-calendar';
import { atDate, tokenize } from './capture-tokens';
import { parseCaptureLine, readLine } from './capture-parse';
import type { CapturePart, PartKind, Span } from './capture-parse';
export type { CaptureLine, CapturePart, PartKind, Span } from './capture-parse';
export { parseCaptureLine } from './capture-parse';

export const CAPTURE_HINT = '#tag  !high/p1  @2026-10-15 09:00  tomorrow 5pm  every monday  明天下午3点  ^"Lab 302"  >note  arXiv/DOI';

export const CAPTURE_PLACEHOLDER = 'What next?';

/* -------------------------------------------------------------- public API */

/** Every part the backend will read, with spans, the `repeat` part included. */
export function captureParts(text: string, now: Date = new Date()): CapturePart[] {
  return parseCaptureLine(text, now).parts;
}

export type ChipKind = 'tag' | 'priority' | 'due' | 'repeat' | 'place' | 'type';

/** A recognised part of the capture line, shown as a removable chip. */
export interface CaptureChip {
  kind: ChipKind;
  /** What the chip says: `lab`, `high`, `2026-10-15 09:00`, `weekdays at 09:30`, `Lab 302`, `note`. */
  value: string;
  /** Indices of the whitespace-separated tokens it came from. */
  tokens: readonly number[];
  /** Where in the input it was typed (see `removeChip`). */
  spans: readonly Span[];
  /** A repeat chip without a typed date: the due date of its first occurrence. */
  first?: string;
}

const CHIP_KINDS: ReadonlySet<PartKind> = new Set<PartKind>(['tag', 'priority', 'due', 'repeat', 'place', 'type']);

const covers = (outer: readonly Span[], inner: readonly Span[]): boolean => inner.every(([a, b]) => outer.some(([c, d]) => c <= a && b <= d));

/**
 * A repeat whose due date only comes from the repeat (no date typed) is one
 * chip: the repeat, carrying the first occurrence and the due's spans, so
 * removing it takes the repeat's time too. A typed date stays its own chip.
 */
type FoldedPart = CapturePart & { first?: string };

function foldRepeat(parts: readonly CapturePart[]): FoldedPart[] {
  const repeat = parts.find((p) => p.kind === 'repeat');
  const due = parts.find((p) => p.kind === 'due');
  if (!repeat || !due || !covers(due.spans, repeat.spans)) return [...parts];
  return parts.flatMap((p): FoldedPart[] => (p === due ? [] : p === repeat ? [{ ...repeat, spans: due.spans, first: due.value }] : [p]));
}

/**
 * The parts of a capture line the backend will read, by the same rules as
 * `core/capture.rs`; the last date, time, priority, place and type win. A
 * repeat is its own chip; see `foldRepeat` for how it meets the due date.
 */
export function captureChips(text: string, now: Date = new Date()): CaptureChip[] {
  const tokens = tokenize(text);
  const tokenIndices = (spans: readonly Span[]): number[] =>
    tokens.flatMap((t, i) => (spans.some(([a, b]) => a < t.end && t.start < b) ? [i] : []));
  return foldRepeat(captureParts(text, now))
    .filter((p) => CHIP_KINDS.has(p.kind))
    .map((p) => ({ kind: p.kind as ChipKind, value: p.value, tokens: tokenIndices(p.spans), spans: p.spans, ...(p.first ? { first: p.first } : {}) }));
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
