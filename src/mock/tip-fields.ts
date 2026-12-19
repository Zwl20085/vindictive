/**
 * Field rules of the browser mock: the TypeScript stand-ins for
 * `core/edit.rs`, `core/capture.rs` and `core/recur.rs` (same rules, fewer
 * checks). Pure functions; the mock store lives in `backend.ts`.
 */
import type { Tip, TipEdit } from '../types';
import { parseCapture } from '../lib/capture-hint';
import { MINUTE_MS, parseNaive, toFrontmatterTime, toNaive } from '../lib/time';

/** A bare due date means the end of that day, as in `core/timeparse.rs`. */
const END_OF_DAY = 'T23:59:00';
const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const SIZES = new Set(['sm', 'md', 'wide']);

const pad2 = (n: number): string => String(n).padStart(2, '0');
export const dateOnly = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9一-鿿]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'tip'
  );
}

/** `YYYY-MM-DD` (end of day) or `YYYY-MM-DD HH:MM` as a naive timestamp. */
export function resolveDue(due: string | undefined): string | undefined {
  if (!due) return undefined;
  const at = parseNaive(/\d:\d{2}/.test(due) ? due : `${due}${END_OF_DAY}`);
  return at ? toNaive(at) : undefined;
}

/** Remind entries as timestamps: offsets (`-1d`, `-2h`, `-30m`, `-1w`) count from the due time. */
export function resolveRemind(remind: readonly string[], dueAt: string | undefined): string[] {
  const due = parseNaive(dueAt);
  const unit: Record<string, number> = { m: MINUTE_MS, h: 60 * MINUTE_MS, d: 24 * 60 * MINUTE_MS, w: 7 * 24 * 60 * MINUTE_MS };
  const out: string[] = [];
  for (const entry of remind) {
    const offset = /^([-+])(\d+)([mhdw])$/.exec(entry.trim());
    if (offset) {
      const sign = offset[1] === '-' ? -1 : 1;
      if (due) out.push(toNaive(new Date(due.getTime() + sign * Number(offset[2]) * (unit[offset[3] ?? 'm'] ?? MINUTE_MS))));
      continue;
    }
    const at = resolveDue(entry.trim());
    if (at) out.push(at);
  }
  return out;
}

/** The mock's capture parser: `parseCapture` plus the resolved timestamps; throws without a title. */
export function parseCaptureText(text: string, now = new Date()): Omit<Tip, 'id' | 'path'> {
  const parsed = parseCapture(text, now);
  if (!parsed.title) throw new Error('capture text has no title');
  return {
    title: parsed.title,
    kind: parsed.kind ?? 'task',
    priority: parsed.priority ?? 'normal',
    status: 'open',
    stage: 'todo',
    tags: parsed.tags ?? [],
    due: parsed.due ?? undefined,
    due_at: resolveDue(parsed.due ?? undefined),
    location: parsed.location ?? undefined,
    ...(parsed.repeat ? { repeat: parsed.repeat } : {}),
    body: '',
    remind_at: [],
  };
}

/** Simple stand-ins for the kind templates in `core/template.rs`. */
export const TEMPLATE_BODIES: Readonly<Record<Tip['kind'], string>> = {
  task: '## Checklist\n\n- [ ] First step\n- [ ] Second step\n',
  deadline: '## Before the deadline\n\n- [ ] Draft\n- [ ] Review\n- [ ] Submit\n',
  note: '## Notes\n\n',
  reading: '## Summary\n\n## Takeaways\n\n- \n',
  event: '## Agenda\n\n- \n\n## Bring\n\n- \n',
};

type EditedFields = Omit<Tip, 'id' | 'path' | 'status' | 'stage'>;

/** The `TipEdit` fields as tip fields, checked the way `core/edit.rs` does (fewer checks). */
export function editFields(edit: TipEdit): EditedFields {
  const title = edit.title.trim();
  if (!title) throw new Error('a tip needs a title');
  const due = edit.due?.trim() || undefined;
  const dueAt = resolveDue(due);
  if (due && !dueAt) throw new Error(`"${due}" is not a date; use YYYY-MM-DD, optionally followed by HH:MM`);
  const color = edit.color?.trim() || undefined;
  if (color && !COLOR_RE.test(color)) throw new Error(`"${color}" is not a colour; use #rrggbb`);
  const size = edit.size?.trim() || undefined;
  if (size && !SIZES.has(size)) throw new Error(`"${size}" is not a tile size; use sm, md or wide`);
  const list = (values: readonly string[]): string[] | undefined => {
    const kept = values.map((v) => v.trim()).filter(Boolean);
    return kept.length ? kept : undefined;
  };
  const remind = list(edit.remind);
  return {
    title,
    kind: edit.kind,
    priority: edit.priority,
    due,
    due_at: dueAt,
    location: edit.location?.trim() || undefined,
    tags: edit.tags,
    remind,
    remind_at: resolveRemind(remind ?? [], dueAt),
    repeat: edit.repeat?.trim() || undefined,
    links: list(edit.links),
    images: list(edit.images),
    color,
    size,
    highlight: list(edit.highlight),
    body: edit.body,
  };
}

/** `base`, else `base-2`, `base-3`… whichever is not taken yet (file names are ids). */
export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/**
 * The next occurrence of a repeating tip, one interval after its current due
 * (or after now when it has none). Only the step matters here: `daily`,
 * `weekdays`, `weekly …`, `monthly …`, `yearly …`; the real rules live in
 * `core/recur.rs`. `undefined` for a rule the mock does not know.
 */
export function nextOccurrence(repeat: string, from: Date): Date | undefined {
  const rule = repeat.trim().toLowerCase();
  const d = new Date(from.getTime());
  if (rule.startsWith('daily')) d.setDate(d.getDate() + 1);
  else if (rule.startsWith('weekdays')) {
    do d.setDate(d.getDate() + 1);
    while (d.getDay() === 0 || d.getDay() === 6);
  } else if (rule.startsWith('weekly')) d.setDate(d.getDate() + 7);
  else if (rule.startsWith('monthly')) d.setMonth(d.getMonth() + 1);
  else if (rule.startsWith('yearly')) d.setFullYear(d.getFullYear() + 1);
  else return undefined;
  return d;
}

/**
 * Done on a repeating tip rolls it forward, keeps it open and returns it to
 * `todo`; a plain tip becomes done and keeps its stage for a later reopen.
 */
export function complete(tip: Tip, now: Date): Tip {
  const current = parseNaive(tip.due_at);
  const next = tip.repeat ? nextOccurrence(tip.repeat, current ?? now) : undefined;
  // As `Tip::complete` in Rust: every finish is stamped, a rolled-forward one too.
  const done_at = toFrontmatterTime(now);
  if (!next) return { ...tip, status: 'done', done_at, snoozed_until: undefined, snoozed_until_at: undefined };
  const hadTime = !tip.due || /\d:\d{2}/.test(tip.due);
  const due = hadTime ? `${dateOnly(next)} ${pad2(next.getHours())}:${pad2(next.getMinutes())}` : dateOnly(next);
  return { ...tip, status: 'open', stage: 'todo', due, due_at: toNaive(next), done_at, snoozed_until: undefined, snoozed_until_at: undefined };
}
