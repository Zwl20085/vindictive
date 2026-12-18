import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../lib/i18n';
import type { Settings, TrashItem } from '../types';
import { renderData, type DataActions } from './settings-data';

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const items = (): TrashItem[] => [
  { name: 'b.md', title: 'Book the room', deleted_at: '2026-12-18T09:00:00' },
  { name: 'a.md', title: '', deleted_at: '2026-12-10T09:00:00' },
];

function setup(trash: TrashItem[]): { actions: DataActions; box: HTMLElement; state: { trash: TrashItem[] } } {
  const state = { trash };
  const actions: DataActions = {
    onPickFolder: vi.fn(async () => null),
    onOpenFolder: vi.fn(async () => undefined),
    onRescan: vi.fn(async () => undefined),
    lastSync: () => undefined,
    listTrash: vi.fn(async () => state.trash),
    onRestore: vi.fn(async (name: string) => void (state.trash = state.trash.filter((x) => x.name !== name))),
    onEmptyTrash: vi.fn(async () => {
      const n = state.trash.length;
      state.trash = [];
      return n;
    }),
  };
  const box = document.createElement('div');
  box.append(...renderData({ folder: 'C:\\Tasks', editor_command: 'code' } as Settings, actions));
  document.body.replaceChildren(box);
  return { actions, box, state };
}

afterEach(() => setLocale('en'));

describe('Settings > Data: recently deleted', () => {
  it('lists deleted tasks newest first with when, falling back to the file name for an untitled one', async () => {
    const { box } = setup(items());
    await settle();
    expect(box.textContent).toContain('Recently deleted');
    const rows = Array.from(box.querySelectorAll('.trash-item'));
    expect(rows.map((r) => r.querySelector('.trash-title')?.textContent)).toEqual(['Book the room', 'a.md']);
    expect(rows[0]?.textContent).toContain('Deleted');
  });

  it('Restore brings one back and the list refreshes', async () => {
    const { box, actions } = setup(items());
    await settle();
    (box.querySelector('.trash-item .ctl') as HTMLButtonElement).click();
    await settle();
    await settle();
    expect(actions.onRestore).toHaveBeenCalledWith('b.md');
    expect(box.querySelectorAll('.trash-item')).toHaveLength(1);
  });

  it('Empty trash asks once; Cancel and Esc keep everything, confirming empties it', async () => {
    const { box, actions } = setup(items());
    await settle();
    const empty = (): HTMLButtonElement => box.querySelector('.ctl-danger:not(.confirm .ctl-danger)') as HTMLButtonElement;
    empty().click();
    expect(box.querySelector('[role="alertdialog"]')?.textContent).toContain('Delete 2 task files for good?');
    (box.querySelector('.confirm .ctl:not(.ctl-danger)') as HTMLButtonElement).click();
    expect(box.querySelector('.confirm')).toBeNull();
    empty().click();
    empty().click();
    expect(box.querySelectorAll('.confirm')).toHaveLength(1);
    box.querySelector('.confirm')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(box.querySelector('.confirm')).toBeNull();
    expect(document.activeElement).toBe(empty());
    expect(actions.onEmptyTrash).not.toHaveBeenCalled();
    empty().click();
    (box.querySelector('.confirm .ctl-danger') as HTMLButtonElement).click();
    await settle();
    await settle();
    expect(actions.onEmptyTrash).toHaveBeenCalledTimes(1);
    expect(box.querySelector('.trash-list')?.textContent).toContain('The trash is empty.');
    expect(empty().disabled).toBe(true);
  });

  it('a failing list says why in plain words', async () => {
    const { box, actions } = setup([]);
    (actions.listTrash as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('list_trash: the tasks folder is not reachable'));
    box.replaceChildren(...renderData({ folder: '', editor_command: '' } as Settings, actions));
    await settle();
    expect(box.querySelector('.trash-list')?.textContent).toBe('the tasks folder is not reachable');
  });
});
