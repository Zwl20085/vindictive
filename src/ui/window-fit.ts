/**
 * "Fit height": size the window to the board, unless the user resized it by
 * hand for the current layout. Resizes the backend makes itself are
 * announced (`app-sized`) and never count as the user's.
 */
import { call } from '../api';

/** How long an `app-sized` announcement explains a following window resize. */
export const SIZED_GRACE_MS = 1500;

export class WindowFit {
  private lastRequestedHeight = 0;
  /** Window height at the last resize event, to tell real height changes from width-only ones. */
  private lastSeenHeight = 0;
  /** What the fitted height depends on (view, bars, number of tiles). */
  private layoutKey = '';
  /** The layout key at which the user resized by hand; their height stands while it lasts. */
  private userHeightFor: string | undefined;
  /** Heights the backend announced just before resizing the window itself. */
  private announcedHeights: { height: number; at: number }[] = [];
  /** An `app-sized` or `fit_window` round-trip happened; before that, no resize is the user's. */
  private sizingSeen = false;

  /** `wanted`: the height the board needs, or `undefined` when fitting does not apply now. */
  constructor(private readonly wanted: () => number | undefined) {}

  start(): void {
    this.lastSeenHeight = window.innerHeight;
  }

  /** Track the layout; a change ends a manual height override. */
  noteLayout(key: string): void {
    this.layoutKey = key;
    if (this.userHeightFor !== undefined && this.userHeightFor !== key) {
      this.userHeightFor = undefined;
      this.lastRequestedHeight = 0;
    }
  }

  /** Ask the backend for the wanted height, if it differs. */
  fit(): void {
    if (this.userHeightFor !== undefined) return;
    const height = this.wanted();
    if (height === undefined) return;
    if (Math.abs(height - window.innerHeight) < 2 || height === this.lastRequestedHeight) return;
    this.lastRequestedHeight = height;
    void call('fit_window', { height })
      .then(() => (this.sizingSeen = true))
      .catch((error) => console.warn('Vindictive: fit_window', error));
  }

  announced(height: number): void {
    this.sizingSeen = true;
    const now = Date.now();
    this.announcedHeights = [...this.announcedHeights.filter((a) => now - a.at <= SIZED_GRACE_MS), { height, at: now }];
  }

  /**
   * A height change is the user's unless it was announced, answers our own
   * request, or comes before any sizing round-trip. A user height is kept
   * until the layout changes; any other is fitted again.
   */
  resized(): void {
    const height = window.innerHeight;
    const changed = Math.abs(height - this.lastSeenHeight) > 2;
    this.lastSeenHeight = height;
    if (!changed) return;
    if (this.lastRequestedHeight && Math.abs(height - this.lastRequestedHeight) <= 2) return;
    const now = Date.now();
    const announced = this.announcedHeights.some((a) => now - a.at <= SIZED_GRACE_MS && Math.abs(height - a.height) <= 2);
    if (announced || !this.sizingSeen) {
      this.lastRequestedHeight = 0;
      this.fit();
      return;
    }
    this.userHeightFor = this.layoutKey;
  }
}
