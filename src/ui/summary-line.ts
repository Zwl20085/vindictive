/**
 * The line under the Today heading: "5 overdue · 3 today · 2 done", each
 * numeral in its hue (overdue, the critical hue for today, success for done).
 * Zero parts are left out; with nothing at all it falls back to the subtitle.
 */
import type { DaySummary } from '../lib/day-summary';
import { t, type StringKey } from '../lib/i18n';
import { el } from './dom';

const PARTS: ReadonlyArray<readonly [keyof DaySummary, StringKey]> = [
  ['overdue', 'sumOverdue'],
  ['today', 'sumToday'],
  ['done', 'sumDone'],
];

/** One part: the template's text around `{n}`, the numeral in its own span. */
function part(key: keyof DaySummary, template: string, n: number): HTMLElement {
  const [before = '', after = ''] = template.split('{n}');
  const node = el('span', { className: 'summary-part' }, before, el('span', { className: 'summary-num display', text: String(n) }), after);
  node.dataset.part = key;
  return node;
}

export function summaryLine(summary: DaySummary): HTMLElement {
  const parts = PARTS.filter(([key]) => summary[key] > 0).map(([key, label]) => part(key, t(label), summary[key]));
  const line = el('p', { className: 'view-sub day-summary' });
  if (!parts.length) {
    line.textContent = t('subToday');
    return line;
  }
  parts.forEach((node, i) => line.append(...(i ? [el('span', { className: 'summary-sep', 'aria-hidden': 'true', text: ' · ' })] : []), node));
  return line;
}
