import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../src-tauri/tests/fixtures/ipc-contract.json';
import type { BoardState, UndoResult } from '../types';

const replies: UndoResult[] = [];
vi.mock('../api', () => ({
  call: vi.fn(async (cmd: string) => (cmd === 'undo' ? replies.shift() : undefined)),
  openExternal: vi.fn(),
}));

const { Controller } = await import('./controller');
const { errorLine, hideError } = await import('./errors');
const { hideToast, toastRegion } = await import('./toast');

function setup(): { apply: ReturnType<typeof vi.fn>; controller: InstanceType<typeof Controller> } {
  document.body.replaceChildren(errorLine(), toastRegion());
  const apply = vi.fn();
  const controller = new Controller({ board: () => fixture.board as unknown as BoardState, apply, shows: () => true });
  return { apply, controller };
}

afterEach(() => {
  hideError();
  hideToast();
});

describe('Controller.undo against the real reply shapes', () => {
  it('a refused undo (undone null, error set) adopts the state and shows the message, not "Nothing to undo"', async () => {
    const { apply, controller } = setup();
    replies.push(fixture.undo_refused as unknown as UndoResult);
    await controller.undo();
    expect(apply).toHaveBeenCalledWith(fixture.undo_refused.state);
    expect(errorLine().hidden).toBe(false);
    expect(errorLine().textContent).toContain(fixture.undo_refused.error);
    expect(document.querySelector('.toast')?.textContent ?? '').not.toMatch(/Nothing to undo|Undone/);
  });

  it('an empty stack says "Nothing to undo"; a done undo says "Undone"', async () => {
    const { controller } = setup();
    replies.push(fixture.undo_nothing as unknown as UndoResult);
    await controller.undo();
    expect(document.querySelector('.toast')?.textContent).toContain('Nothing to undo');
    replies.push(fixture.undo_done as unknown as UndoResult);
    await controller.undo();
    expect(document.querySelector('.toast')?.textContent).toContain('Undone');
    expect(errorLine().hidden).toBe(true);
  });
});
