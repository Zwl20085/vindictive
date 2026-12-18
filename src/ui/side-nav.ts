/**
 * The sidebar's navigation: every view as a labelled row (icon, name, count),
 * keys 1 to 8 in the tooltips. The current view is ink-inverted. Today shows
 * its overdue part in the overdue hue before the total.
 */
import type { NavCounts } from '../lib/day-summary';
import { countTasks, t, tf } from '../lib/i18n';
import { el } from './dom';
import { icon } from './icons';
import { activeTab, TABS, type Tab } from './nav';
import { viewTooltip } from './shortcuts';
import type { Route } from './store';

type CountedView = Exclude<keyof NavCounts, 'overdue'>;
const COUNTED: ReadonlySet<string> = new Set<CountedView>(['today', 'upcoming', 'inbox', 'pinned', 'tags']);

function countOf(view: Route['view'], counts: NavCounts | undefined): number | undefined {
  return counts && COUNTED.has(view) ? counts[view as CountedView] : undefined;
}

function counters(tab: Tab, counts: NavCounts | undefined): { nodes: HTMLElement[]; spoken: string } {
  const n = countOf(tab.view, counts);
  if (n === undefined || n === 0) return { nodes: [], spoken: '' };
  const overdue = tab.view === 'today' ? (counts?.overdue ?? 0) : 0;
  const total = el('span', { className: 'side-nav-count display', text: String(n) });
  if (tab.view === 'tags') return { nodes: [total], spoken: String(n) };
  const late = overdue ? el('span', { className: 'side-nav-overdue display', text: String(overdue) }) : null;
  return { nodes: late ? [late, total] : [total], spoken: [countTasks(n), overdue ? tf('sumOverdue', { n: overdue }) : ''].filter(Boolean).join(', ') };
}

function item(tab: Tab, index: number, current: boolean, counts: NavCounts | undefined, go: (route: Route) => void): HTMLElement {
  const label = t(tab.label);
  const { nodes, spoken } = counters(tab, counts);
  const button = el(
    'button',
    { type: 'button', className: 'side-nav-item', title: viewTooltip(label, index), 'aria-label': spoken ? `${label}, ${spoken}` : label },
    icon(tab.icon),
    el('span', { className: 'side-nav-name', text: label }),
    el('span', { className: 'side-nav-counts', 'aria-hidden': 'true' }, ...nodes),
  );
  if (current) button.setAttribute('aria-current', 'page');
  button.addEventListener('click', () => go({ view: tab.view } as Route));
  return el('li', {}, button);
}

export function renderSideNav(route: Route, counts: NavCounts | undefined, go: (route: Route) => void): HTMLElement {
  const current = activeTab(route);
  return el('nav', { className: 'side-nav', 'aria-label': t('mainNav') }, el('ul', { className: 'side-nav-list' }, ...TABS.map((tab, i) => item(tab, i, tab.view === current, counts, go))));
}
