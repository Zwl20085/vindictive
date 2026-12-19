import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockInvoke, resetMock } from '../mock/backend';
import { setLocale } from '../lib/i18n';
import { App } from './app';
import { TASK_MIME } from './drag';
import { closeMenu } from './menu';
import { hideToast } from './toast';

const listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = [];
const originalDoc = document.addEventListener.bind(document);
const originalWin = window.addEventListener.bind(window);

beforeEach(() => {
  // Each test gets its own App; remember its document/window listeners so the next test starts clean.
  vi.spyOn(document, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
    if (opts === undefined) listeners.push([document, type, fn]);
    originalDoc(type, fn, opts);
  });
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
    if (type === 'hashchange') listeners.push([window, type, fn]);
    originalWin(type, fn, opts);
  });
  localStorage.clear();
  history.replaceState(null, '', '#today');
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => {
  for (const [target, type, fn] of listeners.splice(0)) target.removeEventListener(type, fn);
  vi.restoreAllMocks();
  closeMenu();
  hideToast();
  setLocale('en');
  document.documentElement.removeAttribute('data-theme');
});

async function boot(hash = '#today'): Promise<App> {
  history.replaceState(null, '', hash);
  const root = document.getElementById('app') as HTMLElement;
  const app = new App(root);
  await app.start();
  return app;
}

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`missing ${selector}`);
  return node;
};
const rows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('.list .row'));
const rowTitles = (): string[] => rows().map((r) => r.querySelector('.row-title')?.textContent ?? '');
const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const toastText = (): string => document.querySelector('.toast')?.textContent ?? '';

describe('app shell', () => {
  it('opens on Today: dated heading, summary line, countdown, overdue and today sections, both navs, week ledger, capture bar', async () => {
    resetMock();
    await boot();
    expect($('.view-title').textContent).toMatch(/\w+day, \w+ \d+/);
    expect($('.day-summary').textContent).toMatch(/^\d+ overdue · \d+ today/);
    expect($('.nextup-card .countdown .countdown-value').textContent).toMatch(/^\d+$/);
    expect(Array.from(document.querySelectorAll('.section-label')).map((n) => n.textContent)).toEqual(['Overdue', 'Today']);
    expect(document.querySelectorAll('.topnav .tabs .tab')).toHaveLength(9);
    expect($('.tab[aria-current="page"]').getAttribute('aria-label')).toBe('Today');
    const side = Array.from(document.querySelectorAll<HTMLButtonElement>('.side-nav-item'));
    expect(side).toHaveLength(9);
    expect($('.side-nav-item[aria-current="page"]').getAttribute('aria-label')).toMatch(/^Today, \d+ tasks, \d+ overdue$/);
    expect($('.side-nav-item[aria-current="page"] .side-nav-overdue').textContent).toMatch(/^\d+$/);
    expect(document.querySelectorAll('.ledger-day')).toHaveLength(7);
    expect($('.ledger-day.is-today .tick')).toBeTruthy();
    // A day with nothing due is marked quiet; a day with ticks is not.
    expect(document.querySelector('.ledger-day.is-empty .tick')).toBeNull();
    expect($('.ledger-day.is-today').classList.contains('is-empty')).toBe(false);
    expect($('.capture-input').getAttribute('placeholder')).toMatch(/Add a task/);
    expect($('.chip-default').textContent).toContain('Today');
  });

  it('switches views from the nav and with the number keys, and keeps the route in the hash', async () => {
    resetMock();
    await boot();
    $<HTMLButtonElement>('.tab[aria-label="Inbox"]').click();
    expect($('.view-title').textContent).toBe('Inbox');
    expect(window.location.hash).toBe('#inbox');
    press('2');
    expect($('.view-title').textContent).toBe('Upcoming');
    expect(document.querySelectorAll('.section-label').length).toBeGreaterThan(1);
    press('5');
    expect($('.view-title').textContent).toBe('Completed');
    expect(rows().every((r) => r.classList.contains('is-done'))).toBe(true);
    press('6');
    expect($('.view-title').textContent).toBe('Board');
    expect(document.querySelectorAll('.board-col')).toHaveLength(4);
    press('8');
    const lab = Array.from(document.querySelectorAll<HTMLButtonElement>('.tag-card')).find((b) => b.textContent?.includes('lab'));
    lab?.click();
    expect($('.view-title').textContent).toBe('#lab');
    expect(window.location.hash).toBe('#tag/lab');
  });

  it('opens a day from the sidebar and lists what is due then', async () => {
    resetMock();
    await boot();
    const today = $<HTMLButtonElement>('.ledger-day.is-today');
    today.click();
    expect(window.location.hash).toMatch(/^#day\/\d{4}-\d{2}-\d{2}$/);
    expect(rows().length).toBeGreaterThan(0);
    expect($('.ledger-day[aria-current="date"]').classList.contains('is-today')).toBe(true);
    const title = $('.ledger-title').textContent;
    expect(title).toMatch(/^Week \d+ · /);
    const [, thisWeek, next] = Array.from(document.querySelectorAll<HTMLButtonElement>('.ledger-nav .ctl'));
    expect(thisWeek?.disabled).toBe(true);
    next?.click();
    expect($('.ledger-title').textContent).not.toBe(title);
    expect(document.querySelector('.ledger-day.is-today')).toBeNull();
    document.querySelectorAll<HTMLButtonElement>('.ledger-nav .ctl')[1]?.click();
    expect($('.ledger-title').textContent).toBe(title);
  });

  it('dropping a task on a ledger day reschedules it to that day, keeping its time', async () => {
    resetMock();
    await boot();
    const target = $<HTMLButtonElement>('.ledger-day:not(.is-today)');
    const day = target.dataset.day as string;
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: [TASK_MIME], getData: () => 'dyno-coolant' } });
    target.dispatchEvent(event);
    await vi.waitFor(async () => expect(((await mockInvoke('get_state')).tips.find((t) => t.id === 'dyno-coolant'))?.due).toBe(`${day} 14:30`));
  });

  it('switches views from the sidebar navigation', async () => {
    resetMock();
    await boot();
    $<HTMLButtonElement>('.side-nav-item[aria-label^="Upcoming"]').click();
    expect($('.view-title').textContent).toBe('Upcoming');
    expect($('.side-nav-item[aria-current="page"]').getAttribute('aria-label')).toMatch(/^Upcoming/);
    expect($('.view-sub').textContent).toBe('Scheduled for later');
  });
});

describe('task actions', () => {
  it('Done strikes the row, removes it and offers Undo, which brings it back', async () => {
    resetMock();
    await boot();
    const row = rows().find((r) => r.textContent?.includes('Confirm catering')) as HTMLElement;
    row.querySelector<HTMLButtonElement>('.tickbox')?.click();
    expect(row.classList.contains('is-completing')).toBe(true);
    await vi.waitFor(() => expect(rowTitles()).not.toContain('Confirm catering with the workshop venue'));
    expect(toastText()).toContain('Completed');
    $<HTMLButtonElement>('.toast-action').click();
    await vi.waitFor(() => expect(rowTitles()).toContain('Confirm catering with the workshop venue'));
  });

  it('the right-click menu offers the strip actions; Pin pins with a toast; Delete trashes and Ctrl+Z restores', async () => {
    resetMock();
    await boot();
    const row = rows().find((r) => r.textContent?.includes('Confirm catering')) as HTMLElement;
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
    const labels = Array.from(document.querySelectorAll('.menu .menu-label')).map((n) => n.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Open', 'Mark as done', 'Pin', 'Change date', 'Move to tomorrow', 'Until tomorrow', 'In progress', 'Open in editor', 'Show in folder', 'Delete']));
    (Array.from(document.querySelectorAll<HTMLElement>('.menu-item')).find((n) => n.textContent?.includes('Pin')) as HTMLElement).click();
    await vi.waitFor(() => expect(toastText()).toContain('Pinned'));
    const again = rows().find((r) => r.textContent?.includes('Confirm catering')) as HTMLElement;
    again.querySelector<HTMLButtonElement>('.strip-btn[aria-label="Delete"]')?.click();
    await vi.waitFor(() => expect(rowTitles()).not.toContain('Confirm catering with the workshop venue'));
    expect(toastText()).toContain('Moved to trash');
    press('z', { ctrlKey: true });
    await vi.waitFor(() => expect(rowTitles()).toContain('Confirm catering with the workshop venue'));
  });

  it('Tomorrow on an overdue row and "Reschedule to today" on the section move tasks', async () => {
    resetMock();
    await boot();
    const row = rows().find((r) => r.textContent?.includes('Confirm catering')) as HTMLElement;
    (row.querySelector('.strip-text') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(toastText()).toContain('Moved to tomorrow'));
    $<HTMLButtonElement>('.section-action').click();
    await vi.waitFor(() => expect(document.querySelector('.section-head[data-tone="overdue"]')).toBeNull());
    expect(toastText()).toMatch(/Moved to today · 1 task/);
  });

  it('keys act on the focused row: arrows move, P pins, C completes, Enter opens, E renames', async () => {
    resetMock();
    await boot();
    press('ArrowDown');
    const first = document.activeElement as HTMLElement;
    expect(first.classList.contains('row')).toBe(true);
    press('ArrowDown', {}, first);
    const second = document.activeElement as HTMLElement;
    expect(second).not.toBe(first);
    press('p', {}, second);
    await vi.waitFor(() => expect(toastText()).toMatch(/Pinned|Unpinned/));
    const focused = document.activeElement as HTMLElement;
    press('Enter', {}, focused);
    expect(document.querySelector('.detail-slot')?.hasAttribute('hidden')).toBe(false);
    press('Escape', {}, document.activeElement ?? document.body);
    expect(document.querySelector('.detail-slot')?.hasAttribute('hidden')).toBe(true);
    const row = rows()[0] as HTMLElement;
    row.focus();
    press('e', {}, row);
    expect(document.activeElement?.classList.contains('detail-title')).toBe(true);
  });
});

describe('detail panel', () => {
  it('edits the title in place and saves after a pause; Esc closes and focus returns to the row', async () => {
    resetMock();
    await boot('#today&task=dyno-coolant');
    const title = $<HTMLTextAreaElement>('.detail-title');
    expect(title.value).toBe('Check dyno coolant level before the 8 kW run');
    title.focus();
    title.value = 'Check the dyno coolant';
    title.dispatchEvent(new Event('input'));
    title.blur();
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'dyno-coolant')?.title).toBe('Check the dyno coolant'));
    await vi.waitFor(() => expect(rowTitles()).toContain('Check the dyno coolant'));
    $<HTMLButtonElement>('.detail-head .ctl[aria-label="Close"]').click();
    expect(window.location.hash).toBe('#today');
  });

  it('the due chip opens the popover; Tomorrow reschedules with a toast', async () => {
    resetMock();
    await boot('#today&task=dyno-coolant');
    $<HTMLButtonElement>('.detail-props .prop').click();
    const choices = Array.from(document.querySelectorAll<HTMLButtonElement>('.pop-choice'));
    expect(choices.map((c) => c.querySelector('.pop-choice-label')?.textContent)).toEqual(['Today', 'Tomorrow', 'This weekend', 'Next week', 'No date']);
    choices[1]?.click();
    await vi.waitFor(() => expect(toastText()).toContain('Moved to tomorrow'));
    const tip = (await mockInvoke('get_state')).tips.find((t) => t.id === 'dyno-coolant');
    expect(tip?.due).toMatch(/ 14:30$/);
  });

  it('priority, stage and tags save at once; notes edit in place; checklist ticks', async () => {
    resetMock();
    await boot('#today&task=iemdc-abstract');
    const props = (): HTMLButtonElement[] => Array.from(document.querySelectorAll<HTMLButtonElement>('.detail-props .prop'));
    props().find((p) => p.dataset.priority)?.click();
    (Array.from(document.querySelectorAll<HTMLElement>('.menu-item')).find((n) => n.textContent === 'Low') as HTMLElement).click();
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'iemdc-abstract')?.priority).toBe('low'));
    props().find((p) => p.dataset.stage)?.click();
    (Array.from(document.querySelectorAll<HTMLElement>('.menu-item')).find((n) => n.textContent === 'Blocked') as HTMLElement).click();
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'iemdc-abstract')?.stage).toBe('blocked'));
    document.querySelector<HTMLButtonElement>('.detail-props .chip-remove')?.click();
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'iemdc-abstract')?.tags).toEqual(['paper']));
    const box = document.querySelector<HTMLInputElement>('.notes-view input[type="checkbox"]:not(:checked)');
    box?.click();
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'iemdc-abstract')?.body).toMatch(/- \[x\] Compare/));
    $<HTMLElement>('.notes-view').click();
    const area = $<HTMLTextAreaElement>('.notes-edit');
    area.value = 'Rewritten notes';
    area.dispatchEvent(new Event('input'));
    area.blur();
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'iemdc-abstract')?.body).toBe('Rewritten notes'));
    expect($('.notes-view').textContent).toContain('Rewritten notes');
  });

  it('More holds the rare fields and saves them', async () => {
    resetMock();
    await boot('#inbox&task=scope-probes');
    $<HTMLElement>('.more-summary').click();
    const place = $<HTMLInputElement>('[data-field="location"]');
    place.value = 'Cabinet B';
    place.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'scope-probes')?.location).toBe('Cabinet B'));
    const kind = $<HTMLSelectElement>('[data-field="kind"]');
    kind.value = 'note';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).tips.find((t) => t.id === 'scope-probes')?.kind).toBe('note'));
  });
});

describe('capture bar', () => {
  it('shows chips for what it recognises, adds with the view default and keeps focus', async () => {
    resetMock();
    await boot();
    const input = $<HTMLInputElement>('.capture-input');
    input.focus();
    input.value = 'Buy coolant #lab !high';
    input.dispatchEvent(new Event('input'));
    const chips = Array.from(document.querySelectorAll('.capture-chips .chip')).map((c) => c.textContent);
    expect(chips).toEqual(['#lab', 'High', 'Today']);
    $<HTMLFormElement>('.capture-bar').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(rowTitles()).toContain('Buy coolant'));
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  it('says where a task went when the view does not show it; removing the default chip leaves it undated', async () => {
    resetMock();
    await boot();
    const input = $<HTMLInputElement>('.capture-input');
    input.value = 'Someday idea';
    input.dispatchEvent(new Event('input'));
    $<HTMLButtonElement>('.chip-default .chip-remove').click();
    $<HTMLFormElement>('.capture-bar').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(toastText()).toContain('Added to Inbox'));
    press('n');
    expect(document.activeElement).toBe(input);
  });
});

describe('search, settings, states', () => {
  it('/ focuses search, typing filters, Esc clears', async () => {
    resetMock();
    await boot();
    press('/');
    const search = $<HTMLInputElement>('.search-input');
    expect(document.activeElement).toBe(search);
    search.value = 'coolant';
    search.dispatchEvent(new Event('input'));
    expect(rowTitles()).toEqual(['Check dyno coolant level before the 8 kW run']);
    expect(document.querySelector('.nextup-card')).toBeNull();
    search.value = 'zzzz';
    search.dispatchEvent(new Event('input'));
    expect($('.empty-title').textContent).toBe('No tasks match');
    press('Escape', {}, search);
    expect(rows().length).toBeGreaterThan(1);
  });

  it('Settings save as they change, switch the theme, and list the trash with Restore', async () => {
    resetMock();
    const app = await boot();
    const row = rows()[0] as HTMLElement;
    row.querySelector<HTMLButtonElement>('.strip-btn[aria-label="Delete"]')?.click();
    await vi.waitFor(() => expect(toastText()).toContain('trash'));
    app.openSettings();
    expect($('.view-title').textContent).toBe('Settings');
    expect(document.querySelector('.capture')?.hasAttribute('hidden')).toBe(true);
    const light = $<HTMLInputElement>('input[name="theme"][value="light"]');
    light.checked = true;
    light.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'));
    await vi.waitFor(() => expect(document.querySelectorAll('.trash-item')).toHaveLength(1));
    const widget = $<HTMLInputElement>('input[name="window_mode"][value="widget"]');
    widget.checked = true;
    widget.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.querySelector('.widget-only')?.hasAttribute('hidden')).toBe(false);
    await vi.waitFor(async () => expect((await mockInvoke('get_state')).settings.window_mode).toBe('widget'));
    document.querySelector<HTMLButtonElement>('.trash-item .ctl')?.click();
    await vi.waitFor(() => expect(toastText()).toContain('Restored'));
  });

  it('Recently deleted follows a delete made while Settings is open', async () => {
    resetMock();
    const app = await boot();
    app.openSettings();
    await vi.waitFor(() => expect(document.querySelector('.trash-list')?.textContent).toContain('The trash is empty.'));
    const victim = (await mockInvoke('get_state')).tips[0];
    if (!victim) throw new Error('no sample task');
    await mockInvoke('delete_tip', { id: victim.id });
    await vi.waitFor(() => expect(document.querySelector('.trash-title')?.textContent).toBe(victim.title));
  });

  it('an empty app greets once with a dismissible welcome card', async () => {
    resetMock([]);
    await boot();
    expect($('.welcome h2').textContent).toBe('Welcome to Vindictive');
    // One call to action: the welcome card, with no empty state or search over nothing under it.
    expect(document.querySelector('.empty')).toBeNull();
    expect(document.querySelector('.list-header')).toBeNull();
    $<HTMLButtonElement>('.welcome .ctl[aria-label="Dismiss"]').click();
    expect(document.querySelector('.welcome')).toBeNull();
    expect(localStorage.getItem('vindictive.welcome.dismissed')).toBe('1');
    // Nothing anywhere: Today's empty state offers to add a task, not to open an empty inbox.
    expect($('.empty-title').textContent).toBe('Nothing due today');
    expect($('.empty .ctl').textContent).toBe('Add a task');
  });

  it("Today's empty state points at the inbox only when the inbox has something", async () => {
    resetMock();
    resetMock((await mockInvoke('get_state')).tips.filter((tip) => !tip.due_at && tip.status === 'open'));
    await boot();
    expect($('.empty .ctl').textContent).toBe('Open the inbox');
    expect(document.querySelector('.list-header')).toBeNull();
  });

  it('shows the one-time window notice until "Got it"', async () => {
    resetMock();
    const state = await mockInvoke('get_state');
    await mockInvoke('save_settings', { settings: { ...state.settings, window_notice: true } });
    await boot();
    expect($('.banner-info').textContent).toContain('normal window');
    (Array.from(document.querySelectorAll<HTMLButtonElement>('.banner-info .ctl')).find((b) => b.textContent === 'Got it') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.querySelector('.banner-info')).toBeNull());
  });

  it('? opens the shortcut sheet', async () => {
    resetMock();
    await boot();
    press('?');
    expect(document.querySelector('.cheatsheet')).toBeTruthy();
    press('x', {}, $('.cheatsheet'));
    expect(document.querySelector('.cheatsheet')).toBeNull();
  });
});

describe('rendering only what changed', () => {
  it('opening a task moves the selection mark without rebuilding the rows', async () => {
    await boot('#upcoming');
    const before = rows();
    before[1]?.click();
    const after = rows();
    expect(after).toEqual(before);
    expect(after.every((row, i) => row === before[i])).toBe(true);
    expect(after[1]?.classList.contains('is-selected')).toBe(true);
    expect(after[1]?.getAttribute('aria-current')).toBe('true');
    press('Escape');
    expect(document.querySelectorAll('.list .row.is-selected')).toHaveLength(0);
  });

  it('a backend answer with new objects but the same tasks keeps every row; a changed task gets a new one', async () => {
    const app = await boot('#upcoming');
    const before = rows();
    const board = await mockInvoke('get_state');
    // Over IPC every answer is new objects.
    app.applyBoard(JSON.parse(JSON.stringify(board)));
    expect(rows().every((row, i) => row === before[i])).toBe(true);
    const first = board.tips.find((tip) => tip.id === before[0]?.dataset.id);
    app.applyBoard(JSON.parse(JSON.stringify({ ...board, tips: board.tips.map((tip) => (tip === first ? { ...tip, title: 'Renamed' } : tip)) })));
    expect(rows()[0]).not.toBe(before[0]);
    expect(rows()[0]?.textContent).toContain('Renamed');
    expect(rows()[1]).toBe(before[1]);
  });

  it('typing in the search reuses the rows that still match', async () => {
    await boot('#upcoming');
    const before = new Set(rows());
    const input = $<HTMLInputElement>('.search-input');
    input.value = 'e';
    input.dispatchEvent(new Event('input'));
    expect(rows().length).toBeGreaterThan(0);
    expect(rows().every((row) => before.has(row))).toBe(true);
  });
});
