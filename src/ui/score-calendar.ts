/**
 * The Score view's tick calendar: twelve Monday-first weeks as columns, the
 * weekdays as rows, one square per day filled in stepped ink by how many
 * tasks were finished (hollow for none), with an overdue-hued outline on a
 * day that had a late finish. One tab stop: arrows move between days (Home /
 * End within a week), Enter or a click lists that day's finished tasks under
 * the grid. A tooltip names the date and the counts on hover and focus.
 */
import { longDate, monthShort, t, tf, weekdayInitial, weekdayLong } from '../lib/i18n';
import { fromDayKey } from '../lib/reldate';
import { finishedOn, scoreWeeks, stepCell, type DayCell, type Level } from '../lib/score-grid';
import type { BoardState } from '../types';
import { el } from './dom';
import { icon } from './icons';
import { cachedRow } from './row';
import type { RowHost } from './row-actions';

export interface ScoreCalendarOptions {
  board: BoardState;
  host: RowHost;
  /** The day listed under the grid (`YYYY-MM-DD`). */
  day?: string;
  /** List another day, or none. */
  onDay: (day: string | undefined) => void;
}

/** Counts for a day, without the date: "3 finished, 1 late". */
export function cellSummary(cell: DayCell): string {
  if (cell.future) return t('scoreCellFuture');
  if (!cell.done) return t('scoreCellNone');
  const done = tf('scoreCell', { n: cell.done });
  return cell.late ? `${done}, ${tf('scoreCellLate', { n: cell.late })}` : done;
}

function tick(level: Level, late: boolean): HTMLElement {
  const node = el('span', { className: 'score-tick', 'aria-hidden': 'true' });
  node.dataset.level = String(level);
  if (late) node.dataset.late = 'true';
  return node;
}

function cellNode(cell: DayCell, week: number, row: number, o: ScoreCalendarOptions, tabStop: string): HTMLElement {
  const node = el('div', { className: 'score-cell', role: 'gridcell', tabindex: cell.key === tabStop ? '0' : '-1', 'aria-label': `${longDate(cell.date)}, ${cellSummary(cell)}` });
  Object.assign(node.dataset, { day: cell.key, week: String(week), row: String(row) });
  if (cell.key === o.day) node.setAttribute('aria-selected', 'true');
  if (cell.isToday) node.setAttribute('aria-current', 'date');
  if (cell.future) node.setAttribute('aria-disabled', 'true');
  node.append(tick(cell.level, cell.late > 0));
  return node;
}

/** Month names above the week where a month begins (and above the first week). */
function monthRow(weeks: readonly DayCell[][]): HTMLElement {
  const labels = weeks.map((week, w) => {
    const first = week.find((d) => d.date.getDate() === 1) ?? (w === 0 ? week[0] : undefined);
    return el('span', { className: 'score-month eyebrow', text: first ? monthShort(first.date) : '' });
  });
  return el('div', { className: 'score-row score-months', 'aria-hidden': 'true' }, el('span'), ...labels);
}

/** Which day holds the tab stop: the one focused before this render, the listed day, else today. */
function tabStopOf(weeks: readonly DayCell[][], o: ScoreCalendarOptions, refocus: string | undefined): string {
  const keys = new Set(weeks.flat().map((d) => d.key));
  const today = weeks.flat().find((d) => d.isToday)?.key ?? '';
  return [refocus, o.day].find((k): k is string => !!k && keys.has(k)) ?? today;
}

function toggle(o: ScoreCalendarOptions, cell: HTMLElement): void {
  if (cell.getAttribute('aria-disabled') === 'true') return;
  const day = cell.dataset.day as string;
  o.onDay(day === o.day ? undefined : day);
}

function gridKeys(grid: HTMLElement, o: ScoreCalendarOptions, weeks: number): void {
  grid.addEventListener('keydown', (event) => {
    const current = event.target as HTMLElement;
    if (!current.classList.contains('score-cell') || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      return toggle(o, current);
    }
    const next = stepCell({ week: Number(current.dataset.week), day: Number(current.dataset.row) }, event.key, weeks);
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    const target = grid.querySelector<HTMLElement>(`.score-cell[data-week="${next.week}"][data-row="${next.day}"]`);
    if (!target) return;
    current.tabIndex = -1;
    target.tabIndex = 0;
    target.focus();
  });
}

/**
 * One floating label for the grid. Under the pointer it sits over the hovered
 * cell; for keyboard focus it sits above the grid, over the column, so it
 * never hides the cells the arrow keys move to.
 */
function wireTooltip(wrap: HTMLElement, grid: HTMLElement, cells: ReadonlyMap<string, DayCell>): HTMLElement {
  const date = el('span', { className: 'score-tip-date display' });
  const counts = el('span', { className: 'score-tip-counts' });
  const tip = el('div', { className: 'score-tip', 'aria-hidden': 'true', hidden: true }, date, counts);
  const show = (node: HTMLElement, place: 'cell' | 'grid'): void => {
    const cell = cells.get(node.dataset.day ?? '');
    if (!cell) return;
    date.textContent = longDate(cell.date);
    counts.textContent = cellSummary(cell);
    tip.hidden = false;
    tip.dataset.place = place;
    const half = tip.offsetWidth / 2;
    const centre = grid.offsetLeft + node.offsetLeft + node.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(wrap.clientWidth - half, centre))}px`;
    tip.style.top = `${grid.offsetTop + (place === 'cell' ? node.offsetTop : 0)}px`;
  };
  const hide = (): void => void (tip.hidden = true);
  const on = (type: string, place: 'cell' | 'grid'): void =>
    grid.addEventListener(type, (event) => {
      const node = (event.target as HTMLElement).closest<HTMLElement>('.score-cell');
      if (node) show(node, place);
    });
  on('mouseover', 'cell');
  on('focusin', 'grid');
  grid.addEventListener('mouseleave', hide);
  grid.addEventListener('focusout', hide);
  return tip;
}

function grid(o: ScoreCalendarOptions, weeks: DayCell[][]): HTMLElement {
  const refocus = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>('.score-cell')?.dataset.day;
  const stop = tabStopOf(weeks, o, refocus);
  const rows = Array.from({ length: 7 }, (_, r) => {
    const sample = (weeks[0] as DayCell[])[r] as DayCell;
    const head = el('span', { className: 'score-weekday eyebrow', role: 'rowheader', 'aria-label': weekdayLong(sample.date), text: weekdayInitial(sample.date) });
    return el('div', { className: 'score-row', role: 'row' }, head, ...weeks.map((week, w) => cellNode(week[r] as DayCell, w, r, o, stop)));
  });
  const node = el('div', { className: 'score-grid', role: 'grid', 'aria-label': t('scoreGridLabel') }, ...rows);
  node.style.setProperty('--weeks', String(weeks.length));
  node.addEventListener('click', (event) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('.score-cell');
    if (cell) toggle(o, cell);
  });
  gridKeys(node, o, weeks.length);
  if (refocus) queueMicrotask(() => node.querySelector<HTMLElement>(`.score-cell[data-day="${refocus}"]`)?.focus());
  return node;
}

function legend(): HTMLElement {
  const item = (node: HTMLElement, label: string): HTMLElement => el('span', { className: 'score-legend-item' }, node, label);
  const steps = ([1, 2, 3] as const).map((level) => tick(level, false));
  return el(
    'div',
    { className: 'score-legend', 'aria-hidden': 'true' },
    item(tick(0, false), t('scoreLegendNone')),
    el('span', { className: 'score-legend-item' }, ...steps, t('scoreLegendMore')),
    item(tick(1, true), t('scoreLegendLate')),
  );
}

/** The finished tasks of the listed day, as ordinary task rows. */
function dayList(o: ScoreCalendarOptions): HTMLElement | null {
  const date = o.day ? fromDayKey(o.day) : undefined;
  if (!o.day || !date) return null;
  const finished = finishedOn(o.board.tips, o.day);
  const title = tf('scoreDayTitle', { date: longDate(date) });
  const close = el('button', { type: 'button', className: 'ctl', 'aria-label': t('scoreDayClose'), title: t('scoreDayClose') }, icon('close'));
  close.addEventListener('click', () => o.onDay(undefined));
  const head = el('header', { className: 'section-head score-day-head' }, el('h3', { className: 'eyebrow', text: title }), el('span', { className: 'section-count num', text: String(finished.length) }), close);
  const body = finished.length
    ? el('ul', { className: 'rows', role: 'list', 'aria-label': title }, ...finished.map((c) => cachedRow(c.tip, o.host)))
    : el('p', { className: 'score-note', text: t('scoreDayEmpty') });
  return el('section', { className: 'score-day list', 'aria-label': title }, head, body);
}

export function renderScoreCalendar(o: ScoreCalendarOptions): HTMLElement {
  const weeks = scoreWeeks(o.board.tips, o.host.now);
  const cells = new Map(weeks.flat().map((d) => [d.key, d] as const));
  const table = grid(o, weeks);
  const wrap = el('div', { className: 'score-cal-wrap' }, monthRow(weeks), table);
  wrap.append(wireTooltip(wrap, table, cells));
  return el(
    'section',
    { className: 'score-section score-cal', 'aria-label': t('scoreWeeks') },
    el('header', { className: 'score-section-head' }, el('h2', { className: 'eyebrow', text: t('scoreWeeks') }), legend()),
    wrap,
    dayList(o),
  );
}
