/**
 * IPC contract between the Tauri (Rust) backend and the web frontend.
 * Mirrors `src-tauri/src/core/tip.rs` and `src-tauri/src/app/state.rs`.
 *
 * All timestamps ending in `_at` are chrono `NaiveDateTime` values serialised
 * as `YYYY-MM-DDTHH:MM:SS` in *local* time with no zone suffix. Treat them as
 * wall-clock time; never call `Date.parse` with a `Z`.
 */

export type Kind = 'task' | 'deadline' | 'note' | 'reading' | 'event';
export type Priority = 'low' | 'normal' | 'high';
export type Status = 'open' | 'done';
export type Urgency = 'none' | 'later' | 'soon' | 'critical' | 'overdue';
export type Dock = 'left' | 'right' | 'free';
export type Theme = 'dark' | 'light' | 'nerv' | 'cobalt' | 'paper';
export type Language = 'en' | 'zh';
/** Board column of an open task; `todo` when the key is absent. Done keeps the stored stage. */
export type Stage = 'todo' | 'doing' | 'blocked';
/** `app`: a normal window. `widget`: the always-on-bottom desktop board with the peek hotkey. */
export type WindowMode = 'app' | 'widget';
export type Density = 'comfortable' | 'compact';
/** What an `undo` call reverted. */
export type UndoKind = 'done' | 'reopen' | 'delete' | 'snooze' | 'edit' | 'stage' | 'pin' | 'check';

export interface Paper {
  title: string;
  authors: string[];
  year?: number;
  venue?: string;
  url?: string;
}

export interface Tip {
  /** File stem, stable id. */
  id: string;
  /** Path inside the tips repository. */
  path: string;
  sha?: string;

  title: string;
  kind: Kind;
  priority: Priority;
  status: Status;
  /** Raw frontmatter strings, kept for display/edit only. */
  due?: string;
  remind?: string[];
  location?: string;
  links?: string[];
  /** Figures (png, jpg, svg, …) relative to the tips directory or absolute URLs. */
  images?: string[];
  tags?: string[];
  repeat?: string;
  /** Optional CSS colour override for the tile. */
  color?: string;
  /** Optional tile size override: `sm`, `md` or `wide`. */
  size?: string;
  /** Manual board position from drag and drop; absent = by score. */
  order?: number;
  arxiv?: string;
  doi?: string;
  paper?: Paper;
  snoozed_until?: string;
  /** When it was done, in the frontmatter form `YYYY-MM-DD HH:MM` (not the `_at` form). */
  done_at?: string;
  created?: string;
  /** Words or phrases to highlight on this tip's tile and body. */
  highlight?: string[];
  /** Pinned: on the board right after the next tip. Absent means false. */
  pinned?: boolean;
  /** Board column, always present in JSON (`todo` when the file has no `stage`). */
  stage: Stage;
  /**
   * Unknown frontmatter keys travel flattened at the top level; one named like
   * a field above (`id: 20240101` from another tool) travels here instead.
   * Display never reads either; the backend puts them back on write.
   */
  shadowed?: Record<string, unknown>;

  /** Markdown body. */
  body: string;

  /** Resolved local timestamps. */
  due_at?: string;
  remind_at: string[];
  snoozed_until_at?: string;
  /** Problems found reading the frontmatter, e.g. a `due` that does not parse. */
  warnings?: string[];
}

export interface Settings {
  /** Absolute path of the folder holding the tip files, normally inside OneDrive. */
  folder: string;
  /** Global shortcut for quick capture, e.g. `Ctrl+Shift+Space`. */
  hotkey: string;
  /** Global shortcut that peeks at the board (lifts it above other windows
   *  when it lives on the bottom layer); blank turns it off. */
  board_hotkey: string;
  dock: Dock;
  always_on_top: boolean;
  /** Keep the board beneath every other window; exclusive with always_on_top. */
  always_on_bottom: boolean;
  autostart: boolean;
  notify_new_tips: boolean;
  theme: Theme;
  /** Grid columns on the board (2..6). */
  columns: number;
  /** UI language. */
  language: Language;
  /** City or place name for the weather panel; empty disables weather. */
  weather_location: string;
  /** Show the clock / date / weather panel above the board. */
  show_panel: boolean;
  /** Command for "Edit" (e.g. `code`); blank = system default app. */
  editor_command: string;
  /** Window height follows the tiles, up to the work area. */
  fit_height: boolean;
  /** Background opacity of the window in percent (20..100); text stays solid. */
  window_opacity: number;
  /** Look for a new release in the background (toast only, never installs). */
  auto_update_check: boolean;
  /** Words or phrases highlighted on every tile and body, in addition to a tip's own `highlight`. */
  highlight_words: string[];
  /** Normal app window (default) or the desktop widget. */
  window_mode: WindowMode;
  /** True until the one-time "now a normal window" notice is dismissed. */
  window_notice: boolean;
  /** List row height: 44 px comfortable, 36 px compact. */
  density: Density;
}

/** The fields of the in-app edit form; see `src-tauri/src/core/edit.rs`. */
export interface TipEdit {
  title: string;
  kind: Kind;
  priority: Priority;
  /** `YYYY-MM-DD` or `YYYY-MM-DD HH:MM`; `null` clears it. */
  due: string | null;
  location: string | null;
  tags: string[];
  /** Each entry an offset (`-1d`, `-2h`) or a datetime; blank entries dropped. */
  remind: string[];
  /** `daily` | `weekdays` | `weekly on mon,thu [at HH:MM]` | `monthly on N` | `yearly on MM-DD`; `null` clears it. */
  repeat: string | null;
  links: string[];
  /** Relative to the tips folder, or an https URL. */
  images: string[];
  /** `#rgb` / `#rrggbb`; `null` clears the override. */
  color: string | null;
  /** `sm` | `md` | `wide`; `null` clears the override. */
  size: string | null;
  /** Words or phrases to highlight for this tip. */
  highlight: string[];
  /** Markdown body. */
  body: string;
}

/** Current conditions, fetched by the backend from Open-Meteo. */
export interface Weather {
  /** Resolved place name, e.g. `Tokyo`. */
  location: string;
  temperature_c: number;
  high_c?: number;
  low_c?: number;
  humidity?: number;
  wind_kmh?: number;
  /** WMO weather interpretation code (0..99). */
  code: number;
  is_day: boolean;
  /** Naive local timestamp of the fetch. */
  fetched_at: string;
}

export interface BoardState {
  /** Every tip including done ones, already ordered by the backend
   *  (highest score first). The frontend hides done tips unless asked. */
  tips: Tip[];
  /** Id of the tip to highlight as "next up". */
  next_up?: string;
  last_sync?: string;
  sync_error?: string;
  settings: Settings;
  /** Backend local time at the moment the state was produced. */
  now: string;
  /** The session undo stack has an entry. */
  can_undo: boolean;
}

/** A task in `<folder>/.trash/`. */
export interface TrashItem {
  /** File name inside `.trash/`; the key for `restore_tip`. */
  name: string;
  title: string;
  /** Naive local timestamp of the deletion. */
  deleted_at: string;
}

export interface UndoResult {
  state: BoardState;
  /** What was undone; `null` when the stack was empty. */
  undone: UndoKind | null;
  /** Plain message when the undo was refused (the file changed since). */
  error?: string;
}

/**
 * Tauri command names and signatures. Every mutating command returns the new
 * `BoardState`; the backend also emits `board-updated` with the same payload
 * so all windows stay in sync.
 */
export interface Commands {
  get_state: () => BoardState;
  sync_now: () => BoardState;
  mark_done: (args: { id: string }) => BoardState;
  reopen: (args: { id: string }) => BoardState;
  snooze: (args: { id: string; minutes: number }) => BoardState;
  /** Move the tip's file to `.trash/` (undoable). */
  delete_tip: (args: { id: string }) => BoardState;
  /** Move an open task to a board column. */
  set_stage: (args: { id: string; stage: Stage }) => BoardState;
  /** Revert the newest entry of the session undo stack. */
  undo: () => UndoResult;
  /** Tasks in `.trash/`, newest first. */
  list_trash: () => TrashItem[];
  /** Move a trashed task back (a name clash gets a unique name). */
  restore_tip: (args: { name: string }) => BoardState;
  /** Delete everything in `.trash/`; returns how many files went. */
  empty_trash: () => number;
  /** The one-time window-mode notice was read. */
  dismiss_window_notice: () => Settings;
  /** Save the in-app edit form. `base` is the `sha` the form was opened on;
   *  if the file changed since, the save fails as a conflict. */
  update_tip: (args: { id: string; base: string | null; edit: TipEdit }) => BoardState;
  /** Open the tip's file in the external editor. Returns the path. */
  edit_local: (args: { id: string }) => string;
  /** Show the tip's file selected in Explorer. */
  reveal_tip: (args: { id: string }) => void;
  /** Open the tips folder in Explorer. */
  open_folder: () => void;
  /** Folder picker; `null` when cancelled. */
  pick_folder: () => string | null;
  /** Set (`#rrggbb`) or clear (`null`) the tile colour override. */
  set_color: (args: { id: string; color: string | null }) => BoardState;
  /** Set (`sm` | `md` | `wide`) or clear (`null`) the tile size override. */
  set_size: (args: { id: string; size: string | null }) => BoardState;
  /** Set or clear (`null`) the manual board position. */
  set_order: (args: { id: string; order: number | null }) => BoardState;
  /** Pin or unpin: a pinned tile sorts right after the next tip. */
  set_pinned: (args: { id: string; pinned: boolean }) => BoardState;
  /** Tick (`done`) or untick task-list item `n` (from 1) of the body. `base` is
   *  the `sha` the view showed; only that one character of the file changes. */
  check_item: (args: { id: string; base: string | null; n: number; done: boolean }) => BoardState;
  /** Resize the window to `height` logical px (clamped to the work area). */
  fit_window: (args: { height: number }) => void;
  /** Quick-capture line, see `core/capture.rs` for the syntax. */
  create_tip: (args: { text: string }) => BoardState;
  /** Create a tip from the full form. An empty body gets the kind's template body;
   *  the commented key reference is never written for form-created tips. */
  create_tip_full: (args: { edit: TipEdit }) => BoardState;
  save_settings: (args: { settings: Settings }) => BoardState;
  /** Resolve an image reference (relative to the tips folder, or an http URL)
   *  to something an `<img>` can display: a data URL or the URL itself. */
  fetch_image: (args: { path: string }) => string;
  /** Fetch arXiv / Crossref metadata into `paper`. */
  enrich_tip: (args: { id: string }) => BoardState;
  /** Current weather for `settings.weather_location`; `null` when unset. Cached ~20 min. */
  fetch_weather: () => Weather | null;
  show_capture: () => void;
  hide_capture: () => void;
  /** Move the board to a screen edge or leave it free. */
  dock_window: (args: { dock: Dock }) => void;
  /** Append a line from the UI to the app log file. */
  frontend_log: (args: { level: 'error' | 'warn' | 'info'; message: string }) => void;
  quit: () => void;
}

/** Events emitted by the backend. */
export interface Events {
  /** Fired after every state change. */
  'board-updated': BoardState;
  /** Fired when the capture window is shown; focus the input. */
  'capture-shown': null;
  /** Fired by the tray menu; the main window should open the settings overlay. */
  'open-settings': null;
  /** Fired just before the app itself resizes or moves the board; logical px. */
  'app-sized': { width: number; height: number };
}

export const WINDOW_MAIN = 'main';
export const WINDOW_CAPTURE = 'capture';
