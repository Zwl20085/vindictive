/**
 * The Undo toast: one at a time, bottom centre, about six seconds, with an
 * optional action. A new toast replaces the old one. Hovering or focusing it
 * holds it open.
 */
import { el, mount } from './dom';
import { icon } from './icons';

export const TOAST_MS = 6000;

export interface ToastAction {
  label: string;
  run: () => void;
}

let region: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** The live region the toast renders into; mount it once. */
export function toastRegion(): HTMLElement {
  if (!region) {
    region = el('div', { className: 'toast-region', role: 'status', 'aria-live': 'polite' });
    region.addEventListener('pointerenter', () => stop());
    region.addEventListener('pointerleave', () => arm());
    region.addEventListener('focusin', () => stop());
  }
  return region;
}

function stop(): void {
  if (timer) clearTimeout(timer);
  timer = undefined;
}

function arm(ms = TOAST_MS): void {
  stop();
  timer = setTimeout(hideToast, ms);
}

export function hideToast(): void {
  stop();
  if (region) mount(region);
}

export function currentToast(): HTMLElement | null {
  return region?.querySelector<HTMLElement>('.toast') ?? null;
}

/** Show `message`, with `action` (usually Undo) as a button. */
export function showToast(message: string, action?: ToastAction): HTMLElement {
  const button = action ? el('button', { type: 'button', className: 'toast-action', text: action.label }) : null;
  button?.addEventListener('click', () => {
    hideToast();
    action?.run();
  });
  const toast = el('div', { className: 'toast' }, el('span', { className: 'toast-text', text: message }), button ? el('span', { className: 'toast-sep', 'aria-hidden': 'true', text: '·' }) : null, button);
  if (action) toast.prepend(icon('check'));
  mount(toastRegion(), toast);
  arm();
  return toast;
}
