/**
 * Keyboard shortcuts: one table that the key handler (`dispatchKey`), the
 * tooltips (`withKey`) and the `?` sheet all read, so what is shown cannot
 * drift from what the keys do.
 */
import { t, type StringKey } from '../lib/i18n';

export type ShortcutAction = 'new' | 'search' | 'palette' | 'help' | 'view' | 'undo' | 'open' | 'complete' | 'pin' | 'date' | 'snooze' | 'rename' | 'delete' | 'stage' | 'reorder' | 'move' | 'back';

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
/** Alt (and nothing else but Shift) plus one of `names`. */
const alt =
  (...names: string[]) =>
  (e: KeyboardEvent): boolean =>
    e.altKey && !e.ctrlKey && !e.metaKey && names.includes(e.key);
const ctrl =
  (name: string) =>
  (e: KeyboardEvent): boolean =>
    (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === name;
const key =
  (...names: string[]) =>
  (e: KeyboardEvent): boolean =>
    bare(e) && names.includes(e.key);

export const VIEW_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export const SHORTCUTS: readonly Shortcut[] = [
  { action: 'new', keys: ['N'], label: 'keyNew', onRow: false, match: key('n', 'N') },
  { action: 'search', keys: ['/'], label: 'keySearch', onRow: false, match: key('/') },
  { action: 'palette', keys: ['Ctrl+K'], label: 'keyPalette', onRow: false, inFields: true, match: ctrl('k') },
  { action: 'view', keys: ['1', '…', '9'], label: 'keyViews', onRow: false, match: key(...VIEW_KEYS) },
  { action: 'undo', keys: ['Ctrl+Z'], label: 'keyUndo', onRow: false, match: ctrl('z') },
  { action: 'help', keys: ['?'], label: 'keyHelp', onRow: false, match: key('?') },
  { action: 'open', keys: ['Enter'], label: 'keyOpen', onRow: true, match: key('Enter') },
  { action: 'complete', keys: ['C'], label: 'keyComplete', onRow: true, match: key('c', 'C') },
  { action: 'pin', keys: ['P'], label: 'keyPin', onRow: true, match: key('p', 'P') },
  { action: 'date', keys: ['D'], label: 'keyDate', onRow: true, match: key('d', 'D') },
  { action: 'snooze', keys: ['S'], label: 'keySnooze', onRow: true, match: key('s', 'S') },
  { action: 'rename', keys: ['E'], label: 'keyRename', onRow: true, match: key('e', 'E') },
  { action: 'delete', keys: ['Delete'], label: 'keyDelete', onRow: true, match: key('Delete') },
  { action: 'stage', keys: ['H', 'L'], label: 'keyStage', onRow: true, match: (e) => key('h', 'H', 'l', 'L')(e) || alt('ArrowLeft', 'ArrowRight')(e) },
  { action: 'reorder', keys: ['Alt+↑', 'Alt+↓'], label: 'keyReorder', onRow: true, match: alt('ArrowUp', 'ArrowDown') },
  { action: 'move', keys: ['↑', '↓'], label: 'keyMove', onRow: false, match: key('ArrowUp', 'ArrowDown', 'j', 'k') },
  { action: 'back', keys: ['Esc'], label: 'keyBack', onRow: false, inFields: true, match: key('Escape') },
];

/** Which way a `stage` or `reorder` key points: -1 left / up, 1 right / down. */
export function keyStep(event: KeyboardEvent): 1 | -1 {
  return ['h', 'H', 'ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
}

/**
 * Keys inside the calendar's month grid (it handles them itself, so focus
 * moves between days, not tasks). The sheet lists them from this table too.
 */
export const CALENDAR_KEYS: readonly { keys: readonly string[]; label: StringKey; days: Readonly<Record<string, number>>; months?: Readonly<Record<string, number>> }[] = [
  { keys: ['←', '→', '↑', '↓'], label: 'keyDays', days: { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } },
  { keys: ['PgUp', 'PgDn'], label: 'keyMonths', days: {}, months: { PageUp: -1, PageDown: 1 } },
  { keys: ['Enter'], label: 'keyOpenDay', days: {} },
];

/** Keys inside the Score view's tick calendar (`lib/score-grid.ts` `stepCell` does the moving). */
export const SCORE_KEYS: readonly { keys: readonly string[]; label: StringKey }[] = [{ keys: ['←', '→', '↑', '↓', 'Enter'], label: 'keyScoreDays' }];

/** The grid move for `key`: days or months to step, or `undefined` when the grid does not use it. */
export function calendarStep(key: string): { days: number } | { months: number } | undefined {
  for (const row of CALENDAR_KEYS) {
    if (row.days[key] !== undefined) return { days: row.days[key] as number };
    if (row.months?.[key] !== undefined) return { months: row.months[key] as number };
  }
  return undefined;
}

/** Controls that Enter and Space activate themselves (a row's own Enter = open must not take the key from them). */
const ACTIVATABLE = 'button, a[href], summary, select, [role="button"], [role="checkbox"], [role="switch"], [role^="menuitem"], [role="option"], [role="tab"]';

/** Enter or Space on a control inside a row or the panel: leave it to the control. */
export function activatesControl(event: KeyboardEvent): boolean {
  if (event.key !== 'Enter' && event.key !== ' ') return false;
  const target = event.target as Element | null;
  return !!target?.closest?.(ACTIVATABLE);
}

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
  return [...SHORTCUTS, ...CALENDAR_KEYS, ...SCORE_KEYS].map((s) => ({ keys: s.keys, label: t(s.label) }));
}
