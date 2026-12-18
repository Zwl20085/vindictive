/**
 * `?` overlay: the board's keyboard shortcuts, built from `SHORTCUTS` (the
 * table the key handler uses) plus the two global hotkeys from Settings.
 */
import { t } from '../lib/i18n';
import type { Settings } from '../types';
import { el } from './dom';
import { SHORTCUTS } from './shortcuts';

const OVERLAY_CLASS = 'cheatsheet';

function row(keys: readonly string[], label: string): HTMLElement {
  return el('tr', {}, el('td', { className: 'cheatsheet-keys' }, ...keys.map((k) => el('kbd', { text: k }))), el('td', { text: label }));
}

/** The overlay element, or `null` when it is closed. */
function current(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${OVERLAY_CLASS}`);
}

export function isCheatSheetOpen(): boolean {
  return current() !== null;
}

export function closeCheatSheet(): void {
  current()?.remove();
}

/** Open the overlay over `root`; any key or click closes it. */
export function openCheatSheet(root: HTMLElement, settings?: Settings): HTMLElement {
  closeCheatSheet();
  const rows = SHORTCUTS.map((s) => row(s.keys, t(s.label)));
  if (settings?.hotkey) rows.push(row([settings.hotkey], t('keyCapture')));
  if (settings?.board_hotkey) rows.push(row([settings.board_hotkey], t('keyPeek')));
  const overlay = el(
    'div',
    { className: OVERLAY_CLASS, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('shortcutsTitle'), tabindex: '-1' },
    el('h2', { className: 'cheatsheet-title', text: t('shortcutsTitle') }),
    el('table', { className: 'cheatsheet-table' }, el('tbody', {}, ...rows)),
    el('p', { className: 'cheatsheet-hint', text: t('shortcutsClose') }),
  );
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
