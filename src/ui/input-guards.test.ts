import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetMock } from '../mock/backend';
import type { Tip } from '../types';
import { $, bootApp, installAppHarness, press } from '../test/app-harness';
import { openDuePopover } from './due-popover';
import { closeMenu, isMenuOpen, openBelow, showMenuAt } from './menu';
import { closePalette, isPaletteOpen, openPalette } from './palette';
import type { PaletteEntry } from './commands';

installAppHarness();
afterEach(() => {
  closePalette();
  closeMenu();
});

/** A keydown as an IME sends it while a word is still being composed. */
const composing = (key: string, legacy = false): KeyboardEventInit => (legacy ? { key, keyCode: 229 } : { key, isComposing: true });
const tip: Tip = { id: 'a', path: 'a.md', sha: 's', title: 'A', kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '' };

function palette(run = vi.fn()): { overlay: HTMLElement; input: HTMLInputElement; run: ReturnType<typeof vi.fn> } {
  const entries: PaletteEntry[] = [{ id: 'x', group: 'actions', label: 'Do the thing', run }];
  const overlay = openPalette(document.body, entries);
  return { overlay, input: overlay.querySelector<HTMLInputElement>('.palette-input') as HTMLInputElement, run };
}

describe('palette keys after a click off the input (finding 7)', () => {
  it('a mousedown inside the card off the input keeps focus in the input', () => {
    const { overlay } = palette();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    (overlay.querySelector('.palette-list') as HTMLElement).dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it('keys still work when focus is on the card, not the input: Esc closes, Enter runs', () => {
    const first = palette();
    press('Escape', {}, first.overlay.querySelector('.palette-card') as HTMLElement);
    expect(isPaletteOpen()).toBe(false);
    const second = palette();
    press('Enter', {}, second.overlay.querySelector('.palette-card') as HTMLElement);
    expect(second.run).toHaveBeenCalled();
  });
});

describe('IME composition: Enter that confirms a word is not a submit (finding 8)', () => {
  it('palette', () => {
    const { input, run } = palette();
    press('Enter', composing('Enter'), input);
    press('Enter', composing('Enter', true), input);
    expect(run).not.toHaveBeenCalled();
    expect(isPaletteOpen()).toBe(true);
  });

  it('capture bar, detail title, tag editor and due popover', async () => {
    resetMock();
    await bootApp('#inbox&task=scope-probes');
    const capture = $<HTMLInputElement>('.capture-input');
    capture.value = '买牛奶';
    const enter = press('Enter', composing('Enter'), capture);
    expect(enter.defaultPrevented).toBe(true);
    const title = $<HTMLTextAreaElement>('.detail-title');
    title.focus();
    press('Enter', composing('Enter', true), title);
    expect(document.activeElement).toBe(title);
    const add = $<HTMLButtonElement>('.detail .prop[data-key="add-tag"]');
    add.click();
    const tagInput = $<HTMLInputElement>('.tag-popover input');
    tagInput.value = '实验';
    press('Enter', composing('Enter'), tagInput);
    expect(isMenuOpen()).toBe(true);
    closeMenu();
    const onSet = vi.fn();
    const pop = openDuePopover(tip, add, new Date(2026, 11, 17, 10), onSet);
    const date = pop.querySelector<HTMLInputElement>('input[type="date"]') as HTMLInputElement;
    date.value = '2026-12-24';
    press('Enter', composing('Enter', true), date);
    expect(onSet).not.toHaveBeenCalled();
  });
});

describe('menus close when focus leaves them (finding 9)', () => {
  it('Tab in a menu closes it and hands focus back to the opener (the browser then moves on)', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const menu = showMenuAt(opener, [{ label: 'One', onSelect: vi.fn() }, { label: 'Two', onSelect: vi.fn() }]);
    const tab = press('Tab', {}, menu.querySelector('[role="menuitem"]') as HTMLElement);
    expect(isMenuOpen()).toBe(false);
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('focus moving outside a menu or popover closes it and stays where it went', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    const elsewhere = document.body.appendChild(document.createElement('button'));
    const pop = document.createElement('div');
    pop.append(document.createElement('input'), document.createElement('input'));
    openBelow(pop, opener);
    const [first, second] = Array.from(pop.querySelectorAll('input'));
    first?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: second }));
    expect(isMenuOpen()).toBe(true);
    elsewhere.focus();
    first?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: elsewhere }));
    expect(isMenuOpen()).toBe(false);
    expect(document.activeElement).toBe(elsewhere);
  });
});
