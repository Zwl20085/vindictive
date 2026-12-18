import { describe, expect, it, vi } from 'vitest';
import type { Tip } from '../types';
import { renderTile, tileSignature } from './tile';

const now = new Date(2026, 10, 9, 12, 0, 0);

function tip(over: Partial<Tip>): Tip {
  return { id: 'a', path: 'a.md', title: 'Prepare talk', kind: 'task', priority: 'normal', status: 'open', body: '', remind_at: [], ...over };
}

const render = (t: Tip): HTMLButtonElement => renderTile({ tip: t, isNextUp: false, now, columns: 4, onOpen: vi.fn() });

describe('tile extras', () => {
  it('shows checklist progress as a bar and n/m', () => {
    const tile = render(tip({ body: '- [x] slides\n- [ ] notes\n- [ ] rehearse\n' }));
    expect(tile.querySelector('.tile-progress-text')?.textContent).toBe('1/3');
    const bar = tile.querySelector<HTMLElement>('.tile-progress-bar');
    expect(Number(bar?.style.getPropertyValue('--progress'))).toBeCloseTo(1 / 3);
    expect(tile.getAttribute('aria-label')).toContain('1/3 items done');
    expect(render(tip({ body: 'no list' })).querySelector('.tile-progress')).toBeNull();
  });

  it('marks pinned tiles, for sight and for screen readers', () => {
    const tile = render(tip({ pinned: true }));
    expect(tile.querySelector('.tile-pin')).not.toBeNull();
    expect(tile.getAttribute('aria-label')).toContain('Pinned');
    expect(render(tip({})).querySelector('.tile-pin')).toBeNull();
  });

  it('a pin or a ticked item changes the signature even without a sha', () => {
    const base = tip({ body: '- [ ] a\n' });
    const sig = tileSignature(base, false, now, 4);
    expect(tileSignature({ ...base, pinned: true }, false, now, 4)).not.toBe(sig);
    expect(tileSignature({ ...base, body: '- [x] a\n' }, false, now, 4)).not.toBe(sig);
  });
});
