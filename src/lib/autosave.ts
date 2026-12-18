/**
 * Debounced, serial saving for in-place edits: changes pushed within `delay`
 * are merged into one save, only one save runs at a time, and the newest
 * value always wins. `flush` saves at once (pickers, blur, closing the panel).
 */

export interface AutosaveOptions<T> {
  delay: number;
  save: (value: T) => Promise<void>;
  /** Combine a pending value with a newer one; default: the newer replaces it. */
  merge?: (pending: T, next: T) => T;
  /** A failed save; the value is dropped (the caller rolls back and reports). */
  onError?: (error: unknown) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class Autosave<T> {
  private pendingValue: { value: T } | undefined;
  private timer: unknown;
  private running: Promise<void> | undefined;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly options: AutosaveOptions<T>) {
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  /** True while a change waits for its save or a save is running. */
  get pending(): boolean {
    return this.pendingValue !== undefined || this.running !== undefined;
  }

  /** Queue `value`; it is saved `delay` ms after the last push. */
  push(value: T): void {
    const merge = this.options.merge;
    this.pendingValue = { value: this.pendingValue && merge ? merge(this.pendingValue.value, value) : value };
    this.stopTimer();
    this.timer = this.setTimer(() => void this.flush(), this.options.delay);
  }

  /** Save what is pending now, after any save already running. */
  async flush(): Promise<void> {
    this.stopTimer();
    while (this.running) await this.running;
    const next = this.pendingValue;
    if (!next) return;
    this.pendingValue = undefined;
    this.running = this.options
      .save(next.value)
      .catch((error: unknown) => this.options.onError?.(error))
      .finally(() => {
        this.running = undefined;
      });
    await this.running;
  }

  /** Drop what is pending (a running save still finishes). */
  cancel(): void {
    this.stopTimer();
    this.pendingValue = undefined;
  }

  private stopTimer(): void {
    if (this.timer !== undefined) this.clearTimer(this.timer);
    this.timer = undefined;
  }
}
