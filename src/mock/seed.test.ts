import { describe, expect, it } from 'vitest';
import { seedCount, seedTips } from './seed';

const NOW = new Date(2026, 11, 18, 10, 30);

describe('seedTips', () => {
  it('makes the asked number of tasks with unique ids', () => {
    const tips = seedTips(1000, NOW);
    expect(tips).toHaveLength(1000);
    expect(new Set(tips.map((t) => t.id)).size).toBe(1000);
  });

  it('is deterministic for the same day', () => {
    expect(seedTips(50, NOW)).toEqual(seedTips(50, NOW));
  });

  it('spreads over every list: overdue, today, upcoming, undated, pinned, done', () => {
    const tips = seedTips(200, NOW);
    const today = '2026-12-18';
    expect(tips.some((t) => t.due_at && t.due_at < today)).toBe(true);
    expect(tips.some((t) => t.due_at?.startsWith(today))).toBe(true);
    expect(tips.some((t) => t.due_at && t.due_at > `${today}T23:59:59`)).toBe(true);
    expect(tips.some((t) => !t.due_at)).toBe(true);
    expect(tips.some((t) => t.pinned)).toBe(true);
    expect(tips.some((t) => t.status === 'done' && t.done_at)).toBe(true);
    expect(tips.some((t) => t.body.includes('- [ ]'))).toBe(true);
  });

  it('keeps due and due_at in step', () => {
    for (const tip of seedTips(100, NOW).filter((t) => t.due)) {
      expect(tip.due_at?.slice(0, 10)).toBe(tip.due?.slice(0, 10));
    }
  });
});

describe('seedCount', () => {
  it('reads ?seed=N, clamped to 1..5000', () => {
    expect(seedCount('?seed=1000')).toBe(1000);
    expect(seedCount('?theme=light&seed=20')).toBe(20);
    expect(seedCount('?seed=999999')).toBe(5000);
    expect(seedCount('?seed=0')).toBeUndefined();
    expect(seedCount('?seed=abc')).toBeUndefined();
    expect(seedCount('')).toBeUndefined();
  });
});
