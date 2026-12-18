/**
 * Keyboard moves the shell hands to the controller: H / L between board
 * columns, Alt+Up/Down between neighbours where manual order applies, and a
 * task dropped on a day. Each reads the board and calls one controller action.
 */
import { columnOf, neighbourColumn, orderNear } from '../lib/board';
import { isManualOrder } from '../lib/views';
import type { BoardState } from '../types';
import type { Controller } from './controller';
import { dueForDrop } from './drag';
import { isListRoute, type Route } from './store';

type Moves = Pick<Controller, 'moveToColumn' | 'setOrder' | 'setDue'>;

/** H / L: move the task to the neighbouring board column; false when there is none. */
export function moveColumn(board: BoardState | undefined, controller: Moves, id: string, step: 1 | -1): boolean {
  const tip = board?.tips.find((x) => x.id === id);
  const to = tip ? neighbourColumn(columnOf(tip), step) : undefined;
  if (!tip || !to) return false;
  void controller.moveToColumn(id, to);
  return true;
}

/** Alt+Up/Down: swap places with the neighbouring card or row (`item`) where manual order applies. */
export function reorder(board: BoardState | undefined, route: Route, controller: Moves, item: HTMLElement | null, id: string, step: 1 | -1): boolean {
  if (!board || !(route.view === 'board' || (isListRoute(route) && isManualOrder(route.view)))) return false;
  const target = ((step < 0 ? item?.previousElementSibling : item?.nextElementSibling) as HTMLElement | null | undefined)?.dataset?.id;
  const order = target ? orderNear(board, id, target, step < 0 ? 'before' : 'after', new Date()) : undefined;
  if (order !== undefined) void controller.setOrder(id, order);
  return true;
}

/** A task dropped on a day keeps its time of day. */
export function dropOnDay(board: BoardState | undefined, controller: Moves, id: string, key: string): void {
  const tip = board?.tips.find((x) => x.id === id);
  if (tip) void controller.setDue(id, dueForDrop(tip, key));
}
