import { describe, expect, it } from 'vitest';
import { countdown } from './countdown';

const now = new Date(2026, 11, 18, 12, 0);
const at = (minutes: number): Date => new Date(now.getTime() + minutes * 60_000);
const H = 60;
const D = 24 * H;

describe('countdown', () => {
  it('has nothing to count without a due time', () => {
    expect(countdown(undefined, now)).toBeUndefined();
  });

  it('counts minutes under an hour, never showing zero', () => {
    expect(countdown(at(45), now)).toEqual({ value: 45, unit: 'm', late: false });
    expect(countdown(at(0.2), now)).toEqual({ value: 1, unit: 'm', late: false });
  });

  it('counts whole hours up to two days, rounding down so it never promises more time', () => {
    expect(countdown(at(H), now)).toEqual({ value: 1, unit: 'h', late: false });
    expect(countdown(at(3 * H + 50), now)).toEqual({ value: 3, unit: 'h', late: false });
    expect(countdown(at(47 * H + 59), now)).toEqual({ value: 47, unit: 'h', late: false });
  });

  it('counts days up to two weeks, then weeks', () => {
    expect(countdown(at(2 * D), now)).toEqual({ value: 2, unit: 'd', late: false });
    expect(countdown(at(13 * D + 23 * H), now)).toEqual({ value: 13, unit: 'd', late: false });
    expect(countdown(at(14 * D), now)).toEqual({ value: 2, unit: 'w', late: false });
    expect(countdown(at(80 * D), now)).toEqual({ value: 11, unit: 'w', late: false });
  });

  it('counts the time since a deadline the same way, marked late; the due moment itself is late', () => {
    expect(countdown(at(0), now)).toEqual({ value: 1, unit: 'm', late: true });
    expect(countdown(at(-5 * H), now)).toEqual({ value: 5, unit: 'h', late: true });
    expect(countdown(at(-77 * D), now)).toEqual({ value: 11, unit: 'w', late: true });
  });
});
