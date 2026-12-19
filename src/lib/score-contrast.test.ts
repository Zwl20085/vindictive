// @vitest-environment node
/**
 * The Score view's tick calendar in both themes: the three ink steps
 * (`--score-1`, `--score-2`, `--score-3` for 1, 2 to 3, 4 and more) and the
 * late outline (`--urgency-overdue`) read as UI parts (3:1) on every surface
 * and on the hover tone, and each step stands further from the surface than
 * the one before, so more finishes always look like more ink.
 */
import { describe, expect, it } from 'vitest';
import { contrastRatio, themeTokens } from './contrast';

const FS_MODULE = 'node:fs';
const fs = (await import(/* @vite-ignore */ FS_MODULE)) as { readFileSync: (path: URL, encoding: 'utf8') => string };
const themes = themeTokens(fs.readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8'));

const AA_UI = 3;
const STEPS = ['score-1', 'score-2', 'score-3'] as const;
const GROUNDS = ['bg', 'surface', 'surface-raised', 'accent-soft'] as const;

describe.each(['dark', 'light'] as const)('%s theme: Score ticks', (name) => {
  const get = (key: string): string => {
    const value = themes[name][key];
    if (!value) throw new Error(`token --${key} missing in ${name}`);
    return value;
  };

  it.each(GROUNDS)('every ink step and the late outline reach 3:1 on --%s', (ground) => {
    for (const fill of [...STEPS, 'urgency-overdue']) expect(contrastRatio(get(fill), get(ground))).toBeGreaterThanOrEqual(AA_UI);
  });

  it.each(GROUNDS)('the steps grow in contrast on --%s', (ground) => {
    const ratios = STEPS.map((step) => contrastRatio(get(step), get(ground)));
    expect(ratios[0] as number).toBeLessThan(ratios[1] as number);
    expect(ratios[1] as number).toBeLessThan(ratios[2] as number);
  });
});
