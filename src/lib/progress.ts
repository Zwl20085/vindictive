/** Checklist progress as the tick motif: one square per item, or a segmented bar for long lists. */

/** Items shown as ticks; longer lists become a bar. */
export const PROGRESS_TICKS = 8;

export type ProgressShape = { kind: 'none' } | { kind: 'ticks'; filled: boolean[] } | { kind: 'bar'; ratio: number };

export function progressSegments(done: number, total: number, max = PROGRESS_TICKS): ProgressShape {
  if (total <= 0) return { kind: 'none' };
  const n = Math.min(Math.max(0, done), total);
  if (total > max) return { kind: 'bar', ratio: n / total };
  return { kind: 'ticks', filled: Array.from({ length: total }, (_, i) => i < n) };
}
