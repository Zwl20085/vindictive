# Vindictive: design

Vindictive is a desktop task app. It answers "what now?" for one person, keeps
every task as a plain Markdown file in a folder they own, and gets out of the
way. This document is the contract for the interface: the principles first,
then the system that carries them out. Components use the tokens in
`src/styles/tokens.css` and nothing else.

## Interaction principles

1. **Tasks, not files.** The interface says "task" (任务). "Tip", "frontmatter",
   "file", "folder" and "rescan" appear only in Settings > Data and in the docs
   for people who edit files by hand. "Open in editor" and "Show in folder" live
   in an overflow menu. Kind is a quiet "type". Errors speak plainly and offer
   one action. File format, ids, CLI commands and JSON keys never change
   (additions only).
2. **A real app window by default.** A framed, resizable window with a taskbar
   button that opens in front and remembers where it was. The always-on-bottom
   desktop widget is an option in Settings; the peek hotkey only applies there.
   Existing installs move to app mode once, are told once, and can switch back
   in one click.
3. **Edit in place, no forms, no Save.** Click a title to rename it, click the
   due chip for a date popover, use small pickers for priority, tags and type,
   edit notes directly in the detail panel (rendered when not focused). Every
   change saves itself (text after a short pause, pickers at once) through the
   conflict-safe write; keys you did not touch stay byte-identical. Rare fields
   live under "More". A new task comes from the capture bar; Enter adds it and
   keeps focus.
4. **Undo instead of "are you sure".** Done, delete, snooze, reschedule, stage
   and pin act at once and show a toast "… · Undo" for about six seconds; Ctrl+Z
   walks back the session's stack. Delete moves the file to `.trash/`. The only
   confirm dialog is emptying the trash.
5. **The app answers "what now?".** Today is home, with the Next-up card on
   top. Overdue tasks get one-click "Reschedule to today" (section) and
   "Tomorrow" (row). Empty states suggest the next move with a button. Drag a
   row onto a day in the sidebar to reschedule it.
6. **Instant and calm.** Changes show immediately and roll back with a plain
   message if the write fails. Sync is invisible while healthy and becomes a
   banner with a fix when it is not. Completing a task is a short strike and
   fade. No toast for what the user can already see.
7. **Discoverable first, fast second.** Every action has a visible control
   whose tooltip names its shortcut. Right-click offers the same actions as the
   hover strip. `Ctrl+K` opens a command palette (tasks, views, actions). `?`
   shows a sheet built from the same table the key handler reads, and the
   palette names its keys from that table too.
8. **Human time and words.** Dates read "Tomorrow 10:00", "in 3 days",
   "2 days ago", and become a real date beyond a week, in English and Chinese.
   Capture recognises its parts and shows them as removable chips; anything
   ambiguous stays in the title.
9. **One row, one set of gestures everywhere.** The same task row and the same
   click, drag, right-click and keys in every view.
10. **First run feels like an app.** No setup questions; an empty app shows a
    dismissible welcome card.
11. **Accessible by construction.** Full keyboard reach, visible focus, roles
    and labels, AA contrast in both themes (enforced by a test), hit targets of
    at least 28 px, and `prefers-reduced-motion` respected.

## Layout

```
+------------+--------------------------------------------------+
| mark  name |   [today] [upcoming] [inbox] [pin] ...  [gear]   |  top nav, 56 px
+------------+--------------------------------------------------+
| clock      |  Heading (serif)                      | detail   |
| weather    |  subtitle                             | panel    |
| Clawd      |  [Next-up card]                       | (opens   |
|            |  Your day  n tasks   search  filters  |  on the  |
| week strip |  OVERDUE 2                Reschedule  |  right)  |
|            |  o Row ................ meta  meta    |          |
| daily plan |  TODAY 4                              |          |
|  (drop     |  o Row ................ meta  meta    |          |
|  targets)  |  [ + Capture anything ...      Add ]  |          |
+------------+--------------------------------------------------+
```

- Sidebar 300 px: app mark, clock / date / weather / Clawd, the week strip
  (seven days, per-day due count, today marked, prev / next week) and the daily
  plan (each day with "n planned" or "open day"). Rows can be dropped on a day.
- Top nav: icon tabs Today, Upcoming, Inbox, Pinned, Completed, Board,
  Calendar, Tags, keys 1 to 8; Settings at the right. The active tab carries a
  2 px accent underline.
- Only the list scrolls. The heading and the capture bar stay put; the sidebar
  scrolls on its own.
- Detail opens as a right-hand panel (400 px), a full-width overlay below
  600 px.
- Responsive: 900 px and up shows everything; 600 to 900 px folds the sidebar
  behind a toggle; below 600 px the nav becomes compact icons and gutters
  shrink to 12 px. Checked at 300, 620, 960 and 1400 px.

The old mosaic of tiles is retired. `size`, `order` and `color` stay readable
and are preserved on write; `order` drives manual order in lists; `size` has
no interface any more.

## Tokens

### Type

| Token | Value | Use |
| --- | --- | --- |
| `--font` | Segoe UI Variable, system-ui, Microsoft YaHei UI, PingFang SC | all UI |
| `--font-display` | Sitka Display, Georgia, Songti | view headings, Next-up title |
| `--fs-12 … --fs-32` | 12, 13, 15, 17, 22, 32 px | 15 is body, 12 the floor |
| `--w-regular / medium / bold` | 400 / 600 / 700 | three weights only |
| `--lh-body / heading` | 1.4 / 1.15 | |

Dates, times and counts use tabular numerals (`.num`).

### Spacing and shape

The 4 px scale only: `--sp-1 … --sp-7` = 4, 8, 12, 16, 24, 32, 48. Gutters are
24 to 32 px on desktop, 12 to 16 px when narrow. Radii: `--r-control` 6 px
(controls, chips), `--r-row` 10 px (rows, cards), `--r-panel` 14 px (panels,
dialogs). Borders are 1 px. `--hit` is the 28 px minimum hit target. Rows are
`--row-h` 44 px, 36 px with Settings > Density > Compact.

### Colour

Semantic tokens, two designed themes (dark default, light). Values are our own,
derived from the earlier Vindictive themes.

| Token | Role |
| --- | --- |
| `--bg`, `--surface`, `--surface-raised` | three surface levels by tone |
| `--border`, `--border-strong` | 1 px lines; strong for controls |
| `--text`, `--text-muted`, `--text-faint` | body, secondary, meta |
| `--accent`, `--accent-fill`, `--on-accent`, `--accent-soft` | links, focus, the one filled button, selection tint |
| `--danger`, `--warning`, `--success` | states |
| `--urgency-overdue / critical / soon / later / none` | due-date colours |
| `--kind-task / deadline / note / reading / event` | type colours |
| `--shadow-pop` | the one shadow: popovers, menus, toasts |

`src/lib/contrast.test.ts` parses `tokens.css` and checks every text and
urgency colour against every surface in both themes for WCAG AA (4.5:1), the
accent fill's label, and the focus ring at 3:1.

Light is designed, not inverted: surfaces get lighter as they rise (bg is the
darkest), and the state colours are deeper so they stay readable on white.

### Icons

`src/ui/icons.ts`: our own line drawings on a 20 x 20 grid, 1.5 px round
stroke, shown at 16 or 20 px, always `aria-hidden` with the label on the
control. No emoji, no unicode glyph icons, no icon dependency. Clawd, the
pixel companion in the sidebar, is the one illustration.

### States

Defined once in `tokens.css`:

- `.ctl`: rest (transparent), hover (`--surface-raised`), active (scale 0.97),
  disabled (45 % opacity), selected / pressed (`--accent-soft` + `--accent`).
- `:focus-visible`: a 2 px `--accent` ring with a 2 px offset, everywhere.
- `.ctl-primary`: the single accent-filled button a view may show.
- `.is-dragging` (50 % opacity) and `.is-drop-target` (dashed accent outline).

### Motion

One easing (`--ease`), three lengths: 120 ms hover and press, 180 ms panels
and popovers, 240 ms completion and list reflow. Nothing in the task interface
loops. `prefers-reduced-motion: reduce` turns animation and transition off.

## Components

- **Task row** (`ui/row.ts`): check ring coloured by urgency then priority
  (click = Done), title (one line, ellipsis, full text in the tooltip and
  panel), checklist `n/m`, then right-aligned meta in fixed columns: priority,
  relative due, reminder, place, tags (collapsing to "+n"). Hover or focus
  shows the action strip: pin, snooze, date, delete. Right-click opens the same
  actions as a menu. Enter opens the panel; drag onto a sidebar day
  reschedules.
- **Next-up card**: serif title, first line of the notes, meta chips, "next
  step" (the first unticked checklist item, tickable in place) with `n/m
  complete` and "More details".
- **Capture bar** (`ui/capture-bar.ts`, `lib/capture-hint.ts`): fixed under
  the list. `n` focuses it; the placeholder suggests plain words ("pay rent
  friday 5pm #home"). Recognised parts show as chips that can be removed: a
  date (relative, "Today 17:00"), a repeat in words ("Every weekday 09:30",
  "每周一", `lib/repeat-words.ts`, its first occurrence in the tooltip), tag,
  priority, place, type. A repeat with no typed date is one chip that takes
  its time with it when removed; a typed date keeps its own chip. The view's
  default (Today's date, a day, a tag) is a dashed chip, dropped when the line
  sets its own date or repeat. Enter adds and keeps focus.
- **Detail panel**: title, due chip with popover (Today, Tomorrow, This
  weekend, Next week, No date, a date and a time), priority, tags, notes
  (Markdown, rendered when not focused), live checklist, figures, links, paper
  block, and "More" (repeat, reminders, links, figures, colour, type, place).
  Autosaves.
- **Board** (`ui/board-view.ts`, `ui/card.ts`, `lib/board.ts`): four columns,
  To do, In progress, Blocked, Done, each a `--surface` panel (`--r-panel`)
  with a title, a one-line subtitle and a count, scrolling on its own. Cards
  are the row's parts stacked (`ui/task-item.ts` holds the ring and the
  gestures both use): ring, title on up to two lines, one meta line
  (priority, relative due, steps, type, extras), tags with "+n". Above the
  columns: the All / Today / This week segmented control and the list header
  (count, search, Filters). Dropping a card on another column is `set_stage`;
  into Done is Done; out of Done is reopen into that column. Dropping on a card
  of the same column orders it just before that card (global `order` keys, so
  the lists agree). `H` / `L` (`Alt+←` / `Alt+→`) move the focused card a
  column and focus follows; `Alt+↑` / `Alt+↓` move it within its column.
  Columns are at least 240 px; the board scrolls sideways when four do not
  fit and stacks them below 600 px. Empty columns say what belongs there.
- **Calendar** (`ui/calendar-view.ts`, `lib/month.ts`): previous / Today /
  next and the month name, then the month in Monday-first weeks (as the week
  strip). Days outside the month sit on `--bg`; today's number is
  `--accent-soft` with `--accent` text. A task is a chip on its due day: a dot
  and time in its tone (urgency when overdue, critical or soon, else its
  type), then the title; three lines per day, the last becoming "+n more".
  Times drop out by container query when cells get narrow. Click a day for
  its list, a chip for the panel; drop a task on a day to reschedule. The grid
  is one tab stop with roving focus: arrows move by day and week, PageUp /
  PageDown by month (`CALENDAR_KEYS` in `ui/shortcuts.ts`, also on the sheet),
  Enter opens the day. Below 600 px an agenda of the month's busy days (task
  rows under day headings) replaces the grid.
- **Command palette** (`ui/palette.ts`, `ui/commands.ts`, `lib/palette.ts`):
  `Ctrl+K` or the search button at the right of the top nav. One field over
  grouped results: Actions (keys from the shortcut table), Views (the tabs
  with their numbers, and Settings), Tasks (open, then done; at most eight).
  Prefix beats word start beats substring beats scattered letters; the group
  holding the best match comes first. Up / Down choose, Enter runs, Esc or a
  click outside closes and focus returns.
- **Toast**: one at a time, bottom centre, about six seconds, with Undo.
- **Popovers and menus**: stay inside a 300 px window, close on Esc and outside
  click, and return focus to their opener.

## Window background

The Tauri window is transparent so the desktop widget can be see-through. In
app mode (and before settings load) `html`, `body` and `#app` paint `--bg`;
`html[data-mode='widget']` keeps the transparent page and mixes `--bg` with the
opacity setting on `body`. Surfaces paint layer tokens instead of the base
colours: `--layer-bg` (the sidebar: transparent in widget mode, so it shows
body's tone), `--layer-surface` (detail, cards, board columns, the calendar
grid, capture bar, banners, settings cards: `--surface` at the same opacity)
and `--cover-bg` / `--cover-surface` for what lies over the scrolling list
(the sticky list header, the sidebar drawer, the floating detail panel),
which stay solid in both modes. In widget mode the sticky header is a
bordered bar on `--cover-surface`. `backdrop-filter` is not used: it does not
blur in the transparent WebView2 window. In app mode every layer token is its
opaque base colour. `src/ui/window-mode.test.ts` pins all of it.

## UX checks (run on every view)

One focal point; at most one accent-filled button visible; rings, titles and
meta on shared vertical lines; meta columns aligned row to row; titles
ellipsised in rows and two lines on cards; tags collapse to "+n"; designed
empty, loading and error states; popovers inside a 300 px window; only the
list scrolls; light theme designed, not inverted.

## Bilingual

Every string exists in English and Simplified Chinese (`src/lib/strings-*.ts`,
parity tested). The font stack falls through to Microsoft YaHei UI / PingFang
SC so Chinese titles never fall back to tofu.
