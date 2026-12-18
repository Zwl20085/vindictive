/**
 * Board views (the toolbar tabs). Each is a selection and order over the
 * same tips; only `all` is the board as arranged by hand (manual `order`,
 * drag and drop). NEXT keeps meaning the next tip overall in every view.
 */
import type { BoardState, Tip } from '../types';
import { applyManualOrder } from './order';
import { parseNaive } from './time';
import { isSnoozed } from './urgency';

export type BoardView = 'all' | 'today' | 'upcoming' | 'pinned' | 'done';
export const BOARD_VIEWS: readonly BoardView[] = ['all', 'today', 'upcoming', 'pinned', 'done'];

/** End of the local day `now` is in. */
function endOfDay(now: Date): Date {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return end;
}

function dueTime(tip: Tip): number | undefined {
  return parseNaive(tip.due_at)?.getTime();
}

const soonestFirst = (a: Tip, b: Tip): number => (dueTime(a) ?? 0) - (dueTime(b) ?? 0);
const newestDoneFirst = (a: Tip, b: Tip): number => (b.done_at ?? '').localeCompare(a.done_at ?? '');

/** The tips `view` shows, in its order. */
export function viewTips(state: BoardState, view: BoardView, now: Date): Tip[] {
  if (view === 'done') return state.tips.filter((tip) => tip.status === 'done').sort(newestDoneFirst);
  const open = applyManualOrder(state.tips.filter((tip) => tip.status !== 'done' && !isSnoozed(tip, now)));
  const end = endOfDay(now).getTime();
  switch (view) {
    case 'today':
      return open.filter((tip) => (dueTime(tip) ?? Infinity) <= end).sort(soonestFirst);
    case 'upcoming':
      return open.filter((tip) => (dueTime(tip) ?? -Infinity) > end).sort(soonestFirst);
    case 'pinned':
      return open.filter((tip) => tip.pinned === true);
    case 'all':
      return open;
  }
}

/** How many tips each view shows. */
export function viewCounts(state: BoardState, now: Date): Record<BoardView, number> {
  const counts = {} as Record<BoardView, number>;
  for (const view of BOARD_VIEWS) counts[view] = viewTips(state, view, now).length;
  return counts;
}
