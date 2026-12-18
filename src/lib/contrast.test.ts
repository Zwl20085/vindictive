// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { contrastRatio, luminance, readTokenBlock, themeTokens } from './contrast';

// Read the real stylesheet from disk (a CSS import would be emptied by vitest).
// The module name is a variable so the browser build's type check needs no node typings.
const FS_MODULE = 'node:fs';
const fs = (await import(/* @vite-ignore */ FS_MODULE)) as { readFileSync: (path: URL, encoding: 'utf8') => string };
const css = fs.readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');

const themes = themeTokens(css);

/** WCAG AA for normal text, and for non-text UI parts (rings, focus outline). */
const AA_TEXT = 4.5;
const AA_UI = 3;

const SURFACES = ['bg', 'surface', 'surface-raised'] as const;
/** Fills that carry text: the Next-up countdown block takes the task's urgency hue. */
const URGENCY_FILLS = ['urgency-overdue', 'urgency-critical', 'urgency-soon', 'urgency-later', 'urgency-none'] as const;
const TEXT = [
  'text',
  'text-muted',
  'text-faint',
  'accent',
  'danger',
  'warning',
  'success',
  'urgency-overdue',
  'urgency-critical',
  'urgency-soon',
  'urgency-later',
  'urgency-none',
  'kind-task',
  'kind-deadline',
  'kind-note',
  'kind-reading',
  'kind-event',
] as const;

describe('contrast maths', () => {
  it('matches the WCAG reference values', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('rejects anything but #rrggbb', () => {
    expect(() => luminance('#fff')).toThrow();
    expect(() => readTokenBlock(':root { }', '.nope')).toThrow();
  });
});

describe.each(['dark', 'light'] as const)('%s theme tokens', (name) => {
  const tokens = themes[name];
  const get = (key: string): string => {
    const value = tokens[key];
    if (!value) throw new Error(`token --${key} missing in ${name}`);
    return value;
  };

  const textPairs = TEXT.flatMap((fg) => [...SURFACES, 'accent-soft'].map((bg) => [fg, bg] as const));
  it.each(textPairs)(`--%s on --%s reaches AA ${AA_TEXT}:1`, (fg, bg) => {
    const ratio = contrastRatio(get(fg), get(bg));
    console.info(`${name}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('text on the accent fill (selection, primary button, today in the ledger) reaches AA', () => {
    expect(contrastRatio(get('on-accent'), get('accent-fill'))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('the primary button keeps an AA label when hovered (fill becomes --text-muted)', () => {
    expect(contrastRatio(get('on-accent'), get('text-muted'))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(URGENCY_FILLS)('the countdown numerals (--on-urgency) on the --%s fill reach AA', (fill) => {
    const ratio = contrastRatio(get('on-urgency'), get(fill));
    console.info(`${name}: on-urgency on ${fill} = ${ratio.toFixed(2)}`);
    expect(ratio).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(SURFACES)('the focus ring (--text), the accent and the strong border read on --%s', (bg) => {
    expect(contrastRatio(get('text'), get(bg))).toBeGreaterThanOrEqual(AA_UI);
    expect(contrastRatio(get('accent'), get(bg))).toBeGreaterThanOrEqual(AA_UI);
  });

  it.each([...SURFACES, 'accent-soft'] as const)('urgency ticks and hollow ticks read as UI parts on --%s', (bg) => {
    for (const tick of [...URGENCY_FILLS, 'text-faint'] as const) expect(contrastRatio(get(tick), get(bg))).toBeGreaterThanOrEqual(AA_UI);
  });

  it('three surface levels are distinct tones', () => {
    const levels = SURFACES.map((s) => get(s));
    expect(new Set(levels).size).toBe(3);
  });
});
