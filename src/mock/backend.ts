/**
 * In-memory stand-in for the Rust backend, used only when the page runs
 * outside Tauri (`npm run dev`, tests). It implements the whole IPC contract
 * of `types.ts`, including the trash, the session undo stack and stages.
 * Every mutation produces new arrays; nothing is mutated in place.
 */
import type { BoardState, Commands, Events, Settings, Tip, TipEdit, TrashItem, UndoKind, Weather } from '../types';
import { setChecklistItem } from '../lib/checklist';
import { MINUTE_MS, parseNaive, toNaive } from '../lib/time';
import { urgencyOf } from '../lib/urgency';
import { SAMPLE_SETTINGS, sampleTips } from './sample-tips';
import { complete, editFields, parseCaptureText, slug, TEMPLATE_BODIES, uniqueName } from './tip-fields';

export { nextOccurrence, parseCaptureText } from './tip-fields';

type CommandName = keyof Commands;
type Listener = (payload: unknown) => void;

const URGENCY_POINTS = { overdue: 1000, critical: 500, soon: 200, later: 50, none: 10 } as const;
const PRIORITY_POINTS = { high: 30, normal: 10, low: 0 } as const;
const KIND_POINTS = { deadline: 5, event: 3, task: 2, reading: 1, note: 0 } as const;
/** The session undo stack keeps at least this many entries (contract: >= 20). */
export const UNDO_DEPTH = 50;

/** A small SVG "plot" so figure rendering can be exercised without a repo. */
const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140" viewBox="0 0 240 140">' +
  '<rect width="240" height="140" fill="#18181b"/>' +
  '<g stroke="#3e3e46" stroke-width="1"><path d="M30 20V120H220"/><path d="M30 95H220M30 70H220M30 45H220" stroke-dasharray="2 4"/></g>' +
  '<polyline fill="none" stroke="#6aa0ec" stroke-width="2" points="30,110 60,96 90,88 120,70 150,62 180,40 210,30"/>' +
  '<polyline fill="none" stroke="#6dbd78" stroke-width="1.5" stroke-dasharray="4 3" points="30,112 60,104 90,98 120,86 150,80 180,64 210,58"/>' +
  '</svg>';
const PLACEHOLDER_IMAGE = 'data:image/svg+xml;utf8,' + encodeURIComponent(PLACEHOLDER_SVG);
const WEATHER_DELAY_MS = 600;
/** Same words as `CHANGED_SINCE` in `src-tauri/src/app/undo.rs`. */
const CHANGED_SINCE = "Can't undo: this task was changed since (in another app or on another PC), so it was left as it is.";

interface Trashed {
  name: string;
  tip: Tip;
  deleted_at: string;
}

/** One undo entry: the task as it was, and the stamp our write left (or the trash name). */
interface UndoEntry {
  kind: UndoKind;
  id: string;
  before: Tip;
  written?: string;
  trashName?: string;
}

interface MockStore {
  tips: Tip[];
  settings: Settings;
  lastSync: string | undefined;
  trash: Trashed[];
  undo: UndoEntry[];
}

function freshStore(): MockStore {
  return { tips: sampleTips(new Date()), settings: SAMPLE_SETTINGS, lastSync: toNaive(new Date()), trash: [], undo: [] };
}

/**
 * Tests: how the mock answers in time. By default every command answers at
 * once and `board-updated` is emitted synchronously; real IPC is neither.
 * `latencyMs` delays each command before it runs; `emitDelayMs` delivers
 * events later; `outOfOrder` delays every other event twice as long, so a
 * newer board can arrive before an older one.
 */
export interface MockTiming {
  latencyMs: number;
  emitDelayMs: number;
  outOfOrder: boolean;
}

const INSTANT: MockTiming = { latencyMs: 0, emitDelayMs: 0, outOfOrder: false };

let store: MockStore = freshStore();
let stamps = 0;
let timing: MockTiming = INSTANT;
let emits = 0;
const listeners = new Map<string, Set<Listener>>();

/** Tests: start again from the sample data (and instant timing). */
export function resetMock(tips?: Tip[]): void {
  store = { ...freshStore(), ...(tips ? { tips } : {}) };
  timing = INSTANT;
  emits = 0;
}

/** Tests: answer late and / or deliver events late or out of order (see `MockTiming`). */
export function setMockTiming(next: Partial<MockTiming>): void {
  timing = { ...timing, ...next };
}

/** How many commands each name received since the last reset of the counter. */
export const mockCalls = new Map<string, number>();

function emit<E extends keyof Events>(event: E, payload: Events[E]): void {
  const deliver = (): void => listeners.get(event)?.forEach((cb) => cb(payload));
  const delay = timing.emitDelayMs * (timing.outOfOrder && ++emits % 2 === 1 ? 2 : 1);
  if (delay > 0) setTimeout(deliver, delay);
  else deliver();
}

export function mockListen<E extends keyof Events>(event: E, cb: (payload: Events[E]) => void): () => void {
  const set = listeners.get(event) ?? new Set<Listener>();
  set.add(cb as Listener);
  listeners.set(event, set);
  return () => set.delete(cb as Listener);
}

function score(tip: Tip, now: Date): number {
  const urgency = urgencyOf(parseNaive(tip.due_at), now);
  return URGENCY_POINTS[urgency] + PRIORITY_POINTS[tip.priority] + KIND_POINTS[tip.kind];
}

function isVisible(tip: Tip, now: Date): boolean {
  const snoozed = parseNaive(tip.snoozed_until_at);
  return tip.status === 'open' && !(snoozed && snoozed > now);
}

/** As `core::nextup::ordered`: the next tip, then pinned ones, then the rest. */
function buildState(): BoardState {
  const now = new Date();
  const byScore = [...store.tips].sort((a, b) => score(b, now) - score(a, now) || a.title.localeCompare(b.title));
  const next = byScore.find((t) => isVisible(t, now));
  const group = (t: Tip): number => (t.id === next?.id ? 0 : t.pinned ? 1 : 2);
  const tips = [...byScore].sort((a, b) => group(a) - group(b));
  return { tips, next_up: next?.id, last_sync: store.lastSync, settings: store.settings, now: toNaive(now), can_undo: store.undo.length > 0 };
}

function update(patch: Partial<MockStore>): BoardState {
  store = { ...store, ...patch };
  const state = buildState();
  emit('board-updated', state);
  return state;
}

function find(id: string): Tip {
  const tip = store.tips.find((t) => t.id === id);
  if (!tip) throw new Error(`no tip with id ${id}`);
  return tip;
}

/** Commands the backend skips when the task is already that way (`set_stage`, `set_pinned`, `check_item`). */
const UNCHANGED_SKIPS: ReadonlySet<UndoKind> = new Set(['stage', 'pin', 'check']);

function pushUndo(entry: UndoEntry): UndoEntry[] {
  return [...store.undo, entry].slice(-UNDO_DEPTH);
}

/** Write one tip through `fn`, give it a new stamp and remember how to undo it. */
function write(id: string, kind: UndoKind, fn: (tip: Tip) => Tip): BoardState {
  const before = find(id);
  const sha = `mock-${++stamps}`;
  const after = { ...fn(before), sha };
  // As the backend: a change that changes nothing writes nothing and pushes no undo entry.
  if (UNCHANGED_SKIPS.has(kind) && JSON.stringify({ ...after, sha: before.sha }) === JSON.stringify(before)) return buildState();
  return update({ tips: store.tips.map((t) => (t.id === id ? after : t)), undo: pushUndo({ kind, id, before, written: sha }) });
}

function checkBase(tip: Tip, base: string | null): void {
  if ((tip.sha ?? null) !== base) throw new Error(`${tip.path} changed on disk since it was loaded; reloaded, please retry`);
}

function createTip(text: string): Tip {
  const parsed = parseCaptureText(text);
  const id = uniqueName(`${toNaive(new Date()).slice(0, 10)}-${slug(parsed.title)}`, new Set(store.tips.map((t) => t.id)));
  return { ...parsed, id, path: `${id}.md`, sha: `mock-${++stamps}`, created: toNaive(new Date()).slice(0, 16).replace('T', ' ') };
}

function createTipFull(edit: TipEdit): Tip {
  const fields = editFields(edit);
  const id = uniqueName(`${toNaive(new Date()).slice(0, 10)}-${slug(fields.title)}`, new Set(store.tips.map((t) => t.id)));
  const body = fields.body.trim() ? fields.body : TEMPLATE_BODIES[fields.kind];
  return { ...fields, body, id, path: `${id}.md`, status: 'open', stage: 'todo', created: toNaive(new Date()).slice(0, 16).replace('T', ' '), sha: `mock-${++stamps}` };
}

function deleteTip(id: string): BoardState {
  const tip = find(id);
  const name = uniqueName(tip.path.split('/').pop() ?? `${id}.md`, new Set(store.trash.map((t) => t.name)));
  const trashed: Trashed = { name, tip, deleted_at: toNaive(new Date()) };
  return update({
    tips: store.tips.filter((t) => t.id !== id),
    trash: [trashed, ...store.trash],
    undo: pushUndo({ kind: 'delete', id, before: tip, trashName: name }),
  });
}

/** Back from the trash; an id already in use gets a unique one. */
function restoreTrashed(name: string): Tip[] {
  const item = store.trash.find((t) => t.name === name);
  if (!item) throw new Error(`nothing called ${name} in the trash`);
  const id = uniqueName(item.tip.id, new Set(store.tips.map((t) => t.id)));
  const tip = { ...item.tip, id, path: id === item.tip.id ? item.tip.path : `${id}.md`, sha: `mock-${++stamps}` };
  store = { ...store, trash: store.trash.filter((t) => t.name !== name) };
  return [tip, ...store.tips];
}

/** Revert the newest entry, refusing when the file changed since our write. */
function undo(): { state: BoardState; undone: UndoKind | null; error?: string } {
  const entry = store.undo[store.undo.length - 1];
  if (!entry) return { state: buildState(), undone: null };
  const rest = store.undo.slice(0, -1);
  if (entry.kind === 'delete') {
    if (!store.trash.some((t) => t.name === entry.trashName)) return { state: update({ undo: rest }), undone: null, error: CHANGED_SINCE };
    const tips = restoreTrashed(entry.trashName ?? '');
    const back = tips.find((t) => t.id === entry.id);
    return { state: update({ tips, undo: retarget(rest, entry, back?.sha) }), undone: 'delete' };
  }
  const current = store.tips.find((t) => t.id === entry.id);
  if (!current || current.sha !== entry.written) return { state: update({ undo: rest }), undone: null, error: CHANGED_SINCE };
  const restored = { ...entry.before, sha: `mock-${++stamps}` };
  return { state: update({ tips: store.tips.map((t) => (t.id === entry.id ? restored : t)), undo: retarget(rest, entry, restored.sha) }), undone: entry.kind };
}

/**
 * As `UndoStack::retarget`: the task is back at the version `undone` was made
 * over, under a fresh stamp, so the next older entry for it that expected the
 * old stamp expects the new one.
 */
function retarget(rest: readonly UndoEntry[], undone: UndoEntry, now: string | undefined): UndoEntry[] {
  const at = rest.map((e) => e.id).lastIndexOf(undone.id);
  const older = rest[at];
  if (!now || !older || older.kind === 'delete' || older.written !== undone.before.sha) return [...rest];
  return rest.map((e, i) => (i === at ? { ...e, written: now } : e));
}

function mockWeather(location: string): Weather {
  const hour = new Date().getHours();
  return { location, temperature_c: 23.4, high_c: 26.1, low_c: 15.7, humidity: 58, wind_kmh: 14, code: 2, is_day: hour >= 6 && hour < 18, fetched_at: toNaive(new Date()) };
}

function trashList(): TrashItem[] {
  return store.trash.map((t) => ({ name: t.name, title: t.tip.title, deleted_at: t.deleted_at }));
}

const handlers: { [K in CommandName]: (args: Parameters<Commands[K]>[0]) => ReturnType<Commands[K]> | Promise<ReturnType<Commands[K]>> } = {
  get_state: () => buildState(),
  sync_now: () => update({ lastSync: toNaive(new Date()) }),
  mark_done: ({ id }) => write(id, 'done', (t) => complete(t, new Date())),
  reopen: ({ id }) => write(id, 'reopen', (t) => ({ ...t, status: 'open', done_at: undefined })),
  snooze: ({ id, minutes }) => {
    const until = toNaive(new Date(Date.now() + minutes * MINUTE_MS));
    return write(id, 'snooze', (t) => ({ ...t, snoozed_until: until, snoozed_until_at: until }));
  },
  set_stage: ({ id, stage }) => {
    if (!['todo', 'doing', 'blocked'].includes(stage)) throw new Error(`unknown stage ${stage}`);
    return write(id, 'stage', (t) => ({ ...t, stage }));
  },
  create_tip: ({ text }) => update({ tips: [createTip(text), ...store.tips] }),
  create_tip_full: ({ edit }) => update({ tips: [createTipFull(edit), ...store.tips] }),
  fit_window: () => undefined,
  set_color: ({ id, color }) => write(id, 'edit', (t) => ({ ...t, color: color ?? undefined })),
  set_order: ({ id, order }) => write(id, 'edit', (t) => ({ ...t, order: order ?? undefined })),
  set_pinned: ({ id, pinned }) => write(id, 'pin', (t) => ({ ...t, pinned: pinned || undefined })),
  check_item: ({ id, base, n, done }) => {
    checkBase(find(id), base);
    return write(id, 'check', (t) => ({ ...t, body: setChecklistItem(t.body, n, done) }));
  },
  update_tip: ({ id, base, edit }) => {
    checkBase(find(id), base);
    return write(id, 'edit', (t) => ({ ...t, ...editFields(edit) }));
  },
  set_size: ({ id, size }) => write(id, 'edit', (t) => ({ ...t, size: size ?? undefined })),
  edit_local: ({ id }) => `${store.settings.folder}\\${find(id).path.replace(/\//g, '\\')}`,
  reveal_tip: ({ id }) => void find(id),
  open_folder: () => undefined,
  pick_folder: () => 'D:\\OneDrive\\Tasks',
  delete_tip: ({ id }) => deleteTip(id),
  undo: () => undo(),
  list_trash: () => trashList(),
  restore_tip: ({ name }) => update({ tips: restoreTrashed(name) }),
  empty_trash: () => {
    const count = store.trash.length;
    // The undo entries stay, as in the backend: undoing such a delete is then refused with a message.
    store = { ...store, trash: [] };
    return count;
  },
  dismiss_window_notice: () => {
    update({ settings: { ...store.settings, window_notice: false } });
    return store.settings;
  },
  frontend_log: ({ level, message }) => {
    if (level === 'error') console.error(`[mock log] ${message}`);
  },
  save_settings: ({ settings }) => update({ settings: { ...settings } }),
  fetch_image: ({ path }) => (/^(https?:|data:)/i.test(path) ? path : PLACEHOLDER_IMAGE),
  enrich_tip: ({ id }) => update({ tips: store.tips.map((t) => (t.id === id ? { ...t } : t)) }),
  fetch_weather: async () => {
    const place = store.settings.weather_location.trim();
    if (!place) return null;
    await new Promise((r) => setTimeout(r, WEATHER_DELAY_MS));
    if (/^(nowhere|error)$/i.test(place)) throw new Error(`no such place: ${place}`);
    return mockWeather(place.charAt(0).toUpperCase() + place.slice(1));
  },
  show_capture: () => undefined,
  hide_capture: () => undefined,
  dock_window: () => undefined,
  quit: () => undefined,
};

export async function mockInvoke<K extends CommandName>(cmd: K, args?: Parameters<Commands[K]>[0]): Promise<ReturnType<Commands[K]>> {
  mockCalls.set(cmd, (mockCalls.get(cmd) ?? 0) + 1);
  if (timing.latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, timing.latencyMs));
  const handler = handlers[cmd] as (a: unknown) => ReturnType<Commands[K]> | Promise<ReturnType<Commands[K]>>;
  return handler(args);
}
