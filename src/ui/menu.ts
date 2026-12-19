/**
 * Context and picker menus: one open at a time, kept inside the window,
 * closed by Esc, an outside click or the window losing focus, and focus goes
 * back to the opener. Arrow keys, Home and End move between items.
 */
import { el } from './dom';
import { icon, type IconName } from './icons';

export interface MenuAction {
  label: string;
  icon?: IconName;
  /** Shortcut shown at the right, e.g. `P`. */
  hint?: string;
  /** Shows a tick and `aria-checked` (radio-like pickers). */
  checked?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export type MenuItem = MenuAction | { separator: true };

let openMenu: HTMLElement | undefined;
/** Where focus goes back to when the open menu closes. */
let returnTo: HTMLElement | undefined;

/** Close the open menu; focus goes back to its opener unless it already moved on (`restoreFocus` false). */
export function closeMenu(restoreFocus = true): void {
  const wasOpen = !!openMenu;
  openMenu?.removeEventListener('focusout', onFocusOut);
  openMenu?.remove();
  openMenu = undefined;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('blur', onWindowBlur);
  const target = returnTo;
  returnTo = undefined;
  if (wasOpen && restoreFocus && target?.isConnected) target.focus();
}

const onWindowBlur = (): void => closeMenu();

/** Whether a menu or popover is open: the app's own key handling stands aside meanwhile. */
export function isMenuOpen(): boolean {
  return !!openMenu;
}

/** Close the open menu if its opener left the document (a list update replaced it). */
export function closeMenuIfOrphaned(): void {
  if (openMenu && returnTo && !returnTo.isConnected) closeMenu();
}

function onOutside(event: Event): void {
  if (openMenu && !openMenu.contains(event.target as Node)) closeMenu();
}

/** Focus went somewhere outside the open menu or popover (Tab, a click on another control): close, leave focus there. */
function onFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget as Node | null;
  if (openMenu && next && !openMenu.contains(next)) closeMenu(false);
}

function onKey(event: KeyboardEvent): void {
  // Tab in a menu (not a popover with fields, where Tab moves between them): close and let the browser move on from the opener.
  if (event.key === 'Tab' && openMenu?.getAttribute('role') === 'menu') return closeMenu();
  if (event.key !== 'Escape') return;
  // Swallow the key: Esc in a menu must not also close the panel behind it.
  event.stopPropagation();
  event.preventDefault();
  closeMenu();
}

/** Put `node` at `x, y` clamped inside the viewport, make it the open one, and focus its first control. */
export function openFloating(node: HTMLElement, x: number, y: number, returnFocus?: HTMLElement): HTMLElement {
  closeMenu();
  const active = document.activeElement;
  const opener = returnFocus ?? (active instanceof HTMLElement && active !== document.body ? active : undefined);
  document.body.append(node);
  const rect = node.getBoundingClientRect();
  const margin = 4;
  node.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - rect.width - margin))}px`;
  node.style.top = `${Math.max(margin, Math.min(y, window.innerHeight - rect.height - margin))}px`;
  openMenu = node;
  returnTo = opener;
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onWindowBlur);
  node.addEventListener('focusout', onFocusOut);
  node.querySelector<HTMLElement>('[role="menuitem"], [role="menuitemradio"], button, input, textarea')?.focus();
  return node;
}

/** Place a floating node under (or above, when there is no room) `anchor`. */
export function openBelow(node: HTMLElement, anchor: HTMLElement): HTMLElement {
  const r = anchor.getBoundingClientRect();
  openFloating(node, r.left, r.bottom + 4, anchor);
  const own = node.getBoundingClientRect();
  if (r.bottom + 4 + own.height > window.innerHeight && r.top - own.height - 4 >= 0) node.style.top = `${r.top - own.height - 4}px`;
  return node;
}

/** Arrow keys, Home and End move focus between the menu's items (wrapping). */
function roveFocus(menu: HTMLElement, event: KeyboardEvent): boolean {
  const items = Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const moves: Record<string, number> = {
    ArrowDown: at < 0 ? 0 : (at + 1) % items.length,
    ArrowUp: at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length,
    Home: 0,
    End: items.length - 1,
  };
  const next = moves[event.key];
  if (next === undefined) return false;
  event.preventDefault();
  items[next]?.focus();
  return true;
}

function menuItem(item: MenuAction): HTMLElement {
  const role = item.checked === undefined ? 'menuitem' : 'menuitemradio';
  const li = el(
    'li',
    { className: `menu-item${item.danger ? ' menu-danger' : ''}`, role, tabindex: '-1', 'aria-checked': item.checked === undefined ? undefined : String(item.checked) },
    el('span', { className: 'menu-icon' }, item.checked ? icon('check') : item.icon ? icon(item.icon) : null),
    el('span', { className: 'menu-label', text: item.label }),
    item.hint ? el('kbd', { text: item.hint }) : null,
  );
  const select = (): void => {
    closeMenu();
    item.onSelect();
  };
  li.addEventListener('click', select);
  li.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    select();
  });
  return li;
}

function buildMenu(items: readonly MenuItem[], label?: string): HTMLElement {
  const menu = el('ul', { className: 'menu', role: 'menu', 'aria-label': label });
  for (const item of items) menu.append('separator' in item ? el('li', { className: 'menu-sep', role: 'separator' }) : menuItem(item));
  menu.addEventListener('keydown', (e) => {
    if (roveFocus(menu, e)) e.stopPropagation();
  });
  return menu;
}

/** A flat menu at `x, y`; focus returns to `returnFocus` (or the focused element) on close. */
export function showMenu(x: number, y: number, items: readonly MenuItem[], returnFocus?: HTMLElement, label?: string): HTMLElement {
  return openFloating(buildMenu(items, label), x, y, returnFocus);
}

/** A menu opened from a button, placed under it (above when there is no room). */
export function showMenuAt(anchor: HTMLElement, items: readonly MenuItem[], label?: string): HTMLElement {
  return openBelow(buildMenu(items, label), anchor);
}
