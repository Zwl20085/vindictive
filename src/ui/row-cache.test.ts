import { describe, expect, it, vi } from 'vitest';
import type { Tip } from '../types';
import { markSelected, RowCache, rowSignature } from './row-cache';

const tip = (id: string): Tip => ({ id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '' });
const host = (over: Partial<Parameters<typeof rowSignature>[1]> = {}) => ({ lang: 'en' as const, now: new Date(2026, 11, 18, 10, 30, 5), selected: undefined as string | undefined, reorderable: false, ...over });

describe('rowSignature', () => {
  it('changes with what a row shows besides the task: language, the minute, selection of this row, reorderable', () => {
    const a = tip('a');
    const base = rowSignature(a, host());
    expect(rowSignature(a, host({ now: new Date(2026, 11, 18, 10, 30, 50) }))).toBe(base);
    expect(rowSignature(a, host({ now: new Date(2026, 11, 18, 10, 31) }))).not.toBe(base);
    expect(rowSignature(a, host({ lang: 'zh' }))).not.toBe(base);
    expect(rowSignature(a, host({ selected: 'a' }))).not.toBe(base);
    expect(rowSignature(a, host({ selected: 'b' }))).toBe(base);
    expect(rowSignature(a, host({ reorderable: true }))).not.toBe(base);
  });
});

describe('RowCache', () => {
  it('builds once per task object and signature, and rebuilds when either changes', () => {
    const cache = new RowCache();
    const build = vi.fn(() => document.createElement('li'));
    const a = tip('a');
    const first = cache.get(a, host(), build);
    expect(cache.get(a, host(), build)).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);
    expect(cache.get({ ...a }, host(), build)).not.toBe(first);
    expect(cache.get(a, host({ lang: 'zh' }), build)).not.toBe(first);
    expect(build).toHaveBeenCalledTimes(3);
  });

  it('hands back a reused row without the passing states of its last life', () => {
    const cache = new RowCache();
    const a = tip('a');
    const row = cache.get(a, host(), () => document.createElement('li'));
    row.classList.add('is-completing', 'is-dragging', 'is-drop-target');
    expect(cache.get(a, host(), () => document.createElement('li')).className).toBe('');
  });
});

describe('markSelected', () => {
  it('moves the selected state to the item with that id, and clears it elsewhere', () => {
    const root = document.createElement('div');
    root.innerHTML = '<li class="row is-selected" data-id="a" aria-current="true"></li><li class="row" data-id="b"></li><div class="task-card" data-id="c"></div>';
    markSelected(root, 'b');
    const [a, b] = Array.from(root.querySelectorAll<HTMLElement>('[data-id]'));
    expect(a?.classList.contains('is-selected')).toBe(false);
    expect(a?.hasAttribute('aria-current')).toBe(false);
    expect(b?.classList.contains('is-selected')).toBe(true);
    expect(b?.getAttribute('aria-current')).toBe('true');
    markSelected(root, undefined);
    expect(root.querySelectorAll('.is-selected')).toHaveLength(0);
  });
});
