/** What each shortcut does (the table is in `shortcuts.ts`). */
import { minutesUntilTomorrowMorning } from '../lib/time';
import type { Tip } from '../types';
import { TABS } from './nav';
import { completeWithMotion, type RowHost } from './row-actions';
import { keyStep, type KeyHandlers } from './shortcuts';
import type { Route } from './store';

export interface KeyContext {
  tip: (id: string) => Tip | undefined;
  rowHost: () => RowHost;
  row: (id: string) => HTMLElement | null;
  rows: () => HTMLElement[];
  go: (route: Route) => void;
  focusCapture: () => void;
  focusSearch: () => boolean;
  openHelp: () => void;
  undo: () => void;
  /** Move the task one column left (-1) or right (1); false when there is none. */
  moveColumn: (id: string, step: 1 | -1) => boolean;
  /** Move the task up (-1) or down (1) in its column or manual list; false where order does not apply. */
  reorder: (id: string, step: 1 | -1) => boolean;
  openPalette: () => void;
  /** Esc: close the panel, clear the search, fold the drawer; true when something closed. */
  back: () => boolean;
}

/** Focus the row after (or before) the focused one; the first row when none has focus. */
export function moveFocus(rows: readonly HTMLElement[], current: string | undefined, step: 1 | -1): boolean {
  if (!rows.length) return false;
  const at = rows.findIndex((r) => r.dataset.id === current);
  const next = at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + step));
  rows[next]?.focus();
  return true;
}

export function keyHandlers(ctx: KeyContext): KeyHandlers {
  const withTip =
    (fn: (tip: Tip, host: RowHost, row: HTMLElement | null) => void) =>
    (id: string | undefined): boolean => {
      const tip = id ? ctx.tip(id) : undefined;
      if (!tip) return false;
      fn(tip, ctx.rowHost(), ctx.row(tip.id));
      return true;
    };
  return {
    new: () => (ctx.focusCapture(), true),
    search: () => ctx.focusSearch(),
    help: () => (ctx.openHelp(), true),
    undo: () => (ctx.undo(), true),
    palette: () => (ctx.openPalette(), true),
    stage: (id, event) => !!id && ctx.moveColumn(id, keyStep(event)),
    reorder: (id, event) => !!id && ctx.reorder(id, keyStep(event)),
    view: (_id, event) => {
      const tab = TABS[Number(event.key) - 1];
      if (!tab) return false;
      ctx.go({ view: tab.view } as Route);
      return true;
    },
    open: withTip((tip, host) => host.open(tip.id)),
    rename: withTip((tip, host) => host.open(tip.id, true)),
    complete: withTip((tip, host, row) => completeWithMotion(row, tip, host)),
    pin: withTip((tip, host) => void (tip.status === 'open' && host.actions.pin(tip.id, !tip.pinned))),
    date: withTip((tip, host, row) => row && tip.status === 'open' && host.datePicker(tip, row)),
    snooze: withTip((tip, host) => void (tip.status === 'open' && host.actions.snooze(tip.id, minutesUntilTomorrowMorning(host.now)))),
    delete: withTip((tip, host, row) => {
      const rows = ctx.rows();
      const at = rows.findIndex((r) => r === row);
      void host.actions.remove(tip.id);
      // Keep the keyboard in the list: focus the neighbour once the row is gone.
      const neighbour = rows[at + 1] ?? rows[at - 1];
      if (neighbour) setTimeout(() => ctx.row(neighbour.dataset.id ?? '')?.focus(), 0);
    }),
    move: (id, event) => moveFocus(ctx.rows(), id, event.key === 'ArrowUp' || event.key === 'k' ? -1 : 1),
    back: () => ctx.back(),
  };
}
