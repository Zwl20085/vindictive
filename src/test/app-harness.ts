/**
 * Test helper (not shipped): boots the whole app on the mock backend and
 * removes the document / window listeners each App adds, so the next test
 * starts clean. Call `installAppHarness()` once at the top of a test file.
 */
import { afterEach, beforeEach, vi } from 'vitest';
import { setLocale } from '../lib/i18n';
import { App } from '../ui/app';
import { hideError } from '../ui/errors';
import { closeMenu } from '../ui/menu';
import { hideToast } from '../ui/toast';

const listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = [];

export function installAppHarness(): void {
  const originalDoc = document.addEventListener.bind(document);
  const originalWin = window.addEventListener.bind(window);
  beforeEach(() => {
    vi.spyOn(document, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      if (opts === undefined) listeners.push([document, type, fn]);
      originalDoc(type, fn, opts);
    });
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
      if (type === 'hashchange') listeners.push([window, type, fn]);
      originalWin(type, fn, opts);
    });
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
  });
  afterEach(() => {
    for (const [target, type, fn] of listeners.splice(0)) target.removeEventListener(type, fn);
    vi.restoreAllMocks();
    closeMenu();
    hideToast();
    // The problem banner is one element for the whole page: a message left from one test must not show in the next.
    hideError();
    setLocale('en');
  });
}

export async function bootApp(hash = '#today'): Promise<App> {
  history.replaceState(null, '', hash);
  const app = new App(document.getElementById('app') as HTMLElement);
  await app.start();
  return app;
}

export function $<T extends Element = HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`missing ${selector}`);
  return node;
}

export function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}
