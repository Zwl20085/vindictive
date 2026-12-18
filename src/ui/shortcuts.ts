/**
 * Keyboard shortcuts: one table that the key handler (`dispatchKey`), the
 * tooltips (`withKey`) and the `?` sheet all read, so what is shown cannot
 * drift from what the keys do.
 */
import { t, type StringKey } from '../lib/i18n';

export type ShortcutAction = 'new' | 'search' | 'help' | 'view' | 'undo' | 'open' | 'complete' | 'pin' | 'date' | 'snooze' | 'rename' | 'delete' | 'move' | 'back';

export interface Shortcut {
  action: ShortcutAction;
  /** Keys as the sheet and tooltips show them. */
  keys: readonly string[];
  label: StringKey;
  /** Acts on the focused task row; ignored when no row has focus. */
  onRow: boolean;
  /** Still works while typing in a field. */
  inFields?: boolean;
  match: (event: KeyboardEvent) => boolean;
}

/** No Ctrl, Alt or Meta (Shift is part of keys like `?`). */
const bare = (e: KeyboardEvent): boolean => !e.ctrlKey && !e.altKey && !e.metaKey;
const key =
  (...names: string[]) =>
  (e: KeyboardEvent): boolean =>
    bare(e) && names.includes(e.key);

export const VIEW_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;

export const SHORTCUTS: readonly Shortcut[] = [
  { action: 'new', keys: ['N'], label: 'keyNew', onRow: false, match: key('n', 'N') },
  { action: 'search', keys: ['/'], label: 'keySearch', onRow: false, match: key('/') },
  { action: 'view', keys: ['1', '…', '8'], label: 'keyViews', onRow: false, match: key(...VIEW_KEYS) },
  { action: 'undo', keys: ['Ctrl+Z'], label: 'keyUndo', onRow: false, match: (e) => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z' },
  { action: 'help', keys: ['?'], label: 'keyHelp', onRow: false, match: key('?') },
  { action: 'open', keys: ['Enter'], label: 'keyOpen', onRow: true, match: key('Enter') },
  { action: 'complete', keys: ['C'], label: 'keyComplete', onRow: true, match: key('c', 'C') },
  { action: 'pin', keys: ['P'], label: 'keyPin', onRow: true, match: key('p', 'P') },
  { action: 'date', keys: ['D'], label: 'keyDate', onRow: true, match: key('d', 'D') },
  { action: 'snooze', keys: ['S'], label: 'keySnooze', onRow: true, match: key('s', 'S') },
  { action: 'rename', keys: ['E'], label: 'keyRename', onRow: true, match: key('e', 'E') },
  { action: 'delete', keys: ['Delete'], label: 'keyDelete', onRow: true, match: key('Delete') },
  { action: 'move', keys: ['↑', '↓'], label: 'keyMove', onRow: false, match: key('ArrowUp', 'ArrowDown', 'j', 'k') },
  { action: 'back', keys: ['Esc'], label: 'keyBack', onRow: false, inFields: true, match: key('Escape') },
];

/** The shortcut `event` triggers, if any. */
export function findShortcut(event: KeyboardEvent): Shortcut | undefined {
  return SHORTCUTS.find((s) => s.match(event));
}

/** The keys of `action` as one label, e.g. `P` or `Ctrl+Z`. */
export function keysOf(action: ShortcutAction): string {
  return SHORTCUTS.find((s) => s.action === action)?.keys.join(' ') ?? '';
}

/** A tooltip naming the control's shortcut: `Pin (P)`. */
export function withKey(label: string, action: ShortcutAction): string {
  const keys = keysOf(action);
  return keys ? `${label} (${keys})` : label;
}

/** Tooltip for the view tab at position `index` (0-based). */
export function viewTooltip(label: string, index: number): string {
  return `${label} (${index + 1})`;
}

/**
 * What a handler did: `true` when it took the key (the default is then
 * prevented), `false` to leave the key to the browser.
 */
export type KeyHandler = (rowId: string | undefined, event: KeyboardEvent) => boolean;
export type KeyHandlers = Partial<Record<ShortcutAction, KeyHandler>>;

/** Run the handler for `event`. `rowId` is the focused task row, if any; `typing` when a field has focus. */
export function dispatchKey(event: KeyboardEvent, rowId: string | undefined, handlers: KeyHandlers, typing = false): boolean {
  const shortcut = findShortcut(event);
  if (!shortcut || (shortcut.onRow && !rowId) || (typing && !shortcut.inFields)) return false;
  const taken = handlers[shortcut.action]?.(rowId, event) ?? false;
  if (taken) event.preventDefault();
  return taken;
}

/** Sheet rows: keys and the translated label. */
export function shortcutRows(): { keys: readonly string[]; label: string }[] {
  return SHORTCUTS.map((s) => ({ keys: s.keys, label: t(s.label) }));
}
