/**
 * The list views and their sections. Each is a selection and grouping over
 * the same tasks; Inbox and Pinned follow the manual `order` (drag to
 * reorder), dated views sort by due time.
 */
import type { BoardState, Language, Tip } from '../types';
import { matchesFilter, type BoardFilter } from './filter';
import { t } from './i18n';
import { applyManualOrder } from './order';
import { dayDiff, dayKey, dayLabel, fromDayKey } from './reldate';
import { parseNaive } from './time';
import { isSnoozed } from './urgency';

export type ListViewId = 'today' | 'upcoming' | 'inbox' | 'pinned' | 'completed' | 'day' | 'tag';

export interface ListQuery {
  view: ListViewId;
  /** `YYYY-MM-DD` for the `day` view. */
  date?: string;
  /** The tag for the `tag` view. */
  tag?: string;
}

export interface Section {
  key: string;
  /** Heading; '' for a view with one unheaded section. */
  label: string;
  tone?: 'overdue';
  tips: Tip[];
}

const MANUAL: ReadonlySet<ListViewId> = new Set(['inbox', 'pinned']);

export function isManualOrder(view: ListViewId): boolean {
  return MANUAL.has(view);
}

/** Parsed due times per task object (tasks are immutable, so an object's due never changes). */
const dueTimes = new WeakMap<Tip, number>();

function dueTime(tip: Tip): number {
  const known = dueTimes.get(tip);
  if (known !== undefined) return known;
  const time = parseNaive(tip.due_at)?.getTime() ?? Infinity;
  dueTimes.set(tip, time);
  return time;
}

function due(tip: Tip): Date | undefined {
  const time = dueTime(tip);
  return time === Infinity ? undefined : new Date(time);
}

const byDue = (a: Tip, b: Tip): number => dueTime(a) - dueTime(b);
const newestDone = (a: Tip, b: Tip): number => (b.done_at ?? '').localeCompare(a.done_at ?? '');

/** Open, not snoozed, in manual order over the backend ranking. */
export function openTips(state: BoardState, now: Date): Tip[] {
  return applyManualOrder(state.tips.filter((tip) => tip.status !== 'done' && !isSnoozed(tip, now)));
}

/** Group `tips` (already sorted) by a day key, keeping order. */
function byDay(tips: readonly Tip[], dateOf: (tip: Tip) => Date | undefined, now: Date, lang: Language): Section[] {
  const groups = new Map<string, Section>();
  for (const tip of tips) {
    const date = dateOf(tip);
    if (!date) continue;
    const key = dayKey(date);
    const section = groups.get(key) ?? { key, label: dayLabel(date, now, lang), tips: [] };
    groups.set(key, { ...section, tips: [...section.tips, tip] });
  }
  return [...groups.values()];
}

function todaySections(open: readonly Tip[], now: Date, lang: Language): Section[] {
  const dated = open.filter((tip) => due(tip) && dayDiff(due(tip) as Date, now) <= 0).sort(byDue);
  const overdue = dated.filter((tip) => dayDiff(due(tip) as Date, now) < 0);
  const today = dated.filter((tip) => dayDiff(due(tip) as Date, now) === 0);
  return [
    { key: 'overdue', label: t('secOverdue', lang), tone: 'overdue' as const, tips: overdue },
    { key: 'today', label: t('secToday', lang), tips: today },
  ].filter((s) => s.tips.length > 0);
}

const one = (key: string, tips: Tip[]): Section[] => (tips.length ? [{ key, label: '', tips }] : []);

/** The sections `query` shows, in order; empty sections are left out. */
export function listSections(state: BoardState, query: ListQuery, now: Date, lang: Language): Section[] {
  if (query.view === 'completed') {
    const done = state.tips.filter((tip) => tip.status === 'done').sort(newestDone);
    return byDay(done, (tip) => parseNaive(tip.done_at), now, lang);
  }
  const open = openTips(state, now);
  switch (query.view) {
    case 'today':
      return todaySections(open, now, lang);
    case 'upcoming':
      return byDay(open.filter((tip) => due(tip) && dayDiff(due(tip) as Date, now) > 0).sort(byDue), due, now, lang);
    case 'inbox':
      return one('inbox', open.filter((tip) => !tip.due_at));
    case 'pinned':
      return one('pinned', open.filter((tip) => tip.pinned === true));
    case 'day': {
      const day = query.date ? fromDayKey(query.date) : undefined;
      return one('day', day ? open.filter((tip) => due(tip) && dayDiff(due(tip) as Date, day) === 0).sort(byDue) : []);
    }
    case 'tag': {
      const tag = (query.tag ?? '').toLowerCase();
      return one('tag', open.filter((tip) => (tip.tags ?? []).some((x) => x.toLowerCase() === tag)).sort(byDue));
    }
  }
}

/** Every task `query` shows, flattened. */
export function viewTips(state: BoardState, query: ListQuery, now: Date): Tip[] {
  return listSections(state, query, now, 'en').flatMap((s) => s.tips);
}

/** Sections with only the tasks that match `filter`; sections left empty are dropped. */
export function filterSections(sections: readonly Section[], filter: BoardFilter): Section[] {
  return sections.map((s) => ({ ...s, tips: s.tips.filter((tip) => matchesFilter(tip, filter)) })).filter((s) => s.tips.length > 0);
}

/** The card on top: the backend's next-up when this view shows it, else the view's first task. */
export function nextUpFor(state: BoardState, query: ListQuery, now: Date): Tip | undefined {
  if (query.view === 'completed') return undefined;
  const shown = viewTips(state, query, now);
  return shown.find((tip) => tip.id === state.next_up) ?? shown[0];
}

export interface TagCount {
  tag: string;
  count: number;
}

/** Open tasks per tag (case folded to the first spelling seen), most used first. */
export function tagCounts(state: BoardState): TagCount[] {
  const counts = new Map<string, TagCount>();
  for (const tip of state.tips) {
    if (tip.status === 'done') continue;
    for (const tag of new Set((tip.tags ?? []).map((x) => x.toLowerCase()))) {
      const spelled = tip.tags?.find((x) => x.toLowerCase() === tag) ?? tag;
      const entry = counts.get(tag) ?? { tag: counts.get(tag)?.tag ?? spelled, count: 0 };
      counts.set(tag, { ...entry, count: entry.count + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
