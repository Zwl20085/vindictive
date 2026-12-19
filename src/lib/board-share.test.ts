import { describe, expect, it } from 'vitest';
import type { BoardState, Tip } from '../types';
import { sameBoard, shareBoard } from './board-share';

const tip = (id: string, extra: Partial<Tip> = {}): Tip => ({ id, path: `${id}.md`, title: id, kind: 'task', priority: 'normal', status: 'open', stage: 'todo', remind_at: [], body: '', sha: `s-${id}`, ...extra });
const settings = { theme: 'dark', language: 'en' } as unknown as BoardState['settings'];
const board = (tips: Tip[], extra: Partial<BoardState> = {}): BoardState => ({ tips, settings, now: '2026-12-18T10:00:00', can_undo: false, ...extra });
/** What the backend sends: equal content, all new objects (JSON over IPC). */
const overIpc = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('shareBoard', () => {
  it('keeps the previous object for every task whose content did not change', () => {
    const prev = board([tip('a'), tip('b'), tip('c')]);
    const next = overIpc(board([tip('a'), tip('b', { title: 'B!', sha: 's-b2' }), tip('c')]));
    const shared = shareBoard(prev, next);
    expect(shared.tips[0]).toBe(prev.tips[0]);
    expect(shared.tips[1]).toBe(next.tips[1]);
    expect(shared.tips[2]).toBe(prev.tips[2]);
    expect(shared.tips.map((t) => t.title)).toEqual(['a', 'B!', 'c']);
  });

  it('never reuses an optimistic copy that shares the stamp but not the content', () => {
    const optimisticDone = tip('a', { status: 'done' });
    const shared = shareBoard(board([optimisticDone]), overIpc(board([tip('a')])));
    expect(shared.tips[0]?.status).toBe('open');
  });

  it('keeps equal settings as the same object, and takes changed ones', () => {
    const prev = board([]);
    expect(shareBoard(prev, overIpc(prev)).settings).toBe(settings);
    const changed = { ...settings, theme: 'light' } as BoardState['settings'];
    expect(shareBoard(prev, board([], { settings: changed })).settings).toBe(changed);
  });

  it('without a previous board returns the new one as it is', () => {
    const next = board([tip('a')]);
    expect(shareBoard(undefined, next)).toBe(next);
  });
});

describe('sameBoard', () => {
  it('is true when nothing shown changed (the backend clock may move), false otherwise', () => {
    const prev = board([tip('a'), tip('b')]);
    const again = shareBoard(prev, overIpc({ ...prev, now: '2026-12-18T10:00:05' }));
    expect(sameBoard(prev, again)).toBe(true);
    expect(sameBoard(prev, shareBoard(prev, overIpc(board([tip('b'), tip('a')]))))).toBe(false);
    expect(sameBoard(prev, shareBoard(prev, overIpc(board([tip('a')]))))).toBe(false);
    expect(sameBoard(prev, { ...again, can_undo: true })).toBe(false);
    expect(sameBoard(prev, { ...again, next_up: 'a' })).toBe(false);
    expect(sameBoard(prev, { ...again, sync_error: 'offline' })).toBe(false);
    expect(sameBoard(prev, { ...again, last_sync: 'x' })).toBe(false);
    expect(sameBoard(undefined, again)).toBe(false);
  });
});
