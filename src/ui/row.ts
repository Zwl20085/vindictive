/**
 * The task row, the same in every list: check ring (Done), title with its
 * quiet extras, right-aligned meta in fixed columns, and a hover / focus
 * action strip. Right-click opens the same actions as a menu.
 */
import { t } from '../lib/i18n';
import { toneOf } from '../lib/urgency';
import type { Tip } from '../types';
import { el } from './dom';
import { TASK_MIME } from './drag';
import { icon, type IconName } from './icons';
import { checklistText, dueText, extraIcons, kindIcon, priorityText, stagePill, tagList } from './meta';
import { showMenu, showMenuAt } from './menu';
import { completeWithMotion, isOverdue, moveToTomorrow, rowMenuItems, snoozeItems, type RowHost } from './row-actions';
import { withKey, type ShortcutAction } from './shortcuts';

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

function ring(tip: Tip, host: RowHost, row: HTMLElement): HTMLButtonElement {
  const done = tip.status === 'done';
  const label = done ? t('reopen') : t('markDone');
  const button = el('button', { type: 'button', className: 'ring', role: 'checkbox', 'aria-checked': String(done), 'aria-label': label, title: withKey(label, 'complete') }, icon('check'));
  button.dataset.tone = toneOf(tip, host.now);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    completeWithMotion(row, tip, host);
  });
  return button;
}

function cell(name: string, content: HTMLElement | null): HTMLElement {
  return el('span', { className: `cell cell-${name}` }, content);
}

/** One task row. */
export function renderRow(tip: Tip, host: RowHost): HTMLElement {
  const row = el('li', { className: 'row', tabindex: '0', 'aria-label': tip.title, draggable: 'true' });
  row.dataset.id = tip.id;
  if (tip.status === 'done') row.classList.add('is-done');
  if (host.selected === tip.id) {
    row.classList.add('is-selected');
    row.setAttribute('aria-current', 'true');
  }
  const title = el('span', { className: 'row-title', text: tip.title, title: tip.title });
  row.append(
    ring(tip, host, row),
    el('div', { className: 'row-main' }, title, kindIcon(tip), checklistText(tip), stagePill(tip)),
    el('div', { className: 'row-meta' }, cell('extras', extraIcons(tip, host.lang)), cell('prio', priorityText(tip)), cell('due', dueText(tip, host.now, host.lang)), cell('tags', tagList(tip.tags))),
    strip(tip, host),
  );
  row.addEventListener('click', () => host.open(tip.id));
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    showMenu(event.clientX, event.clientY, rowMenuItems(tip, host, row), row, tip.title);
  });
  row.addEventListener('dragstart', (event) => {
    event.dataTransfer?.setData(TASK_MIME, tip.id);
    event.dataTransfer?.setData('text/plain', tip.title);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    row.classList.add('is-dragging');
  });
  row.addEventListener('dragend', () => row.classList.remove('is-dragging'));
  return row;
}
