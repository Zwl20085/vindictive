import { describe, expect, it, vi } from 'vitest';
import { CLOSE_REQUESTED, markTrayHintSeen, TRAY_HINT_KEY, trayHintSeen, watchFirstClose } from './close-hint';
import { renderNotices } from './notices';

function fakeListen(): { listen: Parameters<typeof watchFirstClose>[0]; fire: () => void; unlisten: ReturnType<typeof vi.fn>; events: string[] } {
  let cb: (() => void) | undefined;
  const events: string[] = [];
  const unlisten = vi.fn();
  return {
    listen: async (event, handler) => {
      events.push(event);
      cb = handler;
      return unlisten;
    },
    fire: () => cb?.(),
    unlisten,
    events,
  };
}

describe('watchFirstClose', () => {
  it('calls back on the first close only, then stops listening', async () => {
    const f = fakeListen();
    const onFirst = vi.fn();
    await watchFirstClose(f.listen, onFirst);
    expect(f.events).toEqual([CLOSE_REQUESTED]);
    f.fire();
    f.fire();
    expect(onFirst).toHaveBeenCalledTimes(1);
    expect(f.unlisten).toHaveBeenCalledTimes(1);
  });

  it('swallows a listen failure (outside Tauri, or no permission): no hint, no crash', async () => {
    const onFirst = vi.fn();
    await expect(watchFirstClose(async () => Promise.reject(new Error('nope')), onFirst)).resolves.toBeUndefined();
    expect(onFirst).not.toHaveBeenCalled();
  });
});

describe('the tray notice', () => {
  const actions = { useWidget: vi.fn(), dismissNotice: vi.fn(), retrySync: vi.fn(), dismissTrayHint: vi.fn() };

  it('shows only when asked, says the app keeps running in the tray, and Got it dismisses it', () => {
    expect(renderNotices(undefined, actions)).toHaveLength(0);
    const [banner] = renderNotices(undefined, actions, true);
    expect(banner?.textContent).toMatch(/tray/i);
    banner?.querySelector<HTMLButtonElement>('button')?.click();
    expect(actions.dismissTrayHint).toHaveBeenCalled();
  });
});

describe('the tray notice is once ever', () => {
  it('is unseen until dismissed, then stays seen (localStorage, like the welcome card)', () => {
    localStorage.removeItem(TRAY_HINT_KEY);
    expect(trayHintSeen()).toBe(false);
    markTrayHintSeen();
    expect(trayHintSeen()).toBe(true);
    expect(localStorage.getItem(TRAY_HINT_KEY)).toBe('1');
    localStorage.removeItem(TRAY_HINT_KEY);
  });
});
