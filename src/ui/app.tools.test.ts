import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_SETTINGS } from '../mock/sample-tips';
import type { BoardState, Tip } from '../types';

const backend = vi.hoisted(() => ({
  handlers: {} as Record<string, (args: unknown) => Promise<unknown>>,
  emit: undefined as ((board: unknown) => void) | undefined,
  listeners: new Map<string, (payload: unknown) => void>(),
}));

vi.mock('../api', () => ({
  isTauri: () => false,
  call: (cmd: string, args?: unknown) => (backend.handlers[cmd] ?? (async () => undefined))(args),
  onBoardUpdated: async (cb: (board: unknown) => void) => {
    backend.emit = cb;
    return () => undefined;
  },
  on: async (event: string, cb: (payload: unknown) => void) => {
    backend.listeners.set(event, cb);
    return () => undefined;
  },
  openExternal: vi.fn(async () => undefined),
}));

const { App } = await import('./app');
const { closeMenu } = await import('./menu');
const { closeCheatSheet, isCheatSheetOpen } = await import('./cheatsheet');

function tip(id: string, extra: Partial<Tip> = {}): Tip {
  return { id, path: `${id}.md`, sha: `sha-${id}`, title: `Tip ${id}`, kind: 'task', priority: 'normal', status: 'open', body: 'Body', remind_at: [], ...extra };
}

function board(tips: Tip[] = [tip('a'), tip('b')]): BoardState {
  return {
    tips,
    settings: { ...SAMPLE_SETTINGS, weather_location: '', fit_height: false, show_panel: false, language: 'en' },
    now: '2026-11-04T10:00:00',
  };
}

let root: HTMLElement;

async function start(initial = board()): Promise<void> {
  backend.handlers.get_state = async () => initial;
  root = document.createElement('div');
  document.body.append(root);
  await new App(root).start();
}

const front = (): HTMLElement => root.querySelector<HTMLElement>('.face-front') as HTMLElement;
const tile = (id: string): HTMLElement =>
  Array.from(front().querySelectorAll<HTMLElement>('.tile[data-id]')).find((t) => t.dataset.id === id) as HTMLElement;


beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  // Reduced motion: every `animate()` resolves at once.
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduce'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  backend.handlers = { frontend_log: async () => undefined };
  window.location.hash = '';
});

afterEach(() => {
  closeMenu();
  closeCheatSheet();
  vi.clearAllTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const keydown = (target: EventTarget, key: string, extra: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
  target.dispatchEvent(event);
  return event;
};
const ids = (): string[] => Array.from(front().querySelectorAll<HTMLElement>('.tile[data-id]')).map((t) => t.dataset.id ?? '');

describe('App search', () => {
  it('/ opens the search bar; typing filters live, chips filter by tag, Esc clears then closes', async () => {
    await start(board([tip('a', { title: 'Calibrate rig', tags: ['lab'] }), tip('b', { title: 'Write rebuttal', tags: ['paper'] })]));
    keydown(document.body, '/');
    const input = front().querySelector<HTMLInputElement>('.filter-input');
    expect(input).not.toBeNull();
    if (!input) return;
    input.value = 'rebut';
    input.dispatchEvent(new Event('input'));
    expect(ids()).toEqual(['b']);
    input.value = '';
    input.dispatchEvent(new Event('input'));
    const chip = Array.from(front().querySelectorAll<HTMLButtonElement>('.filter-chip')).find((c) => c.textContent === '#lab');
    chip?.click();
    expect(ids()).toEqual(['a']);
    keydown(front().querySelector('.filter-input') ?? document.body, 'Escape');
    expect(front().querySelector('.filterbar')).toBeNull();
    expect(ids()).toEqual(['a', 'b']);
  });
});

describe('App tile keys', () => {
  it('p pins, c completes, e edits and Delete asks first, on the focused tile', async () => {
    const calls: [string, unknown][] = [];
    for (const cmd of ['set_pinned', 'mark_done']) {
      backend.handlers[cmd] = async (args) => {
        calls.push([cmd, args]);
        return board();
      };
    }
    await start();
    tile('b').focus();
    keydown(document.activeElement ?? document.body, 'p');
    keydown(document.activeElement ?? document.body, 'c');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls).toEqual([
      ['set_pinned', { id: 'b', pinned: true }],
      ['mark_done', { id: 'b' }],
    ]);
    tile('a').focus();
    keydown(document.activeElement ?? document.body, 'Delete');
    const confirm = document.querySelector('.menu');
    expect(confirm?.textContent).toContain('Delete tip: Tip a');
    closeMenu();
    tile('a').focus();
    keydown(document.activeElement ?? document.body, 'e');
    await vi.waitFor(() => expect(root.querySelector('.face-back .edit-form')).not.toBeNull());
  });

  it('? opens the cheat sheet, which any key closes', async () => {
    await start();
    keydown(document.body, '?', { shiftKey: true });
    expect(isCheatSheetOpen()).toBe(true);
    expect(document.querySelector('.cheatsheet')?.textContent).toContain('Pin or unpin');
    keydown(document.querySelector('.cheatsheet') ?? document.body, 'Escape');
    expect(isCheatSheetOpen()).toBe(false);
  });
});
