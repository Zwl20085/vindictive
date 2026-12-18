/** What the board shortcuts of `shortcuts.ts` do, given the app's hooks. */
import type { Tip } from '../types';
import { handleBoardKeys } from './board';
import type { DetailActions } from './detail';
import type { KeyHandlers } from './shortcuts';

export interface BoardKeyContext {
  tip: (id: string | undefined) => Tip | undefined;
  actions: Pick<DetailActions, 'onEdit' | 'onDone' | 'onReopen' | 'onPin'>;
  grid: () => HTMLElement | null;
  /** Open the add bar; false when it already is. */
  startAdding: () => boolean;
  openSearch: () => void;
  openHelp: () => void;
  askDelete: (tip: Tip) => void;
  /** Close the search bar; false when it was not open. */
  clearFilter: () => boolean;
}

export function boardKeyHandlers(ctx: BoardKeyContext): KeyHandlers {
  const arrows = (event: KeyboardEvent): boolean => {
    const grid = ctx.grid();
    if (grid) handleBoardKeys(grid, event);
    return false; // handleBoardKeys prevents the default itself
  };
  const withTip =
    (run: (tip: Tip) => void) =>
    (id: string | undefined): boolean => {
      const tip = ctx.tip(id);
      if (tip) run(tip);
      return !!tip;
    };
  return {
    new: () => ctx.startAdding(),
    search: () => (ctx.openSearch(), true),
    help: () => (ctx.openHelp(), true),
    open: () => false, // the tile is a button: Enter and Space click it
    edit: withTip((tip) => ctx.actions.onEdit(tip.id)),
    complete: withTip((tip) => (tip.status === 'done' ? ctx.actions.onReopen : ctx.actions.onDone)(tip.id)),
    pin: withTip((tip) => {
      if (tip.status === 'open') ctx.actions.onPin(tip.id, !tip.pinned);
    }),
    delete: withTip((tip) => ctx.askDelete(tip)),
    focus: (_, event) => arrows(event),
    move: (_, event) => arrows(event),
    back: () => ctx.clearFilter(),
  };
}
