/**
 * What the Ctrl+K palette offers: actions, views and tasks. Actions that
 * have a key name it from the shortcut table (`keysOf`), and views use the
 * same tab list and numbers as the nav, so the palette, the tooltips and the
 * `?` sheet cannot drift apart.
 */
import { t, type StringKey } from '../lib/i18n';
import { relativeDue } from '../lib/reldate';
import { openTips } from '../lib/views';
import type { BoardState, Language } from '../types';
import { TABS } from './nav';
import { keysOf, type ShortcutAction } from './shortcuts';
import type { Route } from './store';

export type PaletteGroup = 'actions' | 'views' | 'tasks';
export const PALETTE_GROUPS: readonly PaletteGroup[] = ['actions', 'views', 'tasks'];

export interface PaletteEntry {
  id: string;
  group: PaletteGroup;
  label: string;
  /** Quiet text on the right: a due date, or the keys. */
  hint?: string;
  /** Keys shown as `kbd`. */
  keys?: string;
  run: () => void;
}

export type PaletteActionId = 'new' | 'undo' | 'shortcuts' | 'theme' | 'density' | 'settings' | 'overdue';

/** The palette's actions; `shortcut` names the row of the shortcut table whose keys it shows. */
export const PALETTE_ACTIONS: readonly { id: PaletteActionId; label: StringKey; shortcut?: ShortcutAction }[] = [
  { id: 'new', label: 'cmdNewTask', shortcut: 'new' },
  { id: 'overdue', label: 'cmdOverdueToday' },
  { id: 'undo', label: 'cmdUndo', shortcut: 'undo' },
  { id: 'theme', label: 'cmdTheme' },
  { id: 'density', label: 'cmdDensity' },
  { id: 'settings', label: 'cmdSettings' },
  { id: 'shortcuts', label: 'cmdShortcuts', shortcut: 'help' },
];

export interface CommandContext {
  board: () => BoardState | undefined;
  now: Date;
  lang: Language;
  actions: Readonly<Record<PaletteActionId, () => void>>;
  go: (route: Route) => void;
  openTask: (id: string) => void;
}

/** Every entry the palette can show, before ranking: actions, views, then open tasks and the done ones. */
export function paletteEntries(ctx: CommandContext): PaletteEntry[] {
  const actions = PALETTE_ACTIONS.map(
    (a): PaletteEntry => ({ id: `action:${a.id}`, group: 'actions', label: t(a.label), keys: a.shortcut ? keysOf(a.shortcut) : undefined, run: ctx.actions[a.id] }),
  );
  const views = [
    ...TABS.map((tab, i): PaletteEntry => ({ id: `view:${tab.view}`, group: 'views', label: t(tab.label), keys: String(i + 1), run: () => ctx.go({ view: tab.view } as Route) })),
    { id: 'view:settings', group: 'views' as const, label: t('settings'), run: () => ctx.go({ view: 'settings' }) },
  ];
  const board = ctx.board();
  const open = board ? openTips(board, ctx.now) : [];
  const done = board ? board.tips.filter((tip) => tip.status === 'done') : [];
  const tasks = [...open, ...done].map(
    (tip): PaletteEntry => ({
      id: `task:${tip.id}`,
      group: 'tasks',
      label: tip.title,
      hint: tip.status === 'done' ? t('done') : relativeDue(tip, ctx.now, ctx.lang),
      run: () => ctx.openTask(tip.id),
    }),
  );
  return [...actions, ...views, ...tasks];
}
