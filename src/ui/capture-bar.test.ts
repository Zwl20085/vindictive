import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../lib/i18n';
import { CaptureBar, chipLabel } from './capture-bar';

const TODAY = { kind: 'due', token: '@today', value: '2026-12-18' } as const;

function setup(): { bar: CaptureBar; submit: ReturnType<typeof vi.fn> } {
  const submit = vi.fn(async () => true);
  const bar = new CaptureBar(submit);
  document.body.append(bar.element);
  bar.setDefault(TODAY);
  return { bar, submit };
}

const type = (bar: CaptureBar, text: string): void => {
  bar.input.value = text;
  bar.input.dispatchEvent(new Event('input'));
};
/** Fri 18 Dec 2026 10:00: the first weekday 09:30 is Monday. */
const chipLabelFirst = (): string => chipLabel('due', '2026-12-21 09:30', new Date());
const chips = (bar: CaptureBar): [string | undefined, string | null][] =>
  Array.from(bar.element.querySelectorAll<HTMLElement>('.capture-chips .chip')).map((c) => [c.dataset.kind, c.textContent]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 18, 10, 0)); // Fri 18 Dec 2026
});
afterEach(() => {
  vi.useRealTimers();
  setLocale('en');
  document.body.replaceChildren();
});

describe('capture bar repeat chip', () => {
  it('shows a repeat as its own chip in words, then its first due as a second, derived chip; no view default', () => {
    const { bar } = setup();
    type(bar, 'Standup every weekday at 9:30 #team');
    expect(chips(bar)).toEqual([
      ['tag', '#team'],
      ['repeat', 'Every weekday 09:30'],
      ['first', chipLabelFirst()],
    ]);
    const repeat = bar.element.querySelector<HTMLElement>('.chip[data-kind="repeat"]');
    expect(repeat?.querySelector('svg')).not.toBeNull();
    const first = bar.element.querySelector<HTMLElement>('.chip[data-kind="first"]');
    expect(first?.classList.contains('chip-derived')).toBe(true);
    expect(first?.title).toContain('first');
    // Derived from the repeat: removing the repeat removes it, so it has no remove button of its own.
    expect(first?.querySelector('.chip-remove')).toBeNull();
    expect(bar.text()).toBe('Standup every weekday at 9:30 #team');
  });

  it('keeps the due chip next to the repeat when a date is typed too', () => {
    const { bar } = setup();
    type(bar, 'Pay rent every month on 15th dec 20');
    expect(chips(bar).map(([k]) => k)).toEqual(['repeat', 'due']);
    expect(bar.text()).not.toContain('@today');
  });

  it('removing the repeat chip takes its words and time out of the line', () => {
    const { bar } = setup();
    type(bar, 'Gym every sat 7am');
    bar.element.querySelector<HTMLButtonElement>('.chip[data-kind="repeat"] .chip-remove')?.click();
    expect(bar.input.value).toBe('Gym');
    expect(chips(bar)).toEqual([['due', 'Today']]);
    expect(bar.text()).toBe('Gym @today');
  });

  it('does not add the view default to a line with a plain-word date', () => {
    const { bar } = setup();
    type(bar, 'pay rent friday 5pm');
    expect(chips(bar).map(([k]) => k)).toEqual(['due']);
    expect(bar.text()).toBe('pay rent friday 5pm');
  });

  it('labels the repeat in Chinese, and advertises plain words in the placeholder', () => {
    setLocale('zh');
    const { bar } = setup();
    bar.relabel();
    type(bar, '每周一 例会');
    expect(chips(bar).map(([k]) => k)).toEqual(['repeat', 'first']);
    expect(chips(bar)[0]).toEqual(['repeat', '每周一']);
    expect(bar.input.placeholder).toContain('周五下午5点');
    setLocale('en');
    bar.relabel();
    expect(bar.input.placeholder).toContain('pay rent friday 5pm');
  });

  it('falls back to the rule as written when it has no words', () => {
    expect(chipLabel('repeat', 'every blue moon', new Date())).toBe('every blue moon');
  });
});
