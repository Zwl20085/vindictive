import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeMenu, closeMenuIfOrphaned, isMenuOpen, showMenu, showMenuAt, type MenuItem } from './menu';

afterEach(() => closeMenu());

describe('menu items', () => {
  it('draws separators, radio ticks, icons, shortcut hints and danger items', () => {
    const onSelect = vi.fn();
    const menu = showMenu(10, 10, [
      { label: 'High', checked: true, onSelect },
      { label: 'Low', checked: false, onSelect },
      { separator: true },
      { label: 'Pin', icon: 'pin', hint: 'P', onSelect },
      { label: 'Delete', danger: true, onSelect },
    ]);
    expect(menu.querySelectorAll('[role="menuitemradio"]')).toHaveLength(2);
    expect(menu.querySelector('[role="menuitemradio"]')?.getAttribute('aria-checked')).toBe('true');
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(1);
    expect(menu.querySelector('kbd')?.textContent).toBe('P');
    expect(menu.querySelector('.menu-danger')?.textContent).toContain('Delete');
    expect(menu.querySelectorAll('svg.icon').length).toBeGreaterThanOrEqual(2);
  });

  it('opens under an anchor and gives focus back to it', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const menu = showMenuAt(anchor, items(2), 'Choices');
    expect(menu.getAttribute('aria-label')).toBe('Choices');
    expect(isMenuOpen()).toBe(true);
    key(document.activeElement ?? document.body, 'Escape');
    expect(document.activeElement).toBe(anchor);
    anchor.remove();
  });

  it('an outside press closes it; a press inside does not', () => {
    const menu = showMenu(0, 0, items(1));
    menu.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(isMenuOpen()).toBe(true);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(isMenuOpen()).toBe(false);
  });
});
const key = (target: EventTarget, k: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

function items(n: number, onSelect = vi.fn()): MenuItem[] {
  return Array.from({ length: n }, (_, i) => ({ label: `Item ${i}`, onSelect: () => onSelect(i) }));
}

describe('context menu keyboard', () => {
  it('Escape closes the menu without reaching bubble-phase handlers (e.g. closing the detail)', () => {
    const bubble = vi.fn();
    document.addEventListener('keydown', bubble);
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    showMenu(0, 0, items(2));
    key(document.activeElement ?? document.body, 'Escape');
    expect(document.querySelector('.menu')).toBeNull();
    expect(bubble).not.toHaveBeenCalled();
    document.removeEventListener('keydown', bubble);
    // With no menu open, Escape passes through as usual.
    key(document.body, 'Escape');
    opener.remove();
  });

  it('moves focus with ArrowDown/ArrowUp (wrapping), Home and End', () => {
    const menu = showMenu(0, 0, items(3));
    const li = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    expect(document.activeElement).toBe(li[0]);
    expect(key(li[0]!, 'ArrowDown').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(li[1]);
    key(li[1]!, 'ArrowDown');
    key(li[2]!, 'ArrowDown');
    expect(document.activeElement).toBe(li[0]);
    key(li[0]!, 'ArrowUp');
    expect(document.activeElement).toBe(li[2]);
    key(li[2]!, 'Home');
    expect(document.activeElement).toBe(li[0]);
    key(li[0]!, 'End');
    expect(document.activeElement).toBe(li[2]);
  });

  it('Enter and Space activate the item; Space does not scroll', () => {
    const onSelect = vi.fn();
    let menu = showMenu(0, 0, items(2, onSelect));
    const space = key(menu.querySelectorAll('[role="menuitem"]')[1]!, ' ');
    expect(space.defaultPrevented).toBe(true);
    expect(onSelect).toHaveBeenLastCalledWith(1);
    expect(document.querySelector('.menu')).toBeNull();
    menu = showMenu(0, 0, items(2, onSelect));
    key(menu.querySelector('[role="menuitem"]')!, 'Enter');
    expect(onSelect).toHaveBeenLastCalledWith(0);
  });

  it('returns focus to the element that had it at open', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    showMenu(0, 0, items(2));
    expect(document.activeElement).not.toBe(opener);
    key(document.activeElement!, 'Escape');
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('returns focus to an explicit returnFocus element, also after a pick', () => {
    const target = document.createElement('button');
    document.body.append(target);
    const menu = showMenu(0, 0, items(1), target);
    menu.querySelector<HTMLElement>('[role="menuitem"]')?.click();
    expect(document.activeElement).toBe(target);
    target.remove();
  });
});

describe('menu ownership of keys and lifetime', () => {
  it('reports whether a menu is open', () => {
    expect(isMenuOpen()).toBe(false);
    showMenu(0, 0, items(2));
    expect(isMenuOpen()).toBe(true);
    closeMenu();
    expect(isMenuOpen()).toBe(false);
  });

  it('keys the menu handles (arrows, Enter, Space) do not reach handlers on document', () => {
    const bubble = vi.fn();
    document.addEventListener('keydown', bubble);
    try {
      const menu = showMenu(0, 0, items(3));
      const li = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
      key(li[0]!, 'ArrowDown');
      key(li[1]!, 'ArrowUp');
      key(li[0]!, 'End');
      key(li[2]!, 'Enter');
      expect(bubble).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', bubble);
    }
  });

  it('closes when the window loses focus', () => {
    showMenu(0, 0, items(2));
    window.dispatchEvent(new Event('blur'));
    expect(document.querySelector('.menu')).toBeNull();
    expect(isMenuOpen()).toBe(false);
  });

  it('closes when the element it belongs to leaves the document, not before', () => {
    const owner = document.createElement('button');
    document.body.append(owner);
    showMenu(0, 0, items(2), owner);
    closeMenuIfOrphaned();
    expect(isMenuOpen()).toBe(true);
    owner.remove();
    closeMenuIfOrphaned();
    expect(isMenuOpen()).toBe(false);
  });
});
