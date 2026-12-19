/**
 * The top bar. Wide windows navigate from the sidebar (side-nav.ts), so the bar
 * holds only a search field (opens the command palette) and Settings. Where the
 * sidebar folds away, the nine icon tabs (keys 1 to 9) and the sidebar toggle
 * come back as the fallback; the current tab is ink-inverted.
 */
import { t, type StringKey } from '../lib/i18n';
import { el } from './dom';
import { icon, type IconName } from './icons';
import { keysOf, viewTooltip, withKey } from './shortcuts';
import type { Route } from './store';

export interface Tab {
  view: Route['view'];
  icon: IconName;
  label: StringKey;
}

export const TABS: readonly Tab[] = [
  { view: 'today', icon: 'today', label: 'viewToday' },
  { view: 'upcoming', icon: 'upcoming', label: 'viewUpcoming' },
  { view: 'inbox', icon: 'inbox', label: 'viewInbox' },
  { view: 'pinned', icon: 'pin', label: 'viewPinned' },
  { view: 'completed', icon: 'completed', label: 'viewCompleted' },
  { view: 'board', icon: 'board', label: 'viewBoard' },
  { view: 'calendar', icon: 'calendar', label: 'viewCalendar' },
  { view: 'tags', icon: 'tag', label: 'viewTags' },
  { view: 'score', icon: 'score', label: 'viewScore' },
];

export interface NavActions {
  go: (route: Route) => void;
  toggleSidebar: () => void;
  openPalette: () => void;
}

function tabButton(tab: Tab, index: number, active: boolean, go: (route: Route) => void): HTMLElement {
  const label = t(tab.label);
  const button = el('button', { type: 'button', className: 'tab', 'aria-label': label, title: viewTooltip(label, index) }, icon(tab.icon, 20));
  if (active) button.setAttribute('aria-current', 'page');
  button.addEventListener('click', () => go({ view: tab.view } as Route));
  return button;
}

/** Which tab lights up for a route: a day list under Today, a tag list under Tags. */
export function activeTab(route: Route): Route['view'] {
  if (route.view === 'day') return 'today';
  if (route.view === 'tag') return 'tags';
  return route.view;
}

export function renderNav(route: Route, sidebarOpen: boolean, actions: NavActions): HTMLElement {
  const current = activeTab(route);
  const toggle = el('button', { type: 'button', className: 'ctl nav-toggle', 'aria-label': t(sidebarOpen ? 'hideSidebar' : 'showSidebar'), title: t(sidebarOpen ? 'hideSidebar' : 'showSidebar'), 'aria-expanded': String(sidebarOpen) }, icon('sidebar', 20));
  toggle.addEventListener('click', actions.toggleSidebar);
  const settings = el('button', { type: 'button', className: 'tab tab-settings', 'aria-label': t('settings'), title: t('settings') }, icon('settings', 20));
  if (route.view === 'settings') settings.setAttribute('aria-current', 'page');
  settings.addEventListener('click', () => actions.go({ view: 'settings' }));
  const find = el(
    'button',
    { type: 'button', className: 'tab tab-palette', 'aria-label': t('searchField'), title: withKey(t('paletteTitle'), 'palette'), 'aria-haspopup': 'dialog' },
    icon('search'),
    el('span', { className: 'search-field-text', text: t('searchField') }),
    el('kbd', { className: 'search-field-key', text: keysOf('palette') }),
  );
  find.addEventListener('click', actions.openPalette);
  return el(
    'nav',
    { className: 'topnav', 'aria-label': t('mainNav') },
    toggle,
    el('div', { className: 'tabs' }, ...TABS.map((tab, i) => tabButton(tab, i, tab.view === current, actions.go))),
    el('div', { className: 'nav-end' }, find, settings),
  );
}
