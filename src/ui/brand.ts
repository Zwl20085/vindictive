/**
 * The app mark: a V built from nine ticks on a 5 x 5 grid, ink with one
 * overdue-hue tick at the point where the two strokes meet (the deadline).
 * `app-icon.svg` (the source of the Tauri icon set) draws the same cells.
 */
import { t } from '../lib/i18n';
import { el } from './dom';

/** Column and row of each tick; the last one is the deadline tick. */
export const MARK_CELLS: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [4, 0], [0, 1], [4, 1], [1, 2], [3, 2], [1, 3], [3, 3], [2, 4],
];
/** Tick size and pitch on the 24-unit grid: 4 px squares, 1 px apart. */
const TICK = 4;
const PITCH = 5;

/** The mark's SVG markup: ink is `currentColor`, the deadline tick the overdue hue. */
export function markSvg(size = 24): string {
  const last = MARK_CELLS.length - 1;
  const rects = MARK_CELLS.map(([c, r], i) => `<rect x="${c * PITCH}" y="${r * PITCH}" width="${TICK}" height="${TICK}" fill="${i === last ? 'var(--urgency-overdue)' : 'currentColor'}"/>`).join('');
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" shape-rendering="crispEdges">${rects}</svg>`;
}

export function appMark(): HTMLElement {
  const mark = el('span', { className: 'app-mark', 'aria-hidden': 'true' });
  mark.innerHTML = markSvg();
  return mark;
}

export function brand(): HTMLElement {
  return el('div', { className: 'brand' }, appMark(), el('span', { className: 'brand-name', text: t('appName') }));
}
