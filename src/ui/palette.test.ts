import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale, t } from '../lib/i18n';
import { dayKey } from '../lib/reldate';
import { mockInvoke, resetMock } from '../mock/backend';
import { App } from './app';
import { isCheatSheetOpen, closeCheatSheet } from './cheatsheet';
import { PALETTE_ACTIONS } from './commands';
import { closeMenu } from './menu';
import { closePalette, isPaletteOpen } from './palette';
import { SHORTCUTS } from './shortcuts';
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
  closePalette();
  closeCheatSheet();
  closeMenu();
  hideToast();
  setLocale('en');
  document.documentElement.removeAttribute('data-theme');
});

async function boot(hash = '#today'): Promise<App> {
  history.replaceState(null, '', hash);
  const app = new App(document.getElementById('app') as HTMLElement);
  await app.start();
  return app;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const input = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.palette-input') as HTMLInputElement;
const labels = (): string[] => Array.from(document.querySelectorAll('.palette-option .palette-label')).map((n) => n.textContent ?? '');
const selectedLabel = (): string => document.querySelector('.palette-option[aria-selected="true"] .palette-label')?.textContent ?? '';
const key = (target: EventTarget, k: string, init: KeyboardEventInit = {}): void => void target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
function type(text: string): void {
  input().value = text;
  input().dispatchEvent(new Event('input'));
}

describe('the palette and the shortcut table cannot drift', () => {
  it('every action key comes from the shortcut table, and the global shortcuts have a palette action', () => {
    const actions = new Set(SHORTCUTS.map((s) => s.action));
    for (const a of PALETTE_ACTIONS) if (a.shortcut) expect(actions.has(a.shortcut)).toBe(true);
    const covered = new Set(PALETTE_ACTIONS.map((a) => a.shortcut));
    for (const action of ['new', 'undo', 'help'] as const) expect(covered.has(action)).toBe(true);
    for (const a of PALETTE_ACTIONS) expect(t(a.label, 'zh')).not.toBe(t(a.label, 'en'));
  });
});

describe('Ctrl+K command palette', () => {
  it('opens with Ctrl+K (even from a field), lists actions and views, and Esc closes it and returns focus', async () => {
    await boot();
    const capture = document.querySelector<HTMLInputElement>('.capture-input') as HTMLInputElement;
    capture.focus();
    key(capture, 'k', { ctrlKey: true });
    expect(isPaletteOpen()).toBe(true);
    expect(document.activeElement).toBe(input());
    expect(labels()).toContain('New task');
    expect(labels()).toContain('Calendar');
    expect(document.querySelector('.palette-option kbd')?.textContent).toBe('N');
    key(input(), 'Escape');
    expect(isPaletteOpen()).toBe(false);
    expect(document.activeElement).toBe(capture);
  });

  it('fuzzy-finds a task; arrows choose and Enter opens it in the detail panel', async () => {
    await boot();
    key(document.body, 'k', { ctrlKey: true });
    type('reviewer');
    expect(selectedLabel()).toBe('Reply to Reviewer 2 about the thermal model');
    expect(document.querySelector('.palette-group')?.textContent).toBe('Tasks');
    key(input(), 'Enter');
    expect(isPaletteOpen()).toBe(false);
    expect(window.location.hash).toMatch(/task=reply-reviewer-2/);
  });

  it('jumps to a view, and says when nothing matches', async () => {
    await boot();
    key(document.body, 'k', { ctrlKey: true });
    type('zzzz-nothing');
    expect(document.querySelector('.palette-empty')?.textContent).toBe('Nothing matches');
    type('board');
    key(input(), 'Enter');
    expect(window.location.hash).toBe('#board');
  });

  it('runs actions: switch theme and density, reschedule overdue to today, show shortcuts', async () => {
    await boot();
    const run = async (query: string): Promise<void> => {
      key(document.body, 'k', { ctrlKey: true });
      type(query);
      key(input(), 'Enter');
      await settle();
      await settle();
    };
    await run('light and dark');
    expect((await mockInvoke('get_state')).settings.theme).toBe('light');
    await run('density');
    expect((await mockInvoke('get_state')).settings.density).toBe('compact');
    await run('overdue');
    for (let i = 0; i < 20; i++) await settle();
    const overdueLeft = (await mockInvoke('get_state')).tips.filter((tip) => tip.status === 'open' && tip.due_at && tip.due_at < `${dayKey(new Date())}T00:00:00`);
    expect(overdueLeft).toHaveLength(0);
    await run('shortcuts');
    expect(isCheatSheetOpen()).toBe(true);
  });

  it('ArrowUp wraps to the last entry; clicking an entry runs it', async () => {
    await boot();
    key(document.body, 'k', { ctrlKey: true });
    const first = selectedLabel();
    key(input(), 'ArrowUp');
    expect(selectedLabel()).not.toBe(first);
    key(input(), 'ArrowDown');
    expect(selectedLabel()).toBe(first);
    const settings = Array.from(document.querySelectorAll<HTMLElement>('.palette-option')).find((n) => n.textContent?.startsWith('Open settings')) as HTMLElement;
    settings.click();
    expect(window.location.hash).toBe('#settings');
  });
});
