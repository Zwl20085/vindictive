/** Tiny DOM helpers; no framework. */

type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (key === 'className') node.className = String(value);
    else if (key === 'text') node.textContent = String(value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function clear(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function mount(node: Element, ...children: Child[]): void {
  clear(node);
  for (const child of children) {
    if (child) node.append(child);
  }
}

/** A keydown an input method sends while a word is still being composed (Enter then confirms the word, it is not a submit). */
export function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/** Run `fn` after the next layout (`requestAnimationFrame` where there is one). */
export function afterLayout(fn: () => void): void {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => fn());
  else setTimeout(fn, 0);
}

function syncAttributes(old: Element, fresh: Element): void {
  for (const { name } of Array.from(old.attributes)) if (!fresh.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of Array.from(fresh.attributes)) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
}

/** The node of `pool` that `fresh` should become: same `data-key`, else the next unkeyed one of the same kind. */
function partner(fresh: Node, keyed: Map<string, Element>, unkeyed: Node[]): Node | undefined {
  const key = fresh instanceof HTMLElement ? fresh.dataset.key : undefined;
  if (key !== undefined) {
    const hit = keyed.get(key);
    keyed.delete(key);
    return hit && hit.nodeName === fresh.nodeName ? hit : undefined;
  }
  const at = unkeyed.findIndex((n) => n.nodeName === fresh.nodeName);
  return at < 0 ? undefined : unkeyed.splice(at, 1)[0];
}

/**
 * Make `old` look like `fresh` while keeping the nodes that stay (and so
 * focus, selection and open state inside them). Children with a `data-key`
 * are matched by key, the rest by kind in order. Listeners are not copied:
 * a kept node keeps its own, so they must read live state, never a value
 * captured when the node was built.
 */
export function morph(old: Element, fresh: Element): void {
  syncAttributes(old, fresh);
  const keyed = new Map<string, Element>();
  const unkeyed: Node[] = [];
  for (const child of Array.from(old.childNodes)) {
    const key = child instanceof HTMLElement ? child.dataset.key : undefined;
    if (key !== undefined) keyed.set(key, child as Element);
    else unkeyed.push(child);
  }
  const next = Array.from(fresh.childNodes).map((child) => {
    const kept = partner(child, keyed, unkeyed);
    if (!kept) return child;
    if (kept instanceof Element) morph(kept, child as Element);
    else if (kept.nodeValue !== child.nodeValue) kept.nodeValue = child.nodeValue;
    return kept;
  });
  [...keyed.values(), ...unkeyed].forEach((n) => n.parentNode?.removeChild(n));
  next.forEach((node, i) => {
    if (old.childNodes[i] !== node) old.insertBefore(node, old.childNodes[i] ?? null);
  });
}
