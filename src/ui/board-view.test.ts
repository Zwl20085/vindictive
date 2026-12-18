import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../lib/i18n';
import { mockInvoke, resetMock } from '../mock/backend';
import type { Tip } from '../types';
import { App } from './app';
import { TASK_MIME } from './drag';
import { hideError } from './errors';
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
  closeMenu();
  hideToast();
  hideError();
  setLocale('en');
});

async function boot(): Promise<App> {
  history.replaceState(null, '', '#board');
  const app = new App(document.getElementById('app') as HTMLElement);
  await app.start();
  return app;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
/** Wait until `check` holds (the optimistic patch and the backend reply land a few microtasks later). */
async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 50 && !(await check()); i++) await settle();
  expect(await check()).toBe(true);
}
const column = (name: string): HTMLElement => document.querySelector<HTMLElement>(`.board-col[data-column="${name}"]`) as HTMLElement;
const cardIds = (name: string): string[] => Array.from(column(name).querySelectorAll<HTMLElement>('.task-card')).map((c) => c.dataset.id ?? '');
const card = (id: string): HTMLElement => document.querySelector<HTMLElement>(`.task-card[data-id="${id}"]`) as HTMLElement;
const toastText = (): string => document.querySelector('.toast')?.textContent ?? '';
const tipOf = async (id: string): Promise<Tip> => (await mockInvoke('get_state')).tips.find((t) => t.id === id) as Tip;

/** Drop task `id` on `target` the way the browser would after a drag. */
function drop(target: Element, id: string): void {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types: [TASK_MIME], getData: (k: string) => (k === TASK_MIME ? id : '') } });
  target.dispatchEvent(event);
}

function press(target: Element, key: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
}

describe('Board view', () => {
  it('shows four columns with titles, subtitles and counts, and cards built from the task parts', async () => {
    await boot();
    const titles = Array.from(document.querySelectorAll('.col-title')).map((n) => n.textContent);
    expect(titles).toEqual(['To do', 'In progress', 'Blocked', 'Done']);
    expect(document.querySelectorAll('.col-sub')).toHaveLength(4);
    expect(column('doing').querySelector('.col-count')?.textContent).toBe(String(cardIds('doing').length));
    expect(cardIds('doing')).toContain('iemdc-abstract');
    expect(cardIds('blocked')).toEqual(['tie-revision']);
    const iemdc = card('iemdc-abstract');
    expect(iemdc.querySelector('.tickbox')).toBeTruthy();
    expect(iemdc.querySelector('.card-title')?.textContent).toBe('Submit the IEMDC 2027 abstract');
    expect(iemdc.querySelector('.prio')?.textContent).toContain('High');
    expect(iemdc.querySelector('.tags')?.textContent).toContain('#iemdc');
    // Done holds finished tasks newest first; the stored stage of a done task does not matter.
    expect(cardIds('done')[0]).toBe('calibrate-scope');
    expect(cardIds('done')).toContain('budget-sheet');
  });

  it('the scope switch narrows to Today, and the search filters every column; empty columns say so', async () => {
    await boot();
    const segment = (label: string): HTMLButtonElement => Array.from(document.querySelectorAll<HTMLButtonElement>('.segment')).find((b) => b.textContent === label) as HTMLButtonElement;
    expect(segment('All').getAttribute('aria-pressed')).toBe('true');
    segment('Today').click();
    expect(segment('Today').getAttribute('aria-pressed')).toBe('true');
    expect(cardIds('doing')).toEqual(['iemdc-abstract']);
    expect(cardIds('todo')).not.toContain('thesis-chapter');
    const search = document.querySelector<HTMLInputElement>('.board-toolbar .search-input') as HTMLInputElement;
    search.value = 'zzz-no-such-task';
    search.dispatchEvent(new Event('input'));
    expect(document.querySelectorAll('.task-card')).toHaveLength(0);
    expect(document.querySelectorAll('.col-empty')).toHaveLength(4);
  });

  it('drop on another column calls set_stage optimistically, toasts, and Undo moves it back', async () => {
    await boot();
    drop(column('blocked').querySelector('.col-cards') as Element, 'iemdc-abstract');
    await until(() => cardIds('blocked').includes('iemdc-abstract'));
    await until(async () => (await tipOf('iemdc-abstract')).stage === 'blocked');
    expect(toastText()).toContain('Moved to Blocked');
    (document.querySelector('.toast-action') as HTMLButtonElement).click();
    await until(async () => (await tipOf('iemdc-abstract')).stage === 'doing');
    expect(cardIds('doing')).toContain('iemdc-abstract');
  });

  it('drop in Done completes; dragging out of Done reopens into that column and one Undo reverts both writes', async () => {
    await boot();
    drop(column('done'), 'tie-revision');
    await until(async () => (await tipOf('tie-revision')).status === 'done');
    expect(cardIds('done')).toContain('tie-revision');
    // budget-sheet is done with stage `doing` stored; dropped on To do it reopens there.
    drop(column('todo'), 'budget-sheet');
    await until(async () => (await tipOf('budget-sheet')).stage === 'todo');
    let tip = await tipOf('budget-sheet');
    expect([tip.status, tip.stage]).toEqual(['open', 'todo']);
    expect(toastText()).toContain('Moved to To do');
    (document.querySelector('.toast-action') as HTMLButtonElement).click();
    await until(async () => (await tipOf('budget-sheet')).status === 'done');
    tip = await tipOf('budget-sheet');
    expect([tip.status, tip.stage]).toEqual(['done', 'doing']);
  });

  it('dropping on a card of the same column puts the card just before it (manual order)', async () => {
    await boot();
    const [a, b, c] = cardIds('todo');
    // Already just before b: nothing to write.
    drop(card(b as string), a as string);
    await settle();
    expect((await mockInvoke('get_state')).can_undo).toBe(false);
    drop(card(c as string), a as string);
    await until(() => cardIds('todo')[1] === a);
    expect(cardIds('todo').slice(0, 3)).toEqual([b, a, c]);
    expect(typeof (await tipOf(a as string)).order).toBe('number');
  });

  it('H and L move the focused card between columns and focus follows it; Alt+Down moves it within the column', async () => {
    await boot();
    card('iemdc-abstract').focus();
    press(card('iemdc-abstract'), 'l');
    await settle();
    expect(cardIds('blocked')).toContain('iemdc-abstract');
    expect((document.activeElement as HTMLElement).dataset.id).toBe('iemdc-abstract');
    press(card('iemdc-abstract'), 'ArrowLeft', { altKey: true });
    await settle();
    expect(cardIds('doing')).toContain('iemdc-abstract');
    const [top, next] = cardIds('todo');
    card(top as string).focus();
    press(card(top as string), 'ArrowDown', { altKey: true });
    await settle();
    expect(cardIds('todo').slice(0, 2)).toEqual([next, top]);
    // At the left edge, H does nothing.
    press(card(top as string), 'h');
    await settle();
    expect(cardIds('todo')).toContain(top);
  });

  it('a failed move rolls back and says so in plain words', async () => {
    await boot();
    // The task vanished on disk behind the UI's back: the backend refuses, the card returns.
    const { tips } = await mockInvoke('get_state');
    resetMock(tips.filter((t) => t.id !== 'thesis-chapter'));
    drop(column('blocked'), 'thesis-chapter');
    await until(() => !!document.querySelector('.banner-error:not([hidden])'));
    expect(document.querySelector('.banner-error')?.textContent).toContain("That didn't work");
    expect(cardIds('blocked')).not.toContain('thesis-chapter');
  });
});
