/**
 * One editing session of the detail panel's text fields, per task shown.
 * The stamp (`sha`) is taken when editing starts and sent as `base` with
 * every save of the session, so a file changed meanwhile (another app, the
 * CLI, a sync) is refused as a conflict instead of silently overwritten.
 * A refused save keeps the user's text (`held`) so the panel can show it
 * again; nothing is dropped on either side.
 */
import { Autosave } from '../lib/autosave';
import type { TipEdit } from '../types';

export type SaveFn = (patch: Partial<TipEdit>, base: string | null | undefined) => Promise<boolean>;

export interface SessionHooks {
  /** The stamp of the task as the panel shows it now. */
  sha: () => string | null;
  /** Whether a text field of the panel still has focus (the session goes on). */
  editing: () => boolean;
  /** A save was refused: show `held` again. */
  refused: (held: Partial<TipEdit>) => void;
}

export class EditSession {
  /** The stamp editing started from; `undefined` between sessions. */
  private base: string | null | undefined;
  /** The user's text of a refused save, shown until it is saved or given up. */
  held: Partial<TipEdit> | undefined;
  readonly saver: Autosave<Partial<TipEdit>>;

  constructor(
    readonly id: string,
    delay: number,
    save: SaveFn,
    private readonly hooks: SessionHooks,
  ) {
    this.saver = new Autosave<Partial<TipEdit>>({ delay, merge: (a, b) => ({ ...a, ...b }), save: (patch) => this.save(save, patch) });
  }

  /** Editing starts (a field got focus, or the first keystroke): remember the stamp it starts from. */
  begin(): void {
    if (this.base === undefined) this.base = this.hooks.sha();
  }

  /** Give up the held text (Escape). */
  release(): void {
    this.held = undefined;
  }

  private async save(save: SaveFn, patch: Partial<TipEdit>): Promise<void> {
    if (!this.id) return;
    const ok = await save(patch, this.base);
    if (ok) {
      this.held = undefined;
      // Our own write moved the stamp: the session goes on from it, or ends.
      this.base = this.hooks.editing() ? this.hooks.sha() : undefined;
      return;
    }
    this.held = { ...this.held, ...patch };
    // The banner has said why; the next edit starts from the file as it is now.
    this.base = undefined;
    this.hooks.refused(this.held);
  }
}
