/** Small pieces of task metadata shared by the row, the Next-up card and the panel. */
import { checklistProgress } from '../lib/checklist';
import { progressSegments } from '../lib/progress';
import { formatDateTime, kindLabel, t, tf, type StringKey } from '../lib/i18n';
import { dueHasTime, relativeDue } from '../lib/reldate';
import { formatClock, parseNaive } from '../lib/time';
import { urgencyOfNaive } from '../lib/urgency';
import type { Kind, Language, Stage, Tip } from '../types';
import { el } from './dom';
import { icon, type IconName } from './icons';

export const KIND_ICON: Readonly<Record<Kind, IconName>> = { task: 'task', deadline: 'deadline', note: 'note', reading: 'reading', event: 'event' };
export const STAGE_LABEL: Readonly<Record<Stage, StringKey>> = { todo: 'stageTodo', doing: 'stageDoing', blocked: 'stageBlocked' };
/** Tags shown before the rest collapse to "+n". */
export const ROW_TAGS = 1;

/** Relative due coloured by urgency, or `null` without a due. */
export function dueText(tip: Tip, now: Date, lang: Language, clockOnly = false): HTMLElement | null {
  const at = parseNaive(tip.due_at);
  // Under a heading that already names the day (the calendar agenda) only the time is news.
  const text = clockOnly ? (at && dueHasTime(tip) ? formatClock(at) : undefined) : relativeDue(tip, now, lang);
  if (!text) return null;
  const span = el('span', { className: 'due num', text, title: at ? formatDateTime(at, lang) : undefined });
  span.dataset.urgency = tip.status === 'done' ? 'none' : urgencyOfNaive(tip.due_at, now);
  return span;
}

/** Flag and word for a high or low priority; nothing for normal. */
export function priorityText(tip: Tip): HTMLElement | null {
  if (tip.priority === 'normal') return null;
  const span = el('span', { className: 'prio', title: t('priority') }, icon('flag'), t(`prio_${tip.priority}` as StringKey));
  span.dataset.priority = tip.priority;
  return span;
}

/** Checklist progress in the tick grammar: one square per item, or a short bar past eight. */
export function progressTicks(done: number, total: number): HTMLElement | null {
  const shape = progressSegments(done, total);
  if (shape.kind === 'none') return null;
  if (shape.kind === 'bar') {
    const bar = el('span', { className: 'progress-bar', 'aria-hidden': 'true' }, el('span', { className: 'progress-bar-fill' }));
    bar.style.setProperty('--ratio', String(shape.ratio));
    return bar;
  }
  return el('span', { className: 'progress-ticks', 'aria-hidden': 'true' }, ...shape.filled.map((on) => el('span', { className: `tick ${on ? 'is-filled' : 'is-hollow'}` })));
}

/** Checklist progress as ticks, with `2/4` kept for screen readers (and the tooltip in words). */
export function checklistText(tip: Tip): HTMLElement | null {
  const { done, total } = checklistProgress(tip.body);
  if (!total) return null;
  const span = el('span', { className: 'steps', title: tf('checklistOf', { done, total }) }, progressTicks(done, total), el('span', { className: 'visually-hidden', text: `${done}/${total}` }));
  if (done === total) span.dataset.complete = 'true';
  return span;
}

/** "In progress" / "Blocked" as a micro-label chip for an open task off the To do column: a filled tick for doing, a hollow one for blocked. */
export function stageChip(tip: Tip): HTMLElement | null {
  if (tip.status === 'done' || tip.stage === 'todo') return null;
  const span = el('span', { className: 'stage-chip' }, el('span', { className: `tick ${tip.stage === 'doing' ? 'is-filled' : 'is-hollow'}`, 'aria-hidden': 'true' }), t(STAGE_LABEL[tip.stage]));
  span.dataset.stage = tip.stage;
  return span;
}

/** First tags, then "+n" with the rest in the tooltip. */
export function tagList(tags: readonly string[] | undefined, max = ROW_TAGS): HTMLElement | null {
  if (!tags?.length) return null;
  const shown = tags.slice(0, max);
  const rest = tags.slice(max);
  return el(
    'span',
    { className: 'tags', title: tags.map((x) => `#${x}`).join(' ') },
    ...shown.map((tag) => el('span', { className: 'tag', text: `#${tag}` })),
    rest.length ? el('span', { className: 'tag tag-more num', text: `+${rest.length}` }) : null,
  );
}

/** Quiet icons for reminder, repeat and place, each with its text in the tooltip. */
export function extraIcons(tip: Tip, lang: Language): HTMLElement | null {
  const parts: HTMLElement[] = [];
  if (tip.pinned && tip.status === 'open') parts.push(el('span', { className: 'extra extra-pin', title: t('pinned') }, icon('pin')));
  const remind = parseNaive(tip.remind_at[0]);
  if (remind || tip.remind?.length) parts.push(el('span', { className: 'extra', title: `${t('reminder')}: ${remind ? formatDateTime(remind, lang) : (tip.remind ?? []).join(', ')}` }, icon('bell')));
  if (tip.repeat) parts.push(el('span', { className: 'extra', title: `${t('repeats')}: ${tip.repeat}` }, icon('repeat')));
  if (tip.location) parts.push(el('span', { className: 'extra', title: `${t('location')}: ${tip.location}` }, icon('location')));
  return parts.length ? el('span', { className: 'extras' }, ...parts) : null;
}

/** The type as a quiet icon with its name in the tooltip (only when not a plain task). */
export function kindIcon(tip: Tip): HTMLElement | null {
  if (tip.kind === 'task') return null;
  const span = el('span', { className: 'kind', title: kindLabel(tip.kind) }, icon(KIND_ICON[tip.kind]));
  span.dataset.kind = tip.kind;
  return span;
}
