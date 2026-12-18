import { describe, expect, it } from 'vitest';
import { repeatWords } from './repeat-words';

describe('repeatWords', () => {
  it.each([
    ['daily', 'Every day', '每天'],
    ['every day', 'Every day', '每天'],
    ['weekdays at 09:30', 'Every weekday 09:30', '每个工作日 09:30'],
    ['every weekday', 'Every weekday', '每个工作日'],
    ['weekly on mon', 'Every Monday', '每周一'],
    ['every monday at 08:00', 'Every Monday 08:00', '每周一 08:00'],
    ['weekly on sat at 07:00', 'Every Saturday 07:00', '每周六 07:00'],
    ['weekly on thu,mon', 'Every Mon, Thu', '每周一、周四'],
    ['every week on sundays', 'Every Sunday', '每周日'],
    ['monthly on 15', 'Every month on the 15th', '每月15日'],
    ['every month on 1st', 'Every month on the 1st', '每月1日'],
    ['monthly on 2', 'Every month on the 2nd', '每月2日'],
    ['monthly on 23 at 18:00', 'Every month on the 23rd 18:00', '每月23日 18:00'],
    ['monthly on 11', 'Every month on the 11th', '每月11日'],
    ['yearly on 03-15', 'Every year on Mar 15', '每年3月15日'],
    ['every year on 01-01 at 09:00', 'Every year on Jan 1 09:00', '每年1月1日 09:00'],
    ['  Weekly On MON  ', 'Every Monday', '每周一'],
  ])('%s reads as "%s" / "%s"', (rule, en, zh) => {
    expect(repeatWords(rule, 'en')).toBe(en);
    expect(repeatWords(rule, 'zh')).toBe(zh);
  });

  it.each(['every blue moon', '', 'weekly on funday', 'monthly on 32', 'yearly on 02-30', 'daily at 25:00', 'monthly on'])(
    'gives nothing for a rule the app does not understand: %j',
    (rule) => {
      expect(repeatWords(rule, 'en')).toBeUndefined();
    },
  );
});
