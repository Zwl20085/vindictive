/**
 * Closing the app window hides it to the tray (src-tauri/src/lib.rs). The
 * first close of a session is noted so the window says, when it next shows,
 * that the app kept running in the tray. Listening to the window's own
 * close-requested event changes nothing on the Rust side, which already
 * prevents the close and hides the window. Once ever: "Got it" records a
 * flag in `localStorage` (like the welcome card), so no new setting or
 * command is needed.
 */

/** Tauri's window event for the close button (not `onCloseRequested`, whose wrapper destroys the window). */
export const CLOSE_REQUESTED = 'tauri://close-requested';

export type ListenFn = (event: string, handler: () => void) => Promise<() => void>;

/** Call `onFirst` on the first close request, then stop listening. A failed listen means no hint. */
export async function watchFirstClose(listen: ListenFn, onFirst: () => void): Promise<void> {
  let unlisten: (() => void) | undefined;
  let fired = false;
  try {
    unlisten = await listen(CLOSE_REQUESTED, () => {
      if (fired) return;
      fired = true;
      unlisten?.();
      onFirst();
    });
    if (fired) unlisten();
  } catch {
    // Outside Tauri or without the event permission: the hint is optional.
  }
}

/** The current window's listener, loaded only in the app. */
export const windowListen: ListenFn = async (event, handler) => {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().listen(event, () => handler());
};

/** Set once the tray notice was dismissed; the notice is never shown again. */
export const TRAY_HINT_KEY = 'vindictive.trayHint.dismissed';

export function trayHintSeen(): boolean {
  try {
    return localStorage.getItem(TRAY_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTrayHintSeen(): void {
  try {
    localStorage.setItem(TRAY_HINT_KEY, '1');
  } catch {
    // Storage unavailable: the notice may show again next session, nothing worse.
  }
}
