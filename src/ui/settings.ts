/**
 * Settings, as a page in the main column. Every control saves itself when it
 * changes (text fields on Enter or leaving the field); there is no Save
 * button. Files, folders and the trash appear only here, under Data.
 */
import { isLanguage, LOCALES, t, tOr } from '../lib/i18n';
import { splitPhrases } from '../lib/edit';
import type { Density, Dock, Language, Settings, Theme, WindowMode } from '../types';
import { el } from './dom';
import { errorMessage } from './errors';
import { renderData, type DataActions } from './settings-data';

export const MAX_WEATHER_LOCATION_CHARS = 80;
export const MIN_WINDOW_OPACITY = 20;
export const MAX_WINDOW_OPACITY = 100;
export const DEFAULT_WINDOW_OPACITY = 100;
/** Same cap as a task's own `highlight` list (`core/edit.rs`). */
export const MAX_HIGHLIGHT_WORDS = 32;

export interface SettingsActions extends DataActions {
  onSave: (settings: Settings) => Promise<void>;
  /** The settings as saved now (fields the page does not show are kept from here). */
  current: () => Settings;
}

const DOCKS: readonly Dock[] = ['right', 'left', 'free'];
const THEMES: readonly Theme[] = ['dark', 'light'];

/** Older themes map onto the two designed ones. */
export function baseTheme(theme: Theme): 'dark' | 'light' {
  return theme === 'light' || theme === 'paper' ? 'light' : 'dark';
}

const MODIFIER_ALIASES = new Map<string, string>(
  Object.entries({ ctrl: 'ctrl', control: 'ctrl', shift: 'shift', alt: 'alt', option: 'alt', super: 'super', meta: 'super', win: 'super', cmd: 'super', command: 'super', cmdorctrl: 'cmdorctrl', commandorcontrol: 'cmdorctrl' }),
);

/** Canonical form of a shortcut: lower case, modifiers deduplicated and sorted, key last. */
export function normaliseShortcut(shortcut: string): string {
  const modifiers = new Set<string>();
  const keys: string[] = [];
  for (const token of shortcut.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean)) {
    const modifier = MODIFIER_ALIASES.get(token);
    if (modifier) modifiers.add(modifier);
    else keys.push(token);
  }
  return [...[...modifiers].sort(), ...keys].join('+');
}

export function sameShortcut(a: string, b: string): boolean {
  return normaliseShortcut(a) === normaliseShortcut(b);
}

export function parseHighlightWords(text: string): string[] {
  const words = splitPhrases(text).filter((w) => w.length >= 2);
  if (words.length > MAX_HIGHLIGHT_WORDS) throw new Error(`${t('highlightWords')}: ≤ ${MAX_HIGHLIGHT_WORDS}`);
  return words;
}

/** Read the form back into a new Settings object, validated. */
export function readSettings(form: HTMLFormElement, base: Settings): Settings {
  const data = new FormData(form);
  const str = (k: keyof Settings): string => String(data.get(k) ?? '').trim();
  const bool = (k: keyof Settings): boolean => data.get(k) !== null;
  const theme = str('theme') as Theme;
  const language = str('language');
  const dock = (str('dock') || base.dock) as Dock;
  if (!THEMES.includes(theme)) throw new Error(`${t('invalidTheme')}: ${theme}`);
  if (!isLanguage(language)) throw new Error(`${t('invalidLanguage')}: ${language}`);
  if (!DOCKS.includes(dock)) throw new Error(`${t('invalidDock')}: ${dock}`);
  const folder = str('folder');
  if (!folder) throw new Error(t('folderRequired'));
  const hotkey = str('hotkey');
  if (!hotkey) throw new Error(t('hotkeyRequired'));
  const boardHotkey = str('board_hotkey');
  if (boardHotkey && sameShortcut(boardHotkey, hotkey)) throw new Error(t('hotkeysClash'));
  const alwaysOnTop = bool('always_on_top');
  const alwaysOnBottom = bool('always_on_bottom');
  if (alwaysOnTop && alwaysOnBottom) throw new Error(t('layerConflict'));
  const opacity = Math.round(Number(str('window_opacity')) || DEFAULT_WINDOW_OPACITY);
  return {
    ...base,
    theme,
    language: language as Language,
    density: (str('density') === 'compact' ? 'compact' : 'comfortable') as Density,
    window_mode: (str('window_mode') === 'widget' ? 'widget' : 'app') as WindowMode,
    dock,
    always_on_top: alwaysOnTop,
    always_on_bottom: alwaysOnBottom,
    board_hotkey: boardHotkey,
    window_opacity: Math.min(MAX_WINDOW_OPACITY, Math.max(MIN_WINDOW_OPACITY, opacity)),
    hotkey,
    highlight_words: parseHighlightWords(String(data.get('highlight_words') ?? '')),
    weather_location: str('weather_location').slice(0, MAX_WEATHER_LOCATION_CHARS),
    show_panel: bool('show_panel'),
    autostart: bool('autostart'),
    notify_new_tips: bool('notify_new_tips'),
    auto_update_check: bool('auto_update_check'),
    folder,
    editor_command: str('editor_command'),
  };
}

let fieldIds = 0;

/** One settings row: label and hint on the left, the control on the right. */
export function row(label: string, control: HTMLElement, hint?: string): HTMLElement {
  const id = control.id || `set-${++fieldIds}`;
  if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.id = id;
  return el('div', { className: 'set-row' }, el('div', { className: 'set-text' }, el('label', { className: 'set-label', for: id, text: label }), hint ? el('span', { className: 'set-hint', text: hint }) : null), el('div', { className: 'set-control' }, control));
}

export function textInput(name: keyof Settings, value: string, extra: Record<string, string> = {}): HTMLInputElement {
  return el('input', { type: 'text', className: 'field', name, value, autocomplete: 'off', spellcheck: 'false', ...extra });
}

function toggle(name: keyof Settings, value: boolean, label: string): HTMLElement {
  const input = el('input', { type: 'checkbox', className: 'switch', name, checked: value, role: 'switch' });
  return row(label, input);
}

/** Segmented radio buttons, e.g. Dark | Light. */
function segmented(name: keyof Settings, value: string, options: readonly string[], label: string): HTMLElement {
  const group = el('div', { className: 'segmented', role: 'radiogroup', 'aria-label': label });
  for (const option of options) {
    const input = el('input', { type: 'radio', name, value: option, checked: option === value, className: 'visually-hidden' });
    group.append(el('label', { className: 'segment' }, input, el('span', { text: tOr(option) })));
  }
  return el('div', { className: 'set-row' }, el('div', { className: 'set-text' }, el('span', { className: 'set-label', text: label })), el('div', { className: 'set-control' }, group));
}

function section(title: string, ...rows: (HTMLElement | null)[]): HTMLElement {
  return el('section', { className: 'set-section' }, el('h2', { className: 'eyebrow set-section-title', text: title }), el('div', { className: 'set-card' }, ...rows));
}

function windowSection(s: Settings): HTMLElement {
  const mode = (value: WindowMode, title: string, hint: string): HTMLElement =>
    el('label', { className: 'mode-card' }, el('input', { type: 'radio', name: 'window_mode', value, checked: s.window_mode === value }), el('span', { className: 'mode-text' }, el('strong', { text: title }), el('span', { className: 'set-hint', text: hint })));
  const dock = el('select', { className: 'field', name: 'dock' }, ...DOCKS.map((d) => el('option', { value: d, selected: d === s.dock, text: tOr(d) })));
  const widget = el(
    'div',
    { className: 'widget-only' },
    row(t('dock'), dock),
    toggle('always_on_top', s.always_on_top, t('alwaysOnTop')),
    toggle('always_on_bottom', s.always_on_bottom, t('alwaysOnBottom')),
    row(t('peekHotkey'), textInput('board_hotkey', s.board_hotkey, { placeholder: 'Ctrl+Alt+Shift+Space' })),
    row(t('windowOpacity'), el('input', { type: 'number', className: 'field num', name: 'window_opacity', value: String(s.window_opacity), min: String(MIN_WINDOW_OPACITY), max: String(MAX_WINDOW_OPACITY), step: '5' })),
  );
  widget.hidden = s.window_mode !== 'widget';
  return section(t('secWindow'), el('div', { className: 'mode-cards', role: 'radiogroup', 'aria-label': t('windowMode') }, mode('app', t('windowApp'), t('windowAppHint')), mode('widget', t('windowWidget'), t('windowWidgetHint'))), widget);
}

/** The settings page content. */
export function renderSettings(s: Settings, actions: SettingsActions): HTMLFormElement {
  const status = el('p', { className: 'set-status', role: 'status' });
  const language = el('select', { className: 'field', name: 'language' }, ...LOCALES.map((l) => el('option', { value: l, selected: l === s.language, text: tOr(l) })));
  const form = el(
    'form',
    { className: 'settings', 'aria-label': t('settings') },
    section(t('secAppearance'), segmented('theme', baseTheme(s.theme), THEMES, t('theme')), segmented('density', s.density, ['comfortable', 'compact'], t('density')), row(t('language'), language)),
    windowSection(s),
    section(t('secCapture'), row(t('hotkey'), textInput('hotkey', s.hotkey)), row(t('highlightWords'), textInput('highlight_words', s.highlight_words.join(', '), { placeholder: 'Reviewer 2, ORCID' }), t('highlightWordsHint'))),
    section(t('secClock'), toggle('show_panel', s.show_panel, t('showPanel')), row(t('weatherLocation'), textInput('weather_location', s.weather_location, { placeholder: 'Tokyo', maxlength: String(MAX_WEATHER_LOCATION_CHARS) }))),
    section(t('secStartup'), toggle('autostart', s.autostart, t('autostart')), toggle('notify_new_tips', s.notify_new_tips, t('notifyNew')), toggle('auto_update_check', s.auto_update_check, t('autoUpdateCheck'))),
    section(t('secData'), ...renderData(s, actions)),
    status,
  );
  const report = (text: string, state: 'ok' | 'error'): void => {
    status.textContent = text;
    status.dataset.state = state;
  };
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.name === 'window_mode') form.querySelector<HTMLElement>('.widget-only')?.toggleAttribute('hidden', target.value !== 'widget');
    // The two layers exclude each other: ticking one clears the other.
    const other = target.name === 'always_on_top' ? 'always_on_bottom' : target.name === 'always_on_bottom' ? 'always_on_top' : '';
    const partner = other && target.checked ? form.querySelector<HTMLInputElement>(`[name="${other}"]`) : null;
    if (partner) partner.checked = false;
    void (async () => {
      try {
        await actions.onSave(readSettings(form, actions.current()));
        report(t('saved'), 'ok');
      } catch (error) {
        report(errorMessage(error), 'error');
      }
    })();
  });
  return form;
}
