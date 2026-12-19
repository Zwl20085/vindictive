/** What the settings set on the page itself: theme, density, window mode and its opacity, language. */
import { setLocale } from '../lib/i18n';
import type { Settings } from '../types';
import { baseTheme } from './settings';

/** Opacity is stored in percent (20 to 100); CSS reads `--alpha` as a fraction. */
export function alphaOf(opacity: number): number {
  return Math.min(100, Math.max(20, opacity || 100)) / 100;
}

export function applyDocumentSettings(settings: Settings, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = baseTheme(settings.theme);
  root.dataset.density = settings.density;
  // Desktop widget mode keeps the see-through background setting; the app window is opaque.
  root.dataset.mode = settings.window_mode;
  root.style.setProperty('--alpha', String(alphaOf(settings.window_opacity)));
  setLocale(settings.language);
}
