/** Banners above the view: the one-time window-mode notice and the sync problem banner (invisible while healthy). */
import { t } from '../lib/i18n';
import type { BoardState } from '../types';
import { el } from './dom';
import { icon } from './icons';

export interface NoticeActions {
  useWidget: () => void;
  dismissNotice: () => void;
  retrySync: () => void;
}

function button(label: string, onClick: () => void, className = 'ctl ctl-outline'): HTMLButtonElement {
  const b = el('button', { type: 'button', className, text: label });
  b.addEventListener('click', onClick);
  return b;
}

export function renderNotices(board: BoardState | undefined, actions: NoticeActions): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (board?.settings.window_notice) {
    out.push(
      el(
        'div',
        { className: 'banner banner-info', role: 'status' },
        icon('sidebar', 20),
        el('div', { className: 'banner-text' }, el('strong', { text: t('windowNoticeTitle') }), el('span', { className: 'banner-detail', text: t('windowNoticeBody') })),
        button(t('switchToWidget'), actions.useWidget),
        button(t('gotIt'), actions.dismissNotice),
      ),
    );
  }
  if (board?.sync_error) {
    out.push(
      el(
        'div',
        { className: 'banner banner-error', role: 'alert' },
        icon('alert', 20),
        el('div', { className: 'banner-text' }, el('strong', { text: t('errSync') }), el('span', { className: 'banner-detail', text: board.sync_error })),
        button(t('tryAgain'), actions.retrySync),
      ),
    );
  }
  return out;
}
