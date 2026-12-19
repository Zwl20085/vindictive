import { describe, expect, it } from 'vitest';
import { addDays, dayDiff, dayKey, dayLabel, dayPhrase, dueHasTime, fromDayKey, relativeDate, relativeDue, relativePhrase, startOfDay } from './reldate';

const now = new Date(2026, 8, 21, 11, 0); // Monday 21 Sep 2026, 11:00
const at = (days: number, h = 23, m = 59): Date => new Date(2026, 8, 21 + days, h, m);

describe('calendar days', () => {
  it('counts calendar days, not 24 h spans', () => {
    expect(dayDiff(new Date(2026, 8, 22, 0, 5), new Date(2026, 8, 21, 23, 55))).toBe(1);
    expect(dayDiff(at(-3), now)).toBe(-3);
    expect(startOfDay(now).getHours()).toBe(0);
    expect(dayKey(now)).toBe('2026-09-21');
    expect(dayKey(fromDayKey('2026-12-31') as Date)).toBe('2026-12-31');
    expect(fromDayKey('2026-02-30')).toBeUndefined();
    expect(fromDayKey('nope')).toBeUndefined();
    expect(dayKey(addDays(now, 11))).toBe('2026-10-02');
  });
});

describe('relativeDate', () => {
  it('names the near days with the time when it has one', () => {
    expect(relativeDate(at(0, 10, 0), now, 'en', true)).toBe('Today 10:00');
    expect(relativeDate(at(1, 9, 30), now, 'en', true)).toBe('Tomorrow 09:30');
    expect(relativeDate(at(-1), now, 'en', false)).toBe('Yesterday');
    expect(relativeDate(at(1), now, 'zh', false)).toBe('明天');
    expect(relativeDate(at(0, 15, 0), now, 'zh', true)).toBe('今天 15:00');
  });

  it('counts days within a week', () => {
    expect(relativeDate(at(3), now, 'en', false)).toBe('in 3 days');
    expect(relativeDate(at(-2), now, 'en', true)).toBe('2 days ago');
    expect(relativeDate(at(6), now, 'zh', false)).toBe('6 天后');
    expect(relativeDate(at(-5), now, 'zh', false)).toBe('5 天前');
  });

  it('gives the real date beyond a week, with the year only when it differs', () => {
    expect(relativeDate(at(9), now, 'en', false)).toBe('Sep 30');
    expect(relativeDate(at(9, 14, 0), now, 'en', true)).toBe('Sep 30 14:00');
    expect(relativeDate(new Date(2027, 0, 4), now, 'en', false)).toBe('Jan 4, 2027');
    expect(relativeDate(at(-20), now, 'zh', false)).toBe('9月1日');
  });
});

describe('due of a task', () => {
  it('knows whether the due has a time of day', () => {
    expect(dueHasTime({ due: '2026-09-21 10:00', due_at: '2026-09-21T10:00:00' })).toBe(true);
    expect(dueHasTime({ due: '2026-09-21', due_at: '2026-09-21T23:59:00' })).toBe(false);
    expect(dueHasTime({ due_at: '2026-09-21T23:59:00' })).toBe(false);
    expect(dueHasTime({ due_at: '2026-09-21T08:00:00' })).toBe(true);
    expect(dueHasTime({})).toBe(false);
  });

  it('formats a task due, or nothing without one', () => {
    expect(relativeDue({ due: '2026-09-22 10:00', due_at: '2026-09-22T10:00:00' }, now, 'en')).toBe('Tomorrow 10:00');
    expect(relativeDue({ due: '2026-09-22', due_at: '2026-09-22T23:59:00' }, now, 'en')).toBe('Tomorrow');
    expect(relativeDue({}, now, 'en')).toBeUndefined();
  });
});

describe('dayLabel', () => {
  it('heads a list section', () => {
    expect(dayLabel(at(0), now, 'en')).toBe('Today');
    expect(dayLabel(at(1), now, 'en')).toBe('Tomorrow');
    expect(dayLabel(at(-1), now, 'zh')).toBe('昨天');
    expect(dayLabel(at(2), now, 'en')).toBe('Wednesday');
    expect(dayLabel(at(-3), now, 'en')).toBe('Friday');
    expect(dayLabel(at(10), now, 'en')).toBe('Thu, Oct 1');
    expect(dayLabel(at(10), now, 'zh')).toBe('10月1日 周四');
  });
});

describe('inside a sentence ("Deleted …", "Created …", "Moved to …")', () => {
  it('lower-cases the English day words, keeps month names and Chinese as they are', () => {
    expect(relativePhrase(at(0, 5, 32), now, 'en', true)).toBe('today 05:32');
    expect(relativePhrase(at(-1, 9, 0), now, 'en', false)).toBe('yesterday');
    expect(relativePhrase(at(1, 9, 0), now, 'en', true)).toBe('tomorrow 09:00');
    expect(relativePhrase(at(-3), now, 'en', false)).toBe('3 days ago');
    expect(relativePhrase(at(-30, 8, 0), now, 'en', false)).toBe(relativeDate(at(-30, 8, 0), now, 'en', false));
    expect(relativePhrase(at(0, 5, 32), now, 'zh', true)).toBe('今天 05:32');
  });

  it('names a target day instead of counting to it, so "Moved to …" reads', () => {
    expect(dayPhrase(at(0), now, 'en')).toBe('today');
    expect(dayPhrase(at(1), now, 'en')).toBe('tomorrow');
    expect(dayPhrase(at(3), now, 'en')).toBe('Thursday');
    expect(dayPhrase(at(12), now, 'en')).toBe(dayLabel(at(12), now, 'en'));
    expect(dayPhrase(at(1), now, 'zh')).toBe('明天');
  });
});
