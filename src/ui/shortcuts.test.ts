import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../lib/i18n';
import { closeCheatSheet, isCheatSheetOpen, openCheatSheet } from './cheatsheet';
import { dispatchKey, findShortcut, SHORTCUTS } from './shortcuts';

const key = (k: string, init: KeyboardEventInit = {}): KeyboardEvent => new KeyboardEvent('keydown', { key: k, cancelable: true, ...init });

afterEach(() => closeCheatSheet());

describe('shortcut table', () => {
  it('maps keys to actions', () => {
    expect(findShortcut(key('n'))?.action).toBe('new');
    expect(findShortcut(key('/'))?.action).toBe('search');
    expect(findShortcut(key('?', { shiftKey: true }))?.action).toBe('help');
    expect(findShortcut(key('e'))?.action).toBe('edit');
    expect(findShortcut(key('c'))?.action).toBe('complete');
    expect(findShortcut(key('p'))?.action).toBe('pin');
    expect(findShortcut(key('Delete'))?.action).toBe('delete');
    expect(findShortcut(key('ArrowLeft'))?.action).toBe('focus');
    expect(findShortcut(key('ArrowLeft', { altKey: true }))?.action).toBe('move');
    expect(findShortcut(key('e', { ctrlKey: true }))).toBeUndefined();
  });

  it('every action has a distinct, translated row', () => {
    const actions = SHORTCUTS.map((s) => s.action);
    expect(new Set(actions).size).toBe(actions.length);
    for (const s of SHORTCUTS) expect(t(s.label, 'zh')).not.toBe(t(s.label, 'en'));
  });

  it('tile shortcuts need a focused tile; handled keys are prevented', () => {
    const pin = vi.fn(() => true);
    const noTile = key('p');
    expect(dispatchKey(noTile, undefined, { pin })).toBe(false);
    expect(pin).not.toHaveBeenCalled();
    const onTile = key('p');
    expect(dispatchKey(onTile, 'a', { pin })).toBe(true);
    expect(pin).toHaveBeenCalledWith('a', onTile);
    expect(onTile.defaultPrevented).toBe(true);
    const enter = key('Enter');
    expect(dispatchKey(enter, 'a', { open: () => false })).toBe(false);
    expect(enter.defaultPrevented).toBe(false);
  });
});

describe('cheat sheet', () => {
  it('lists exactly the table rows plus the global hotkeys, and any key closes it', () => {
    const overlay = openCheatSheet(document.body, { hotkey: 'Ctrl+Shift+Space', board_hotkey: '' } as never);
    const rows = overlay.querySelectorAll('tr');
    expect(rows.length).toBe(SHORTCUTS.length + 1);
    expect(overlay.textContent).toContain(t('keyPin'));
    expect(overlay.textContent).toContain('Ctrl+Shift+Space');
    overlay.dispatchEvent(key('x', { bubbles: true }));
    expect(isCheatSheetOpen()).toBe(false);
  });
});
