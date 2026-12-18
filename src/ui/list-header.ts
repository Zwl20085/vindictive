/**
 * The list header: label and count, search, and the Filters menu (type, tag).
 * Kept across renders so typing in the search is never interrupted.
 */
import { filterChips, isFiltering, NO_FILTER, type BoardFilter } from '../lib/filter';
import { countTasks, kindLabel, t } from '../lib/i18n';
import type { Tip } from '../types';
import { el } from './dom';
import { icon } from './icons';
import { showMenuAt, type MenuItem } from './menu';
import { withKey } from './shortcuts';

export interface ListHeaderActions {
  onFilter: (filter: BoardFilter) => void;
}

export class ListHeader {
  readonly element: HTMLElement;
  private readonly count = el('span', { className: 'list-count num' });
  private readonly label = el('h2', { className: 'list-label' });
  private readonly input = el('input', { type: 'search', className: 'search-input', autocomplete: 'off', spellcheck: 'false' });
  private readonly filterButton = el('button', { type: 'button', className: 'ctl', 'aria-haspopup': 'menu' });
  private readonly clear = el('button', { type: 'button', className: 'ctl' });
  private filter: BoardFilter = NO_FILTER;
  private tips: readonly Tip[] = [];

  constructor(private readonly actions: ListHeaderActions) {
    this.input.addEventListener('input', () => this.actions.onFilter({ ...this.filter, text: this.input.value }));
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.input.value) return;
      e.stopPropagation();
      this.input.value = '';
      this.actions.onFilter({ ...this.filter, text: '' });
    });
    this.filterButton.addEventListener('click', () => showMenuAt(this.filterButton, this.menuItems(), t('filters')));
    this.clear.addEventListener('click', () => {
      this.input.value = '';
      this.actions.onFilter(NO_FILTER);
    });
    const search = el('label', { className: 'search' }, icon('search'), this.input);
    this.element = el('div', { className: 'list-header' }, el('div', { className: 'list-title' }, this.label, this.count), el('div', { className: 'list-tools' }, search, this.clear, this.filterButton));
  }

  /** `tips` are the view's tasks before filtering (for the filter choices); `shown` how many pass. */
  update(filter: BoardFilter, tips: readonly Tip[], shown: number): void {
    this.filter = filter;
    this.tips = tips;
    if (document.activeElement !== this.input && this.input.value !== filter.text) this.input.value = filter.text;
    this.label.textContent = t('listLabel');
    this.count.textContent = countTasks(shown);
    this.input.placeholder = t('searchTasks');
    this.input.setAttribute('aria-label', t('searchTasks'));
    this.input.title = withKey(t('searchTasks'), 'search');
    const chips = filter.kind || filter.tag;
    this.filterButton.replaceChildren(icon('filter'), el('span', { className: 'ctl-label', text: chips ? `${t('filters')} · ${[filter.kind ? kindLabel(filter.kind) : '', filter.tag ? `#${filter.tag}` : ''].filter(Boolean).join(', ')}` : t('filters') }));
    this.filterButton.setAttribute('aria-pressed', String(!!chips));
    this.clear.replaceChildren(icon('close'), el('span', { className: 'ctl-label', text: t('clearFilters') }));
    this.clear.hidden = !isFiltering(filter);
  }

  focusSearch(): void {
    this.input.focus();
    this.input.select();
  }

  private menuItems(): MenuItem[] {
    const { kinds, tags } = filterChips(this.tips);
    const items: MenuItem[] = [{ label: `${t('filterType')}: ${t('filterAny')}`, checked: !this.filter.kind, onSelect: () => this.actions.onFilter({ ...this.filter, kind: undefined }) }];
    for (const kind of kinds) items.push({ label: kindLabel(kind), checked: this.filter.kind === kind, onSelect: () => this.actions.onFilter({ ...this.filter, kind }) });
    items.push({ separator: true }, { label: `${t('filterTag')}: ${t('filterAny')}`, checked: !this.filter.tag, onSelect: () => this.actions.onFilter({ ...this.filter, tag: undefined }) });
    for (const tag of tags) items.push({ label: `#${tag}`, checked: this.filter.tag === tag, onSelect: () => this.actions.onFilter({ ...this.filter, tag }) });
    return items;
  }
}
