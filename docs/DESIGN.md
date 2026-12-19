# Vindictive: design

Vindictive is a desktop task app. It answers "what now?" for one person, keeps
every task as a plain Markdown file in a folder they own, and gets out of the
way. This document is the contract for the interface: the principles first,
then the visual system, **Graphite**, that carries them out. Components use the
tokens in `src/styles/tokens.css` and nothing else.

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
3. **Edit in place, no forms, no Save.** Click a title to rename it, click the
   due chip for a date popover, use small pickers for priority, tags and type,
   edit notes directly in the detail panel. Every change saves itself through
   the conflict-safe write; keys you did not touch stay byte-identical. Rare
   fields live under "More". A new task comes from the capture bar; Enter adds
   it and keeps focus.
4. **Undo instead of "are you sure".** Done, delete, snooze, reschedule, stage
   and pin act at once and show a toast "… · Undo" for about six seconds; Ctrl+Z
   walks back the session's stack. Delete moves the file to `.trash/`. The only
   confirm dialog is emptying the trash.
5. **The app answers "what now?".** Today is home: the day summary, then the
   Next-up countdown, then Overdue with one-click "Reschedule to today" and
   Today. Empty states suggest the next move with a button. Drag a row onto a
   day in the week ledger to reschedule it.
6. **Instant and calm.** Changes show immediately and roll back with a plain
   message if the write fails. Sync is invisible while healthy and becomes a
   banner with a fix when it is not. Completing a task is a short stamp. No
   toast for what the user can already see.
7. **Discoverable first, fast second.** Every action has a visible control
   whose tooltip names its shortcut. Right-click offers the same actions as the
   hover strip. `Ctrl+K` opens a command palette. `?` shows a sheet built from
   the same table the key handler reads.
8. **Human time and words.** "Tomorrow 10:00", "in 3 days", "2 days ago", a
   real date beyond a week, in English and Chinese. Capture shows what it
   recognised as removable chips; anything ambiguous stays in the title.
9. **One row, one set of gestures everywhere.** The same task row and the same
   click, drag, right-click and keys in every view.
10. **First run feels like an app.** No setup questions; an empty app shows a
    dismissible welcome card.
11. **Accessible by construction.** Full keyboard reach, visible focus, roles
    and labels, AA contrast in both themes (enforced by a test), hit targets of
    at least 28 px, and `prefers-reduced-motion` respected.

## Graphite: the idea

Vindictive keeps score against your deadlines, so it looks like an instrument:
graphite and paper neutrals, DIN-style lettering, square ticks and hairlines.
Three rules give it its character.

1. **Colour means time.** The only hues are the urgency ramp (overdue,
   critical, soon, later), success, and Clawd. Everything else is ink on
   graphite or paper. There is no brand accent: selection and the primary
   button are an **ink inversion** (text-coloured fill, background-coloured
   label). Priority, stage, type, tags and links are ink, told apart by glyph,
   weight or underline, never by hue.
2. **The tick is the unit.** A small square is the one motif, echoing Clawd's
   pixels and the mark: square tickboxes, one tick per checklist item, one tick
   per task in the week ledger, a tick inside the stage chip, square-capped
   icons. No circles, no pills, no rings.
3. **Crisp, flat, quiet.** Radii 2 / 4 / 6 px (control / row / panel), 1 px
   hairlines, no shadow except on floating layers. Structure comes from
   alignment and whitespace, not from cards.

The largest thing on screen is how much time you have left.

## Layout

```
+-------------+-------------------------------------------------+
| V VINDICTIVE| [ Search or run a command  Ctrl+K ]       [gear]|  top bar, 56 px
+-------------+-------------------------------------------------+
| ▣ Today  2 5|  Friday, December 18                 | detail   |
|   Upcoming 6|  2 overdue · 3 today · 1 done        | panel    |
|   Inbox    4|  NEXT UP                             | (opens   |
|   ...       |  [ 17 h ][ title, note, meta,       ]|  on the  |
|-------------|  [ LATE ][ next step  ■□□ 1/3       ]|  right)  |
| 10:38   23° |  Tasks 5 tasks       search  filters |          |
| Clawd       |  OVERDUE 2              Reschedule   |          |
|-------------|  □ Row ........ ■□□  High  3 days ago|          |
| WEEK 51 ‹ › |  TODAY 3                             |          |
| M 14        |  □ Row ......  [■ IN PROGRESS]  meta |          |
| T 15 ■     1|                                      |          |
| F 18 ■■■   3|  [ + Add a task ...           Add ]  |          |
+-------------+-------------------------------------------------+
```

- **Sidebar** (300 px): the mark; the view list (icon, name, count in display
  numerals; Today's overdue count on an overdue-hue square; the current view
  ink-inverted); clock, date, weather and Clawd; the week ledger. Hairlines
  separate the parts.
- **Top bar**: a visible search field (opens the palette) and Settings. The
  view title lives in the page, not the bar.
- Only the list scrolls. The heading and the capture bar stay put; the sidebar
  scrolls on its own.
- Detail opens as a right-hand panel (400 px), a full-width overlay below
  600 px.
- Responsive: 900 px and up shows everything; 600 to 900 px folds the sidebar
  behind a toggle and brings back the icon tabs (keys 1 to 9, the current one
  ink-inverted); below 600 px the tabs go edge to edge and gutters shrink to
  12 px. Checked at 300, 620, 960 and 1400 px, in both densities and in widget
  mode.

## Tokens

### Type

| Token | Value | Use |
| --- | --- | --- |
| `--font` | Segoe UI Variable, system-ui, Microsoft YaHei UI, PingFang SC | body and controls |
| `--font-display` | Bahnschrift, DIN Alternate, Segoe UI Variable Display, then the CJK sans | headings, the countdown, clock, dates, counts, micro-labels |
| `--display-stretch` | 87.5 % | headings run semi-condensed (WebView2 snaps Bahnschrift to its named widths) |
| `--font-mono` | Cascadia Mono, Consolas | kbd and code only |
| `--fs-12 … --fs-32` | 12, 13, 15, 17, 22, 32 px | 15 is body, 12 the floor |
| `--fs-48` | 48 px | the Next-up countdown numerals only |
| `--w-regular / medium / bold` | 400 / 600 / 700 | headings are 600 |

No serif anywhere, no web font: Bahnschrift ships with Windows, and every
stack falls through to the system sans. Counts, dates and times use tabular
numerals (`.num`, `.display`). A **micro-label** (`.eyebrow`) is 12 px display
capitals with 0.08 em tracking in `--text-faint`: section heads, board columns,
the ledger header, "NEXT UP", "NEXT STEP", calendar weekdays, the stage chip.

### Spacing and shape

The 4 px scale only: `--sp-1 … --sp-7` = 4, 8, 12, 16, 24, 32, 48. Radii:
`--r-control` 2 px (controls, chips, ticks), `--r-row` 4 px (rows, cards,
menus), `--r-panel` 6 px (panels, dialogs). Borders are 1 px. `--tick` is the
8 px square (6 px inside rows and chips) with `--tick-gap` 3 px. `--hit` is
the 28 px minimum hit target. Rows are `--row-h` 44 px, 36 px when compact.

### Colour

| Token | Dark "graphite" | Light "paper" | Role |
| --- | --- | --- | --- |
| `--bg` / `--surface` / `--surface-raised` | #121416 / #181b1e / #202428 | #f1f2f0 / #f8f8f6 / #ffffff | three surface levels by tone |
| `--border` / `--border-strong` | #2a2f34 / #414850 | #dcdedb / #b9bdb8 | hairlines; strong for controls |
| `--text` / `--text-muted` / `--text-faint` | #e8eaec / #aab1b8 / #8a929a | #16191b / #4c5357 / #60676b | ink: body, secondary, meta |
| `--accent-fill` / `--on-accent` | #e8eaec / #121416 | #16191b / #ffffff | the ink inversion: selection, primary button, today |
| `--accent-soft` | #262b30 | #e4e6e3 | hover and selected-row tone, drop targets |
| `--urgency-overdue / critical / soon / later / none` | #f0766a / #f09a4f / #e2b84c / #7fa8d9 / faint | #b3261e / #a4470f / #7d5a00 / #2c5c94 / faint | the only hues: time |
| `--on-urgency` | #121416 | #ffffff | numerals on the countdown fill |
| `--success` | #6fbf7c | #2a6f38 | done |
| `--danger`, `--warning` | the overdue / soon values | | errors, Delete, warnings |
| `--shadow-pop` | | | the one shadow: menus, popovers, palette, toast, sheet |

`--accent` is kept equal to `--text` for the contrast test, but no component
uses it: each former accent use was decided as ink inversion, an ink outline,
or muted ink. `--kind-*` are all `--text-muted`; type is shown by its icon.

Light is designed, not inverted: surfaces get lighter as they rise, and the
hues are deeper so they stay readable on white.

`src/lib/contrast.test.ts` parses `tokens.css` and checks, in both themes:
every text colour and hue on every surface and on `--accent-soft` at AA
(4.5:1); `--on-accent` on the ink fill and on its hover; `--on-urgency` on
every urgency fill; the focus ring, urgency ticks and hollow ticks at 3:1.

## Motifs

- **Ink inversion** is selection: the current view in the sidebar and the
  narrow tabs, the palette's current option, the keyboard-focused menu item,
  a checked segment (Theme, Density, board scope), a pressed property (Pin),
  the primary button, today in the ledger and the calendar.
- **Ink outline** is "the one being shown": the ledger day whose list is open,
  the chosen window mode, a selected calendar chip, a focused field or the
  capture bar.
- **Ink edge**: a 3 px square bar on the left of the selected row or card, on
  `--accent-soft`.
- **The tick**: filled in its hue (or ink), hollow when done. Checklist
  progress is one tick per item up to eight, then a 48 px segmented bar.
- **The urgency edge**: a 3 px left border in the urgency hue (calendar chips).
- **The stamp**: Done fills the square in three stepped frames while it
  settles from 125 % to 100 %, then the title strikes through and the item
  fades.

## Icons

`src/ui/icons.ts`: our own line drawings on a 20 x 20 grid, 1.5 px stroke with
square caps and mitred joins, shown at 16 or 20 px, always `aria-hidden` with
the label on the control. No emoji, no icon dependency. The mark
(`src/ui/brand.ts`, `app-icon.svg`) is a "V" built from ticks with one tick in
the overdue hue. Clawd, the pixel companion, is the one illustration.

## States

Defined once in `src/styles/base.css`:

- `.ctl`: rest (transparent), hover (`--surface-raised`), active (scale 0.97),
  disabled (45 % opacity), selected / pressed (ink inversion).
- `:focus-visible`: a 2 px `--text` ring with a 2 px offset, everywhere.
- `.ctl-primary`: the one ink-filled button a view may show; `.ctl-outline`
  the hairline secondary.
- `.is-dragging` (50 % opacity) and `.is-drop-target` (dashed 2 px ink
  outline, on `--accent-soft` where it is a day or a column).

## Motion

One easing (`--ease`), three lengths: 120 ms hover and press, 180 ms panels
and popovers, 240 ms the stamp and list reflow. Nothing in the task interface
loops. `prefers-reduced-motion: reduce` turns animation and transition off.

## Components

- **Task row** (`ui/row.ts`, styles in `list.css` and `meta.css`): the
  tickbox (border in the urgency hue when overdue or critical, full ink for
  high priority, faint otherwise; click = Done), the title (one line,
  ellipsis), the type icon, checklist ticks (with `n/m` for screen readers),
  the stage chip, then right-aligned meta in fixed columns: reminder / repeat /
  place icons, priority (flag + word, in ink), relative due (in its hue), tags
  in muted ink collapsing to "+n". Under the pointer the meta steps aside for
  the action strip: one hairline row of square buttons (Tomorrow when overdue,
  pin, snooze, date, delete). Right-click opens the same actions as a menu.
- **Day summary** (`ui/summary-line.ts`): "2 overdue · 3 today · 1 done" under
  the Today heading, numerals in their hues, zero parts left out.
- **Next-up countdown** (`ui/next-up.ts`): a flat hairline panel; the left
  block is the time left or late in 48 px display numerals with its unit
  ("17 h", "2 d", "11 w") and LEFT / LATE, filled with the urgency hue. Beside
  it: the title in display type, the first line of notes, meta, and NEXT STEP
  (the first unticked checklist item, tickable in place) with progress ticks
  and "More details". Below 600 px the block becomes a strip across the top.
- **Week ledger** (`ui/sidebar.ts`, `lib/ledger.ts`): "WEEK 51 · DEC 14–20"
  with previous / this week / next, then seven 32 px rows split by hairlines:
  the weekday letter in its own 12 px column, the date in display numerals,
  one load tick per task due that day (urgency hue; done ones hollow; eight,
  then "+n"), and the open count. Today's date block is ink-inverted; the day
  being shown has an ink outline; a day with nothing due drops to faint ink and
  shows no filler. Every row opens that day's list and accepts a dropped task.
- **Capture bar** (`ui/capture-bar.ts`): fixed under the list, `N` focuses it,
  an ink border while focused. Recognised parts show as hairline chips that
  can be removed; the view's default (Today, a day, a tag) is a dashed chip.
  Enter adds and keeps focus.
- **Detail panel** (`detail.css`, `notes.css`): "TASK DETAILS" micro-label with
  the tickbox, the title in display type, hairline property chips (due in its
  hue, priority and stage in ink, Pin ink-inverted when pressed), tags, notes
  (Markdown with square checklist boxes and underlined ink links), figures,
  links, paper block and "More".
- **Board** (`ui/board-view.ts`, `ui/card.ts`): four hairline columns; each
  head is a micro-label, a faint subtitle and the count in display numerals
  over a hairline. Cards are flat hairline boxes built from the row's parts
  (tickbox, two-line title, one meta line with ticks, tags). Selected cards
  carry the ink edge. Drag between columns or `H` / `L`; Alt+Up/Down within.
- **Calendar** (`ui/calendar-view.ts`, `lib/month.ts`): the month name in
  display type, weekdays as micro-labels, Monday-first weeks. A chip is ink
  text on `--surface-raised` with a 3 px urgency edge (success when done) and
  no dot; the time is muted. Today's number is the ledger's ink-inverted block.
  Arrows, PageUp / PageDown and Enter move and open; below 600 px an agenda.
- **Score** (`ui/score-view.ts`, `ui/score-calendar.ts`, `lib/score*.ts`): a
  weekly review. This week's done / on time / late / still overdue in display
  numerals with last week beside them ("↑2 · 5 last week", the delta in ink;
  on time in success, late and overdue in the overdue hue when non-zero). A
  tick calendar of twelve Monday-first weeks: one square per day, hollow for
  none, then `--score-1/2/3` ink for 1, 2 to 3, 4 and more finishes, a 2 px
  overdue outline when something finished late; arrows move one tab stop,
  Enter lists the day's finished tasks as rows below. The on-time streak with
  a strip of fourteen ticks, the oldest overdue task with an urgency edge, and
  the top tags as done ticks (filled) against open ticks (hollow, overdue
  outlined), "+n" past ten. Definitions are in `lib/score.ts`.
- **Command palette** (`ui/palette.ts`): one field over grouped results with
  micro-label group heads; the current option is ink-inverted.
- **Menus and popovers**: hairline-strong border, `--r-row`, the one shadow;
  hover is `--accent-soft`, the keyboard's item is ink-inverted.
- **Toast**: one at a time, above the capture bar, with a hairline Undo button
  that inverts on hover.
- **Settings**: hairline cards of label / control rows; segments invert when
  checked; switches are squares; the window-mode cards use a square marker and
  an ink outline.
- **Empty states and welcome**: a hairline square around the view's icon, a
  display-type title, one sentence and one outline button.

## Do and don't

| Do | Don't |
| --- | --- |
| Use a hue only to say how much time is left (or that it is done) | Colour a tag, a type, a priority or a stage |
| Show selection as ink inversion, "the one shown" as an ink outline | Add a blue (or any) brand accent |
| Draw progress and load as ticks | Use rings, dots, pills or circular controls |
| Separate with a hairline or whitespace | Nest cards in cards, or add shadows to in-flow elements |
| Keep text for screen readers when a glyph carries the meaning (`n/m`) | Rely on a glyph alone |
| Set numerals in the display face with tabular figures | Use a serif or a web font |
| Keep radii at 2 / 4 / 6 px | Round things further, or mix radii in one component |

## Window background

The Tauri window is transparent so the desktop widget can be see-through. In
app mode `html`, `body` and `#app` paint `--bg`; `html[data-mode='widget']`
keeps the transparent page and mixes `--bg` with the opacity setting on
`body`. Surfaces paint layer tokens: `--layer-bg` (the sidebar, transparent in
widget mode), `--layer-surface` (detail, board columns, the calendar grid,
capture bar, settings cards: `--surface` at the same opacity) and
`--cover-bg` / `--cover-surface` for what lies over the scrolling list (the
sticky list header, the drawer, the floating panel), which stay solid. In
widget mode the sticky header is a bordered bar. `src/ui/window-mode.test.ts`
pins all of it.

## UX checks (run on every view)

One focal point; at most one ink-filled button; tickboxes, titles and meta on
shared vertical lines; meta columns aligned row to row; nothing half covered by
a hover layer; titles ellipsised in rows and two lines on cards; tags collapse
to "+n"; designed empty, loading and error states; popovers inside a 300 px
window; only the list scrolls; light theme designed, not inverted; nothing
outside the tick / hairline / ink grammar.

## Bilingual

Every string exists in English and Simplified Chinese (`src/lib/strings-*.ts`,
parity tested). The font stacks fall through to Microsoft YaHei UI / PingFang
SC so Chinese titles never fall back to tofu.
