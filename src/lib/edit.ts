/**
 * In-place edits. The backend's `update_tip` takes the whole form; the UI
 * changes one field, so the form is built from the task as shown and only
 * that field differs. `tipWithEdit` applies the same change to the task in
 * memory for the optimistic view.
 */
import type { Tip, TipEdit } from '../types';
import { dueHasTime } from './reldate';
import { formatClock, parseNaive } from './time';

const pad = (n: number): string => String(n).padStart(2, '0');

/** The task's due as the form value: `YYYY-MM-DD` or `YYYY-MM-DD HH:MM`, `null` without one. */
export function dueOf(tip: Pick<Tip, 'due' | 'due_at'>): string | null {
  const at = parseNaive(tip.due_at);
  if (!at) return null;
  const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return dueHasTime(tip) ? `${date} ${formatClock(at)}` : date;
}

/** The full edit form for `tip` as it is now. */
export function editFromTip(tip: Tip): TipEdit {
  return {
    title: tip.title,
    kind: tip.kind,
    priority: tip.priority,
    due: dueOf(tip),
    location: tip.location ?? null,
    tags: [...(tip.tags ?? [])],
    remind: [...(tip.remind ?? [])],
    repeat: tip.repeat ?? null,
    links: [...(tip.links ?? [])],
    images: [...(tip.images ?? [])],
    color: tip.color ?? null,
    size: tip.size ?? null,
    highlight: [...(tip.highlight ?? [])],
    body: tip.body,
  };
}

/** The naive timestamp a form due resolves to (a bare date is the end of that day). */
export function dueAtOf(due: string | null | undefined): string | undefined {
  if (!due) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?$/.exec(due.trim());
  if (!m) return undefined;
  return `${m[1]}T${m[2] ?? '23:59'}:00`;
}

const listOrUndefined = (values: readonly string[]): string[] | undefined => (values.length ? [...values] : undefined);

/** `tip` with the form fields in `patch` applied, as the optimistic view shows it until the backend answers. */
export function tipWithEdit(tip: Tip, patch: Partial<TipEdit>): Tip {
  const next: Tip = { ...tip };
  if (patch.title !== undefined) next.title = patch.title.trim() || tip.title;
  if (patch.kind !== undefined) next.kind = patch.kind;
  if (patch.priority !== undefined) next.priority = patch.priority;
  if (patch.due !== undefined) {
    next.due = patch.due ?? undefined;
    next.due_at = dueAtOf(patch.due);
  }
  if (patch.location !== undefined) next.location = patch.location ?? undefined;
  if (patch.tags !== undefined) next.tags = [...patch.tags];
  if (patch.remind !== undefined) next.remind = listOrUndefined(patch.remind);
  if (patch.repeat !== undefined) next.repeat = patch.repeat ?? undefined;
  if (patch.links !== undefined) next.links = listOrUndefined(patch.links);
  if (patch.images !== undefined) next.images = listOrUndefined(patch.images);
  if (patch.color !== undefined) next.color = patch.color ?? undefined;
  if (patch.highlight !== undefined) next.highlight = listOrUndefined(patch.highlight);
  if (patch.body !== undefined) next.body = patch.body;
  return next;
}

/** `#a, b，c  a` → `['a', 'b', 'c']`. */
export function splitTags(text: string): string[] {
  const tags = text
    .split(/[\s,，]+/)
    .map((tag) => tag.replace(/^[#＃]+/, '').trim())
    .filter(Boolean);
  return Array.from(new Set(tags));
}

/** Non-empty trimmed lines. */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Comma-separated phrases (spaces stay inside a phrase), trimmed, deduplicated ignoring case. */
export function splitPhrases(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const phrase of text.split(/[,，]/).map((p) => p.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
    if (seen.has(phrase.toLowerCase())) continue;
    seen.add(phrase.toLowerCase());
    out.push(phrase);
  }
  return out;
}
