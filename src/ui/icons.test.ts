import { describe, expect, it } from 'vitest';
import { ICON_NAMES, icon } from './icons';

describe('icon', () => {
  it.each(ICON_NAMES)('%s draws on the 20 px grid with a 1.5 px stroke or a fill', (name) => {
    const svg = icon(name);
    expect(svg.getAttribute('viewBox')).toBe('0 0 20 20');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    const paths = Array.from(svg.querySelectorAll('path'));
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      const stroked = p.getAttribute('stroke') === 'currentColor';
      expect(stroked ? p.getAttribute('stroke-width') : p.getAttribute('fill')).toBe(stroked ? '1.5' : 'currentColor');
      expect(p.getAttribute('d')).toMatch(/^M/);
      if (stroked) expect([p.getAttribute('stroke-linecap'), p.getAttribute('stroke-linejoin')]).toEqual(['square', 'miter']);
    }
  });

  it('comes in 16 and 20 px', () => {
    expect(icon('plus').getAttribute('width')).toBe('16');
    expect(icon('plus', 20).getAttribute('height')).toBe('20');
  });
});
