/**
 * The Board: open tasks in columns by `stage`, plus recently finished ones in
 * Done, filtered by scope (All, Today, This week) and the search. Also what a
 * move between columns asks the backend for.
 */
import type { BoardState, Stage, Tip } from '../types';
import { matchesFilter, type BoardFilter } from './filter';
import { applyManualOrder, orderForMove } from './order';
import { addDays, dayDiff } from './reldate';
import { parseNaive } from './time';
import { isSnoozed } from './urgency';
import { openTips } from './views';
import { DAYS_IN_WEEK, weekStart } from './week';

export type Column = Stage | 'done';
export type BoardScope = 'all' | 'today' | 'week';

export const COLUMNS: readonly Column[] = ['todo', 'doing', 'blocked', 'done'];
export const SCOPES: readonly BoardScope[] = ['all', 'today', 'week'];
/** Done shows tasks finished within this many days (under All). */
export const DONE_RECENT_DAYS = 14;

export type BoardColumns = Readonly<Record<Column, Tip[]>>;

/** What moving a card to another column asks the backend for. */
export type MoveCommand = { kind: 'none' } | { kind: 'stage'; stage: Stage } | { kind: 'done' } | { kind: 'reopen'; stage: Stage };

export function columnOf(tip: Tip): Column {
  return tip.status === 'done' ? 'done' : tip.stage;
}

/** Whether `tip` belongs on the board under `scope`. Open tasks go by due date, done ones by when they were done. */
export function inScope(tip: Tip, scope: BoardScope, now: Date): boolean {
  const done = tip.status === 'done';
  const at = parseNaive(done ? tip.done_at : tip.due_at);
  if (scope === 'all') return !done || (!!at && dayDiff(at, now) > -DONE_RECENT_DAYS);
  if (!at) return false;
  if (scope === 'today') return done ? dayDiff(at, now) === 0 : dayDiff(at, now) <= 0;
  const monday = weekStart(now);
  const nextMonday = addDays(monday, DAYS_IN_WEEK);
  return done ? at >= monday && at < nextMonday : at < nextMonday;
}

const newestDone = (a: Tip, b: Tip): number => (b.done_at ?? '').localeCompare(a.done_at ?? '');

/** The four columns: open ones in manual order over the backend ranking, Done newest first. */
export function boardColumns(state: BoardState, scope: BoardScope, filter: BoardFilter, now: Date): BoardColumns {
  const keep = (tip: Tip): boolean => inScope(tip, scope, now) && matchesFilter(tip, filter);
  const open = openTips(state, now).filter(keep);
  const byStage = (stage: Stage): Tip[] => open.filter((tip) => tip.stage === stage);
  const done = state.tips.filter((tip) => tip.status === 'done' && keep(tip)).sort(newestDone);
  return { todo: byStage('todo'), doing: byStage('doing'), blocked: byStage('blocked'), done };
}

export function moveCommand(tip: Tip, to: Column): MoveCommand {
  const from = columnOf(tip);
  if (from === to) return { kind: 'none' };
  if (to === 'done') return { kind: 'done' };
  if (from === 'done') return { kind: 'reopen', stage: to };
  return { kind: 'stage', stage: to };
}

/** The column `step` places left (-1) or right (1) of `column`, if any. */
export function neighbourColumn(column: Column, step: 1 | -1): Column | undefined {
  return COLUMNS[COLUMNS.indexOf(column) + step];
}

/** Open, not snoozed tasks in the backend's order: what manual `order` keys are relative to. */
export function rankedOpen(state: BoardState, now: Date): Tip[] {
  return state.tips.filter((tip) => tip.status !== 'done' && !isSnoozed(tip, now));
}

/**
 * The `order` that puts `id` just before or after `targetId` (both open), or
 * `undefined` when it is already there. Keys are global, so the card keeps
 * its place among the other columns' tasks too.
 */
export function orderNear(state: BoardState, id: string, targetId: string, side: 'before' | 'after', now: Date): number | undefined {
  const ranked = rankedOpen(state, now);
  const others = applyManualOrder(ranked).filter((tip) => tip.id !== id);
  const at = others.findIndex((tip) => tip.id === targetId);
  if (at < 0 || id === targetId) return undefined;
  return orderForMove(ranked, id, side === 'before' ? at : at + 1);
}

/** The card above (-1) or below (1) `id` in its column, if any. */
export function columnNeighbour(columns: BoardColumns, id: string, step: 1 | -1): Tip | undefined {
  for (const column of COLUMNS) {
    const at = columns[column].findIndex((tip) => tip.id === id);
    if (at >= 0) return columns[column][at + step];
  }
  return undefined;
}
