/**
 * The sidebar: clock / weather / Clawd, the week strip and the daily plan.
 * Every day is a link to that day's list and a drop target for a dragged row.
 */
import { countTasks, monthShort, t, tf, weekdayInitial, weekdayLong, weekRange } from '../lib/i18n';
import { dayDiff, dayKey } from '../lib/reldate';
import { dueCounts, weekDays } from '../lib/week';
import type { BoardState } from '../types';
import { el } from './dom';
import { dayDropTarget } from './drag';
import { icon } from './icons';
import type { Panel } from './panel';

export interface SidebarOptions {
  state: BoardState | undefined;
  now: Date;
  weekOffset: number;
  /** `YYYY-MM-DD` of the day list being shown, if any. */
  activeDay?: string;
  onWeek: (offset: number) => void;
  onDay: (key: string) => void;
  onDropDay: (id: string, key: string) => void;
}

function navButton(name: 'chevronLeft' | 'chevronRight', label: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', className: 'ctl', 'aria-label': label, title: label }, icon(name));
  b.addEventListener('click', onClick);
  return b;
}

function weekStrip(days: readonly Date[], counts: ReadonlyMap<string, number>, o: SidebarOptions): HTMLElement {
  const first = days[0] as Date;
  const last = days[days.length - 1] as Date;
  const strip = el('div', { className: 'week-days', role: 'list' });
  for (const day of days) {
    const key = dayKey(day);
    const n = counts.get(key) ?? 0;
    const button = el(
      'button',
      { type: 'button', className: 'week-day', role: 'listitem', 'aria-label': `${weekdayLong(day)} ${day.getDate()}, ${countTasks(n)}` },
      el('span', { className: 'week-initial', text: weekdayInitial(day) }),
      el('span', { className: 'week-num num', text: String(day.getDate()) }),
      el('span', { className: 'week-count num', text: n ? String(n) : '' }),
    );
    if (dayDiff(day, o.now) === 0) button.classList.add('is-today');
    if (o.activeDay === key) button.setAttribute('aria-current', 'date');
    button.addEventListener('click', () => o.onDay(key));
    dayDropTarget(button, key, o.onDropDay);
    strip.append(button);
  }
  return el(
    'section',
    { className: 'week', 'aria-label': t('thisWeek') },
    el(
      'div',
      { className: 'week-head' },
      el('div', {}, el('p', { className: 'eyebrow', text: t('thisWeek') }), el('p', { className: 'week-range', text: weekRange(first, last) })),
      el('div', { className: 'week-nav' }, navButton('chevronLeft', t('prevWeek'), () => o.onWeek(o.weekOffset - 1)), navButton('chevronRight', t('nextWeekNav'), () => o.onWeek(o.weekOffset + 1))),
    ),
    strip,
  );
}

function planDay(day: Date, n: number, o: SidebarOptions): HTMLElement {
  const key = dayKey(day);
  const today = dayDiff(day, o.now) === 0;
  const item = el(
    'button',
    { type: 'button', className: 'plan-day' },
    el('span', { className: 'plan-badge' }, el('span', { className: 'num', text: String(day.getDate()) }), el('span', { className: 'plan-month', text: monthShort(day) })),
    el('span', { className: 'plan-text' }, el('span', { className: 'plan-name', text: today ? t('today') : weekdayLong(day) }), el('span', { className: 'plan-sub', text: n ? (n === 1 ? t('onePlanned') : tf('nPlanned', { n })) : t('openDay') })),
    el('span', { className: 'plan-count num', text: n ? String(n) : '–', 'aria-hidden': 'true' }),
  );
  if (today) item.classList.add('is-today');
  if (o.activeDay === key) item.setAttribute('aria-current', 'date');
  item.addEventListener('click', () => o.onDay(key));
  dayDropTarget(item, key, o.onDropDay);
  return el('li', {}, item);
}

/** Rebuild the sidebar content below the clock panel. */
export function renderSidebar(panel: Panel, o: SidebarOptions): HTMLElement[] {
  const days = weekDays(o.now, o.weekOffset);
  const counts = o.state ? dueCounts(o.state, o.now) : new Map<string, number>();
  const total = days.reduce((n, d) => n + (counts.get(dayKey(d)) ?? 0), 0);
  const plan = el(
    'section',
    { className: 'plan', 'aria-label': t('dailyPlan') },
    el('div', { className: 'plan-head' }, el('p', { className: 'eyebrow', text: t('dailyPlan') }), el('span', { className: 'plan-total num', text: countTasks(total) })),
    el('ul', { className: 'plan-list' }, ...days.map((d) => planDay(d, counts.get(dayKey(d)) ?? 0, o))),
  );
  return [panel.element, weekStrip(days, counts, o), plan];
}
