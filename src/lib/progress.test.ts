import { describe, expect, it } from 'vitest';
import { progressSegments, PROGRESS_TICKS } from './progress';

describe('progressSegments', () => {
  it('has nothing to show without a checklist', () => {
    expect(progressSegments(0, 0)).toEqual({ kind: 'none' });
  });

  it('gives one tick per item, the done ones filled first', () => {
    expect(progressSegments(1, 3)).toEqual({ kind: 'ticks', filled: [true, false, false] });
    expect(progressSegments(PROGRESS_TICKS, PROGRESS_TICKS)).toEqual({ kind: 'ticks', filled: Array(PROGRESS_TICKS).fill(true) });
  });

  it(`turns into a bar beyond ${PROGRESS_TICKS} items`, () => {
    expect(progressSegments(3, 12)).toEqual({ kind: 'bar', ratio: 0.25 });
  });

  it('clamps nonsense counts', () => {
    expect(progressSegments(5, 3)).toEqual({ kind: 'ticks', filled: [true, true, true] });
    expect(progressSegments(-1, 2)).toEqual({ kind: 'ticks', filled: [false, false] });
  });
});
