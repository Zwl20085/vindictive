/**
 * The Ctrl+K command palette: one field that finds tasks (Enter opens one),
 * views (jump) and actions (run). Up / Down choose, Enter runs, Esc or a
 * click outside closes, and focus returns to where it was.
 */
import { t, type StringKey } from '../lib/i18n';
import { rankEntries } from '../lib/palette';
import { PALETTE_GROUPS, type PaletteEntry, type PaletteGroup } from './commands';
import { el, isComposing, mount } from './dom';
import { icon } from './icons';

const OVERLAY_CLASS = 'palette';
/** Tasks shown at most (actions and views are few and always all listed when they match). */
export const TASKS_SHOWN = 8;
const GROUP_LABEL: Readonly<Record<PaletteGroup, StringKey>> = { actions: 'groupActions', views: 'groupViews', tasks: 'groupTasks' };

let returnTo: HTMLElement | undefined;

function current(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${OVERLAY_CLASS}`);
}

export function isPaletteOpen(): boolean {
  return current() !== null;
}

export function closePalette(): void {
  const open = current();
  open?.remove();
  if (open && returnTo?.isConnected) returnTo.focus();
  returnTo = undefined;
}

/**
 * The entries `query` shows: every matching action and view, the best
 * `TASKS_SHOWN` tasks. Groups stay together; with a query the group holding
 * the best match comes first, without one the fixed order applies.
 */
export function shownEntries(entries: readonly PaletteEntry[], query: string): PaletteEntry[] {
  const ranked = rankEntries(entries, query, (e) => e.label, (e) => (e.group === 'tasks' ? 'tasks' : e.id), TASKS_SHOWN);
  const firstAt = (group: PaletteGroup): number => {
    const at = ranked.findIndex((e) => e.group === group);
    return at < 0 ? Infinity : at;
  };
  const order = query.trim() ? [...PALETTE_GROUPS].sort((a, b) => firstAt(a) - firstAt(b)) : PALETTE_GROUPS;
  return order.flatMap((group) => ranked.filter((e) => e.group === group));
}

function option(entry: PaletteEntry, index: number): HTMLElement {
  const node = el('li', { className: 'palette-option', role: 'option', id: `palette-opt-${index}`, 'aria-selected': 'false' }, el('span', { className: 'palette-label', text: entry.label }));
  if (entry.hint) node.append(el('span', { className: 'palette-hint num', text: entry.hint }));
  if (entry.keys) node.append(el('kbd', { text: entry.keys }));
  node.dataset.index = String(index);
  return node;
}

/** Open the palette over `root` with `entries` (see `commands.ts`). */
export function openPalette(root: HTMLElement, entries: readonly PaletteEntry[]): HTMLElement {
  closePalette();
  const active = document.activeElement;
  returnTo = active instanceof HTMLElement ? active : undefined;
  const input = el('input', { type: 'text', className: 'palette-input', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', placeholder: t('palettePlaceholder'), 'aria-label': t('paletteTitle') });
  const list = el('ul', { className: 'palette-list', role: 'listbox', id: 'palette-list', 'aria-label': t('paletteTitle') });
  let shown: PaletteEntry[] = [];
  let selected = 0;

  const select = (index: number): void => {
    selected = shown.length ? (index + shown.length) % shown.length : 0;
    list.querySelectorAll<HTMLElement>('.palette-option').forEach((n) => n.setAttribute('aria-selected', String(Number(n.dataset.index) === selected)));
    const node = list.querySelector<HTMLElement>(`#palette-opt-${selected}`);
    if (node) input.setAttribute('aria-activedescendant', node.id);
    else input.removeAttribute('aria-activedescendant');
    node?.scrollIntoView?.({ block: 'nearest' });
  };
  const render = (): void => {
    shown = shownEntries(entries, input.value);
    const nodes: HTMLElement[] = [];
    shown.forEach((entry, i) => {
      if (i === 0 || shown[i - 1]?.group !== entry.group) nodes.push(el('li', { className: 'palette-group', role: 'presentation', text: t(GROUP_LABEL[entry.group]) }));
      nodes.push(option(entry, i));
    });
    mount(list, ...(nodes.length ? nodes : [el('li', { className: 'palette-empty', role: 'presentation', text: t('paletteNoMatch') })]));
    select(0);
  };
  const run = (index: number): void => {
    const entry = shown[index];
    if (!entry) return;
    closePalette();
    entry.run();
  };

  input.addEventListener('input', render);
  // Keys are read on the whole dialog, so they keep working after a click on the card off the input.
  const onKeys = (event: KeyboardEvent): void => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => select(selected + 1),
      ArrowUp: () => select(selected - 1),
      Enter: () => run(selected),
      Escape: () => closePalette(),
      Tab: () => undefined,
    };
    const ctrlK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    event.stopPropagation();
    if (isComposing(event)) return;
    const handler = ctrlK ? closePalette : keys[event.key];
    if (!handler) return;
    event.preventDefault();
    handler();
  };
  list.addEventListener('mousemove', (event) => {
    const node = (event.target as Element).closest<HTMLElement>('.palette-option');
    if (node && Number(node.dataset.index) !== selected) select(Number(node.dataset.index));
  });
  list.addEventListener('click', (event) => {
    const node = (event.target as Element).closest<HTMLElement>('.palette-option');
    if (node) run(Number(node.dataset.index));
  });
  const card = el('div', { className: 'palette-card' }, el('label', { className: 'palette-field' }, icon('search', 20), input), list);
  // A press anywhere on the card leaves focus in the field (a click on an option still runs it).
  card.addEventListener('mousedown', (event) => {
    if (event.target !== input) event.preventDefault();
  });
  const overlay = el('div', { className: OVERLAY_CLASS, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('paletteTitle') }, card);
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) closePalette();
  });
  overlay.addEventListener('keydown', onKeys);
  root.append(overlay);
  render();
  input.focus();
  return overlay;
}
