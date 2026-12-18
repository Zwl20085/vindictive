/**
 * The sidebar: the view navigation, clock / weather / Clawd, and the week
 * ledger. Each ledger row is a day: weekday letter, date, one load tick per
 * task due that day (urgency hue; done ones hollow) and the open count. Every
 * row is a link to that day's list and a drop target for a dragged task.
 */
import type { NavCounts } from '../lib/day-summary';
import { countTasks, t, tf, weekdayInitial, weekdayLong, weekRange, weekSpan } from '../lib/i18n';
import { dayLoads, isoWeek, type DayLoad } from '../lib/ledger';
import { dayDiff, dayKey } from '../lib/reldate';
import { weekDays } from '../lib/week';
import type { BoardState } from '../types';
import { el } from './dom';
import { dayDropTarget } from './drag';
import { icon, type IconName } from './icons';
import type { Panel } from './panel';
import { renderSideNav } from './side-nav';
import type { Route } from './store';

export interface SidebarOptions {
  state: BoardState | undefined;
  now: Date;
  weekOffset: number;
  route: Route;
  counts: NavCounts | undefined;
  /** `YYYY-MM-DD` of the day list being shown, if any. */
  activeDay?: string;
  go: (route: Route) => void;
  onWeek: (offset: number) => void;
  onDay: (key: string) => void;
  onDropDay: (id: string, key: string) => void;
}

const EMPTY: DayLoad = { open: 0, ticks: [], more: 0 };

function weekButton(name: IconName, label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const b = el('button', { type: 'button', className: 'ctl ledger-nav-btn', 'aria-label': label, title: label }, icon(name));
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

function loadTicks(load: DayLoad): HTMLElement {
  const ticks = load.ticks.map((tone) => {
    const tick = el('span', { className: 'tick' });
    tick.dataset.tone = tone;
    return tick;
  });
  return el('span', { className: 'ledger-ticks', 'aria-hidden': 'true' }, ...ticks, load.more ? el('span', { className: 'ledger-more display', text: `+${load.more}` }) : null);
}

function ledgerDay(day: Date, load: DayLoad, o: SidebarOptions): HTMLElement {
  const key = dayKey(day);
  const today = dayDiff(day, o.now) === 0;
  const row = el(
    'button',
    { type: 'button', className: 'ledger-day', 'aria-label': `${today ? `${t('today')}, ` : ''}${weekdayLong(day)} ${day.getDate()}, ${countTasks(load.open)}` },
    el('span', { className: 'ledger-date', 'aria-hidden': 'true' }, el('span', { className: 'ledger-wd', text: weekdayInitial(day) }), el('span', { className: 'ledger-num display', text: String(day.getDate()) })),
    loadTicks(load),
    el('span', { className: 'ledger-count display', 'aria-hidden': 'true', text: load.open ? String(load.open) : '' }),
  );
  row.dataset.day = key;
  if (today) row.classList.add('is-today');
  if (!load.ticks.length) row.classList.add('is-empty');
  if (o.activeDay === key) row.setAttribute('aria-current', 'date');
  row.addEventListener('click', () => o.onDay(key));
  dayDropTarget(row, key, o.onDropDay);
  return el('li', {}, row);
}

function weekLedger(o: SidebarOptions): HTMLElement {
  const days = weekDays(o.now, o.weekOffset);
  const first = days[0] as Date;
  const last = days[days.length - 1] as Date;
  const loads = o.state ? dayLoads(o.state, o.now) : new Map<string, DayLoad>();
  const week = tf('weekLabel', { n: isoWeek(first) });
  return el(
    'section',
    { className: 'ledger', 'aria-label': `${week} · ${weekRange(first, last)}` },
    el(
      'div',
      { className: 'ledger-head' },
      el('p', { className: 'eyebrow ledger-title', text: `${week} · ${weekSpan(first, last)}` }),
      el(
        'div',
        { className: 'ledger-nav' },
        weekButton('chevronLeft', t('prevWeek'), () => o.onWeek(o.weekOffset - 1)),
        weekButton('today', t('thisWeek'), () => o.onWeek(0), o.weekOffset === 0),
        weekButton('chevronRight', t('nextWeekNav'), () => o.onWeek(o.weekOffset + 1)),
      ),
    ),
    el('ul', { className: 'ledger-days' }, ...days.map((d) => ledgerDay(d, loads.get(dayKey(d)) ?? EMPTY, o))),
  );
}

/** Rebuild the sidebar: navigation, the clock panel, then the week ledger. */
export function renderSidebar(panel: Panel, o: SidebarOptions): HTMLElement[] {
  return [renderSideNav(o.route, o.counts, o.go), panel.element, weekLedger(o)];
}
