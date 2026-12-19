import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../lib/i18n';
import { closeCheatSheet, isCheatSheetOpen, openCheatSheet } from './cheatsheet';
import { CALENDAR_KEYS, calendarStep, dispatchKey, findShortcut, keyStep, keysOf, SCORE_KEYS, SHORTCUTS, viewTooltip, withKey } from './shortcuts';

const key = (k: string, init: KeyboardEventInit = {}): KeyboardEvent => new KeyboardEvent('keydown', { key: k, cancelable: true, ...init });

afterEach(() => closeCheatSheet());

describe('shortcut table', () => {
  it('maps keys to actions', () => {
    expect(findShortcut(key('n'))?.action).toBe('new');
    expect(findShortcut(key('/'))?.action).toBe('search');
    expect(findShortcut(key('?', { shiftKey: true }))?.action).toBe('help');
    expect(findShortcut(key('3'))?.action).toBe('view');
    expect(findShortcut(key('z', { ctrlKey: true }))?.action).toBe('undo');
    expect(findShortcut(key('e'))?.action).toBe('rename');
    expect(findShortcut(key('d'))?.action).toBe('date');
    expect(findShortcut(key('ArrowDown'))?.action).toBe('move');
    expect(findShortcut(key('e', { ctrlKey: true }))).toBeUndefined();
    expect(findShortcut(key('k', { ctrlKey: true }))?.action).toBe('palette');
    expect(findShortcut(key('h'))?.action).toBe('stage');
    expect(findShortcut(key('ArrowRight', { altKey: true }))?.action).toBe('stage');
    expect(findShortcut(key('ArrowUp', { altKey: true }))?.action).toBe('reorder');
    expect(findShortcut(key('ArrowRight'))).toBeUndefined();
  });

  it('stage and reorder keys point left/up or right/down; the palette works while typing', () => {
    expect([key('h'), key('ArrowLeft', { altKey: true }), key('ArrowUp', { altKey: true })].map(keyStep)).toEqual([-1, -1, -1]);
    expect([key('l'), key('ArrowRight', { altKey: true }), key('ArrowDown', { altKey: true })].map(keyStep)).toEqual([1, 1, 1]);
    expect(dispatchKey(key('k', { ctrlKey: true }), undefined, { palette: () => true }, true)).toBe(true);
  });

  it('calendar grid keys come from one table', () => {
    expect(calendarStep('ArrowLeft')).toEqual({ days: -1 });
    expect(calendarStep('ArrowDown')).toEqual({ days: 7 });
    expect(calendarStep('PageUp')).toEqual({ months: -1 });
    expect(calendarStep('x')).toBeUndefined();
    for (const row of CALENDAR_KEYS) expect(t(row.label, 'zh')).not.toBe(t(row.label, 'en'));
  });

  it('every action has a distinct, translated row', () => {
    const actions = SHORTCUTS.map((s) => s.action);
    expect(new Set(actions).size).toBe(actions.length);
    for (const s of SHORTCUTS) expect(t(s.label, 'zh')).not.toBe(t(s.label, 'en'));
  });

  it('row shortcuts need a focused row, typing blocks all but Esc, handled keys are prevented', () => {
    const pin = vi.fn(() => true);
    expect(dispatchKey(key('p'), undefined, { pin })).toBe(false);
    const onRow = key('p');
    expect(dispatchKey(onRow, 'a', { pin })).toBe(true);
    expect(pin).toHaveBeenCalledWith('a', onRow);
    expect(onRow.defaultPrevented).toBe(true);
    expect(dispatchKey(key('n'), undefined, { new: () => true }, true)).toBe(false);
    expect(dispatchKey(key('Escape'), undefined, { back: () => true }, true)).toBe(true);
    const enter = key('Enter');
    expect(dispatchKey(enter, 'a', { open: () => false })).toBe(false);
    expect(enter.defaultPrevented).toBe(false);
  });

  it('tooltips name the shortcut from the same table', () => {
    expect(keysOf('pin')).toBe('P');
    expect(withKey('Pin', 'pin')).toBe('Pin (P)');
    expect(withKey('Undo', 'undo')).toBe('Undo (Ctrl+Z)');
    expect(viewTooltip('Inbox', 2)).toBe('Inbox (3)');
  });
});

describe('cheat sheet', () => {
  it('lists the table rows plus the capture hotkey; the peek hotkey only in widget mode; any key closes it', () => {
    const overlay = openCheatSheet(document.body, { hotkey: 'Ctrl+Shift+Space', board_hotkey: 'Ctrl+Alt+P', window_mode: 'app' } as never);
    expect(overlay.querySelectorAll('tr').length).toBe(SHORTCUTS.length + CALENDAR_KEYS.length + SCORE_KEYS.length + 1);
    expect(overlay.textContent).toContain(t('keyDays'));
    expect(overlay.textContent).toContain('Ctrl+K');
    expect(overlay.textContent).toContain(t('keyPin'));
    expect(overlay.textContent).not.toContain('Ctrl+Alt+P');
    overlay.dispatchEvent(key('x', { bubbles: true }));
    expect(isCheatSheetOpen()).toBe(false);
    const widget = openCheatSheet(document.body, { hotkey: 'Ctrl+Shift+Space', board_hotkey: 'Ctrl+Alt+P', window_mode: 'widget' } as never);
    expect(widget.textContent).toContain('Ctrl+Alt+P');
  });
});
