/** Designed empty, loading, error, "coming in this build" and welcome states. Each suggests the next move. */
import { t, tf } from '../lib/i18n';
import { el } from './dom';
import { icon, type IconName } from './icons';

export interface EmptyAction {
  label: string;
  run: () => void;
}

export interface EmptyOptions {
  icon: IconName;
  title: string;
  body?: string;
  action?: EmptyAction;
  tone?: 'error';
}

export function emptyState(options: EmptyOptions): HTMLElement {
  const button = options.action ? el('button', { type: 'button', className: 'ctl ctl-outline', text: options.action.label }) : null;
  button?.addEventListener('click', () => options.action?.run());
  const node = el(
    'div',
    { className: 'empty', role: options.tone === 'error' ? 'alert' : undefined },
    el('span', { className: 'empty-icon' }, icon(options.icon, 20)),
    el('h2', { className: 'empty-title', text: options.title }),
    options.body ? el('p', { className: 'empty-body', text: options.body }) : null,
    button,
  );
  if (options.tone) node.dataset.tone = options.tone;
  return node;
}

/** Three placeholder rows while the first state loads. */
export function loadingState(): HTMLElement {
  const bar = (): HTMLElement => el('li', { className: 'skeleton-row', 'aria-hidden': 'true' }, el('span', { className: 'skeleton-ring' }), el('span', { className: 'skeleton-bar' }));
  return el('div', { className: 'loading', role: 'status', 'aria-label': t('loading') }, el('p', { className: 'loading-text', text: t('loading') }), el('ul', { className: 'rows' }, bar(), bar(), bar()));
}

/** Board and Calendar until they land. */
export function comingState(view: string, goToday: () => void): HTMLElement {
  return emptyState({ icon: 'board', title: tf('comingTitle', { view }), body: t('comingBody'), action: { label: t('actionGoToday'), run: goToday } });
}

export const WELCOME_KEY = 'vindictive.welcome.dismissed';

/** The dismissible first-run card. */
export function welcomeCard(onDismiss: () => void, onAdd: () => void): HTMLElement {
  const close = el('button', { type: 'button', className: 'ctl', 'aria-label': t('dismiss'), title: t('dismiss') }, icon('close'));
  const add = el('button', { type: 'button', className: 'ctl ctl-outline', text: t('actionAddTask') });
  close.addEventListener('click', onDismiss);
  add.addEventListener('click', onAdd);
  return el(
    'section',
    { className: 'welcome', 'aria-label': t('welcomeTitle') },
    el('div', { className: 'welcome-text' }, el('h2', { text: t('welcomeTitle') }), el('p', { text: t('welcomeBody') }), add),
    close,
  );
}
