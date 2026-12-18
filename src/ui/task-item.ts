/**
 * What every task item shares, whatever its shape (list row, board card,
 * calendar chip): the tickbox and one set of gestures (click opens,
 * right-click menu, drag carries the task id). Principle 9.
 */
import { t } from '../lib/i18n';
import { toneOf } from '../lib/urgency';
import type { Tip } from '../types';
import { el } from './dom';
import { TASK_MIME } from './drag';
import { icon } from './icons';
import { showMenu } from './menu';
import { completeWithMotion, rowMenuItems, type RowHost } from './row-actions';
import { withKey } from './shortcuts';

/** Every focusable task item in the main column: rows, cards and calendar chips. */
export const TASK_SELECTOR = '.row[data-id], .task-card[data-id], .cal-chip[data-id]';

/** The tickbox: coloured by urgency then priority; click = Done (or Reopen). `item` strikes and fades. */
export function taskTickbox(tip: Tip, host: RowHost, item: HTMLElement): HTMLButtonElement {
  const done = tip.status === 'done';
  const label = done ? t('reopen') : t('markDone');
  const button = el('button', { type: 'button', className: 'tickbox', role: 'checkbox', 'aria-checked': String(done), 'aria-label': label, title: withKey(label, 'complete') }, icon('check'));
  button.dataset.tone = toneOf(tip, host.now);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    completeWithMotion(item, tip, host);
  });
  return button;
}

/** Click opens the panel, right-click opens the row menu, drag carries the task. */
export function wireTaskGestures(item: HTMLElement, tip: Tip, host: RowHost): void {
  item.dataset.id = tip.id;
  item.draggable = true;
  if (tip.status === 'done') item.classList.add('is-done');
  if (host.selected === tip.id) {
    item.classList.add('is-selected');
    item.setAttribute('aria-current', 'true');
  }
  item.addEventListener('click', () => host.open(tip.id));
  item.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    showMenu(event.clientX, event.clientY, rowMenuItems(tip, host, item), item, tip.title);
  });
  item.addEventListener('dragstart', (event) => {
    event.stopPropagation();
    event.dataTransfer?.setData(TASK_MIME, tip.id);
    event.dataTransfer?.setData('text/plain', tip.title);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    item.classList.add('is-dragging');
  });
  item.addEventListener('dragend', () => item.classList.remove('is-dragging'));
}
