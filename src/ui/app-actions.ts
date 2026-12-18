/**
 * What Settings and the notice banners can do, built from the app's board,
 * its board setter and the task controller.
 */
import { call } from '../api';
import { t } from '../lib/i18n';
import { dayKey } from '../lib/reldate';
import { listSections } from '../lib/views';
import type { BoardState, Settings } from '../types';
import type { PaletteActionId } from './commands';
import type { Controller } from './controller';
import { guard } from './errors';
import { baseTheme } from './settings';
import type { DataActions } from './settings-data';
import { showToast } from './toast';

export interface AppContext {
  board: () => BoardState | undefined;
  apply: (board: BoardState) => void;
  controller: Controller;
  /** Subscribe to board changes; returns the unsubscribe. */
  watchBoard: (cb: () => void) => () => void;
}

export interface SettingsActions extends DataActions {
  current: () => Settings;
  onSave: (settings: Settings) => Promise<void>;
}

export function settingsActions(ctx: AppContext): SettingsActions {
  return {
    current: () => ctx.board()?.settings as Settings,
    onSave: async (settings) => ctx.apply(await call('save_settings', { settings })),
    onPickFolder: () => call('pick_folder'),
    onOpenFolder: () => call('open_folder'),
    onRescan: async () => ctx.apply(await call('sync_now')),
    lastSync: () => ctx.board()?.last_sync,
    listTrash: () => call('list_trash'),
    onRestore: (name) => ctx.controller.restore(name),
    onEmptyTrash: () => call('empty_trash'),
    onBoardChange: (cb) => ctx.watchBoard(cb),
  };
}

export interface NoticeActions {
  dismissNotice: () => void;
  useWidget: () => void;
  retrySync: () => void;
}

export function noticeActions(ctx: AppContext): NoticeActions {
  const dismiss = async (): Promise<void> => {
    const settings = await guard(t('errAction'), () => call('dismiss_window_notice'));
    const board = ctx.board();
    if (settings && board) ctx.apply({ ...board, settings });
  };
  const adopt = (board: BoardState | undefined): void => {
    if (board) ctx.apply(board);
  };
  return {
    dismissNotice: () => void dismiss(),
    useWidget: () => {
      const s = ctx.board()?.settings;
      if (s) void guard(t('errAction'), () => call('save_settings', { settings: { ...s, window_mode: 'widget' } })).then(adopt).then(dismiss);
    },
    retrySync: () => void guard(t('errSync'), () => call('sync_now')).then(adopt),
  };
}

export interface CommandHooks {
  focusCapture: () => void;
  openHelp: () => void;
  openSettings: () => void;
}

/** What each palette action does. */
export function commandActions(ctx: AppContext, hooks: CommandHooks): Record<PaletteActionId, () => void> {
  const save = (patch: (s: Settings) => Partial<Settings>): void => {
    const s = ctx.board()?.settings;
    if (s) void guard(t('errAction'), () => call('save_settings', { settings: { ...s, ...patch(s) } })).then((b) => (b ? ctx.apply(b) : undefined));
  };
  const rescheduleOverdue = (): void => {
    const board = ctx.board();
    const now = new Date();
    const overdue = board ? (listSections(board, { view: 'today' }, now, 'en').find((s) => s.key === 'overdue')?.tips ?? []) : [];
    if (!overdue.length) return void showToast(t('nothingOverdue'));
    void ctx.controller.rescheduleAll(
      overdue.map((tip) => tip.id),
      dayKey(now),
    );
  };
  return {
    new: hooks.focusCapture,
    undo: () => void ctx.controller.undo(),
    shortcuts: hooks.openHelp,
    theme: () => save((s) => ({ theme: baseTheme(s.theme) === 'light' ? 'dark' : 'light' })),
    density: () => save((s) => ({ density: s.density === 'compact' ? 'comfortable' : 'compact' })),
    settings: hooks.openSettings,
    overdue: rescheduleOverdue,
  };
}
