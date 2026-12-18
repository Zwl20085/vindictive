/**
 * The Board tab: four columns (To do, In progress, Blocked, Done) of task
 * cards, a scope switch (All, Today, This week) and the shared search.
 * Dropping a card on another column moves it there (into Done = complete,
 * out of Done = reopen into that column); dropping it on a card of its own
 * column puts it just before that card.
 */
import { boardColumns, columnOf, COLUMNS, orderNear, SCOPES, type BoardColumns, type BoardScope, type Column } from '../lib/board';
import { NO_FILTER, type BoardFilter } from '../lib/filter';
import { countTasks, t, type StringKey } from '../lib/i18n';
import type { BoardState, Tip } from '../types';
import { renderCard } from './card';
import { el } from './dom';
import { TASK_MIME } from './drag';
import type { ListHeader } from './list-header';
import type { RowHost } from './row-actions';

export interface BoardViewOptions {
  board: BoardState;
  scope: BoardScope;
  filter: BoardFilter;
  host: RowHost;
  header: ListHeader;
  onScope: (scope: BoardScope) => void;
  onMove: (id: string, to: Column) => void;
  onOrder: (id: string, order: number) => void;
}

const TITLE: Readonly<Record<Column, StringKey>> = { todo: 'stageTodo', doing: 'stageDoing', blocked: 'stageBlocked', done: 'done' };
const SUBTITLE: Readonly<Record<Column, StringKey>> = { todo: 'colTodoSub', doing: 'colDoingSub', blocked: 'colBlockedSub', done: 'colDoneSub' };
const DONE_SUBTITLE: Readonly<Record<BoardScope, StringKey>> = { all: 'colDoneSub', today: 'colDoneSubToday', week: 'colDoneSubWeek' };
const EMPTY: Readonly<Record<Column, StringKey>> = { todo: 'colEmptyTodo', doing: 'colEmptyDoing', blocked: 'colEmptyBlocked', done: 'colEmptyDone' };
const SCOPE_LABEL: Readonly<Record<BoardScope, StringKey>> = { all: 'scopeAll', today: 'scopeToday', week: 'scopeWeek' };

function scopeSwitch(scope: BoardScope, onScope: (scope: BoardScope) => void): HTMLElement {
  const group = el('div', { className: 'segmented', role: 'group', 'aria-label': t('boardScope') });
  for (const value of SCOPES) {
    const button = el('button', { type: 'button', className: 'ctl segment', text: t(SCOPE_LABEL[value]), 'aria-pressed': String(value === scope) });
    button.addEventListener('click', () => onScope(value));
    group.append(button);
  }
  return group;
}

function clearTargets(root: HTMLElement): void {
  root.querySelectorAll('.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
}

/** Make `zone` (one column) accept dragged cards. */
function dropZone(zone: HTMLElement, column: Column, o: BoardViewOptions, root: HTMLElement): void {
  zone.addEventListener('dragover', (event) => {
    if (!Array.from(event.dataTransfer?.types ?? []).includes(TASK_MIME)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    clearTargets(root);
    zone.classList.add('is-drop-target');
  });
  zone.addEventListener('dragleave', (event) => {
    if (!zone.contains(event.relatedTarget as Node | null)) zone.classList.remove('is-drop-target');
  });
  zone.addEventListener('drop', (event) => {
    clearTargets(root);
    const id = event.dataTransfer?.getData(TASK_MIME);
    const tip = id ? o.board.tips.find((x) => x.id === id) : undefined;
    if (!tip) return;
    event.preventDefault();
    const targetCard = (event.target as Element | null)?.closest?.<HTMLElement>('.task-card[data-id]');
    if (columnOf(tip) !== column) return o.onMove(tip.id, column);
    const target = targetCard?.dataset.id;
    // Same column: land just before the card dropped on, unless it is already there.
    if (!target || column === 'done' || (targetCard?.previousElementSibling as HTMLElement | null)?.dataset.id === tip.id) return;
    const order = orderNear(o.board, tip.id, target, 'before', o.host.now);
    if (order !== undefined) o.onOrder(tip.id, order);
  });
}

function renderColumn(column: Column, tips: readonly Tip[], o: BoardViewOptions, root: HTMLElement): HTMLElement {
  const titleId = `col-${column}`;
  const subtitle = column === 'done' ? DONE_SUBTITLE[o.scope] : SUBTITLE[column];
  const cards = el('ul', { className: 'col-cards', 'aria-labelledby': titleId });
  cards.append(...(tips.length ? tips.map((tip) => renderCard(tip, o.host)) : [el('li', { className: 'col-empty', text: t(EMPTY[column]) })]));
  const section = el(
    'section',
    { className: 'board-col' },
    el(
      'header',
      { className: 'col-head' },
      el('div', { className: 'col-text' }, el('h2', { className: 'col-title', id: titleId, text: t(TITLE[column]) }), el('p', { className: 'col-sub', text: t(subtitle) })),
      el('span', { className: 'col-count num', text: String(tips.length), title: countTasks(tips.length) }),
    ),
    cards,
  );
  section.dataset.column = column;
  dropZone(section, column, o, root);
  return section;
}

/** The columns `o` shows (exported for the key handler, which moves within them). */
export function shownColumns(o: Pick<BoardViewOptions, 'board' | 'scope' | 'filter' | 'host'>): BoardColumns {
  return boardColumns(o.board, o.scope, o.filter, o.host.now);
}

/** The toolbar (scope and search) and the columns. */
export function renderBoardView(o: BoardViewOptions): HTMLElement[] {
  const columns = shownColumns(o);
  const unfiltered = boardColumns(o.board, o.scope, NO_FILTER, o.host.now);
  o.header.update(o.filter, COLUMNS.flatMap((c) => unfiltered[c]), COLUMNS.reduce((n, c) => n + columns[c].length, 0));
  const toolbar = el('div', { className: 'board-toolbar' }, scopeSwitch(o.scope, o.onScope), o.header.element);
  const root = el('div', { className: 'board', role: 'region', 'aria-label': t('viewBoard') });
  root.append(...COLUMNS.map((column) => renderColumn(column, columns[column], o, root)));
  return [toolbar, root, el('p', { className: 'board-hint', text: t('boardHint') })];
}
