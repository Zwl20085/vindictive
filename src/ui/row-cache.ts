/**
 * Rows are rebuilt only when what they show changes. State is immutable, so a
 * task object that is the same object as last render shows the same thing;
 * the rest a row shows (language, relative times to the minute, whether it
 * can be dragged to reorder) is its signature. Whether it is the selected
 * one is set on every hand-out, so a row reused after the selection moved
 * while it was off screen never carries a stale mark.
 * Typing in the search, opening a task or switching back to a view then
 * reuses the rows it already has instead of building hundreds again.
 */
import type { Tip } from '../types';
import type { RowHost } from './row-actions';
import { TASK_SELECTOR } from './task-item';

/** Classes a row carries only for a moment (the stamp, a drag); a reused row starts without them. */
const PASSING = ['is-completing', 'is-dragging', 'is-drop-target'] as const;
const MINUTE_MS = 60_000;

export type RowContext = Pick<RowHost, 'lang' | 'now' | 'selected' | 'reorderable'>;
type SignatureContext = Pick<RowHost, 'lang' | 'now' | 'reorderable'>;

/** What a row shows besides its task. */
export function rowSignature(host: SignatureContext): string {
  return `${host.lang}|${Math.floor(host.now.getTime() / MINUTE_MS)}|${host.reorderable ? 1 : 0}`;
}

function setSelected(item: HTMLElement, on: boolean): void {
  item.classList.toggle('is-selected', on);
  if (on) item.setAttribute('aria-current', 'true');
  else item.removeAttribute('aria-current');
}

export class RowCache {
  private rows = new WeakMap<Tip, { signature: string; node: HTMLElement }>();

  get(tip: Tip, host: RowContext, build: () => HTMLElement): HTMLElement {
    const signature = rowSignature(host);
    const hit = this.rows.get(tip);
    if (hit && hit.signature === signature) {
      hit.node.classList.remove(...PASSING);
      setSelected(hit.node, host.selected === tip.id);
      return hit.node;
    }
    const node = build();
    this.rows.set(tip, { signature, node });
    return node;
  }
}

/** Show `id` as the selected task item under `root` without rebuilding anything. */
export function markSelected(root: ParentNode, id: string | undefined): void {
  root.querySelectorAll<HTMLElement>(TASK_SELECTOR).forEach((item) => setSelected(item, id !== undefined && item.dataset.id === id));
}
