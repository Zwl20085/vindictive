/**
 * Optimistic updates: show the change at once, then adopt what the backend
 * answers; on failure put the previous state back (or reload it, when
 * something else changed the view meanwhile) and rethrow for the message.
 */
import type { BoardState, Tip } from '../types';

export interface OptimisticDeps {
  get: () => BoardState | undefined;
  set: (board: BoardState) => void;
  /** Reload the real state (used when rollback is unsafe). */
  refetch: () => Promise<void>;
}

/** Apply `patch` now, run `call`, and keep its answer; roll back and rethrow when it fails. */
export async function optimistic(deps: OptimisticDeps, patch: (board: BoardState) => BoardState, call: () => Promise<BoardState>): Promise<BoardState> {
  const previous = deps.get();
  const shown = previous ? patch(previous) : undefined;
  if (shown) deps.set(shown);
  try {
    const answer = await call();
    deps.set(answer);
    return answer;
  } catch (error) {
    if (previous && deps.get() === shown) deps.set(previous);
    else await deps.refetch().catch(() => undefined);
    throw error;
  }
}

/** `board` with task `id` replaced by `fn(task)`. */
export function patchTip(board: BoardState, id: string, fn: (tip: Tip) => Tip): BoardState {
  return { ...board, tips: board.tips.map((tip) => (tip.id === id ? fn(tip) : tip)) };
}

/** `board` without task `id`. */
export function removeTip(board: BoardState, id: string): BoardState {
  return { ...board, tips: board.tips.filter((tip) => tip.id !== id) };
}
