/**
 * Search bar under the strip (`/` opens it): live text search plus chips for
 * the kinds and tags on the board. The bar node is kept across renders so
 * typing is never interrupted; `updateFilterBar` refreshes only the chips.
 */
import { filterChips, type BoardFilter } from '../lib/filter';
import { kindLabel, t } from '../lib/i18n';
import type { Kind, Tip } from '../types';
import { clear, el } from './dom';

export interface FilterBarActions {
  onChange: (filter: BoardFilter) => void;
  /** Esc in an empty field, or the close button: drop the filter. */
  onClose: () => void;
}

interface BarState {
  filter: BoardFilter;
  actions: FilterBarActions;
}

const states = new WeakMap<HTMLElement, BarState>();

function chip(label: string, pressed: boolean, onClick: () => void): HTMLButtonElement {
  const button = el('button', { type: 'button', className: 'filter-chip', 'aria-pressed': String(pressed), text: label });
  button.addEventListener('click', onClick);
  return button;
}

function renderChips(bar: HTMLElement, tips: readonly Tip[]): void {
  const state = states.get(bar);
  const row = bar.querySelector<HTMLElement>('.filter-chips');
  if (!state || !row) return;
  const { filter, actions } = state;
  const { kinds, tags } = filterChips(tips);
  const toggleKind = (kind: Kind): void => actions.onChange({ ...filter, kind: filter.kind === kind ? undefined : kind });
  const toggleTag = (tag: string): void => actions.onChange({ ...filter, tag: filter.tag === tag ? undefined : tag });
  clear(row);
  row.append(
    el('span', { className: 'filter-group', role: 'group', 'aria-label': t('filterKinds') }, ...kinds.map((k) => chip(kindLabel(k), filter.kind === k, () => toggleKind(k)))),
    el('span', { className: 'filter-group', role: 'group', 'aria-label': t('filterTags') }, ...tags.map((tag) => chip(`#${tag}`, filter.tag === tag, () => toggleTag(tag)))),
  );
}

/** A new bar for `filter`; focus lands in the field once it is shown. */
export function renderFilterBar(filter: BoardFilter, tips: readonly Tip[], actions: FilterBarActions): HTMLElement {
  const input = el('input', {
    className: 'filter-input',
    type: 'search',
    placeholder: t('searchPlaceholder'),
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': t('search'),
  });
  input.value = filter.text;
  const close = el('button', { className: 'action action-back filter-close', type: 'button', text: '×', 'aria-label': t('clearSearch'), title: t('clearSearch') });
  const bar = el('div', { className: 'filterbar', role: 'search' }, el('div', { className: 'filterbar-row' }, input, close), el('div', { className: 'filter-chips' }));
  states.set(bar, { filter, actions });
  input.addEventListener('input', () => {
    const state = states.get(bar);
    if (state) state.actions.onChange({ ...state.filter, text: input.value });
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    const state = states.get(bar);
    if (input.value) {
      input.value = '';
      state?.actions.onChange({ ...(state?.filter ?? { text: '' }), text: '' });
    } else state?.actions.onClose();
  });
  close.addEventListener('click', () => states.get(bar)?.actions.onClose());
  renderChips(bar, tips);
  requestAnimationFrame(() => input.focus());
  return bar;
}

/** `kept` pointed at the current filter and tips, or a new bar when there is none. */
export function filterBarFor(kept: HTMLElement | null, filter: BoardFilter, tips: readonly Tip[], actions: FilterBarActions): HTMLElement {
  if (!kept) return renderFilterBar(filter, tips, actions);
  updateFilterBar(kept, filter, tips, actions);
  return kept;
}

/** Point a kept bar at the current filter and tips (chips only; the field keeps its text). */
function updateFilterBar(bar: HTMLElement, filter: BoardFilter, tips: readonly Tip[], actions: FilterBarActions): void {
  states.set(bar, { filter, actions });
  renderChips(bar, tips);
}

/** Focus the field of a kept bar. */
export function focusFilterBar(bar: HTMLElement): void {
  bar.querySelector<HTMLInputElement>('.filter-input')?.focus();
}
