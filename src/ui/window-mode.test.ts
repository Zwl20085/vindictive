/**
 * The Tauri window is transparent (the desktop widget needs it). In app mode
 * the page must paint an opaque background itself; in widget mode the
 * see-through background with the opacity setting stays.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mockInvoke, resetMock } from '../mock/backend';
import { App } from './app';

// Read the real stylesheet from disk (a CSS import would be emptied by vitest), as contrast.test.ts does.
const FS_MODULE = 'node:fs';
const fs = (await import(/* @vite-ignore */ FS_MODULE)) as { readFileSync: (path: string, encoding: 'utf8') => string };
// jsdom's import.meta.url is not a file URL; vitest runs from the repository root.
const css = fs.readFileSync('src/styles/tokens.css', 'utf8');

const root = document.documentElement;
/** Top-level rules of tokens.css as [selector, declarations]; jsdom's CSSOM drops `var()` values, so read the text. */
const RULES: [string, string][] = css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('}')
  .map((chunk) => chunk.split('{'))
  .filter((parts): parts is [string, string] => parts.length === 2 && !(parts[0] ?? '').trim().startsWith('@'))
  .map(([selector, body]) => [selector.trim(), body]);

/** The `background` values of every rule whose selector matches `node`, in source order. */
function backgrounds(node: Element): string[] {
  return RULES.filter(([selector]) => node.matches(selector)).flatMap(([, body]) => {
    const m = /(?:^|;)\s*background:\s*([^;]+)/.exec(body);
    return m?.[1] ? [m[1].trim().replace(/\s+/g, ' ')] : [];
  });
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  history.replaceState(null, '', '#today');
});

afterEach(() => {
  delete root.dataset.mode;
});

describe('window background', () => {
  it('app mode and the page before settings arrive paint html, body and #app with the opaque --bg', () => {
    for (const mode of [undefined, 'app']) {
      if (mode) root.dataset.mode = mode;
      for (const node of [root, document.body, document.getElementById('app') as HTMLElement]) expect(backgrounds(node)).toContain('var(--bg)');
      expect(backgrounds(root)).not.toContain('transparent');
    }
  });

  it('widget mode keeps html transparent and mixes --bg with the opacity setting on body', () => {
    root.dataset.mode = 'widget';
    expect(backgrounds(root)).toEqual(['transparent']);
    expect(backgrounds(document.body).some((b) => b.includes('color-mix') && b.includes('--alpha'))).toBe(true);
    expect(backgrounds(document.getElementById('app') as HTMLElement)).toEqual([]);
  });

  it('the app sets data-mode from settings.window_mode, and the opacity only matters in widget mode', async () => {
    resetMock();
    const app = new App(document.getElementById('app') as HTMLElement);
    await app.start();
    expect(root.dataset.mode).toBe('app');
    const board = await mockInvoke('get_state');
    app.applyBoard({ ...board, settings: { ...board.settings, window_mode: 'widget', window_opacity: 40 } });
    expect(root.dataset.mode).toBe('widget');
    expect(root.style.getPropertyValue('--alpha')).toBe('0.4');
    app.applyBoard(board);
    expect(root.dataset.mode).toBe('app');
  });
});
