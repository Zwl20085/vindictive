import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { monthYear, setLocale } from '../lib/i18n';
import { addMonths, monthKeyOf, stepDay, stepMonthDay } from '../lib/month';
import { dayKey } from '../lib/reldate';
import { mockInvoke, resetMock } from '../mock/backend';
import type { Tip } from '../types';
import { App } from './app';
import { TASK_MIME } from './drag';
import { closeMenu } from './menu';
import { hideToast } from './toast';

const listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = [];
const originalDoc = document.addEventListener.bind(document);

beforeEach(() => {
  vi.spyOn(document, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
    if (opts === undefined) listeners.push([document, type, fn]);
    originalDoc(type, fn, opts);
  });
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
  resetMock();
});

afterEach(() => {
  for (const [target, type, fn] of listeners.splice(0)) target.removeEventListener(type, fn);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  closeMenu();
  hideToast();
  setLocale('en');
});

async function boot(): Promise<App> {
  history.replaceState(null, '', '#calendar');
  const app = new App(document.getElementById('app') as HTMLElement);
  await app.start();
  return app;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 50 && !(await check()); i++) await settle();
  expect(await check()).toBe(true);
}
const today = dayKey(new Date());
const cellOf = (day: string): HTMLElement => document.querySelector<HTMLElement>(`.cal-cell[data-day="${day}"]`) as HTMLElement;
const monthTitle = (): string => document.querySelector('.cal-month')?.textContent ?? '';
const button = (label: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`.cal-nav [aria-label="${label}"]`) as HTMLButtonElement;
const press = (target: Element, key: string): void => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('Calendar view', () => {
  it('shows the month in Monday-first weeks with today marked and tasks as chips on their due days', async () => {
    await boot();
    expect(monthTitle()).toBe(monthYear(new Date()));
    const weekdays = Array.from(document.querySelectorAll('.cal-weekday')).map((n) => n.textContent);
    expect(weekdays).toEqual(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
    expect(document.querySelectorAll('.cal-row:not(.cal-head) .cal-cell').length % 7).toBe(0);
    expect(cellOf(today).getAttribute('aria-current')).toBe('date');
    expect(cellOf(today).tabIndex).toBe(0);
    const chips = Array.from(cellOf(today).querySelectorAll<HTMLElement>('.cal-chip'));
    expect(chips.map((c) => c.dataset.id)).toContain('iemdc-abstract');
    expect(chips.every((c) => c.dataset.tone)).toBe(true);
    // Done and undated tasks are not on the calendar.
    expect(document.querySelector('.cal-chip[data-id="calibrate-scope"]')).toBeNull();
  });

  it('previous, next and Today move between months', async () => {
    await boot();
    const month = monthKeyOf(new Date());
    button('Next month').click();
    expect(monthTitle()).toBe(monthYear(new Date(`${addMonths(month, 1)}-01T00:00:00`)));
    button('Previous month').click();
    button('Previous month').click();
    expect(monthTitle()).toBe(monthYear(new Date(`${addMonths(month, -1)}-01T00:00:00`)));
    (document.querySelector('.cal-nav .ctl-outline') as HTMLButtonElement).click();
    expect(monthTitle()).toBe(monthYear(new Date()));
  });

  it('a day opens its list; a chip opens the detail panel', async () => {
    await boot();
    (cellOf(today).querySelector('.cal-chip') as HTMLElement).click();
    expect(window.location.hash).toMatch(/task=/);
    expect(document.querySelector('.cal-chip.is-selected')).toBeTruthy();
    cellOf(today).click();
    expect(window.location.hash.startsWith(`#day/${today}`)).toBe(true);
  });

  it('dropping a task on a day reschedules it, keeping its time, with Undo', async () => {
    await boot();
    const target = stepDay(today, 2);
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: [TASK_MIME], getData: () => 'dyno-coolant' } });
    cellOf(target).dispatchEvent(event);
    await until(async () => ((await mockInvoke('get_state')).tips.find((t) => t.id === 'dyno-coolant') as Tip).due?.startsWith(target) ?? false);
    expect(((await mockInvoke('get_state')).tips.find((t) => t.id === 'dyno-coolant') as Tip).due).toBe(`${target} 14:30`);
    expect(document.querySelector('.toast')?.textContent).toContain('Moved to');
    (document.querySelector('.toast-action') as HTMLButtonElement).click();
    await until(async () => ((await mockInvoke('get_state')).tips.find((t) => t.id === 'dyno-coolant') as Tip).due?.startsWith(today) ?? false);
  });

  it('arrow keys move between days, PageDown changes month keeping the day, Enter opens the day', async () => {
    await boot();
    cellOf(today).focus();
    press(cellOf(today), 'ArrowRight');
    await settle();
    expect((document.activeElement as HTMLElement).dataset.day).toBe(stepDay(today, 1));
    press(document.activeElement as HTMLElement, 'ArrowLeft');
    await settle();
    press(document.activeElement as HTMLElement, 'PageDown');
    await settle();
    expect(monthTitle()).toBe(monthYear(new Date(`${addMonths(monthKeyOf(new Date()), 1)}-01T00:00:00`)));
    expect((document.activeElement as HTMLElement).dataset.day).toBe(stepMonthDay(today, 1));
    expect((document.activeElement as HTMLElement).tabIndex).toBe(0);
    press(document.activeElement as HTMLElement, 'Enter');
    expect(window.location.hash).toBe(`#day/${stepMonthDay(today, 1)}`);
  });

  it('a busy day shows two chips and "+3 more", which opens the day', async () => {
    await mockInvoke('create_tip', { text: 'Extra one @today 20:00' });
    await mockInvoke('create_tip', { text: 'Extra two @today 21:00' });
    await boot();
    expect(cellOf(today).querySelectorAll('.cal-chip')).toHaveLength(2);
    const more = cellOf(today).querySelector('.cal-more') as HTMLButtonElement;
    expect(more.textContent).toBe('+3 more');
    more.click();
    expect(window.location.hash).toBe(`#day/${today}`);
  });

  it('narrow windows get an agenda of the days that have tasks, as task rows', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('599'), addEventListener: () => undefined }));
    await boot();
    expect(document.querySelector('.cal-grid')).toBeNull();
    expect(document.querySelectorAll('.cal-agenda .row[data-id="iemdc-abstract"]')).toHaveLength(1);
    expect(document.querySelectorAll('.cal-agenda-day').length).toBeGreaterThan(0);
  });

  it('agenda rows show only the time: the day heading already names the day', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('599'), addEventListener: () => undefined }));
    await boot();
    expect(document.querySelector('.cal-agenda .row[data-id="iemdc-abstract"] .due')?.textContent).toBe('18:00');
    expect(document.querySelector('.cal-agenda .row[data-id="thermocouples"] .due')).toBeNull();
  });
});
