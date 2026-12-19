<h1 align="center">Vindictive</h1>

<p align="center">
  <strong>A desktop task app that answers "what now?". Every task is a Markdown file in a folder you own, synced by OneDrive.</strong>
</p>

<p align="center">
  <a href="https://github.com/Zwl20085/vindictive/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Zwl20085/vindictive/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/Zwl20085/vindictive/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Zwl20085/vindictive?include_prereleases&label=release"></a>
  <a href="LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/license-MIT-2D89EF"></a>
  <img alt="Built with Tauri 2" src="https://img.shields.io/badge/built%20with-Tauri%202-1E7145">
  <img alt="Windows 11" src="https://img.shields.io/badge/Windows-11-00ABA9">
</p>

<p align="center">
  <img src="docs/assets/app-today.png" alt="Vindictive's Today view in the dark Graphite theme: a sidebar with the view list and counts, the clock, weather, Clawd and the week ledger of load ticks; the day summary; the Next-up countdown showing 28 m late in the overdue hue; overdue and today sections of task rows with square tickboxes and checklist ticks; the capture bar at the bottom" width="100%">
</p>

---

## Why

**Deadlines hide in calendars.** A conference abstract due Thursday is one line
among forty. Vindictive opens on Today, puts the one thing to do next on top,
and keeps overdue work in its own red section with a one-click "Reschedule to
today".

**Experiments do not wait for your to-do app.** When the thermal chamber is at
temperature you have one hand free. `Ctrl+Shift+Space`, type a line, Enter.
The task is a Markdown file in your tasks folder two seconds later. It syncs to
your other PCs through OneDrive.

**Reading queues rot.** Paste an arXiv id or a DOI and the task fills itself
with title, authors and year. The queue is a folder of files you can grep,
not a browser tab you will close by accident.

## What it looks like

<p align="center">
  <img src="docs/assets/app-light.png" alt="The Upcoming view in the light Paper theme with the detail panel open on the right: title, due, priority, stage, pin and tags as hairline chips, notes with a square-box checklist, all editable in place" width="100%">
</p>

<p align="center">
  <img src="docs/assets/app-board.png" alt="The Board in the dark theme: To do, In progress, Blocked and Done columns with micro-label heads and counts, flat hairline cards with square tickboxes and checklist ticks, an All / Today / This week switch and search above them" width="49%">
  <img src="docs/assets/app-calendar.png" alt="The Calendar in the light theme: December in Monday-first weeks, each task an ink chip with a 3 px edge in its urgency hue, today's date ink-inverted" width="49%">
</p>

<p align="center">
  <img src="docs/assets/app-score.png" alt="The Score view in the dark theme: this week's done, on time, late and still overdue against last week; a 12-week tick calendar with late days outlined in the overdue hue; the on-time streak; the oldest overdue task; done and open ticks per tag" width="100%">
</p>

A normal app window in our own style, **Graphite**: graphite and paper
neutrals, DIN-style lettering (Bahnschrift, which ships with Windows), square
ticks and hairlines. **Colour means time**: the only hues are the urgency of a
deadline (overdue, critical, soon, later) and done; everything else is ink, and
selection is an ink inversion rather than a brand colour. The sidebar holds the
views with their counts, the clock, weather and Clawd, and the week ledger; the
list is in the middle and the detail panel on the right. Dark and light themes
are both designed (not inverted), with AA contrast checked by a test, and the
whole interface is in English or 简体中文. docs/DESIGN.md has the principles
and the design system.

## Features

- **Today is home.** A day summary ("2 overdue · 3 today · 1 done") sits
  under the date. The Next-up countdown leads with how much time is left, in
  big numerals on the urgency colour ("3 h", "2 d", "17 h late"), then the
  task, its first line of notes and the next checklist step, tickable in place.
  Below it: Overdue and Today, then Upcoming by day, Inbox (no date), Pinned
  and Completed.
- **Navigation in the sidebar.** Today, Upcoming, Inbox, Pinned, Completed,
  Board, Calendar, Tags and Score as a labelled list with live counts (Today's
  overdue count on a red square), keys `1`-`9`. Narrow windows fold the
  sidebar and bring back compact icon tabs.
- **Score: a weekly review.** How you are doing against your deadlines: this
  week's done, on time, late and still overdue against last week; a 12-week
  tick calendar (keyboard-reachable, late days outlined, the day's finished
  tasks listed below); the on-time streak; the oldest overdue task; and done
  versus open per tag. It is worked out from the tasks themselves, so there
  is nothing to log (key `9`, or `#score`).
- **The week ledger.** Seven rows under the clock: weekday, date, one tick per
  task due that day in its urgency colour (done ones hollow) and the open
  count. Click a day for its list; drop a task on a day to reschedule it.
- **Edit in place, nothing to save.** Click a title to rename it, click the due
  chip for Today / Tomorrow / This weekend / Next week / No date or a date and
  time, pick priority, stage and tags, write notes right in the panel. Every
  change saves itself through the same conflict-safe write as before; keys you
  did not touch stay byte-identical. Rare fields (repeat, reminders, links,
  figures, colour, type, place) live under **More**.
- **Undo instead of "are you sure".** Done, delete, snooze, reschedule, stage
  and pin happen at once with an **Undo** toast; `Ctrl+Z` walks back the
  session. Delete moves the file to `.trash/` in your tasks folder, restorable
  from Settings > Data for 30 days.
- **Board.** To do, In progress, Blocked and Done, with All / Today / This
  week and search. Drag a card between columns (into Done completes it, out of
  Done reopens it) or press `H` / `L`; every move can be undone. The column is
  the `stage` key in the file.
- **Calendar.** The month with each task on its due day, its edge coloured
  by urgency. Click a day for its list, drop a task on a day to reschedule it,
  move between days with the arrow keys. Narrow windows get an agenda.
- **`Ctrl+K` for everything.** One field finds a task, jumps to a view or runs
  an action (new task, reschedule overdue to today, undo, theme, density,
  settings, shortcuts).
- **One row, the same gestures everywhere.** Click the square to complete (a
  short stamp, then a strike and fade), see checklist progress as ticks and the
  stage as a small label, hover for pin / snooze / date / delete, right-click
  for the same actions plus stage, "Open in editor" and "Show in folder". Drag
  a row onto a day in the week ledger to reschedule it; drag within Inbox or
  Pinned to reorder.
- **Capture that understands you.** Type it the way you would say it:
  `pay rent friday 5pm #home`, `call mom tomorrow at 9am`, `standup every
  weekday at 9:30`, `Meet Sam at 17:00 about budget`, `明天下午3点开会`,
  `每周一 例会`. A date is read where a date belongs, at the start or the end
  of the line (or a clock time right after `at`), so `Fix the 10:30 bug` keeps
  its title. The bar under the list
  (`N` focuses it) shows what it recognised as removable chips (date, repeat
  in words such as "Every weekday 09:30", tag, priority, place, type); words
  it is unsure of stay in the title. The markers still work (`#tag`, `!high`
  / `p1`, `@tomorrow 10:00`, `^"Lab 302"`, `>note`). Enter adds and keeps
  focus. The global hotkey `Ctrl+Shift+Space` opens the same capture from any
  app.
- **Human dates.** "Tomorrow 10:00", "in 3 days", "2 days ago", and the real
  date beyond a week, in both languages.
- **Keyboard first, discoverable first.** Every control's tooltip names its
  key: `1`-`9` views, `/` search, `Ctrl+K` palette, `C` done, `P` pin, `D`
  date, `S` snooze, `E` rename, `Delete`, `H` / `L` change column, arrows,
  `Esc`; `?` shows the sheet.
- **A real app window.** Taskbar button, opens in front, remembers its size.
  The old always-on-bottom board lives on as **Desktop widget** mode in
  Settings, with its peek hotkey and see-through background (every surface
  follows the opacity; the sticky list header stays solid so rows never read
  through it).
- **Native toasts** at the remind times you wrote, and when a task arrives from
  another PC.
- **Local Markdown files.** Each task is a `.md` file with YAML frontmatter.
  Edit it in Obsidian, VS Code or any editor; the app rescans every few seconds.
- **Clawd.** A small pixel-art companion in the sidebar cheers when you finish
  something, sweats while something is overdue and sleeps at night.
- **arXiv and DOI auto-fill**, **recurring tasks** (`repeat: weekly on mon at
  10:00`; Done rolls them forward), **tray icon and autostart**, a daily
  **update notice** that never installs on its own.
- **Private by default.** Tasks never leave your PC except via your own
  OneDrive (or any sync tool you choose). No accounts.
- **A command line for scripts and AI agents.** `vindictive-cli` works on the
  same folder; see docs/CLI.md.
- **Fast with thousands of tasks.** Folder scans read changed files several
  at a time, board updates no longer copy every task, and the interface reuses
  rows and keeps unchanged tasks, so with 2 000 tasks in the real app opening
  a task takes about 20 ms and a completed task is written within about
  150 ms of its strike-and-fade.

## Quick start

### 1. Install

Grab the latest `Vindictive_x.y.z_x64-setup.exe` (per-user, no admin) or
`.msi` from [Releases](https://github.com/Zwl20085/vindictive/releases/latest)
and run it. Windows 10 21H2 or later with WebView2 (built into Windows 11).

The installer is not code-signed yet, so Windows SmartScreen may say
*Windows protected your PC*. Click **More info → Run anyway**.

On a Mac with Apple Silicon (macOS 11 or later), take the `.dmg` from the same
release (from 0.8.1 on) and drag Vindictive to Applications. The Mac app is
not signed or notarised, so macOS blocks the first launch; allow it under
**System Settings → Privacy & Security**. It has no in-app updater yet:
install a newer `.dmg` over it.

**Updating (Windows).** From 0.3.0 on, right-click the tray icon → **Check for
updates…**. Vindictive downloads the newest signed installer from Releases,
installs it and restarts. Copies older than 0.3.0 need one manual install of
the new `setup.exe`. From 0.4.0 on the app also checks quietly shortly after
start and then daily, and shows one toast when a new version is out (turn it
off with **Check for updates in the background** in Settings).

### 2. Your tips folder (automatic)

On first launch Vindictive picks a tips folder automatically:
- If OneDrive is installed: `%OneDrive%\Vindictive` (on macOS, the OneDrive
  folder under `~/Library/CloudStorage`, a personal account first)
- Otherwise: `Documents\Vindictive`

The folder is created if it doesn't exist. OneDrive keeps it in sync between
every PC signed in to the same account; any other sync tool (Dropbox,
Syncthing, a NAS share) works too, because the app only reads and writes files.

To use a different folder, open Settings and change the path under **Tips
folder**. To migrate from the GitHub version (0.2.x), copy the files from your
old repo's `tips/` directory into the new tips folder. Details:
[docs/SETUP.md](docs/SETUP.md).

### Try it without installing anything

The frontend runs in a plain browser against an in-memory backend with sample
tips, so you can see the board before you install Rust:

```sh
git clone https://github.com/Zwl20085/vindictive.git
cd vindictive
npm install
npm run dev            # open http://localhost:1420
```

### Build from source

The app is built, tested and released for Windows 10 21H2+ and Windows 11.
macOS (Apple Silicon, macOS 11+) builds from the same source with
`npm run tauri build -- --bundles app`; it needs the Xcode command line tools
instead of the C++ Build Tools and WebView2. The Mac app is unsigned, has no
in-app updater yet, and widget mode has no see-through background. Linux is
not supported yet (see Roadmap).

Prerequisites:

- [Rust stable](https://rustup.rs) (1.94 or later, which Tauri 2.13's
  plugins need; `src-tauri/Cargo.toml` declares it as `rust-version`)
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
  with the *Desktop development with C++* workload (the Rust MSVC toolchain
  needs its linker)
- Node 24.15 or later (`.nvmrc` pins 24; Node 22.22+ also works, the
  floor set by Vitest 5 and jsdom 31)
- [WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/)
  (already present on Windows 11)

```sh
npm install
npm start              # the real app with hot reload (same as npm run tauri dev)
npm run tauri build    # installers in src-tauri/target/release/bundle/
```

The first Rust build compiles every dependency and takes a few minutes; later
builds are incremental.

## Tip format

One file per tip. Only `title` is required; unknown keys are preserved.

```markdown
---
title: Submit ECCE camera-ready
kind: deadline
priority: high
due: 2026-10-15
remind: [-1w, -1d, -2h]
location: Lab 302, bench 4
links:
  - https://ecce.org/authors
images:
  - figures/coil-thermal.png
tags: [ecce, paper]
---

- [ ] regenerate Fig. 4 with the 12 kHz data
- [ ] update author ORCID
```

| Key | Values | Notes |
| --- | ------ | ----- |
| `title` | text | required |
| `kind` | `task` `deadline` `note` `reading` `event` | default `task` |
| `priority` | `low` `normal` `high` | flag, tickbox weight and score |
| `status` | `open` `done` | written by the app |
| `due` | `2026-10-15` or `2026-10-15 17:00` | bare date means 23:59 |
| `remind` | list of `-30m` `-2h` `-1d` `-1w` or absolute times | relative to `due` |
| `location` | text | shown on the row and in detail |
| `links`, `images`, `tags` | lists | images relative to the tips folder |
| `repeat` | recurrence rule, see below | Done rolls `due` forward |
| `color` | hex `#RGB` or `#RRGGBB` | overrides the kind colour |
| `arxiv`, `doi` | id | fills the `paper` block |
| `size` | `sm` `md` `wide` | kept from the old tile board; read and preserved, no longer has a UI |
| `order` | number | manual order in Inbox and Pinned, written by drag and drop |
| `pinned` | `true` | listed under Pinned; written by Pin, removed by Unpin |
| `stage` | `todo` `doing` `blocked` | board column; omitted means `todo`, written only otherwise |
| `paper`, `snoozed_until`, `done_at`, `created` | | written by the app |

Full reference: [docs/TIP-FORMAT.md](docs/TIP-FORMAT.md).

### Command line (for scripts and AI agents)

The installer also puts `vindictive-cli.exe` next to the app. It works on the
same tips folder, and an open board picks up its changes on the next scan:

```sh
vindictive-cli list --json                  # board order, next tip marked
vindictive-cli add "Email Ada #lab @tomorrow 10:00" --body -   # body from stdin
vindictive-cli check 2026-10-01-camera-ready 2                  # tick item 2
vindictive-cli done 2026-10-01-camera-ready
vindictive-cli summary --json               # overdue, today, next 7 days, inbox…
vindictive-cli list --due week --sort due --limit 10
vindictive-cli done id-one id-two id-three  # several ids; each result reported
```

Every command takes `--json` and then prints one line,
`{"ok":true,"data":…}` or `{"ok":false,"error":{"code","message"}}`. The
exit code is 0 for success, 1 for a failure and 2 for a usage error. An
unknown id is an error that lists candidates; the CLI never guesses. Full
reference, including a short recipe for agents: [docs/CLI.md](docs/CLI.md).

### Quick-capture syntax

| Token | Meaning |
| ----- | ------- |
| `#tag` | add a tag, repeatable |
| `!high` `!low`, `p1` `p2` `p3`, `!!` | priority |
| `@today` `@tomorrow` `@nextweek` `@2026-10-15` | due date, 23:59 unless `HH:MM` follows |
| `^location` | location, quote for spaces: `^"Lab 302"` |
| `>task` `>deadline` `>note` `>reading` `>event` | kind |
| arXiv id, arXiv URL, DOI | becomes a reading tip and fetches metadata |

Plain words work beside the markers, in English and Chinese: `today`,
`tomorrow`, `tonight`, weekdays, `next friday`, `this weekend`, `in 3 days`,
`dec 24`, `5pm`, `17:00`, `at 9:30`; `今天`, `明天`, `下周五`, `12月24日`,
`下午3点`; and repeats, `every weekday at 9:30`, `every monday`, `every month
on the 15th`, `每天早上8点`, `每周一`, `每月15号`. An English date is read at
the start or the end of the line, and a clock time right after `at` anywhere
(`Meet Sam at 17:00 about budget`); in the middle it stays in the title (`Fix
the 10:30 bug`), and so does a date word that ends a run of four or more
Title-Cased words (`Watch The Day After Tomorrow`). A phrase that could be
read two ways stays in the title; quote a word or put `\` before it to keep
it as written. The full rules are in
[docs/TIP-FORMAT.md](docs/TIP-FORMAT.md#plain-words).

### Recurrence grammar

```
daily [at HH:MM]
weekdays [at HH:MM]
weekly on mon[,thu] [at HH:MM]        every monday [at HH:MM]
monthly on 15 [at HH:MM]
yearly on 03-15 [at HH:MM]
```

Default time is 09:00. Days past the end of a month fall on its last day (`on 31` fires on 30 April).

### How "next up" is chosen

Every open, un-snoozed tip gets a score. The highest wins; ties go to the
earlier due date, then the title.

| Component | Points |
| --------- | ------ |
| overdue | 1000 |
| due within 48 h | 500 |
| due within 7 days | 200 |
| due later | 50 |
| no due date | 10 |
| priority high / normal / low | +30 / +10 / +0 |
| kind deadline / event / task / reading / note | +5 / +3 / +2 / +1 / +0 |

An overdue low-priority note therefore outranks a high-priority task due next
month. That is on purpose: the board exists to make the overdue thing
impossible to ignore.

## Architecture

```
vindictive/
├── src/                 web frontend, vanilla TypeScript + Vite
│   ├── types.ts         IPC contract shared with the backend
│   └── ...              app shell, list views, task row, detail panel, settings, capture bar
├── src-tauri/src/
│   ├── core/            pure domain logic, no I/O, unit-tested
│   │   ├── tip.rs       Tip model, frontmatter round trip
│   │   ├── recur.rs     recurrence grammar
│   │   ├── nextup.rs    scoring
│   │   ├── deadline.rs  urgency levels
│   │   ├── capture.rs   quick-capture parser (plainword/: en + zh dates, times, repeats)
│   │   └── checklist.rs task-list items: count, tick one in place
│   ├── sync/            folder watcher, arXiv, Crossref, Open-Meteo
│   ├── cli/             vindictive-cli: commands on the tips folder
│   └── app/             Tauri state, commands, scheduler, tray, windows
├── docs/                DESIGN.md, TIP-FORMAT.md, CLI.md, SETUP.md
└── examples/tips/       starter tips for your tips folder
```

The backend owns the truth. Every mutation is a command that returns the new
board state and emits `board-updated`, so the board and the capture bar never
disagree.

## Roadmap

- [x] macOS build (`.dmg` on each release, Apple Silicon)
- [ ] Linux build
- [ ] Signed and notarised macOS app with in-app updates
- [ ] GitHub Issues as an alternative backend
- [ ] Obsidian plugin that mirrors the task list in a side pane
- [ ] Calendar `.ics` export of deadlines and events
- [ ] Per-monitor docking and multi-board profiles

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md):
conventional commits, tests first, and the same commands CI runs.

## License

[MIT](LICENSE) © 2026 Wentao Zhang
