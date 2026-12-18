/**
 * Task-list items (`- [ ] item`) in a tip body. Mirrors
 * `src-tauri/src/core/checklist.rs`, which does the actual writing; keep the
 * two in step. Items inside fenced code blocks do not count.
 */

/** List marker, optional indent, `[ ]` / `[x]` / `[X]`, then a space or tab. */
const ITEM_RE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\][ \t]/;
const FENCES = ['```', '~~~'] as const;

interface Item {
  /** Index in the text of the mark between the brackets. */
  mark: number;
  done: boolean;
}

function scan(body: string): Item[] {
  const found: Item[] = [];
  let offset = 0;
  let fence: string | undefined;
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const start = offset;
    offset += raw.length + 1;
    const opener = FENCES.find((f) => line.trimStart().startsWith(f));
    if (fence) {
      if (opener === fence) fence = undefined;
      continue;
    }
    if (opener) {
      fence = opener;
      continue;
    }
    const match = ITEM_RE.exec(line);
    if (match) found.push({ mark: start + match[0].lastIndexOf('[') + 1, done: match[1] !== ' ' });
  }
  return found;
}

/** Ticked state of every task-list item, in order. */
export function checklistItems(body: string): boolean[] {
  return scan(body).map((item) => item.done);
}

/** `body` with item `n` (from 1) ticked or unticked; one character changes at most. */
export function setChecklistItem(body: string, n: number, done: boolean): string {
  const items = scan(body);
  const item = items[n - 1];
  if (!item) throw new Error(`item ${n} does not exist: the text has ${items.length} task-list item(s)`);
  if (item.done === done) return body;
  return body.slice(0, item.mark) + (done ? 'x' : ' ') + body.slice(item.mark + 1);
}

export interface ChecklistProgress {
  done: number;
  total: number;
}

/** Ticked and total items; `total` 0 when the body has none. */
export function checklistProgress(body: string): ChecklistProgress {
  const items = checklistItems(body);
  return { done: items.filter(Boolean).length, total: items.length };
}
