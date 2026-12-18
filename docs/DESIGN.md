# Vindictive — Design Notes

Vindictive is an always-on-top tile board that tells a researcher what to do
next. Tips live as Markdown files in a local folder (typically on OneDrive);
the app rescans the folder every few seconds, renders each as a Windows 8 style
live tile, and raises native Windows toasts at remind times.

## Principles

1. **Glanceable.** The board is read from two metres away in under a second.
   One tile is highlighted as *next up*; everything else is context.
2. **Flat.** Metro, not Fluent. Solid colour blocks, no shadows, no
   gradients, no rounded corners, no borders. The one non-Microsoft thing
   is the typography: titles and the clock are set in a heavy Mincho-like
   serif, an Evangelion title-card gesture. Everything else is Segoe UI.
   Deliberate exceptions: tile edges (next-up, dock side, focus) are drawn
   with `inset` box-shadows, which read as solid strips rather than depth;
   the custom-colour swatch is a `conic-gradient` colour wheel; and the
   ghosted tile figure fades in through a `linear-gradient` mask.
3. **Owned data.** Every tip is a plain `.md` file the user can edit anywhere
   without authentication. The app never invents a format that Obsidian or
   `cat` cannot read.
4. **Quiet.** Toasts fire only at times the user wrote down. Tips that appear
   in the folder from elsewhere (another PC, an editor) produce a single toast.
   Motion happens in response to the user (press, flip, done) or once on
   arrival; nothing loops except the sync dot while reading the folder.
5. **Bilingual.** Every UI string exists in English and Simplified Chinese;
   the font stack falls through to Microsoft YaHei / PingFang so CJK titles
   render without tofu.

## Visual language

| Token            | Value                                   |
| ---------------- | --------------------------------------- |
| UI typeface      | `Segoe UI Variable Text`, `Segoe UI`, `Microsoft YaHei UI`, `PingFang SC`, system-ui |
| Title typeface   | `Sitka Display`, Georgia, `Yu Mincho`, `SimSun`, serif at 700: tile titles, detail title, clock, capture input |
| Weights          | 700 titles, 400 body, 600 for the NEXT label |
| Board background | dark `#111113`, light `#F0EFEC`         |
| Text             | dark `#E8E6E1`, muted `#8F8D88`         |
| Edge (`--edge`)  | next-up left edge, overdue top edge, focus ring. White on dark and cobalt, orange on nerv, dark `#1A1A1D` on light and paper; inside a tile it follows the tile's text colour |
| Tile unit        | `max(64px, (window width - padding - gaps) / columns)`: tiles fill the window |
| Tile sizes       | `sm` 1x1, `md` 2x2, `wide` 4x2          |
| Type scale       | every size is a `clamp()` on `vw` (panel, detail) or `cqh` (inside tiles), so text grows with the window |
| Title fit        | titles start at the `xl` tier (34 % of tile height, 2 lines) and step down to `lg` / default (3 lines) only if they overflow |
| Corner radius    | 0                                       |
| Motion           | see *Motion* below                      |

### Tile colours (NERV palette)

Desaturated on purpose: the board sits on the monitor all day. The original
Metro colours were too loud next to real work.

| Kind / state | Colour    | Reference |
| ------------ | --------- | --------- |
| task         | `#4A3B6B` | EVA-01 purple |
| event        | `#2C5F58` | deep teal |
| note         | `#3A4356` | slate |
| reading      | `#8C4A22` | burnt orange |
| deadline, later    | `#3F6B3A` | EVA-01 green |
| deadline, soon     | `#A87B1F` | amber |
| deadline, critical | `#9E2F2A` | EVA-02 red |
| any, overdue       | `#6E1B2B` with a 1 px orange top edge | |
| done         | `#26272B`, title struck through (only when "show done" is on) | |

A tip may override its colour with the `color` frontmatter key. Text is
`#F2EFE9` or `#1A1A1A`, whichever has the higher WCAG contrast ratio against
the tile (light wins a tie), so amber deadline tiles get dark text.

### Motion

| Moment | Effect |
| ------ | ------ |
| Tiles arrive (first render, new tip) | Metro entrance: slide in 28 px from the right while fading, 360 ms, staggered 30 ms per tile. Tiles already seen do not replay on the 30 s tick. |
| Tile pressed | Metro tilt: the tile leans up to 9 degrees toward the pointer (`--rx` / `--ry` from the press position) at scale 0.97, springs back on release, then the board flips. |
| Board flips | 240 ms `rotateY`; the back face's content slides in from the right. |
| Done pressed | strike-through draws across the title, panel slides out left, then the board flips back. |
| Figure tapped | lightbox fades in over the window (200 ms); Esc / click closes. |
| Menus, capture bar | fade + 6 px slide, 160-200 ms. |
| Syncing | the sync square pulses; weather glyph pulses while loading. |

All easing is Metro's exponential ease-out (`cubic-bezier(0.1, 0.9, 0.2, 1)`).

Everything honours `prefers-reduced-motion`.

### Tile anatomy

```
┌──────────────────────┐
│ ◷ 2d 4h        ▲     │  top row: countdown (deadlines) · kind glyph
│                      │
│                      │
│ Submit ECCE          │  bottom-left: title, 700 weight, up to 3 lines
│ camera-ready         │
└──────────────────────┘
```

- **Size rule.** `wide` when it is next-up; `md` for high priority or
  deadlines within 7 days; `sm` otherwise. Grid uses `grid-auto-flow: dense`.
- **Next-up** tile gets a 2 px white left edge and the label "NEXT" in the
  top row.
- **Countdown** text: `3w`, `5d`, `2d 4h`, `6h`, `45m`, `overdue 2h`
  (Chinese: `3周`, `2天4时`, `已逾期 2时`).
- **Pinned** tiles carry a 6 px solid square in the top row, in the tile's
  ink, and sort right after the next tile.
- **Checklist progress.** A body with task-list items shows `n/m` in the top
  row and a 3 px flat bar along the bottom edge (a 22 % track, the done part
  solid). No rounded ends, no shadow.
- **Figure ghost.** `md` and `wide` tiles show the tip's first `images`
  entry as a monochrome ghost in the right half, screen-blended into the
  tile colour, so a plot is recognisable from across the room.

### Detail view (tile flipped open)

The whole board flips to a single detail panel in the tile's colour:

1. Header block (tile colour): kind, title, countdown or due.
2. Meta rows: location · repeat · tags · snoozed until.
3. Paper block for arXiv / DOI tips: title, authors, venue, year.
4. Figures: every `images` entry as a framed thumbnail (png, jpg, svg, webp,
   gif; relative paths load from the tips folder, URLs load directly). Click
   opens the lightbox.
5. Body: rendered Markdown (sanitised). Task-list boxes are live: a click
   ticks or unticks that one item in the file (one character changes; a file
   changed on disk is a conflict). They stay read-only if the rendered boxes
   do not line up one to one with the items the backend counts. Inline `<svg>` is allowed (scripts,
   handlers, `foreignObject` and `style` are stripped). Body images load only
   from `https:`, relative paths (the tips folder) or `data:` URLs; `http:`,
   protocol-relative (`//host`), UNC paths and `srcset` are stripped. Body
   images also open the lightbox.
   If the frontmatter had problems (a `due` that does not parse, an unquoted
   arXiv id, …), the tip's `warnings` are listed here too.
6. Links list.
7. Actions (flat text buttons): **Done** · **Snooze 1h** · **Tomorrow** ·
   **Edit** · **Pin** / **Unpin** · **Open in editor** · **Show in folder** ·
   **Delete** · **Back**.

**Edit** turns the back face into an edit form in the settings overlay's
visual language: title (required), kind, priority, due date plus an optional
time (blank clears it; a date without a time stays a bare date in the file),
location, tags (space or comma separated) and the Markdown body. `Ctrl+Enter`
saves, `Esc` or **Cancel** returns to where the edit was opened (the detail
view, or the board when it came from a tile's context menu; the board too if
the tip has meanwhile left the folder), and validation errors show inline. With unsaved changes, `Esc` asks for confirmation: a second
`Esc` within 2 s discards them. The backend command `update_tip` validates again
(`core/edit.rs`), keeps every other frontmatter key untouched and never
renames the file (the id is the file name). The form is mounted once: folder
rescans and the countdown tick do not re-render it, so nothing typed is lost.
It remembers the file stamp it was opened on; if the file changed on disk
meanwhile, Save fails with the usual conflict message and the text stays in
the form. Saving again after that is a deliberate overwrite.

### Board chrome

- 20 px top strip, draggable (`data-tauri-drag-region`), contains the sync
  square (green ok, amber reading, red error such as a missing folder) and the
  VINDICTIVE mark; the last scan time shows on hover. The sync square is a
  button: click rescans the folder, right-click or the context-menu key opens
  the strip menu. Right-click on the strip → context menu: **Reload tips folder**,
  **Open tips folder**, **Settings**, **Search…**, **Show done**, **Dock left /
  right / free**, **Keyboard shortcuts**, **Quit**.
- **Search bar** (`/` or **Search…**): a flat strip under the panel like the
  add bar. Text filters live on title, body, tags and location; chips below
  filter by kind and by tag (pressed chip = accent fill). The NEXT marker
  keeps naming the next tip overall, so it may be hidden by a filter. Drag
  and drop is off while filtering. No match: "No tips match". Esc clears the
  text, a second Esc closes the bar.
- **Show done** puts completed tiles after the open ones, newest first; they
  are not reordered by drag and drop, and Done on them reads Reopen.
- **Cheat sheet** (`?` or **Keyboard shortcuts**): a flat overlay listing the
  board shortcuts from the same table the key handler uses (`ui/shortcuts.ts`),
  plus the two global hotkeys from Settings. Any key or click closes it.
- **Panel** (a flat surface block, draggable, `show_panel` setting): clock
  `HH:MM` with small seconds, date line (`2026-09-28 MON` / `2026年9月28日
  周一`), and weather on the right: glyph, temperature, place, high/low and
  description. Between them **Clawd**, a 16×11 pixel-art companion drawn as
  inline SVG rects, reacts to the board with one mood at a time
  (`lib/mood.ts` decides, `data-mood` on the track picks the pose, CSS in
  `styles/clawd.css` does the motion). In priority order:
  - **celebrating** (about 2.5 s after a tip goes from open to done, or a
    recurring tip rolls forward): arms up, eyes squeezed shut, open grin and
    blush, bouncing with squash and stretch while confetti and a heart fly.
    Never on the first board, and not when more than three tips complete in
    one update (a folder reload or another PC). It briefly wakes him at night.
  - **sleeping** (23:00 to 06:00): still, eyes closed, a floating "z".
  - **worried** (an open, un-snoozed tip is overdue): raised brows, lowered
    eyes, a frown, a sweat drop that slides off, quicker pacing and a short
    shiver every few seconds; three or more overdue tips make it a little
    faster.
  - **relaxed** (no open tip left on the board): sits in the middle, smiles
    with blushing cheeks, breathes slowly, blinks lazily and hums a "♪" now
    and then.
  - **walking** (otherwise): paces back and forth (walk, leg shuffle, bob,
    blink).

  Clicking him hops with a heart in every mood except mid-celebration. The
  hover text says what he feels (`Clawd · 2 overdue`, `Clawd · all done`,
  `Clawd · zzz`, in the UI language). He paces across whatever room the
  panel leaves him; on a very narrow panel (under about 220 px of content) he
  steps out, together with the weather glyph and place name, rather than
  overlap the clock or the weather. All motion stops under
  `prefers-reduced-motion`; the poses stay. In the browser preview,
  `?clawd=<mood>` holds a mood for screenshots.
  Weather comes from Open-Meteo through the backend (`fetch_weather`), keyed
  by the `weather_location` setting; blank turns it off. The backend caches
  a result for 20 minutes.
- Right-click on a tile → Done / Reopen, Snooze 1h, Tomorrow, Pin / Unpin, Colour… (a
  swatch grid: Auto, the 28 colours, a custom picker), Edit…, Open in editor,
  Show in folder,
  Delete… (a second menu confirms). The same actions live in the
  detail view; there Delete arms on the first click and fires on the second.
- **Keyboard.** Arrow keys move focus across tiles in display order
  (Left/Right by one, Up/Down by the column count, stopping at the ends);
  `Alt+Arrow` on a focused tile moves it, writing `order` like a drag. On a
  focused tile `e` edits, `c` completes (or reopens a done tile), `p` pins or
  unpins and `Delete` opens the delete confirmation. `/` searches, `?` lists
  every shortcut. The
  face that is flipped away (grid or detail) is `inert`, so Tab never lands
  on hidden controls.
- The last tile on the board is a quiet "+" tile. It (or `n`, `+`, `Insert`)
  opens an inline new-tip bar above the grid with the quick-capture syntax.
  Enter creates the file; Esc closes the bar.
- Themes: `dark`, `light`, `nerv` (near-black, orange edge), `cobalt` (deep
  blue), `paper` (warm off-white). Themes change only the ground, text and
  edge tokens; tile colours are shared.
- **Drag to reorder.** Tiles are HTML5 draggable. Drop on the left half of a
  tile to land before it, the right half to land after, or on empty grid to
  go last. The moved tip gets `order` = midpoint of its new neighbours' sort
  keys (explicit `order`, else backend rank), so only that one file changes.
  Tips without `order` keep following the score ranking around it.
- **Tile section** in the detail view: size chips (Auto / Small / Medium /
  Wide → `size` key), 28 colour swatches and a native colour picker for any
  other hex (→ `color` key). Each pick writes the file immediately.
- **Window opacity** (`window_opacity`, 20–100 %, 50 by default): the webview is
  transparent and every background (ground, strip, panel, faces, tiles,
  action bars) is mixed toward transparent by that amount with
  `color-mix`. Text, glyphs and edges stay fully opaque.
- **Startup size.** The board is sized to half the work area width and the
  full work area height (minus the 12 px edge margin) on every launch, then
  docked and shown. `tauri.conf.json` creates it hidden so the placeholder
  size never flashes.
- **Fit height** (`fit_height`, on by default): after every board render the
  window height is set to strip + panel + grid, clamped to the monitor's
  work area, and the board re-docks. Beyond that the board scrolls with a
  4 px scrollbar. A height the user sets by dragging the window edge is kept
  until the layout changes (number of tiles shown, the view, or the add bar
  opening or closing); then fitting resumes. Resizes the backend makes itself
  (startup sizing, dock, fit, clamp) are announced with an `app-sized` event
  and never count as the user's.
- **Open in editor** (detail view and tile menu) opens the tip's `.md` file
  in your configured editor (`editor_command` setting: `code` by default; blank means
  the system default app for `.md`). The file is watched; when you save it,
  the board rescans and updates within a few seconds.
- **Show in folder** opens the tip's file in Explorer.
- Settings is an overlay in the same window, in three groups: **Tips folder**
  (path, Browse, Open folder); **appearance** (language, theme, columns,
  weather city (Nottingham by default), panel, show done); **window** (capture
  hotkey, peek hotkey, editor command, dock, always on top / always on bottom
  (mutually exclusive; on bottom by default), autostart (on by default),
  notify on new tips, check for updates in the background (on by default)).
  A settings file asking for both layers is repaired on load: on top wins.
  Files from older versions load with the new keys' defaults.
  With unsaved changes, `Esc` asks for confirmation like the edit form: a
  second `Esc` within 2 s discards them. **Back** discards without asking.
- **Hotkeys.** Two global shortcuts, registered independently (one that is
  taken by another app never costs the other) and re-registered when either
  setting changes; they must differ. `hotkey` (default `Ctrl+Shift+Space`)
  opens quick capture. `board_hotkey` (default `Ctrl+Alt+Shift+Space`, blank turns
  it off) **peeks**: a hidden board is shown (and lifted, when it lives on the
  bottom layer); a visible board on the bottom layer is lifted above every
  window and focused, and the next press, or the board losing focus, puts it
  back on the bottom layer (the backend tracks the lift and restores the
  layer from the settings); a normal or always-on-top board is shown or
  hidden. A left click on the tray icon peeks the same way. Lifting takes
  focus first and pins on top last (pinning first does not stick while
  another window is in front), and dropping with the hotkey hands the
  keyboard back to the window that was in front before the lift.
- **Updates.** Tray → **Check for updates…** checks, downloads the signed
  installer, installs and restarts. With `auto_update_check` on, the backend
  also checks quietly 45 s after start and then every 24 h; a newer release
  gets one toast per version per run ("Vindictive X.Y.Z is available ·
  right-click the tray icon → Check for updates"). It never installs by
  itself; no update or no network is only a log line.

### Capture window

Frameless 480×56 bar, centred on the active monitor, dark, one input, hint
text below showing the syntax. `Enter` creates, `Esc` hides. Shown by the
global hotkey (default `Ctrl+Shift+Space`). A draft survives the bar hiding
(losing focus, or the hotkey pressed again): only a successful create or `Esc`
clears it. When the bar is shown again the draft is selected, so typing
replaces it while a click or an arrow key keeps it.

## Data format

See `docs/TIP-FORMAT.md`. One Markdown file per tip in the tips folder.

## Architecture

```
src/                 web frontend (vanilla TypeScript + Vite)
src-tauri/src/core   pure domain logic, unit-tested, no I/O
src-tauri/src/sync   folder watcher, arXiv, Crossref, Open-Meteo
src-tauri/src/app    Tauri state, commands, scheduler, tray, windows
```

The backend owns the truth. Tips are files on disk; the `sync` module rescans
the tips folder every ~3 seconds and notifies the app of changes. Every
mutation (Done, Snooze, colour, order) writes the tip's file immediately and
emits `board-updated` with the new `BoardState`.
