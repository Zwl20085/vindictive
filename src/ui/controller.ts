/**
 * Every task action the interface offers, in one place: optimistic update,
 * the backend call, rollback with a plain message on failure, and the Undo
 * toast. Writes to one task run one after another, each built from the task
 * as it is when its turn comes, so the stamp (`base`) is always current.
 */
import { call, openExternal } from '../api';
import { moveCommand, type Column } from '../lib/board';
import { setChecklistItem } from '../lib/checklist';
import { dueAtOf, editFromTip, tipWithEdit } from '../lib/edit';
import { countTasks, locale, t, tf, type StringKey } from '../lib/i18n';
import { optimistic, patchTip, removeTip, type OptimisticDeps } from '../lib/optimistic';
import { dayDiff, dayPhrase } from '../lib/reldate';
import { parseNaive, toFrontmatterTime, toNaive } from '../lib/time';
import type { BoardState, Stage, Tip, TipEdit } from '../types';
import { guard, showError } from './errors';
import { showToast } from './toast';

export interface ControllerHost {
  board: () => BoardState | undefined;
  /** Adopt a board (theme, language, store). */
  apply: (board: BoardState) => void;
  /** Whether the current view shows `tip` (no "Added to …" toast then). */
  shows: (tip: Tip) => boolean;
}

const STAGE_LABEL: Readonly<Record<Stage, StringKey>> = { todo: 'stageTodo', doing: 'stageDoing', blocked: 'stageBlocked' };

export class Controller {
  private readonly queues = new Map<string, Promise<unknown>>();
  /** Tasks whose Done is on its way to the backend. */
  private readonly finishing = new Set<string>();

  constructor(private readonly host: ControllerHost) {}

  private get deps(): OptimisticDeps {
    return {
      get: this.host.board,
      set: (board) => this.host.apply(board),
      refetch: async () => this.host.apply(await call('get_state')),
    };
  }

  private tip(id: string): Tip | undefined {
    return this.host.board()?.tips.find((tip) => tip.id === id);
  }

  /** Run `fn` after every earlier write to task `id`. */
  private serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(id) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(fn);
    this.queues.set(id, next);
    // The caller handles a failure; this bookkeeping chain must not surface it again.
    next
      .finally(() => {
        if (this.queues.get(id) === next) this.queues.delete(id);
      })
      .catch(() => undefined);
    return next;
  }

  /** One optimistic write; `toast` is shown with Undo on success. False on failure (already reported). */
  private async write(id: string, patch: (board: BoardState) => BoardState, command: () => Promise<BoardState>, toast?: string, failure: StringKey = 'errAction'): Promise<boolean> {
    try {
      await this.serial(id, () => optimistic(this.deps, patch, command));
      if (toast) showToast(toast, { label: t('undo'), run: () => void this.undo() });
      return true;
    } catch (error) {
      showError(t(failure), error);
      return false;
    }
  }

  /** Finish a task; a second request while the first is still on its way is ignored (a repeating task would roll twice). */
  async done(id: string): Promise<boolean> {
    if (this.finishing.has(id)) return false;
    this.finishing.add(id);
    const now = toFrontmatterTime(new Date());
    try {
      return await this.write(id, (b) => patchTip(b, id, (tip) => (tip.repeat ? tip : { ...tip, status: 'done', done_at: now })), () => call('mark_done', { id }), t('toastDone'));
    } finally {
      this.finishing.delete(id);
    }
  }

  reopen(id: string): Promise<boolean> {
    return this.write(id, (b) => patchTip(b, id, (tip) => ({ ...tip, status: 'open', done_at: undefined })), () => call('reopen', { id }), t('toastReopened'));
  }

  remove(id: string): Promise<boolean> {
    return this.write(id, (b) => removeTip(b, id), () => call('delete_tip', { id }), t('toastDeleted'));
  }

  snooze(id: string, minutes: number): Promise<boolean> {
    const until = toNaive(new Date(Date.now() + minutes * 60_000));
    return this.write(id, (b) => patchTip(b, id, (tip) => ({ ...tip, snoozed_until: until, snoozed_until_at: until })), () => call('snooze', { id, minutes }), t('toastSnoozed'));
  }

  pin(id: string, pinned: boolean): Promise<boolean> {
    return this.write(id, (b) => patchTip(b, id, (tip) => ({ ...tip, pinned: pinned || undefined })), () => call('set_pinned', { id, pinned }), t(pinned ? 'toastPinned' : 'toastUnpinned'));
  }

  setStage(id: string, stage: Stage): Promise<boolean> {
    return this.write(id, (b) => patchTip(b, id, (tip) => ({ ...tip, stage })), () => call('set_stage', { id, stage }), tf('toastStage', { stage: t(STAGE_LABEL[stage]) }));
  }

  /**
   * A board move: set_stage between open columns, Done into Done, and out of
   * Done a reopen (plus set_stage when the stored stage differs). One toast;
   * its Undo walks back every write the move made.
   */
  async moveToColumn(id: string, to: Column): Promise<boolean> {
    const tip = this.tip(id);
    if (!tip) return false;
    const move = moveCommand(tip, to);
    if (move.kind === 'none') return false;
    if (move.kind === 'done') return this.done(id);
    if (move.kind === 'stage') return this.setStage(id, move.stage);
    const stage = move.stage;
    const writes = tip.stage === stage ? 1 : 2;
    const command = async (): Promise<BoardState> => {
      const reopened = await call('reopen', { id });
      return writes === 2 ? call('set_stage', { id, stage }) : reopened;
    };
    try {
      await this.serial(id, () => optimistic(this.deps, (b) => patchTip(b, id, (x) => ({ ...x, status: 'open', done_at: undefined, stage })), command));
      showToast(tf('toastStage', { stage: t(STAGE_LABEL[stage]) }), { label: t('undo'), run: () => void this.undo(writes) });
      return true;
    } catch (error) {
      showError(t('errAction'), error);
      return false;
    }
  }

  setOrder(id: string, order: number): Promise<boolean> {
    return this.write(id, (b) => patchTip(b, id, (tip) => ({ ...tip, order })), () => call('set_order', { id, order }));
  }

  /**
   * Change form fields in place (`update_tip` with the full form, only these
   * fields differing). `base` is the stamp the user started editing from: a
   * file changed since then is refused as a conflict instead of overwritten.
   * Without it, the stamp of the task as it is when the write runs.
   */
  edit(id: string, patch: Partial<TipEdit>, toast?: string, base?: string | null): Promise<boolean> {
    const command = async (): Promise<BoardState> => {
      const tip = this.tip(id);
      if (!tip) throw new Error(t('errAction'));
      return call('update_tip', { id, base: base === undefined ? (tip.sha ?? null) : base, edit: { ...editFromTip(tip), ...patch } });
    };
    return this.write(id, (b) => patchTip(b, id, (tip) => tipWithEdit(tip, patch)), command, toast, 'errSave');
  }

  /** Reschedule (edit `due`) with a "Moved to …" toast. */
  setDue(id: string, due: string | null): Promise<boolean> {
    return this.edit(id, { due }, this.movedTo(due));
  }

  private movedTo(due: string | null): string {
    const at = parseNaive(dueAtOf(due));
    return at ? tf('toastRescheduled', { when: dayPhrase(at, new Date(), locale()) }) : t('toastDateCleared');
  }

  /** "Reschedule to today" for a whole section; one toast whose Undo reverts them all. */
  async rescheduleAll(ids: readonly string[], due: string): Promise<void> {
    let moved = 0;
    for (const id of ids) if (await this.edit(id, { due })) moved += 1;
    if (moved) showToast(`${this.movedTo(due)} · ${countTasks(moved)}`, { label: t('undo'), run: () => void this.undo(moved) });
  }

  check(id: string, n: number, done: boolean): Promise<boolean> {
    const command = async (): Promise<BoardState> => call('check_item', { id, base: this.tip(id)?.sha ?? null, n, done });
    return this.write(id, (b) => patchTip(b, id, (tip) => ({ ...tip, body: safeCheck(tip.body, n, done) })), command, undefined, 'errSave');
  }

  /** Capture: create, keep the bar, and say where the task went if this view does not show it. */
  async create(text: string): Promise<boolean> {
    const before = new Set(this.host.board()?.tips.map((tip) => tip.id));
    try {
      const board = await call('create_tip', { text });
      this.host.apply(board);
      const made = board.tips.find((tip) => !before.has(tip.id));
      if (made && !this.host.shows(made)) showToast(tf('addedTo', { view: t(viewOf(made)) }));
      return true;
    } catch (error) {
      showError(t('errSave'), error);
      return false;
    }
  }

  /** Walk back `times` entries of the session stack. */
  async undo(times = 1): Promise<void> {
    for (let i = 0; i < times; i++) {
      const result = await guard(t('errAction'), () => call('undo'));
      if (!result) return;
      this.host.apply(result.state);
      if (result.error) {
        showError(result.error);
        return;
      }
      if (!result.undone) {
        showToast(t('nothingToUndo'));
        return;
      }
    }
    showToast(t('undone'));
  }

  async restore(name: string): Promise<void> {
    const board = await guard(t('errAction'), () => call('restore_tip', { name }));
    if (board) {
      this.host.apply(board);
      showToast(t('toastRestored'));
    }
  }

  editLocal(id: string): void {
    void guard(t('errAction'), () => call('edit_local', { id }));
  }

  reveal(id: string): void {
    void guard(t('errAction'), () => call('reveal_tip', { id }));
  }

  openLink(url: string): void {
    void guard(t('errAction'), () => openExternal(url));
  }
}

/** The optimistic tick; a body that no longer has item `n` is left alone (the backend decides). */
function safeCheck(body: string, n: number, done: boolean): string {
  try {
    return setChecklistItem(body, n, done);
  } catch {
    return body;
  }
}

/** Which list a new task lands in. */
function viewOf(tip: Tip): StringKey {
  const at = parseNaive(tip.due_at);
  if (!at) return 'viewInbox';
  return dayDiff(at, new Date()) <= 0 ? 'viewToday' : 'viewUpcoming';
}
