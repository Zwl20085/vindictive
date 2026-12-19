import { describe, expect, it } from 'vitest';
import { el, morph } from './dom';

describe('morph', () => {
  it('keeps keyed nodes (and their focus) while updating attributes and text, and adds or drops the rest', () => {
    const a = el('button', { 'data-key': 'a', title: 'old' }, 'A');
    const b = el('button', { 'data-key': 'b' }, 'B');
    const old = el('div', { className: 'x' }, a, b);
    document.body.replaceChildren(old);
    b.focus();
    morph(old, el('div', { className: 'y' }, el('button', { 'data-key': 'c' }, 'C'), el('button', { 'data-key': 'b', 'aria-pressed': 'true' }, 'B2')));
    expect(old.className).toBe('y');
    expect(Array.from(old.children).map((n) => (n as HTMLElement).dataset.key)).toEqual(['c', 'b']);
    expect(old.children[1]).toBe(b);
    expect(b.textContent).toBe('B2');
    expect(b.getAttribute('aria-pressed')).toBe('true');
    expect(a.isConnected).toBe(false);
    expect(document.activeElement).toBe(b);
  });

  it('matches unkeyed children by kind in order and replaces a node whose kind changed', () => {
    const span = el('span', { title: 't' }, 'one');
    const old = el('p', {}, span, el('em', {}, 'two'));
    morph(old, el('p', {}, el('span', {}, 'uno'), el('strong', {}, 'dos')));
    expect(old.firstChild).toBe(span);
    expect(span.hasAttribute('title')).toBe(false);
    expect(old.innerHTML).toBe('<span>uno</span><strong>dos</strong>');
  });
});
