/**
 * WCAG 2.x contrast, and a reader for the colour tokens in `styles/tokens.css`
 * so a test can check every text / surface pair of both themes.
 */

const HEX6 = /^#([0-9a-f]{6})$/i;

/** Relative luminance of `#rrggbb` (WCAG 2.x). */
export function luminance(hex: string): number {
  const m = HEX6.exec(hex.trim());
  if (!m || !m[1]) throw new Error(`not a #rrggbb colour: ${hex}`);
  const value = m[1];
  const channel = (i: number): number => {
    const c = Number.parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** Contrast ratio between two `#rrggbb` colours, 1..21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export type TokenTable = Readonly<Record<string, string>>;

/** The `--name: #rrggbb;` declarations of the first block whose selector is exactly `selector`. */
export function readTokenBlock(css: string, selector: string): TokenTable {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no block for ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const body = css.slice(open + 1, close);
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
    if (m[1] && m[2]) out[m[1]] = m[2].toLowerCase();
  }
  return out;
}

/** The dark default tokens with the light overrides applied on top. */
export function themeTokens(css: string): { dark: TokenTable; light: TokenTable } {
  const dark = readTokenBlock(css, ':root');
  const light = { ...dark, ...readTokenBlock(css, ":root[data-theme='light']") };
  return { dark, light };
}
