/**
 * The Calendar tab: a month of Monday-first weeks with each open task as a
 * chip on its due day. Click a day for that day's list, a chip for the
 * detail panel; drop a task on a day to reschedule it. The grid is one tab
 * stop: arrows move between days, PageUp / PageDown change month, Enter opens
 * the day. Narrow windows get an agenda (the days that have tasks, as rows).
 */
import { countTasks, longDate, monthYear, t, tf, weekday } from '../lib/i18n';
import { addMonths, chipTone, monthGrid, monthKeyOf, monthOfDay, monthStart, splitChips, stepDay, stepMonthDay, tasksByDay, type MonthCell } from '../lib/month';
import { dayKey, dueHasTime, fromDayKey } from '../lib/reldate';
import { formatClock, parseNaive } from '../lib/time';
import type { BoardState, Tip } from '../types';
import { el } from './dom';
import { dayDropTarget } from './drag';
import { emptyState } from './empty';
import { icon } from './icons';
import { renderRow } from './row';
import type { RowHost } from './row-actions';
import { calendarStep } from './shortcuts';
import { wireTaskGestures } from './task-item';

/** Lines of chips a day cell has room for, "+n more" included. */
export const CHIP_LINES = 3;

export interface CalendarOptions {
  board: BoardState;
  /** `YYYY-MM` shown. */
  month: string;
  /** The day that holds the grid's tab stop (`YYYY-MM-DD`, inside `month`). */
  focusDay: string;
  /** Put keyboard focus on `focusDay` once rendered (after a key changed month). */
  focus: boolean;
  /** Agenda instead of the grid (narrow window). */
  agenda: boolean;
  host: RowHost;
  /** Show another month with `day` holding the tab stop. */
  onMonth: (month: string, day: string, focus: boolean) => void;
  onOpenDay: (day: string) => void;
  onDrop: (id: string, day: string) => void;
}

function navButton(name: 'chevronLeft' | 'chevronRight', label: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', { type: 'button', className: 'ctl', 'aria-label': label, title: label }, icon(name));
  button.addEventListener('click', onClick);
  return button;
}

function toolbar(o: CalendarOptions, tasks: number): HTMLElement {
  const first = monthStart(o.month) as Date;
  const shift = (n: number): void => {
    const month = addMonths(o.month, n);
    o.onMonth(month, `${month}-01`, false);
  };
  const today = el('button', { type: 'button', className: 'ctl ctl-outline', text: t('today') });
  today.addEventListener('click', () => o.onMonth(monthKeyOf(o.host.now), dayKey(o.host.now), false));
  return el(
    'div',
    { className: 'cal-toolbar' },
    el('div', { className: 'cal-nav' }, navButton('chevronLeft', t('calPrev'), () => shift(-1)), today, navButton('chevronRight', t('calNext'), () => shift(1))),
    el('h2', { className: 'cal-month', text: monthYear(first) }),
    el('span', { className: 'cal-count num', text: tasks ? countTasks(tasks) : t('calEmpty') }),
  );
}

function chip(tip: Tip, o: CalendarOptions): HTMLElement {
  const at = parseNaive(tip.due_at);
  const node = el('li', { className: 'cal-chip', tabindex: '-1', title: tip.title, 'aria-label': tip.title });
  wireTaskGestures(node, tip, o.host);
  node.dataset.tone = chipTone(tip, o.host.now);
  node.append(el('span', { className: 'cal-dot', 'aria-hidden': 'true' }));
  if (at && dueHasTime(tip)) node.append(el('span', { className: 'cal-time num', text: formatClock(at) }));
  node.append(el('span', { className: 'cal-title', text: tip.title }));
  node.addEventListener('click', (event) => event.stopPropagation());
  return node;
}

function cell(day: MonthCell, tips: readonly Tip[], o: CalendarOptions): HTMLElement {
  const { shown, more } = splitChips(tips, CHIP_LINES);
  const label = `${longDate(day.date)}, ${countTasks(tips.length)}`;
  const node = el('div', { className: 'cal-cell', role: 'gridcell', tabindex: day.key === o.focusDay ? '0' : '-1', 'aria-label': label });
  node.dataset.day = day.key;
  if (!day.inMonth) node.classList.add('is-outside');
  if (day.isToday) node.setAttribute('aria-current', 'date');
  const list = el('ul', { className: 'cal-chips' }, ...shown.map((tip) => chip(tip, o)));
  if (more) {
    const button = el('button', { type: 'button', className: 'cal-more', text: tf('calMore', { n: more }), title: t('calMoreTitle'), tabindex: '-1' });
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      o.onOpenDay(day.key);
    });
    list.append(el('li', {}, button));
  }
  node.append(el('span', { className: 'cal-day num', text: String(day.date.getDate()) }), list);
  node.addEventListener('click', () => o.onOpenDay(day.key));
  dayDropTarget(node, day.key, o.onDrop);
  return node;
}

/** Arrow keys, PageUp / PageDown and Enter inside the grid. */
function gridKeys(grid: HTMLElement, o: CalendarOptions): void {
  grid.addEventListener('keydown', (event) => {
    const current = (event.target as HTMLElement).closest<HTMLElement>('.cal-cell');
    if (!current || event.ctrlKey || event.altKey || event.metaKey || event.target !== current) return;
    const day = current.dataset.day as string;
    if (event.key === 'Enter') {
      event.preventDefault();
      return o.onOpenDay(day);
    }
    const step = calendarStep(event.key);
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const target = 'days' in step ? stepDay(day, step.days) : stepMonthDay(day, step.months);
    const next = grid.querySelector<HTMLElement>(`.cal-cell[data-day="${target}"]`);
    if (next && monthOfDay(target) === o.month) {
      current.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    } else {
      o.onMonth(monthOfDay(target), target, true);
    }
  });
}

function grid(o: CalendarOptions, days: Map<string, Tip[]>): HTMLElement {
  const weeks = monthGrid(o.month, o.host.now);
  const head = el('div', { className: 'cal-row cal-head', role: 'row' }, ...(weeks[0] ?? []).map((d) => el('div', { className: 'cal-weekday', role: 'columnheader', text: weekday(d.date) })));
  const node = el('div', { className: 'cal-grid', role: 'grid', 'aria-label': tf('calGridLabel', { month: monthYear(monthStart(o.month) as Date) }) }, head);
  node.style.setProperty('--weeks', String(weeks.length));
  for (const week of weeks) node.append(el('div', { className: 'cal-row', role: 'row' }, ...week.map((d) => cell(d, days.get(d.key) ?? [], o))));
  gridKeys(node, o);
  if (o.focus) queueMicrotask(() => node.querySelector<HTMLElement>(`.cal-cell[data-day="${o.focusDay}"]`)?.focus());
  return node;
}

function agenda(o: CalendarOptions, days: Map<string, Tip[]>): HTMLElement {
  const keys = [...days.keys()].filter((key) => monthOfDay(key) === o.month).sort();
  if (!keys.length) return emptyState({ icon: 'calendar', title: t('calEmpty'), body: t('calEmptyBody') });
  return el(
    'div',
    { className: 'cal-agenda list' },
    ...keys.map((key) => {
      const tips = days.get(key) ?? [];
      const label = longDate(fromDayKey(key) as Date);
      const open = el('button', { type: 'button', className: 'ctl cal-agenda-day', text: label, title: t('calMoreTitle') });
      open.addEventListener('click', () => o.onOpenDay(key));
      const head = el('header', { className: 'section-head' }, open, el('span', { className: 'section-count num', text: String(tips.length), 'aria-label': countTasks(tips.length) }));
      dayDropTarget(head, key, o.onDrop);
      return el('section', { className: 'list-section' }, head, el('ul', { className: 'rows', role: 'list', 'aria-label': label }, ...tips.map((tip) => renderRow(tip, o.host))));
    }),
  );
}

export function renderCalendar(o: CalendarOptions): HTMLElement[] {
  const days = tasksByDay(o.board, o.host.now);
  const inMonth = [...days.entries()].filter(([key]) => monthOfDay(key) === o.month).reduce((n, [, tips]) => n + tips.length, 0);
  return [toolbar(o, inMonth), o.agenda ? agenda(o, days) : grid(o, days)];
}
