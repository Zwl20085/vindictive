/**
 * A list view: heading and subtitle (fixed), then the Next-up card, the list
 * header and the sections of rows (scrolling), or a designed empty state.
 */
import { dayKey, fromDayKey } from '../lib/reldate';
import { isFiltering } from '../lib/filter';
import { countTasks, longDate, t, tf, type StringKey } from '../lib/i18n';
import { filterSections, isManualOrder, listSections, nextUpFor, type ListQuery, type Section } from '../lib/views';
import type { BoardState, Tip } from '../types';
import { el } from './dom';
import { reorderTarget } from './drag';
import { emptyState, welcomeCard, type EmptyOptions } from './empty';
import type { ListHeader } from './list-header';
import { renderNextUp } from './next-up';
import { renderRow } from './row';
import type { RowHost } from './row-actions';
import type { Route } from './store';

export interface ListViewOptions {
  state: BoardState;
  query: ListQuery;
  host: RowHost;
  header: ListHeader;
  filter: import('../lib/filter').BoardFilter;
  /** Show the first-run card. */
  welcome: boolean;
  onDismissWelcome: () => void;
  focusCapture: () => void;
  go: (route: Route) => void;
  clearFilter: () => void;
  onOrder: (id: string, order: number) => void;
  onReschedule: (ids: readonly string[], due: string) => void;
}

const TITLES: Readonly<Record<ListQuery['view'], StringKey>> = {
  today: 'viewToday',
  upcoming: 'viewUpcoming',
  inbox: 'viewInbox',
  pinned: 'viewPinned',
  completed: 'viewCompleted',
  day: 'subDay',
  tag: 'viewTags',
};
const SUBTITLES: Readonly<Record<ListQuery['view'], StringKey>> = {
  today: 'subToday',
  upcoming: 'subUpcoming',
  inbox: 'subInbox',
  pinned: 'subPinned',
  completed: 'subCompleted',
  day: 'subDay',
  tag: 'subTag',
};

/** Heading and subtitle of a list view. */
export function viewHeading(query: ListQuery, now: Date): { title: string; subtitle: string } {
  const day = query.date ? fromDayKey(query.date) : undefined;
  if (query.view === 'today') return { title: longDate(now), subtitle: t('subToday') };
  if (query.view === 'day') return { title: day ? longDate(day) : t('subDay'), subtitle: t('subDay') };
  if (query.view === 'tag') return { title: `#${query.tag ?? ''}`, subtitle: tf('subTag', { tag: query.tag ?? '' }) };
  return { title: t(TITLES[query.view]), subtitle: t(SUBTITLES[query.view]) };
}

/** The fixed heading; `subtitle` is plain text or a ready line (Today's summary). */
export function renderHead(title: string, subtitle: string | HTMLElement): HTMLElement {
  const sub = typeof subtitle === 'string' ? el('p', { className: 'view-sub', text: subtitle }) : subtitle;
  return el('header', { className: 'view-head' }, el('h1', { className: 'view-title', text: title }), sub);
}

function sectionHead(section: Section, options: ListViewOptions): HTMLElement | null {
  if (!section.label) return null;
  const head = el('header', { className: 'section-head' }, el('h3', { className: 'section-label', text: section.label }), el('span', { className: 'section-count num', text: String(section.tips.length), 'aria-label': countTasks(section.tips.length) }));
  if (section.tone) head.dataset.tone = section.tone;
  if (section.key === 'overdue') {
    const move = el('button', { type: 'button', className: 'ctl section-action', text: t('rescheduleToday') });
    move.addEventListener('click', () => options.onReschedule(section.tips.map((tip) => tip.id), dayKey(options.host.now)));
    head.append(move);
  }
  return head;
}

function renderSection(section: Section, options: ListViewOptions, ranked: readonly Tip[]): HTMLElement {
  const list = el('ul', { className: 'rows', role: 'list', 'aria-label': section.label || t('listLabel') }, ...section.tips.map((tip) => renderRow(tip, options.host)));
  if (options.host.reorderable) reorderTarget(list, ranked, options.onOrder);
  return el('section', { className: 'list-section' }, sectionHead(section, options), list);
}

const EMPTY: Readonly<Record<ListQuery['view'], [StringKey, StringKey | undefined, EmptyOptions['icon']]>> = {
  today: ['emptyToday', 'emptyTodayBody', 'today'],
  upcoming: ['emptyUpcoming', 'emptyUpcomingBody', 'upcoming'],
  inbox: ['emptyInbox', 'emptyInboxBody', 'inbox'],
  pinned: ['emptyPinned', 'emptyPinnedBody', 'pin'],
  completed: ['emptyCompleted', 'emptyCompletedBody', 'completed'],
  day: ['emptyDay', 'emptyDayBody', 'calendar'],
  tag: ['emptyTag', undefined, 'tag'],
};

function emptyFor(options: ListViewOptions): HTMLElement {
  if (isFiltering(options.filter)) return emptyState({ icon: 'search', title: t('emptySearch'), body: t('emptySearchBody'), action: { label: t('clearFilters'), run: options.clearFilter } });
  const [title, body, name] = EMPTY[options.query.view];
  const action =
    options.query.view === 'today' ? { label: t('actionOpenInbox'), run: () => options.go({ view: 'inbox' }) } : options.query.view === 'completed' ? undefined : { label: t('actionAddTask'), run: options.focusCapture };
  return emptyState({ icon: name, title: t(title), body: body ? t(body) : undefined, action });
}

/** The scrolling content of a list view. */
export function renderListBody(options: ListViewOptions): HTMLElement[] {
  const { state, query, host, filter } = options;
  const sections = listSections(state, query, host.now, host.lang);
  const all = sections.flatMap((s) => s.tips);
  const shown = filterSections(sections, filter);
  options.header.update(filter, all, shown.reduce((n, s) => n + s.tips.length, 0));
  const nodes: HTMLElement[] = [];
  if (options.welcome) nodes.push(welcomeCard(options.onDismissWelcome, options.focusCapture));
  const next = isFiltering(filter) ? undefined : nextUpFor(state, query, host.now);
  if (next) nodes.push(renderNextUp(next, host));
  nodes.push(options.header.element);
  const ranked = isManualOrder(query.view) ? state.tips.filter((tip) => all.includes(tip)) : [];
  if (shown.length) nodes.push(el('div', { className: 'list' }, ...shown.map((s) => renderSection(s, options, ranked))));
  else nodes.push(emptyFor(options));
  return nodes;
}
