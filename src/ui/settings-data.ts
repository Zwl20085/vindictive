/**
 * Settings > Data: the tasks folder, rescan, the external editor, and the
 * trash (restore, or empty it after the app's only confirmation).
 */
import { locale, t, tf } from '../lib/i18n';
import { relativePhrase } from '../lib/reldate';
import { parseNaive } from '../lib/time';
import type { Settings, TrashItem } from '../types';
import { el, mount } from './dom';
import { errorMessage } from './errors';
import { icon } from './icons';

export interface DataActions {
  onPickFolder: () => Promise<string | null>;
  onOpenFolder: () => Promise<void>;
  onRescan: () => Promise<void>;
  lastSync: () => string | undefined;
  listTrash: () => Promise<TrashItem[]>;
  onRestore: (name: string) => Promise<void>;
  onEmptyTrash: () => Promise<number>;
  /** Call `cb` after every board update (a delete elsewhere, a sync); returns the way to stop. */
  onBoardChange: (cb: () => void) => () => void;
}

function when(naive: string | undefined): string {
  const at = parseNaive(naive);
  return at ? relativePhrase(at, new Date(), locale(), true) : '';
}

function button(label: string, onClick: () => void, extra = 'ctl ctl-outline'): HTMLButtonElement {
  const b = el('button', { type: 'button', className: extra, text: label });
  b.addEventListener('click', onClick);
  return b;
}

function folderRows(s: Settings, actions: DataActions, status: HTMLElement): HTMLElement[] {
  const input = el('input', { type: 'text', className: 'field', name: 'folder', value: s.folder, autocomplete: 'off', spellcheck: 'false', id: 'set-folder' });
  const fail = (error: unknown): void => {
    status.textContent = errorMessage(error);
    status.dataset.state = 'error';
  };
  const browse = button(`${t('browse')}…`, () => {
    actions
      .onPickFolder()
      .then((picked) => {
        if (!picked) return;
        input.value = picked;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })
      .catch(fail);
  });
  const open = button(t('openFolder'), () => void actions.onOpenFolder().catch(fail));
  const sync = el('span', { className: 'set-hint', text: actions.lastSync() ? tf('lastSync', { when: when(actions.lastSync()) }) : '' });
  const rescan = button(t('rescan'), () => void actions.onRescan().then(() => (sync.textContent = tf('lastSync', { when: when(actions.lastSync()) })), fail));
  return [
    el('div', { className: 'set-row set-row-stack' }, el('div', { className: 'set-text' }, el('label', { className: 'set-label', for: 'set-folder', text: t('tipsFolder') }), el('span', { className: 'set-hint', text: t('folderHint') })), el('div', { className: 'set-control set-folder' }, input, browse, open)),
    el('div', { className: 'set-row' }, el('div', { className: 'set-text' }, el('span', { className: 'set-label', text: t('rescan') }), sync), el('div', { className: 'set-control' }, rescan)),
  ];
}

function trashRow(item: TrashItem, actions: DataActions, refresh: () => void): HTMLElement {
  const restore = el('button', { type: 'button', className: 'ctl ctl-outline' }, icon('restore'), t('restore'));
  restore.addEventListener('click', () => void actions.onRestore(item.name).then(refresh));
  return el('li', { className: 'trash-item' }, el('span', { className: 'trash-text' }, el('span', { className: 'trash-title', text: item.title || item.name }), el('span', { className: 'set-hint', text: tf('deletedWhen', { when: when(item.deleted_at) }) })), restore);
}

/** The inline confirmation for emptying the trash: the one place the app asks first. */
function confirmEmpty(count: number, opener: HTMLElement, onConfirm: () => void): HTMLElement {
  const dialog = el('div', { className: 'confirm', role: 'alertdialog', 'aria-label': t('emptyTrash') });
  const dismiss = (): void => {
    dialog.remove();
    opener.focus();
  };
  const cancel = button(t('cancel'), dismiss);
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    dismiss();
  });
  const go = button(t('emptyTrash'), () => {
    dialog.remove();
    onConfirm();
  }, 'ctl ctl-outline ctl-danger');
  dialog.append(el('p', { text: tf('emptyTrashConfirm', { n: count }) }), el('div', { className: 'confirm-actions' }, cancel, go));
  queueMicrotask(() => cancel.focus());
  return dialog;
}

function trashSection(actions: DataActions): HTMLElement {
  const list = el('ul', { className: 'trash-list' });
  const tools = el('div', { className: 'set-control' });
  const box = el('div', { className: 'set-row set-row-stack' });
  const refresh = (): void => {
    void actions
      .listTrash()
      .then((items) => {
        mount(list, ...(items.length ? items.map((item) => trashRow(item, actions, refresh)) : [el('li', { className: 'set-hint', text: t('trashEmpty') })]));
        const empty = button(
          t('emptyTrash'),
          () => {
            box.querySelector('.confirm')?.remove();
            box.append(confirmEmpty(items.length, empty, () => void actions.onEmptyTrash().then(refresh)));
          },
          'ctl ctl-outline ctl-danger',
        );
        empty.disabled = items.length === 0;
        mount(tools, empty);
      })
      .catch((error: unknown) => mount(list, el('li', { className: 'set-hint', text: errorMessage(error) })));
  };
  box.append(el('div', { className: 'set-row' }, el('div', { className: 'set-text' }, el('span', { className: 'set-label', text: t('trash') }), el('span', { className: 'set-hint', text: t('trashHint') })), tools), list);
  refresh();
  const stop = actions.onBoardChange(() => (box.isConnected ? refresh() : stop()));
  return box;
}

export function renderData(s: Settings, actions: DataActions): HTMLElement[] {
  const status = el('p', { className: 'set-status', role: 'status' });
  const editor = el('input', { type: 'text', className: 'field', name: 'editor_command', value: s.editor_command, placeholder: 'code', autocomplete: 'off', spellcheck: 'false', id: 'set-editor' });
  return [
    ...folderRows(s, actions, status),
    el('div', { className: 'set-row' }, el('div', { className: 'set-text' }, el('label', { className: 'set-label', for: 'set-editor', text: t('editorCommand') })), el('div', { className: 'set-control' }, editor)),
    trashSection(actions),
    status,
  ];
}
