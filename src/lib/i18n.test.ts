import { afterEach, describe, expect, it } from 'vitest';
import { countTasks, formatDateTime, formatPanelDate, isLanguage, kindLabel, locale, longDate, monthDay, monthShort, monthYear, setLocale, spanUnits, stringKeys, t, tf, tOr, weekday, weekdayInitial, weekdayLong, weekRange, weekSpan, type StringKey } from './i18n';
import { countdown, formatLocal, formatSpan, DAY_MS, HOUR_MS } from './time';

afterEach(() => setLocale('en'));

describe('setLocale', () => {
  it('accepts only known languages and stamps the document', () => {
    setLocale('zh');
    expect(locale()).toBe('zh');
    expect(document.documentElement.lang).toBe('zh-CN');
    setLocale(undefined);
    expect(locale()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(isLanguage('zh')).toBe(true);
    expect(isLanguage('fr')).toBe(false);
  });
});

describe('t', () => {
  it('translates and falls back to English', () => {
    expect(t('done')).toBe('Done');
    setLocale('zh');
    expect(t('done')).toBe('完成');
    expect(t('viewInbox', 'en')).toBe('Inbox');
    expect(kindLabel('deadline')).toBe('截止');
    expect(kindLabel('deadline', 'en')).toBe('Deadline');
  });
});

describe('string table', () => {
  it('has the same keys in both languages, none empty', () => {
    expect(stringKeys('zh').sort()).toEqual(stringKeys('en').sort());
    for (const lang of ['en', 'zh'] as const) {
      for (const key of stringKeys(lang)) expect(t(key as StringKey, lang), `${lang}.${key}`).not.toBe('');
    }
  });
  it('translates labels that used to be hard-coded English', () => {
    expect(t('panelLabel', 'zh')).toBe('时钟与天气');
    expect(t('invalidTheme', 'zh')).toBe('无效的主题');
    expect(t('listLabel', 'zh')).toBe('任务');
  });
  it('tOr translates known keys and returns anything else unchanged', () => {
    expect(tOr('dark', 'en')).toBe('Dark');
    expect(tOr('compact', 'zh')).toBe('紧凑');
    expect(tOr('sepia', 'zh')).toBe('sepia');
    expect(tOr('', 'en')).toBe('');
    expect(tOr('constructor', 'en')).toBe('constructor');
  });
});

describe('dates', () => {
  const date = new Date(2026, 8, 28, 14, 3, 27); // Monday
  it('formats the panel date in both languages', () => {
    expect(formatPanelDate(date, 'en')).toBe('2026-09-28 MON');
    expect(formatPanelDate(date, 'zh')).toBe('2026年9月28日 周一');
    expect(weekday(date, 'zh')).toBe('周一');
  });
  it('formats detail dates in both languages', () => {
    expect(formatDateTime(date, 'en')).toBe('Sep 28, 14:03');
    expect(formatDateTime(date, 'zh')).toBe('9月28日 14:03');
    expect(formatLocal(date, 'zh')).toBe('9月28日 14:03');
  });
});

describe('Chinese countdowns', () => {
  const now = new Date(2026, 9, 1, 12, 0, 0);
  it('uses Chinese units without separators', () => {
    expect(spanUnits('zh').sep).toBe('');
    expect(formatSpan(2 * DAY_MS + 4 * HOUR_MS, 'zh')).toBe('2天4时');
    expect(formatSpan(5 * DAY_MS, 'zh')).toBe('5天');
    expect(formatSpan(45 * 60_000, 'zh')).toBe('45分');
    expect(countdown(new Date(now.getTime() - 2 * HOUR_MS), now, 'zh')).toBe('已逾期 2时');
    expect(countdown(new Date(now.getTime() + 3 * HOUR_MS), now, 'zh')).toBe('3时');
  });
});

describe('interpolation and new date words', () => {
  const date = new Date(2026, 8, 21, 9, 0); // Monday
  it('fills placeholders and counts tasks', () => {
    expect(tf('inDays', { n: 3 }, 'en')).toBe('in 3 days');
    expect(tf('inDays', {}, 'en')).toBe('in {n} days');
    expect(countTasks(1, 'en')).toBe('1 task');
    expect(countTasks(4, 'zh')).toBe('4 项任务');
  });
  it('names days and weeks in both languages', () => {
    expect(longDate(date, 'en')).toBe('Monday, September 21');
    expect(longDate(date, 'zh')).toBe('9月21日 周一');
    expect(monthYear(date, 'en')).toBe('September 2026');
    expect(monthYear(date, 'zh')).toBe('2026年9月');
    expect(weekdayInitial(date, 'en')).toBe('M');
    expect(weekdayInitial(date, 'zh')).toBe('一');
    expect(weekdayLong(date, 'zh')).toBe('周一');
    expect(monthShort(date, 'en')).toBe('SEP');
    expect(monthDay(date, 'en', 2025)).toBe('Sep 21, 2026');
    expect(weekRange(date, new Date(2026, 8, 27), 'en')).toBe('September 21–27, 2026');
    expect(weekRange(new Date(2026, 8, 28), new Date(2026, 9, 4), 'zh')).toBe('2026年9月28日–10月4日');
    expect(weekSpan(new Date(2026, 11, 14), new Date(2026, 11, 20), 'en')).toBe('DEC 14–20');
    expect(weekSpan(new Date(2026, 11, 28), new Date(2027, 0, 3), 'en')).toBe('DEC 28 – JAN 3');
    expect(weekSpan(new Date(2026, 8, 28), new Date(2026, 9, 4), 'zh')).toBe('9月28日–10月4日');
    expect(weekSpan(new Date(2026, 11, 14), new Date(2026, 11, 20), 'zh')).toBe('12月14日–20日');
  });
  it('the interface never says "tip" outside Settings > Data', () => {
    for (const key of stringKeys('en') as StringKey[]) {
      if (key === 'folderHint') continue;
      expect(t(key, 'en'), key).not.toMatch(/\btips?\b/i);
    }
  });
});