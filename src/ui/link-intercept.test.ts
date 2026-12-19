import { describe, expect, it, vi } from 'vitest';
import { interceptLinks } from './detail-content';

/** Build raw (unsanitised) markup: the interceptor is the second line of defence and must hold on its own. */
function mountRaw(html: string): { node: HTMLElement; open: ReturnType<typeof vi.fn> } {
  const node = document.createElement('div');
  node.innerHTML = html;
  document.body.replaceChildren(node);
  const open = vi.fn();
  interceptLinks(node, open);
  return { node, open };
}

const click = (target: Element, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent(init.button === 1 ? 'auxclick' : 'click', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

describe('interceptLinks', () => {
  it('an SVG <a xlink:href> never navigates; an http(s) one opens externally', () => {
    const { node, open } = mountRaw('<svg><a xlink:href="https://x.example/"><text>t</text></a></svg>');
    const event = click(node.querySelector('text') as Element);
    expect(event.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith('https://x.example/');
  });

  it('<area href> never navigates', () => {
    const { node, open } = mountRaw('<map name="m"><area href="https://y.example/"></map>');
    const event = click(node.querySelector('area') as Element);
    expect(event.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith('https://y.example/');
  });

  it('non-http links are swallowed, middle-click too', () => {
    const { node, open } = mountRaw('<a href="file:///C:/x">f</a><svg><a xlink:href="javascript:alert(1)"><text>j</text></a></svg>');
    expect(click(node.querySelector('a') as Element).defaultPrevented).toBe(true);
    expect(click(node.querySelector('text') as Element, { button: 1 }).defaultPrevented).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('a form submit inside the notes is cancelled', () => {
    const { node } = mountRaw('<form action="https://z.example/"><button>go</button></form>');
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    (node.querySelector('form') as HTMLFormElement).dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });
});
