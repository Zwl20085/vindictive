import { call, on } from '../api';
import { describeCapture } from '../lib/capture-hint';
import { setLocale, t } from '../lib/i18n';
import { el, isComposing, mount } from './dom';
import { errorMessage } from './errors';

export const HINT_RESET_MS = 3000;

async function hide(): Promise<void> {
  try {
    await call('hide_capture');
  } catch (error) {
    console.error('Vindictive: hide_capture failed', error);
  }
}

/** Mount the quick-capture bar into `root`. */
export function renderCapture(root: HTMLElement): void {
  const input = el('input', {
    className: 'capture-input',
    type: 'text',
    placeholder: t('capturePlaceholder'),
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': t('addTip'),
  });
  const hint = el('p', { className: 'capture-hint', text: t('captureHint'), 'aria-live': 'polite' });
  let busy = false;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  const applyLanguage = (): void => {
    input.placeholder = t('capturePlaceholder');
    input.setAttribute('aria-label', t('addTip'));
    if (!input.value.trim()) hint.textContent = t('captureHint');
  };
  const resetHint = (): void => {
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = undefined;
    hint.textContent = t('captureHint');
    hint.dataset.state = '';
  };
  const setHint = (text: string, state: 'ok' | 'error'): void => {
    hint.textContent = text;
    hint.dataset.state = state;
    // One pending reset at a time: a newer message restarts the clock.
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(resetHint, HINT_RESET_MS);
  };

  const submit = async (): Promise<void> => {
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true;
    input.disabled = true;
    try {
      await call('create_tip', { text });
      input.value = '';
      setHint(t('captureSaved'), 'ok');
      await hide();
    } catch (error) {
      setHint(errorMessage(error), 'error');
    } finally {
      busy = false;
      input.disabled = false;
      input.focus();
    }
  };

  /** The live preview of what is typed, or the syntax hint when empty. */
  const showPreview = (): void => {
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = undefined;
    hint.dataset.state = '';
    hint.textContent = input.value.trim() ? describeCapture(input.value) || t('captureHint') : t('captureHint');
  };

  // Typing replaces a saved/error message; its pending reset must not wipe the preview.
  input.addEventListener('input', showPreview);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !isComposing(event)) void submit();
    if (event.key === 'Escape') {
      input.value = '';
      resetHint();
      void hide();
    }
  });

  mount(root, el('div', { className: 'capture' }, input, hint));
  input.focus();

  // Follow the board's language and theme.
  const applyState = (settings: { language?: string; theme?: string }): void => {
    setLocale(settings.language === 'zh' ? 'zh' : 'en');
    if (settings.theme) document.documentElement.dataset.theme = settings.theme;
    applyLanguage();
  };
  void call('get_state')
    .then((state) => applyState(state.settings))
    .catch(() => undefined);
  void on('board-updated', (state) => applyState(state.settings)).catch(() => undefined);

  // A draft survives the bar hiding (blur, or the hotkey pressed again): only
  // a successful create or Esc clears it. Shown again, the draft is selected,
  // so typing starts afresh while a click or an arrow key keeps it.
  void on('capture-shown', () => {
    showPreview();
    input.focus();
    input.select();
  }).catch((error) => console.error('Vindictive: cannot listen for capture-shown', error));
}
