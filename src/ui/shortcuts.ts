/**
 * Board keyboard shortcuts: one table that both the key handler
 * (`dispatchKey`) and the cheat sheet (`cheatsheet.ts`) read, so the list on
 * screen cannot drift from what the keys do.
 */
import type { StringKey } from '../lib/i18n';

export type ShortcutAction = 'new' | 'search' | 'help' | 'open' | 'edit' | 'complete' | 'pin' | 'delete' | 'focus' | 'move' | 'back';

export interface Shortcut {
  action: ShortcutAction;
  /** Keys as the cheat sheet shows them. */
  keys: readonly string[];
  label: StringKey;
  /** Acts on the focused tile; ignored when no tile has focus. */
  onTile: boolean;
  match: (event: KeyboardEvent) => boolean;
}

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
/** No Ctrl, Alt or Meta (Shift is part of keys like `?` and `+`). */
const bare = (e: KeyboardEvent): boolean => !e.ctrlKey && !e.altKey && !e.metaKey;
const key =
  (...names: string[]) =>
  (e: KeyboardEvent): boolean =>
    bare(e) && names.includes(e.key);

export const SHORTCUTS: readonly Shortcut[] = [
  { action: 'new', keys: ['N', '+', 'Insert'], label: 'keyNew', onTile: false, match: key('n', '+', 'Insert') },
  { action: 'search', keys: ['/'], label: 'keySearch', onTile: false, match: key('/') },
  { action: 'help', keys: ['?'], label: 'keyHelp', onTile: false, match: key('?') },
  { action: 'open', keys: ['Enter', 'Space'], label: 'keyOpen', onTile: true, match: key('Enter', ' ') },
  { action: 'edit', keys: ['E'], label: 'keyEdit', onTile: true, match: key('e') },
  { action: 'complete', keys: ['C'], label: 'keyComplete', onTile: true, match: key('c') },
  { action: 'pin', keys: ['P'], label: 'keyPin', onTile: true, match: key('p') },
  { action: 'delete', keys: ['Delete'], label: 'keyDelete', onTile: true, match: key('Delete') },
  { action: 'focus', keys: ['←', '→', '↑', '↓'], label: 'keyFocus', onTile: true, match: key(...ARROWS) },
  { action: 'move', keys: ['Alt+← → ↑ ↓'], label: 'keyMove', onTile: true, match: (e) => e.altKey && !e.ctrlKey && !e.metaKey && ARROWS.includes(e.key) },
  { action: 'back', keys: ['Esc'], label: 'keyBack', onTile: false, match: key('Escape') },
];

/** The shortcut `event` triggers, if any. */
export function findShortcut(event: KeyboardEvent): Shortcut | undefined {
  return SHORTCUTS.find((s) => s.match(event));
}

/**
 * What a handler did: `true` when it took the key (the default is then
 * prevented), `false` to leave the key to the browser (Enter on a tile).
 */
export type KeyHandler = (tileId: string | undefined, event: KeyboardEvent) => boolean;
export type KeyHandlers = Partial<Record<ShortcutAction, KeyHandler>>;

/** Run the handler for `event`. `tileId` is the focused tile, if any. */
export function dispatchKey(event: KeyboardEvent, tileId: string | undefined, handlers: KeyHandlers): boolean {
  const shortcut = findShortcut(event);
  if (!shortcut || (shortcut.onTile && !tileId)) return false;
  const taken = handlers[shortcut.action]?.(tileId, event) ?? false;
  if (taken) event.preventDefault();
  return taken;
}
