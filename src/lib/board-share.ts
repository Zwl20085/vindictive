/**
 * Structural sharing for boards that arrive from the backend. Every answer
 * comes over IPC as new objects, even for tasks that did not change; keeping
 * the previous object for an unchanged task lets the interface see "same
 * object, same task" and reuse what it built for it (rows, parsed dates).
 * Content decides, not the stamp: an optimistic copy keeps the old `sha`
 * while its fields differ. Pure; nothing is mutated.
 */
import type { BoardState } from '../types';

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** `next` with the previous object kept for every task and for the settings whose content is unchanged. */
export function shareBoard(prev: BoardState | undefined, next: BoardState): BoardState {
  if (!prev) return next;
  const byId = new Map(prev.tips.map((tip) => [tip.id, tip]));
  const tips = next.tips.map((tip) => {
    const old = byId.get(tip.id);
    return old && same(old, tip) ? old : tip;
  });
  const settings = same(prev.settings, next.settings) ? prev.settings : next.settings;
  return { ...next, tips, settings };
}

/** Nothing the interface shows differs between `prev` and a shared `next` (the backend's clock aside). */
export function sameBoard(prev: BoardState | undefined, next: BoardState): boolean {
  if (!prev) return false;
  return (
    prev.settings === next.settings &&
    prev.next_up === next.next_up &&
    prev.last_sync === next.last_sync &&
    prev.sync_error === next.sync_error &&
    prev.can_undo === next.can_undo &&
    prev.tips.length === next.tips.length &&
    prev.tips.every((tip, i) => tip === next.tips[i])
  );
}
