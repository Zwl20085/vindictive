/**
 * The task row, the same in every list: tickbox (Done), title with its
 * quiet extras, right-aligned meta in fixed columns, and a hover / focus
 * action strip. Right-click opens the same actions as a menu.
 */
import { t } from '../lib/i18n';
import type { Tip } from '../types';
import { el } from './dom';
import { icon, type IconName } from './icons';
import { checklistText, dueText, extraIcons, kindIcon, priorityText, stageChip, tagList } from './meta';
import { showMenuAt } from './menu';
import { RowCache } from './row-cache';
import { isOverdue, moveToTomorrow, snoozeItems, type RowHost } from './row-actions';
import { withKey, type ShortcutAction } from './shortcuts';
import { taskTickbox, wireTaskGestures } from './task-item';

function stripButton(name: IconName, label: string, action: ShortcutAction | undefined, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = el('button', { type: 'button', className: 'ctl strip-btn', 'aria-label': label, title: action ? withKey(label, action) : label }, icon(name));
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(button);
  });
  return button;
}

function strip(tip: Tip, host: RowHost): HTMLElement {
  const group = el('div', { className: 'row-strip', role: 'group', 'aria-label': t('moreActions') });
  if (tip.status === 'open') {
    if (isOverdue(tip, host.now)) {
      const tomorrow = el('button', { type: 'button', className: 'ctl strip-text', text: t('tomorrowAction'), title: t('moveTomorrow') });
      tomorrow.addEventListener('click', (event) => {
        event.stopPropagation();
        moveToTomorrow(tip, host);
      });
      group.append(tomorrow);
    }
    group.append(
      stripButton('pin', tip.pinned ? t('unpin') : t('pin'), 'pin', () => void host.actions.pin(tip.id, !tip.pinned)),
      stripButton('snooze', t('snooze'), undefined, (b) => showMenuAt(b, snoozeItems(tip, host), t('snooze'))),
      stripButton('calendar', t('editDate'), 'date', (b) => host.datePicker(tip, b)),
    );
  }
  group.append(stripButton('trash', t('delete'), 'delete', () => void host.actions.remove(tip.id)));
  if (tip.pinned) group.querySelector('.strip-btn')?.setAttribute('aria-pressed', 'true');
  return group;
}

function cell(name: string, content: HTMLElement | null): HTMLElement {
  return el('span', { className: `cell cell-${name}` }, content);
}

export interface RowOptions {
  /** The list's heading names the day: the due cell shows only the time. */
  clockOnly?: boolean;
}

/** One task row. */
export function renderRow(tip: Tip, host: RowHost, options: RowOptions = {}): HTMLElement {
  const row = el('li', { className: 'row', tabindex: '0', 'aria-label': tip.title });
  wireTaskGestures(row, tip, host);
  const title = el('span', { className: 'row-title', text: tip.title, title: tip.title });
  row.append(
    taskTickbox(tip, host, row),
    el('div', { className: 'row-main' }, title, kindIcon(tip), checklistText(tip), stageChip(tip)),
    el('div', { className: 'row-meta' }, cell('extras', extraIcons(tip, host.lang)), cell('prio', priorityText(tip)), cell('due', dueText(tip, host.now, host.lang, options.clockOnly)), cell('tags', tagList(tip.tags))),
    strip(tip, host),
  );
  return row;
}

/** Rows outlive a render: one built for a task object is reused, in any list view or the Score day list, while its signature holds. */
const rows = new RowCache();

/** The row for `tip`, reused when nothing it shows has changed. A task may appear only once per render. */
export function cachedRow(tip: Tip, host: RowHost): HTMLElement {
  return rows.get(tip, host, () => renderRow(tip, host));
}
