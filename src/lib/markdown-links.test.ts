import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

const parse = (md: string): HTMLElement => {
  const div = document.createElement('div');
  div.innerHTML = renderMarkdown(md);
  return div;
};

/** The reviewer's payloads (finding 5) and their relatives: none may leave a way to navigate the app window. */
describe('link-bearing markup in a task body', () => {
  it('drops <map> and <area> entirely', () => {
    const node = parse('<img src="fig.png" usemap="#m"><map name="m"><area shape="rect" coords="0,0,99,99" href="https://evil.example/"></map>');
    expect(node.querySelector('map, area')).toBeNull();
    expect(node.innerHTML).not.toContain('evil.example');
  });

  it('an SVG <a xlink:href> becomes a plain href with target and rel, so the interceptor sees it', () => {
    const node = parse('<svg><a xlink:href="https://evil.example/"><text y="10">click</text></a></svg>');
    const anchor = node.querySelector('a') as Element;
    expect(anchor.hasAttribute('xlink:href')).toBe(false);
    expect(anchor.getAttribute('href')).toBe('https://evil.example/');
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('an SVG <a> with both href and xlink:href keeps only href', () => {
    const node = parse('<svg><a href="https://ok.example/" xlink:href="https://evil.example/"><text>x</text></a></svg>');
    const anchor = node.querySelector('a') as Element;
    expect(anchor.getAttribute('href')).toBe('https://ok.example/');
    expect(anchor.hasAttribute('xlink:href')).toBe(false);
  });

  it('a javascript: xlink:href is dropped, not promoted', () => {
    const node = parse('<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>');
    expect(node.querySelector('a')?.getAttribute('href') ?? null).toBeNull();
    expect(node.innerHTML).not.toContain('javascript');
  });

  it('forms cannot submit anywhere: no <form>, no formaction', () => {
    const node = parse('<form action="https://evil.example/"><button formaction="https://evil.example/">go</button></form>');
    expect(node.querySelector('form')).toBeNull();
    expect(node.innerHTML).not.toContain('evil.example');
  });

  it('every remaining link carries target and rel', () => {
    const node = parse('[a](https://a.example/) <a href="https://b.example/">b</a> <svg><a href="https://c.example/"><text>c</text></a></svg>');
    const links = Array.from(node.querySelectorAll('a'));
    expect(links).toHaveLength(3);
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });
});
