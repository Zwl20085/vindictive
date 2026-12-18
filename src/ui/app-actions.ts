/**
 * What Settings and the notice banners can do, built from the app's board,
 * its board setter and the task controller.
 */
import { call } from '../api';
import { t } from '../lib/i18n';
import type { BoardState, Settings } from '../types';
import type { Controller } from './controller';
import type { DataActions } from './settings-data';
import { guard } from './errors';

export interface AppContext {
  board: () => BoardState | undefined;
  apply: (board: BoardState) => void;
  controller: Controller;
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
