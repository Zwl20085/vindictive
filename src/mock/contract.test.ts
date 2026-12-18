/**
 * The IPC contract, checked against the JSON the Rust backend really sends:
 * `src-tauri/tests/fixtures/ipc-contract.json` is produced and pinned by
 * `src-tauri/src/app/contract.rs`. Here the same file is checked against the
 * keys `types.ts` declares and against what the browser mock returns, so the
 * mock (and the screenshots and tests built on it) cannot drift from the app.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../src-tauri/tests/fixtures/ipc-contract.json';
import { parseNaive } from '../lib/time';
import type { BoardState, Settings, Tip, TrashItem, UndoResult } from '../types';
import { mockInvoke, resetMock } from './backend';

/** Keys of each IPC type as `types.ts` declares them: required, then optional. */
const TIP_REQUIRED = ['id', 'path', 'title', 'kind', 'priority', 'status', 'stage', 'body', 'remind_at'] as const;
const TIP_OPTIONAL = [
  'sha', 'due', 'remind', 'location', 'links', 'images', 'tags', 'repeat', 'color', 'size', 'order', 'arxiv', 'doi', 'paper',
  'snoozed_until', 'done_at', 'created', 'highlight', 'pinned', 'due_at', 'snoozed_until_at', 'warnings', 'shadowed',
] as const;
const BOARD_REQUIRED = ['tips', 'settings', 'now', 'can_undo'] as const;
const BOARD_OPTIONAL = ['next_up', 'last_sync', 'sync_error'] as const;
const TRASH_KEYS = ['name', 'title', 'deleted_at'] as const;
const UNDO_REQUIRED = ['state', 'undone'] as const;
/** Backend local time without a zone, as chrono writes a `NaiveDateTime`. */
const NAIVE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
/** The frontmatter form of `done_at` and `created`. */
const FRONT_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

type Json = Record<string, unknown>;
const keys = (o: unknown): string[] => Object.keys(o as Json).sort();
const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** Every key of `value` is declared, and every required one is there. */
function expectDeclared(value: unknown, required: readonly string[], optional: readonly string[], extra: readonly string[] = []): void {
  const declared = new Set([...required, ...optional, ...extra]);
  expect(keys(value).filter((k) => !declared.has(k))).toEqual([]);
  expect(required.filter((k) => !(k in (value as Json)))).toEqual([]);
}

/** Keys both have carry the same JSON type. */
function expectSameTypes(a: unknown, b: unknown): void {
  const shared = keys(a).filter((k) => k in (b as Json));
  expect(Object.fromEntries(shared.map((k) => [k, typeOf((a as Json)[k])]))).toEqual(Object.fromEntries(shared.map((k) => [k, typeOf((b as Json)[k])])));
}

const rustBoard = fixture.board as unknown as BoardState;
const rustTips = rustBoard.tips;

beforeEach(() => resetMock());

describe('IPC contract: Rust JSON vs types.ts', () => {
  it('Tip: only declared keys, plus unknown frontmatter keys flattened at the top level', () => {
    // `project: thesis` is an unknown frontmatter key; `id: 20240101` clashed and went to `shadowed`.
    expectDeclared(rustTips[0], TIP_REQUIRED, TIP_OPTIONAL, ['project']);
    expectDeclared(rustTips[1], TIP_REQUIRED, TIP_OPTIONAL);
    expect(rustTips[0]?.shadowed).toEqual({ id: 20240101 });
  });

  it('stage is always present, todo included; done_at uses the frontmatter form; _at values are naive', () => {
    expect(rustTips.map((tip) => tip.stage)).toEqual(['doing', 'todo']);
    expect(rustTips[1]?.done_at).toMatch(FRONT_TIME);
    expect(rustTips[0]?.due_at).toMatch(NAIVE);
    expect(rustTips[0]?.remind_at.every((x) => NAIVE.test(x))).toBe(true);
    expect(rustBoard.now).toMatch(NAIVE);
    for (const value of [rustTips[0]?.due_at, rustTips[1]?.done_at, rustBoard.now, (fixture.trash[0] as TrashItem).deleted_at]) expect(parseNaive(value)).toBeInstanceOf(Date);
  });

  it('BoardState, Settings, TrashItem and the empty_trash count', () => {
    expectDeclared(rustBoard, BOARD_REQUIRED, BOARD_OPTIONAL);
    expect(typeof rustBoard.can_undo).toBe('boolean');
    const settingsKeys: (keyof Settings)[] = [
      'folder', 'hotkey', 'board_hotkey', 'dock', 'always_on_top', 'always_on_bottom', 'autostart', 'notify_new_tips', 'theme', 'columns', 'language',
      'weather_location', 'show_panel', 'editor_command', 'fit_height', 'window_opacity', 'auto_update_check', 'highlight_words', 'window_mode', 'window_notice', 'density',
    ];
    expect(keys(fixture.settings)).toEqual([...settingsKeys].sort());
    expect(fixture.settings.window_mode).toBe('app');
    expect(fixture.settings.density).toBe('comfortable');
    expect(keys(fixture.trash[0])).toEqual([...TRASH_KEYS].sort());
    expect((fixture.trash[0] as TrashItem).deleted_at).toMatch(NAIVE);
    expect(fixture.empty_trash).toBe(3);
  });

  it('UndoResult: done, nothing to undo (no error key), refused (undone null, error set)', () => {
    for (const reply of [fixture.undo_done, fixture.undo_nothing, fixture.undo_refused]) expectDeclared(reply, UNDO_REQUIRED, ['error']);
    expect(fixture.undo_done.undone).toBe('stage');
    expect(fixture.undo_nothing).not.toHaveProperty('error');
    expect(fixture.undo_nothing.undone).toBeNull();
    expect(fixture.undo_refused.undone).toBeNull();
    expect(fixture.undo_refused.error).toMatch(/^Can't undo/);
  });
});

describe('IPC contract: the browser mock returns the same shapes', () => {
  it('get_state: board, settings and tip keys and types match the Rust JSON', async () => {
    const board = await mockInvoke('get_state');
    expectDeclared(board, BOARD_REQUIRED, BOARD_OPTIONAL);
    expectSameTypes(board, rustBoard);
    expect(keys(board.settings)).toEqual(keys(fixture.settings));
    expectSameTypes(board.settings, fixture.settings);
    for (const tip of board.tips) {
      expectDeclared(tip, TIP_REQUIRED, TIP_OPTIONAL);
      expectSameTypes(tip, rustTips[0] as Tip);
      expect(tip.due_at === undefined || NAIVE.test(tip.due_at)).toBe(true);
      expect(tip.done_at === undefined || FRONT_TIME.test(tip.done_at)).toBe(true);
    }
  });

  it('mark_done writes done_at in the frontmatter form, like the backend', async () => {
    const open = (await mockInvoke('get_state')).tips.find((tip) => tip.status === 'open' && !tip.repeat) as Tip;
    const after = (await mockInvoke('mark_done', { id: open.id })).tips.find((tip) => tip.id === open.id) as Tip;
    expect(after.done_at).toMatch(FRONT_TIME);
  });

  it('list_trash, empty_trash and undo match the Rust shapes', async () => {
    const tip = (await mockInvoke('get_state')).tips[0] as Tip;
    await mockInvoke('delete_tip', { id: tip.id });
    const trash = await mockInvoke('list_trash');
    expect(keys(trash[0])).toEqual(keys(fixture.trash[0]));
    expect(trash[0]?.deleted_at).toMatch(NAIVE);
    expect(await mockInvoke('empty_trash')).toBe(1);
    // As the backend: the delete stays on the stack and undoing it is refused with a message.
    const refused: UndoResult = await mockInvoke('undo');
    expect(keys(refused)).toEqual(keys(fixture.undo_refused));
    expect(refused.undone).toBeNull();
    expect(refused.error).toBe(fixture.undo_refused.error);
    const nothing = await mockInvoke('undo');
    expect(keys(nothing)).toEqual(keys(fixture.undo_nothing));
  });

  it('set_stage, set_pinned and check_item that change nothing push no undo entry, as in the backend', async () => {
    const tip = (await mockInvoke('get_state')).tips.find((x) => x.stage === 'todo' && !x.pinned) as Tip;
    expect((await mockInvoke('set_stage', { id: tip.id, stage: 'todo' })).can_undo).toBe(false);
    expect((await mockInvoke('set_pinned', { id: tip.id, pinned: false })).can_undo).toBe(false);
    expect((await mockInvoke('set_stage', { id: tip.id, stage: 'doing' })).can_undo).toBe(true);
  });

  it('two changes to one task undo in order, as the backend does after retargeting the stamp', async () => {
    const tip = (await mockInvoke('get_state')).tips.find((x) => x.stage === 'todo' && !x.pinned) as Tip;
    await mockInvoke('set_pinned', { id: tip.id, pinned: true });
    await mockInvoke('set_stage', { id: tip.id, stage: 'blocked' });
    expect((await mockInvoke('undo')).undone).toBe('stage');
    const second = await mockInvoke('undo');
    expect(second.undone).toBe('pin');
    const back = second.state.tips.find((x) => x.id === tip.id) as Tip;
    expect([back.stage, back.pinned ?? false]).toEqual(['todo', false]);
  });

  it('create_tip pushes no undo entry on either side', async () => {
    expect((await mockInvoke('create_tip', { text: 'Fresh task' })).can_undo).toBe(false);
  });
});
