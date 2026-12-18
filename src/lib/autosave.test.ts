import { describe, expect, it, vi } from 'vitest';
import type { BoardState, Tip } from '../types';
import { Autosave } from './autosave';
import { optimistic, patchTip, removeTip } from './optimistic';

describe('Autosave', () => {
  it('debounces pushes into one merged save', async () => {
    vi.useFakeTimers();
    const saved: Record<string, string>[] = [];
    const auto = new Autosave<Record<string, string>>({
      delay: 500,
      save: async (v) => void saved.push(v),
      merge: (a, b) => ({ ...a, ...b }),
    });
    auto.push({ title: 'a' });
    vi.advanceTimersByTime(300);
    auto.push({ title: 'ab' });
    auto.push({ body: 'x' });
    expect(auto.pending).toBe(true);
    vi.advanceTimersByTime(499);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual([{ title: 'ab', body: 'x' }]);
    expect(auto.pending).toBe(false);
    vi.useRealTimers();
  });

  it('runs one save at a time and saves the newest value after it', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const auto = new Autosave<string>({
      delay: 10_000,
      save: (v) =>
        new Promise<void>((resolve) => {
          order.push(`start ${v}`);
          release = () => {
            order.push(`end ${v}`);
            resolve();
          };
        }),
    });
    auto.push('one');
    const first = auto.flush();
    auto.push('two');
    auto.push('three');
    const second = auto.flush();
    await Promise.resolve();
    release();
    await first;
    await new Promise((r) => setTimeout(r, 0));
    release();
    await second;
    expect(order).toEqual(['start one', 'end one', 'start three', 'end three']);
  });

  it('reports a failed save and drops it; cancel forgets the pending value', async () => {
    const onError = vi.fn();
    const save = vi.fn(async (v: number) => {
      if (v === 1) throw new Error('conflict');
    });
    const auto = new Autosave<number>({ delay: 10_000, save, onError });
    auto.push(1);
    await auto.flush();
    expect(onError).toHaveBeenCalledOnce();
    auto.push(2);
    auto.cancel();
    await auto.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });
});

const tip = (id: string): Tip => ({ id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '' });
const board = (tips: Tip[]): BoardState => ({ tips, settings: {} as BoardState['settings'], now: '2026-09-21T10:00:00', can_undo: false });

describe('optimistic', () => {
  it('shows the change at once and adopts the answer', async () => {
    let current: BoardState | undefined = board([tip('a'), tip('b')]);
    const seen: string[][] = [];
    const answer = board([tip('b')]);
    const deps = { get: () => current, set: (b: BoardState) => ((current = b), seen.push(b.tips.map((t) => t.id))), refetch: vi.fn() };
    await optimistic(deps, (b) => removeTip(b, 'a'), async () => answer);
    expect(seen).toEqual([['b'], ['b']]);
    expect(current).toBe(answer);
  });

  it('rolls back on failure and rethrows', async () => {
    const start = board([tip('a')]);
    let current: BoardState | undefined = start;
    const deps = { get: () => current, set: (b: BoardState) => void (current = b), refetch: vi.fn() };
    await expect(optimistic(deps, (b) => patchTip(b, 'a', (t) => ({ ...t, status: 'done' })), async () => Promise.reject(new Error('disk full')))).rejects.toThrow('disk full');
    expect(current).toBe(start);
    expect(deps.refetch).not.toHaveBeenCalled();
  });

  it('reloads instead of rolling back when something else changed the state meanwhile', async () => {
    let current: BoardState | undefined = board([tip('a')]);
    const other = board([tip('a'), tip('c')]);
    const refetch = vi.fn(async () => undefined);
    const deps = { get: () => current, set: (b: BoardState) => void (current = b), refetch };
    const call = async (): Promise<BoardState> => {
      current = other; // a board-updated event arrived
      throw new Error('conflict');
    };
    await expect(optimistic(deps, (b) => removeTip(b, 'a'), call)).rejects.toThrow('conflict');
    expect(current).toBe(other);
    expect(refetch).toHaveBeenCalledOnce();
  });
});
