# Changelog

All notable changes to Vindictive are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) (pre-1.0: a minor
bump may break things). Entries before 0.5.0 were reconstructed from the
conventional-commit history; the version a commit shipped in is the first
`v*` tag that contains it.

## [Unreleased]

## [0.9.0] - 2026-12-19

### Added

- Score, a ninth view (sidebar, narrow tab, key `9`, `#score`, palette and
  cheat sheet): this week's done, on time, late and still overdue against last
  week; a keyboard-reachable 12-week tick calendar with a tooltip, late days
  outlined and the day's finished tasks listed below; the on-time streak; the
  oldest overdue task; done versus open ticks per tag. Computed from the tasks
  the board already carries (a recurring task counts by its latest roll); new
  `--score-1/2/3` ink steps with a 3:1 contrast test in both themes.
- CLI: `summary` (overdue, due today, next 7 days, inbox, pinned, done today,
  broken files and the next tip); `list --due overdue|today|week|none`,
  `--sort board|due|priority|title` and `--limit N`, with `total` in the JSON;
  `add --stdin`; `done`, `reopen` and `delete` take several ids, report each
  one in `data.results` and end with code `partial` if any failed. All
  additive: existing commands, flags, the JSON envelope and exit codes are
  unchanged.
- First close of the app window: when the window comes back from the tray, a
  notice says the app kept running there and how to quit; once ever ("Got it").
- A repeat typed without a date shows its first due as a dashed chip beside
  the repeat chip.
- Development: `?seed=N` seeds the browser mock with N generated tasks
  (development builds only), and the mock carries ten weeks of finished tasks.

### Changed

- Quick capture reads a plain-word date only where a date belongs: in the run
  of phrases that ends the line or the run of strong phrases (`tomorrow`,
  `5pm`, `17:00`, an ISO date) that starts it. A phrase in the middle stays in
  the title (`Fix the 10:30 bug`, `monday blues article`), except a clock time
  right after `at` (`Meet Sam at 17:00 about budget` is due 17:00; `at 5:30`
  is 17:30 there as at the end). A date word that ends a run of four or more
  Title-Cased words stays in the title (`Watch The Day After Tomorrow`);
  three are read (`Call Mom Tomorrow`, and, as a known trade-off, `Read Before
  Midnight`). The TypeScript and Rust parsers stay identical, held to the
  shared vectors.
- Writing a task file patches only the frontmatter keys that changed:
  comments, unknown keys, their order and quoting stay byte for byte, the BOM
  and line endings are kept, and defaults are not injected. A header the
  patcher cannot be sure of is written whole, as before.
- Completing a repeating task keeps its reminders (offsets as written,
  absolute times moved by the same step as `due`) and a date-only due stays
  date-only; a repeating task whose due does not parse is refused with a clear
  error and its file is left alone (CLI code `invalid`).
- Drag reorder in Inbox and Pinned uses board-wide order keys, so a dropped
  task lands just before the target.
- Widget mode: text on see-through parts carries a halo and quiet inks step
  towards full ink as the opacity goes down; hover and selection tint at the
  surface's own opacity. Narrow layouts keep the search button down to 360 px,
  capture chips scroll on one line, and day words in sentences read naturally
  ("Moved to Thursday", "Date removed").
- The app honours `VINDICTIVE_TIPS_DIR` only together with
  `VINDICTIVE_DATA_DIR`, so a value exported for the CLI no longer points the
  installed app at another folder.
- Toolchain: Node 24 for development and CI (`.nvmrc`; `engines` states the
  real floor, Node 22.22.2+ or 24.15+); Vitest 5, @vitest/coverage-v8 5 and
  jsdom 31; the crate declares `rust-version = "1.94"`; the release workflow
  uses tauri-action 1.0.1.

### Fixed

- The detail panel patches in place: typing in a More field keeps focus across
  autosaves, pickers and board updates.
- Autosave saves against the file as it was when editing started, so a change
  another app made meanwhile is refused as a conflict instead of overwritten;
  the text you typed is kept. Done runs once per press.
- Create, trash and restore never replace a file that took the name
  meanwhile.
- Undo runs one at a time, and an entry whose undo failed for a passing reason
  stays on the stack.
- Enter and Space on buttons, chips, links and More's summary inside rows and
  the panel activate them instead of opening the row.
- The palette keeps its keys after a click inside it; Enter that confirms an
  IME word is ignored everywhere; menus close when focus leaves them.

### Security

- Rendered notes cannot navigate the app window: the sanitiser forbids `map`,
  `area` and `form`, an SVG anchor's `xlink:href` is promoted or dropped, and
  the click interceptor catches every `a` and `area`, HTML or SVG.
- A navigation guard keeps the board and capture webviews on the app's own
  pages (and the dev server in debug builds); anything else is refused and
  logged.
- The windows are granted only the permissions the frontend uses (event
  listen/unlisten, window dragging, the debug devtools toggle and the opener
  for http(s) links) instead of `core:default` and `opener:default`; a test
  pins the list to the frontend's imports.
- Network bodies (weather, paper metadata) are capped at 2 MiB and redirects
  stay on the app's own hosts; task files over 4 MiB are listed as broken
  without being read, and broken files are re-read with a back-off.
- `cargo audit` runs with no ignores (the zip 4.x advisories are gone).

### Performance

- Folder scans read and parse changed files several at a time, a file just
  listed skips the full path resolution, board updates move the board instead
  of copying every task, the offline cache is written on the scheduler tick
  instead of on every change, and `next_up` and the board order come from one
  pass. A timing harness (`cargo test -- --ignored`, temp folders only) covers
  2 000 and 10 000 tasks.
- The interface reuses rows, moves the selection mark in place and keeps the
  previous object for every unchanged task. In the real app with 2 000 tasks,
  opening a task takes about 20 ms and a completed task reaches the file about
  120-150 ms after its 240 ms strike-and-fade.

## [0.8.1] - 2026-12-18

### Added

- macOS build for Apple Silicon (macOS 11 or later): each release now carries
  a `.dmg` next to the Windows installers. The Mac app is unsigned, has no
  in-app updater yet (`latest.json` stays the Windows update feed), and widget
  mode has no see-through background. CI builds the `.app` on every push and
  pull request.
- On macOS, where OneDrive sets no environment variable, the default tips
  folder is found under `~/Library/CloudStorage` (a personal `OneDrive-Personal`
  account first), so it syncs with Windows PCs as before.

### Changed

- Dependencies: Tauri 2.13 (crates and the `@tauri-apps/*` npm packages
  together; tauri-plugin-updater 2.14.1), Vite 8, TypeScript 7.1, roxmltree
  0.21, base64 0.23 and log 0.4.35; CI uses actions/checkout 7 and
  actions/setup-node 7.

### Security

- tauri-plugin-updater 2.14.1 moves to zip 9, which clears RUSTSEC-2026-0545
  and RUSTSEC-2026-0548 (zip 4.x AES authentication and stream-reader entry
  names) from `cargo audit`.

## [0.8.0] - 2026-12-18

Vindictive becomes a task app. The interface is rebuilt around eleven
interaction principles (docs/DESIGN.md): tasks, not files; a real app window;
edit in place; undo instead of "are you sure"; the app answers "what now?".
The file format, ids, CLI commands and JSON keys are unchanged apart from
additions.

### Added

- App shell: a sidebar with the view list (Today, Upcoming, Inbox, Pinned,
  Completed, Board, Calendar and Tags, each with a live count; keys `1`-`8`),
  the clock, weather and Clawd, and the week ledger; a top bar with a visible
  search field (the command palette) and Settings. Below 900 px the sidebar
  folds and compact icon tabs take over.
- Week ledger: seven rows of weekday, date, one load tick per task due that
  day in its urgency colour (done ones hollow, eight then "+n") and the open
  count; today ink-inverted, the day being shown outlined, empty days quiet.
  Each row opens that day's list and takes a dropped task.
- Today is home: a day summary ("2 overdue · 3 today · 1 done") under the
  date; the Next-up countdown, whose left block is the time left or late in
  large numerals on the urgency colour, beside the task, its first line of
  notes and the next checklist step, tickable in place; Overdue and Today
  sections with "Reschedule to today" and a per-row "Tomorrow". Upcoming groups
  by day, Completed by the day things were done; a list per day and per tag.
- One task row everywhere: a square tickbox in the urgency colour (Done is a
  short stepped stamp, then a strike and fade), title, checklist progress as
  ticks, the stage as a small label chip, aligned meta columns (reminder,
  repeat, place, priority, relative due, tags collapsing to "+n"), a hover
  action strip and the same actions on right-click.
- Detail panel on the right, edited in place and saved automatically: title,
  due popover (Today, Tomorrow, This weekend, Next week, No date, date and
  time), priority, stage, pin, tags, Markdown notes with a live checklist,
  figures, links, the paper block and "More" for rare fields.
- Board: To do, In progress, Blocked and Done columns with counts, cards built
  from the same parts as the row, and an All / Today / This week switch beside
  the search. Drag a card to another column (into Done completes it; out of
  Done reopens it into that column), or press `H` / `L` (`Alt+←` / `Alt+→`);
  drop it on a card of its own column, or press `Alt+↑` / `Alt+↓`, to order
  it. Every move has an Undo toast. Columns scroll sideways in a narrow window
  and stack below 600 px.
- Calendar: the month in Monday-first weeks with each task as a chip on its due
  day with a 3 px edge in its urgency colour, "+n more" on full days, today marked and
  previous / next / Today controls. Click a day for its list, a chip for the
  panel; drop a task on a day to reschedule it (with Undo). Arrow keys move
  between days, PageUp / PageDown change month, Enter opens the day. Narrow
  windows get an agenda instead of the grid.
- `Ctrl+K` command palette (also the search button in the top nav): find a
  task and open it, jump to a view, or run an action (new task, reschedule
  overdue to today, undo, switch theme or density, settings, shortcuts). It is
  built from the same shortcut table as the tooltips and the `?` sheet.
- Session undo for done, reopen, delete, snooze, edits, column moves, pin and
  checklist ticks: every action shows a toast with Undo and `Ctrl+Z` walks
  back the session (at least 20 steps). Undo writes the previous text back
  only if the file is still the version the action wrote, and otherwise says
  so plainly and leaves it alone.
- Delete moves the task to a synced `.trash/` folder inside the tasks folder,
  with a `<name>.deleted` sidecar holding the deletion time; restore is
  byte-identical (a name clash gets a unique name) and entries are purged
  30 days after deletion. Settings > Data > Recently deleted lists them with
  Restore and Empty trash (the app's only confirmation).
- Board columns are the `stage` key: `stage: todo | doing | blocked` in the
  file (omitted means `todo`, written only otherwise; done keeps it so reopen
  returns there; a recurring task that rolls forward goes back to To do),
  shown as a label chip and picked from the row menu or the panel. CLI:
  `vindictive-cli stage <id> <stage>` and `list --stage`; `list --json`
  exposes `stage`.
- CLI: `vindictive-cli trash` lists the trash, `trash --empty` empties it and
  `restore <name>` brings a task back.
- `density` setting: Compact gives 36 px rows instead of 44 px.
- `VINDICTIVE_TIPS_DIR` and `VINDICTIVE_DATA_DIR` point a run of the app at
  other folders (tests, screenshots); a run with a data folder override never
  touches the Windows autostart entry. See docs/DATA-LOCATIONS.md.
- Plain-word capture, English and Chinese: `pay rent friday 5pm`, `tomorrow
  at 9am`, `next week`, `in 3 days`, `dec 24`, `明天下午3点`, `下周五`, and
  repeats (`every weekday at 9:30`, `every monday`, `every month on the 15th`,
  `每天早上8点`, `每周一`, `每月15号`) written to `repeat`; `p1` / `p2` / `p3`
  and `!!` for priority. Ambiguous words stay in the title; quotes or a
  leading `\` keep a word as written. The Rust parser and the capture bar's
  TypeScript mirror are held to one shared set of cases
  (`src/lib/capture-vectors.json`). Rules in docs/TIP-FORMAT.md.
- Capture bar under the list with live, removable chips (date, repeat in
  words such as "Every weekday 09:30" / "每个工作日 09:30", tag, priority,
  place, type) and a view default (Today adds today, a day view that day, a
  tag view its tag) that a typed date or repeat replaces; Enter keeps focus.
  "Added to Inbox" when the new task lands in another view.
- Drag a row onto a day in the week ledger to reschedule it, keeping its time;
  drag within Inbox or Pinned to reorder.
- Stages: `stage: todo | doing | blocked` in the file, shown as a label chip
  and picked from the row menu or the panel.
- Relative dates in English and Chinese: "Tomorrow 10:00", "in 3 days",
  "2 days ago", then the real date.
- Designed empty, loading and error states, each with a next move, and a
  dismissible welcome card on an empty app.
- Settings as a page that saves as you change it: theme, density (Compact
  36 px rows), language, window mode, capture hotkey, highlight words, clock
  and weather, startup, and a Data section (folder, rescan, editor, trash).
- Our own visual style, Graphite (docs/DESIGN.md): graphite and paper
  neutrals, DIN-style display lettering (Bahnschrift, no web font), square
  ticks and 1 px hairlines, radii of 2 / 4 / 6 px. Colour means time: the only
  hues are the urgency ramp and success; priority, stage, type and tags are
  ink, and selection is an ink inversion instead of an accent colour. A new
  mark built from ticks, with a regenerated icon set. Semantic tokens for a
  designed dark and light theme, a 4 px spacing scale, one shadow, one easing,
  our own square-capped icon set, and a test that checks AA contrast of every
  text and urgency colour on every surface in both themes.

### Changed

- The window is a normal app window by default, with a taskbar button, opening
  in front and remembering its size and place (`window.json`). The
  always-on-bottom board is now the optional **Desktop widget** mode in
  Settings (`window_mode`); the peek hotkey and the see-through background
  apply only there, and the app window paints an opaque background. Existing
  installs are moved to app mode once and told once (`window_notice`), with a
  one-click switch back.
- The interface says "task" (任务). Files, folders and "tip" appear only in
  Settings > Data. "Open in editor" and "Show in folder" moved to the overflow
  menus.
- Errors are a plain-language banner with one action; the technical detail is
  in its tooltip and the log.
- Older themes (NERV, cobalt, paper) map to the dark or light theme.

### Fixed

- Undoing two changes to the same task in a row was always refused as
  "changed since", because the first undo gave the file a new stamp. The next
  older entry for that file now follows the new stamp when the file is back at
  the version it expects.
- DOMPurify updated to 3.5.1 (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2j).
- Settings > Data > Recently deleted refreshes when a task is deleted while
  Settings is open (from the CLI, another PC or a sync).
- Desktop widget mode at low opacity left the sidebar and the sticky list
  header opaque. Every surface now follows the opacity setting; the sticky
  header, the sidebar drawer and the floating detail panel stay solid so the
  list never reads through them. App mode stays fully opaque.
- The toast no longer wraps "Moved to trash · Undo" in a narrow window, and
  Settings buttons no longer squeeze past their labels.
- The browser build's mock backend keeps `repeat` from a capture line, as the
  app does.
- Lockfiles take PR #18's advisory updates (Cargo: cookie, form_urlencoded,
  quinn-proto, quinn-udp, rustix, serde_json, tokio, url).

### Removed

- The tile mosaic, its colours and sizes, and the big Edit and New forms. The
  `size` key is still read and preserved but has no interface; `order` now
  drives manual order in lists; `color` is set under More.

## [0.7.0] - 2026-12-18

### Added

- Command line: `vindictive-cli.exe`, installed next to the app, with
  `list | next | show | add | edit | done | reopen | snooze | delete | check |
  path` for scripts and AI agents. It works on the tips folder directly (`--dir`,
  `VINDICTIVE_TIPS_DIR`, the app's setting, or the default folder) through the
  same conflict-safe writes as the board, which shows changes on its next
  scan. `--json` prints one `{"ok":…}` object, and exit codes are 0, 1 and 2.
  `check` ticks one task-list item and changes that one character only. See
  docs/CLI.md.
- Search and filter: `/` (or **Search…** in the strip menu) opens a search
  bar that filters tiles live on title, body, tags and location, with chips
  for kind and tag. Esc clears. The NEXT marker still means next overall.
- Live checklists: task-list boxes in the detail view tick and untick the
  item in the file, changing that one character, conflict-safe. Tiles with
  task-list items show `n/m` and a thin progress bar.
- Pin: `pinned: true` (written only when true) puts a tile right after the
  next one without disturbing manual order. Toggle it from the tile menu,
  the detail view, the `p` key or `vindictive-cli pin` / `unpin`.
- Keyboard: `e` edit, `c` complete or reopen, `p` pin and `Delete` (asks
  first) on the focused tile; `?` (or **Keyboard shortcuts** in the strip
  menu) shows every shortcut, from the same table the keys use.

### Changed

- **Show done** lists completed tiles after the open ones, newest first.

### Removed

- Agent tips: `kind: agent`, the `agent` frontmatter map's badges (waiting,
  running, finished, question, failed) and toasts, "Open results", the
  prompt-only form layout and prompt-derived titles, and `>agent` in quick
  capture and the add bar. The agent protocol document is gone with them. A
  file with `kind: agent` still loads, as a task, and is written back as
  `kind: task`; its `agent:` map is kept untouched like any unknown key.
  Cached copies of such tips are re-read from their files before any write.
- Question tips: the `questions/` subfolder is no longer read, so its files
  leave the board (they stay on disk), along with the ❓ badge and the
  "Questions only" filter in the strip menu.

## [0.6.1] - 2026-11-10

### Added

- Question tips: the board also reads `*.md` files directly in the
  `questions/` subfolder of the tips folder, where a Claude session leaves
  questions for you to answer from any device. Such a tile carries a ❓
  badge (read out as "Question") and is `md` by default while open (an
  explicit `size:` wins); the strip menu's
  "Questions only" shows just them. Open, edit, Done and delete work as for
  any tip and write back into `questions/`. A question tip is never an
  agent task, even with `kind: agent`. Its id is `questions/<name>`, so it
  never collides with a main tip of the same file name; `kind: agent` there
  keeps the normal Edit form layout and needs a title. A missing
  `questions/` folder is normal; the board never creates it, and new tips
  still go to the main folder. Boards up to 0.6.0 do not see the folder.
  A `questions/` that cannot be read is reported in the sync dot and its
  tips stay on the board; the main folder still refreshes. The main folder
  and `questions/` each wait for a second scan before an emptied folder
  removes its tips, even while the other one still lists files.
- Agent tips need only the prompt: choosing *Agent* in the new-tip or Edit
  form shows one large Prompt field with a hint, folds away the fields an
  agent task does not use (due, location, tags, reminders, repeat, links,
  figures; "Show all fields" brings them back, and a field with a value is
  never folded), and makes the title optional: left empty, it is derived
  from the first line of the prompt (Markdown markers removed, at most 60
  characters at a word boundary, then `…`). The body is the prompt as typed.

### Changed

- Quick capture `>agent <text>` now makes the text the body (the agent's
  prompt) and derives the title from it, instead of a title with an empty
  body. A short prompt is therefore both the title and the body (the agent
  is given both); this is intended. Ctrl+Enter in the add bar opens the form with the text as the prompt.
- The add shortcut (`n`, `+`, Insert) clears the "Questions only" filter, so
  the new tip is not hidden.

## [0.6.0] - 2026-11-09

### Added

- Agent tips (protocol v1, `docs/AGENT-PROTOCOL.md`): `kind: agent` is a
  task for an AI agent that Claude Graph runs and writes back. The tile and
  the detail view show 🕓 waiting, ⚙ running, ⭐ finished, ❓ a question or
  ⚠ failed, derived from `agent.state` and a hash of the body; typing in
  the body re-queues it. "Open results" opens the run's folder under
  `agent/` in the tips folder (folders only, never files). A toast when a
  synced agent tip turns ⭐ or ❓. `>agent` in quick capture and the add bar,
  and `agent` in the kind list of the new-tip and Edit forms (no skeleton
  body: the body is the agent's prompt).
- The board never writes the `agent` map and keeps it, unknown sub-keys and
  malformed values included, through every write: the Edit form (which has
  no field for it, and keeps it when the kind changes), Done, reopen,
  snooze, colour, size, drag and paper metadata.

## [0.5.3] - 2026-11-04

0.5.2 was tagged but never published: its release verify job caught a test
that only fails on a fast runner. 0.5.3 is the same code plus that fix.

### Fixed

- A broken tip file fixed with an equal-length edit inside the same
  timestamp tick was never re-read; broken files are now retried every 5 s.

### Fixed

- A peeked (lifted) board sank back under every window as soon as you
  dragged or resized it. It now stays up through drags, resizes, context
  menus and dialogs, and drops only when you switch to another app, press
  the hotkey again, or click the tray icon.
- Bottom-layer boards opened from the tray, Settings… or a second launch
  were shown beneath everything while holding the keyboard.
- Closing a lifted board left it pinned on top.
- Free-docked boards could sit partly off screen.
- A hotkey owned by another app was saved silently; the save is now
  rejected and the old hotkey keeps working.
- The capture bar lost its draft when the hotkey was pressed again or the
  bar hid; it now opens on the monitor under the cursor and keeps the text.
- Arrow keys in a context menu moved the board focus; menus stayed open
  across window hides.
- A height you set by hand was undone by fit-to-height within 30 s.
- The clock panel only dragged from its padding.
- Esc in Settings discarded edits without asking.
- Quick double Alt+Arrow reorders, Ctrl+Enter double submits, stale drag
  state after a mid-drag rescan, Edit… from a tile menu returning to the
  wrong view, and a lightbox left open when its tip vanished.

## [0.5.1] - 2026-11-04

0.5.0 was tagged but never published: its release build failed on a Tauri
plugin version mismatch. 0.5.1 is the same code plus that fix.

### Added

- Full new-tip form: "More…" (or Ctrl+Enter) on the add bar opens the Edit
  form prefilled from the capture line; an empty body gets a short skeleton
  for the tip's kind, and form-created files carry no commented key block.
  arXiv ids and DOIs in the title or links start the metadata lookup as
  quick capture does.
- The Edit form now covers every frontmatter key: remind, repeat, links,
  images, colour (with a picker), size and highlight, under a collapsible
  "More" section. Fields left untouched keep the file's exact text.
- Keyword highlighting: a tip's `highlight:` list and a global "Highlight
  words" setting mark matching words on the tile title and in the detail;
  the body also marks dates, times, `#tags`, URLs and urgency words
  (TODO, ASAP, URGENT, BLOCKED, 紧急…) automatically.
- `npm run bump -- <version>` (`scripts/bump-version.mjs`) sets the version in
  `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and both
  lockfiles in one go.
- CI: `npm audit` (runtime dependencies), `cargo audit`, `clippy
  --all-targets`, and a debug installer build on every pull request.
  Dependabot for npm, Cargo and GitHub Actions.
- Release: refuses to build unless the tag matches all three version fields
  and the tests pass; fails if the release lacks `latest.json` or `.sig`
  files.
- The installer downloads the WebView2 runtime when it is missing.
- Docs: hotkeys, uninstall and Windows-only build notes in SETUP.md; the
  `paper` block and `color` / `size` values in TIP-FORMAT.md; a new example
  tip and the missing `figures/coil-thermal.png`.
- Parse problems in a tip (`due`, `remind`, `repeat`, `snoozed_until`, an
  unquoted `arxiv` id) are listed in the detail view and marked with `!` on
  the tile, instead of being dropped silently.
- Lenient frontmatter: a bare number as `title`, a scalar where a list is
  expected (`remind: 2026-10-14`), and `kind: Task` all parse.
- Missed reminders: a single digest toast lists reminders that fell due while
  the PC was asleep or the app closed (up to 7 days), instead of dropping
  them; a reminder is recorded as fired only once its toast was shown.
- OneDrive conflict copies (`name-DESKTOP-XXXX.md`, `name (1).md`) are
  flagged on the sync square; they stay on the board.
- Weather returns the last good reading while offline and backs off instead
  of retrying every poll; one shared HTTP client for weather and paper
  metadata.
- Keyboard: Up/Down move by a row of tiles, Alt+Arrow reorders, arrow keys and
  Home/End work inside menus, the sync square is a button, focus survives
  the countdown tick and returns to the tile after a detail closes.
- `Esc` on an edited form asks for a second `Esc` within two seconds.
- Unicode titles (Chinese, umlauts) produce real file-name slugs.

### Changed

- Node 20 or later is required to build (Node 18 is end-of-life); `.nvmrc`
  pins 20.
- `@tauri-apps/api` and `@tauri-apps/cli` 2.12.4, `@tauri-apps/plugin-opener`
  2.7.2. Dropped the `@types/dompurify` stub (DOMPurify ships its own types).
- GitHub Actions are pinned to commit SHAs.

### Fixed

- SETUP.md no longer claims that changing the tips folder copies files.
- Text typed in the add bar or the Settings form was wiped by the 30 s
  countdown tick and by every folder sync.
- A `remind` offset such as `-99999999999d` crashed the app at every start
  (release builds abort on panic); all date arithmetic is now checked.
- A briefly empty tips folder (OneDrive remounting) wiped the board and then
  announced every tip as new; an empty listing now needs two consecutive scans
  before it is applied, and bulk arrivals are not announced.
- An RFC 3339 due time with an offset (`08:30+02:00`, `Z`) was read as local
  wall-clock time; it is now converted to the local zone.
- `monthly on 31` skipped months with fewer days; it now falls on the last
  day. `yearly on 02-29` falls on 28 February in common years.
- A failed Done, Snooze or Delete still closed the detail view.
- `Esc` on a context menu also closed the detail view beneath it.
- Markdown links in a tip body navigated the webview instead of opening the
  browser.
- The detail view was rebuilt on every folder sync, resetting scroll, an armed
  Delete and running animations; tiles are now updated in place, keyed by id.
- Focus ring and the NEXT / overdue edges were white on the light and paper
  themes; amber tiles failed WCAG contrast with light text.
- The hidden face of the board remained reachable by Tab and screen readers.
- Edited images were served from a stale cache for the whole session.
- Opening a tip in an external editor blocked the UI until the editor closed.
- The tip cache was written through a shared temp name without fsync; two
  writers could clobber it.
- A capture whose title clashed with an unsynced file on disk failed; the next
  free name is used.
- An invalid time in a capture (`25:99`) aborted the capture with a misleading
  error; it is kept as text.
- `tip.sha` and other doc comments still described the removed GitHub store.

### Security

- DOMPurify 3.4.17 (GHSA-cg2g-xh64-v4q7, GHSA-mrv2-3pqr-j5jr,
  GHSA-c6gr-qvv4-5v3f).
- rustls 0.23.46, rustls-webpki 0.103.16, webpki-roots 1.0.11.
- The external editor is no longer started through `cmd /C` with the file
  path in the command line; paths that `cmd` would expand (`%VAR%`, `&`) are
  refused on the batch-file path.
- Markdown bodies: inline `style`, `data-*` attributes, `srcset`, `http:`,
  protocol-relative and UNC sources are stripped; `https:`, relative and
  `data:` sources load. Ids are namespaced against DOM clobbering.
- Tip file names containing `:` (alternate data streams) and paths that
  resolve outside the tips folder are rejected.
- The front-end capability set is reduced to what the webview calls.
- Tip titles are no longer written to the persistent log.

## [0.4.0] - 2026-10-02

### Added

- Clawd reacts to the board: celebrates a completed tip, frets while
  something is overdue, hums when nothing is open, sleeps at night.
- Edit a tip in the app: title, kind, priority, due, location, tags and
  notes; other frontmatter keys are kept and the file is never renamed.
- Peek hotkey (`Ctrl+Alt+Shift+Space`, or the tray icon) lifts a bottom-layer
  board above other windows.
- Quiet background update check shortly after start and daily, with one
  toast per new version (`auto_update_check`).

## [0.3.3] - 2026-10-02

### Fixed

- The tips folder is loaded on every start.

## [0.3.2] - 2026-10-02

### Added

- **Colour…** in the tile menu.

### Changed

- Only one copy runs; launching it again brings the board to the front.

## [0.3.1] - 2026-10-02

### Added

- Clawd, a pixel-art companion, paces in the clock panel.

### Changed

- New default settings.

## [0.3.0] - 2026-10-01

### Added

- Always-on-bottom window layer, exclusive with always-on-top.
- Self-update from GitHub Releases via the tray (**Check for updates…**).

### Changed

- **Breaking:** tips live in a local folder (by default `%OneDrive%\Vindictive`
  or `Documents\Vindictive`), synced by OneDrive or any file sync tool.
  To migrate, copy the old repo's `tips/` files into the tips folder.

### Removed

- GitHub sync, the GitHub client and the Credential Manager token storage.

### Fixed

- Says when the latest release has no update file instead of blaming the
  network.

## [0.2.0] - 2026-09-30

### Added

- NERV restyle, animations, Chinese UI, figures, clock and weather panel.
- Metro restyle with serif titles, adaptive type, light and dark themes, tile
  actions and a local editor.
- New-tip template, fit-height window, tile colour and size controls.
- Drag and drop tiles to reorder the board.
- 28 tile colours plus a native colour picker; window opacity setting.
- Opens at half the desktop; always-on-top off by default.
- One-click setup for new users.

### Changed

- Neutral placeholder city in mock data, docs and tests.
- CI checks Rust formatting.

### Fixed

- Find VS Code by install path, or through its registry entry, when `code` is
  not on PATH.
- Mouse-wheel scrolling on the board and in the detail view.
- No lost edits, no stale Done, no broken tips; overdue toasts repeat for
  recurring and rescheduled tips.

## [0.1.0] - 2026-09-28

### Added

- First release: an always-on-top tile board synced with GitHub.

[Unreleased]: https://github.com/Zwl20085/vindictive/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/Zwl20085/vindictive/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/Zwl20085/vindictive/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/Zwl20085/vindictive/compare/v0.6.1...v0.8.0
[0.6.1]: https://github.com/Zwl20085/vindictive/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/Zwl20085/vindictive/compare/v0.5.3...v0.6.0
[0.5.3]: https://github.com/Zwl20085/vindictive/compare/v0.5.1...v0.5.3
[0.5.1]: https://github.com/Zwl20085/vindictive/compare/v0.4.0...v0.5.1
[0.4.0]: https://github.com/Zwl20085/vindictive/compare/v0.3.3...v0.4.0
[0.3.3]: https://github.com/Zwl20085/vindictive/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/Zwl20085/vindictive/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/Zwl20085/vindictive/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/Zwl20085/vindictive/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Zwl20085/vindictive/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Zwl20085/vindictive/releases/tag/v0.1.0
