/**
 * Plain-language problems: one banner at the top of the main column with the
 * human message, the technical detail in its tooltip and the log, one action,
 * and a dismiss button. Never a modal.
 */
import { call } from '../api';
import { t } from '../lib/i18n';
import { el, mount } from './dom';
import { icon } from './icons';

export const ERROR_VISIBLE_MS = 8000;

/** The user-facing text of anything thrown: an Error's message, else its string form. */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  // `call` prefixes the command name; people do not need it.
  return text.replace(/^[a-z_]+: /, '');
}

export interface BannerAction {
  label: string;
  run: () => void;
}

let banner: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** The single problem banner; mount it once in the main column. */
export function errorLine(): HTMLElement {
  if (!banner) banner = el('div', { className: 'banner banner-error', role: 'alert', hidden: true });
  return banner;
}

export function hideError(): void {
  const node = errorLine();
  node.hidden = true;
  if (timer) clearTimeout(timer);
  timer = undefined;
}

/** Show `message` (already human) with the error's detail and an optional action. */
export function showError(message: string, error?: unknown, action?: BannerAction): void {
  const detail = error === undefined ? '' : errorMessage(error);
  if (error !== undefined) console.error(`Vindictive: ${message}`, error);
  void call('frontend_log', { level: 'error', message: `${message}: ${detail}` }).catch(() => undefined);
  const node = errorLine();
  const button = action ? el('button', { type: 'button', className: 'ctl ctl-outline', text: action.label }) : null;
  button?.addEventListener('click', () => {
    hideError();
    action?.run();
  });
  const close = el('button', { type: 'button', className: 'ctl', 'aria-label': t('dismiss'), title: t('dismiss') }, icon('close'));
  close.addEventListener('click', hideError);
  mount(
    node,
    icon('alert', 20),
    el('div', { className: 'banner-text' }, el('strong', { text: message }), detail ? el('span', { className: 'banner-detail', text: detail }) : null),
    button,
    close,
  );
  node.title = detail;
  node.hidden = false;
  if (timer) clearTimeout(timer);
  timer = action ? undefined : setTimeout(hideError, ERROR_VISIBLE_MS);
}

/** Run an async action, routing any failure to the banner. */
export async function guard<T>(message: string, action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    showError(message, error);
    return undefined;
  }
}
