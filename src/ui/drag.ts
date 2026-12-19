/**
 * Drag and drop: a task row can be dropped on a day in the sidebar (reschedule,
 * keeping its time of day) or, in Inbox and Pinned, between rows (manual order).
 */
import { dueString, timeOf } from '../lib/due-choices';
import { dueOf } from '../lib/edit';
import { fromDayKey } from '../lib/reldate';
import type { Tip } from '../types';

/** The drag payload type carrying a task id. */
export const TASK_MIME = 'application/x-vindictive-task';

function carriesTask(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes(TASK_MIME);
}

/** The new form due for `tip` dropped on day `key`, keeping its time of day. */
export function dueForDrop(tip: Tip, key: string): string | null {
  const day = fromDayKey(key);
  return day ? dueString(day, timeOf(dueOf(tip))) : null;
}

/** Make `target` accept a dragged task for day `key`. */
export function dayDropTarget(target: HTMLElement, key: string, onDrop: (id: string, key: string) => void): void {
  target.addEventListener('dragover', (event) => {
    if (!carriesTask(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    target.classList.add('is-drop-target');
  });
  target.addEventListener('dragleave', () => target.classList.remove('is-drop-target'));
  target.addEventListener('drop', (event) => {
    target.classList.remove('is-drop-target');
    const id = event.dataTransfer?.getData(TASK_MIME);
    if (!id) return;
    event.preventDefault();
    onDrop(id, key);
  });
}

/**
 * Reorder by dropping a row on another row of `list`: `onDrop(id, targetId)`
 * puts the dragged task just before the target (as on the board). The caller
 * works out the `order` against the whole board, because order keys are
 * global (`orderNear`), never against the view's own list.
 */
export function reorderTarget(list: HTMLElement, onDrop: (id: string, targetId: string) => void): void {
  list.addEventListener('dragover', (event) => {
    const row = (event.target as Element | null)?.closest?.<HTMLElement>('.row[data-id]');
    if (!carriesTask(event) || !row) return;
    event.preventDefault();
    list.querySelectorAll('.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
    row.classList.add('is-drop-target');
  });
  list.addEventListener('dragleave', (event) => {
    if (event.target === list) list.querySelectorAll('.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
  });
  list.addEventListener('drop', (event) => {
    list.querySelectorAll('.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
    const row = (event.target as Element | null)?.closest?.<HTMLElement>('.row[data-id]');
    const id = event.dataTransfer?.getData(TASK_MIME);
    if (!row || !id || row.dataset.id === id) return;
    event.preventDefault();
    onDrop(id, row.dataset.id as string);
  });
}
