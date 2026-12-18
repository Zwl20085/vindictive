/**
 * `?` overlay: the keyboard shortcuts, built from `SHORTCUTS` (the table the
 * key handler uses) plus the global hotkeys from Settings. The peek hotkey
 * only exists in desktop widget mode.
 */
import { t } from '../lib/i18n';
import type { Settings } from '../types';
import { el } from './dom';
import { shortcutRows } from './shortcuts';

const OVERLAY_CLASS = 'cheatsheet';

function row(keys: readonly string[], label: string): HTMLElement {
  return el('tr', {}, el('td', { className: 'cheatsheet-keys' }, ...keys.map((k) => el('kbd', { text: k }))), el('td', { text: label }));
}

function current(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${OVERLAY_CLASS}`);
}

export function isCheatSheetOpen(): boolean {
  return current() !== null;
}

let returnTo: HTMLElement | undefined;

export function closeCheatSheet(): void {
  const open = current();
  open?.remove();
  if (open && returnTo?.isConnected) returnTo.focus();
  returnTo = undefined;
}

/** Open the overlay over `root`; any key or click closes it and focus returns. */
export function openCheatSheet(root: HTMLElement, settings?: Settings): HTMLElement {
  closeCheatSheet();
  const active = document.activeElement;
  returnTo = active instanceof HTMLElement ? active : undefined;
  const rows = shortcutRows().map((r) => row(r.keys, r.label));
  if (settings?.hotkey) rows.push(row([settings.hotkey], t('keyCapture')));
  if (settings?.board_hotkey && settings.window_mode === 'widget') rows.push(row([settings.board_hotkey], t('keyPeek')));
  const card = el(
    'div',
    { className: 'cheatsheet-card' },
    el('h2', { className: 'cheatsheet-title', text: t('shortcutsTitle') }),
    el('table', { className: 'cheatsheet-table' }, el('tbody', {}, ...rows)),
    el('p', { className: 'cheatsheet-hint', text: t('shortcutsClose') }),
  );
  const overlay = el('div', { className: OVERLAY_CLASS, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('shortcutsTitle'), tabindex: '-1' }, card);
  const close = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    closeCheatSheet();
  };
  overlay.addEventListener('keydown', close);
  overlay.addEventListener('click', close);
  root.append(overlay);
  overlay.focus();
  return overlay;
}
