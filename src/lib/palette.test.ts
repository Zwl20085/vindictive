import { describe, expect, it } from 'vitest';
import { fuzzyScore, rankEntries } from './palette';

describe('fuzzyScore', () => {
  it('an empty query matches everything equally', () => {
    expect(fuzzyScore('', 'Anything')).toBe(0);
  });

  it('prefix beats word start beats substring beats scattered letters; no match is undefined', () => {
    const prefix = fuzzyScore('cal', 'Calendar') as number;
    const word = fuzzyScore('cal', 'Open calendar') as number;
    const inside = fuzzyScore('lend', 'Calendar') as number;
    const scattered = fuzzyScore('cdr', 'Calendar') as number;
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(inside);
    expect(inside).toBeGreaterThan(scattered);
    expect(scattered).toBeGreaterThan(0);
    expect(fuzzyScore('xyz', 'Calendar')).toBeUndefined();
  });

  it('ignores case and extra spaces, and works for Chinese text', () => {
    expect(fuzzyScore('  REVIEWER ', 'Reply to Reviewer 2')).toBeDefined();
    expect(fuzzyScore('经费', '提交第三季度经费表')).toBeDefined();
    expect(fuzzyScore('第表', '提交第三季度经费表')).toBeDefined();
  });

  it('tighter scattered matches score higher', () => {
    expect(fuzzyScore('rw', 'Rework') as number).toBeGreaterThan(fuzzyScore('rw', 'Reviewer') as number);
  });
});

describe('rankEntries', () => {
  const entries = [
    { label: 'Open settings', group: 'actions' },
    { label: 'Settle the invoice', group: 'tasks' },
    { label: 'Calendar', group: 'views' },
    { label: 'Inbox', group: 'views' },
  ];

  it('keeps matches only, best first, stable for ties, capped per group', () => {
    expect(rankEntries(entries, 'set', (e) => e.label).map((e) => e.label)).toEqual(['Settle the invoice', 'Open settings']);
    expect(rankEntries(entries, '', (e) => e.label).map((e) => e.label)).toEqual(entries.map((e) => e.label));
    expect(rankEntries(entries, '', (e) => e.label, (e) => e.group, 1).map((e) => e.label)).toEqual(['Open settings', 'Settle the invoice', 'Calendar']);
  });
});
