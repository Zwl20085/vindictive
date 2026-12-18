<p align="center">
  <img src="docs/assets/hero.svg" alt="Vindictive: a dark always-on-top board of flat coloured tiles, one marked NEXT, with a Windows toast in the corner" width="100%">
</p>

<h1 align="center">Vindictive</h1>

<p align="center">
  <strong>An always-on-top tile board that tells you what to do next. Tips live in a local folder, synced via OneDrive.</strong>
</p>

<p align="center">
  <a href="https://github.com/Zwl20085/vindictive/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Zwl20085/vindictive/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/Zwl20085/vindictive/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Zwl20085/vindictive?include_prereleases&label=release"></a>
  <a href="LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/license-MIT-2D89EF"></a>
  <img alt="Built with Tauri 2" src="https://img.shields.io/badge/built%20with-Tauri%202-1E7145">
  <img alt="Windows 11" src="https://img.shields.io/badge/Windows-11-00ABA9">
</p>

---

## Why

**Deadlines hide in calendars.** A conference abstract due Thursday is one line
among forty. Vindictive puts it on the monitor as a red tile with a countdown,
above every other window, until you press Done.

**Experiments do not wait for your to-do app.** When the thermal chamber is at
temperature you have one hand free. `Ctrl+Shift+Space`, type a line, Enter.
The tip is a Markdown file in your tips folder two seconds later. It syncs to
your other PCs through OneDrive.

**Reading queues rot.** Paste an arXiv id or a DOI and the tile fills itself
with title, authors and year. The queue is a folder of files you can grep,
not a browser tab you will close by accident.

## What it looks like

<p align="center">
  <img src="docs/assets/board.png" alt="The board: a dark 300 px strip of flat tiles, the NEXT tile in crimson at the top" width="300">
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/assets/detail.png" alt="A tile flipped open: red deadline header, tags, body text, figure, link, and Done / Snooze / Tomorrow actions" width="300">
</p>

<p align="center">
  <img src="docs/assets/tile-anatomy.svg" alt="Annotated tile: NEXT edge, countdown, kind glyph, title, subtitle" width="720">
</p>

The two screenshots above are the real board rendered with sample tips (left:
the grid, right: a tile flipped open). They predate 0.7.0, so they do not
show the search bar, pinned tiles, the checklist progress bar or the live
checkboxes in the detail view. The hero image at the top and the
annotated tile are design renders. The board opens at half the work area width
and full height, docked to a screen edge. Everything is flat: one solid colour per tile, zero radius,
no shadows. Titles are set in a heavy serif (an Evangelion title-card nod);
everything else is plain Metro. Tiles and type scale with the window, a clock /
date / weather panel sits on top, and the whole UI is in English or 简体中文.

| Kind / state | Colour |
| ------------ | ------ |
| task | EVA-01 purple `#4A3B6B` |
| event | deep teal `#2C5F58` |
| note | slate `#3A4356` |
| reading | burnt orange `#8C4A22` |
| deadline, more than 7 days | green `#3F6B3A` |
| deadline, within 7 days | amber `#A87B1F` |
| deadline, within 48 hours | EVA-02 red `#9E2F2A` |
| overdue | crimson `#6E1B2B` |

## Features

- **Half the desktop.** A frameless board of Windows 8 style live tiles that
  opens at half the work area width, full height, docked to a screen edge.
  By default it sits beneath every window like a desktop widget (**Always on
  bottom**), at 50 % background opacity, and starts with Windows. Drag it by
  its 20 px strip, dock it left or right, or tick **Always on top** in
  Settings to keep it above every window instead.
- **One thing is next.** Exactly one tile gets the orange edge and the `NEXT`
  chip. The choice is a fixed, explainable score, not a feed.
- **Deadline countdown.** `3w`, `5d`, `2d 4h`, `45m`, `overdue 2h`. Colour
  escalates green → amber → red → crimson as the date closes in. Countdowns,
  dates and every label are also available in Chinese.
- **Native toasts.** Windows notifications fire at the remind times you wrote
  in the file, once, and when a new tip shows up in the tips folder from
  another PC.
- **Local Markdown files.** Each tip is a `.md` file with YAML frontmatter in
  your tips folder. Edit it in Obsidian, VS Code, or any editor; the app
  rescans every few seconds and updates the board.
- **Edit in place.** **Edit** opens a form right on the board: title, kind,
  priority, due date and time, location, tags and the Markdown notes.
  `Ctrl+Enter` saves, `Esc` cancels. Everything else in the file (reminders,
  links, figures, colour, unknown keys) is kept as written. **Open in editor**
  is still one click away.
- **Search and filter.** `/` opens a search bar: text filters the tiles live
  (title, notes, tags, place), chips filter by kind or tag, `Esc` clears.
- **Live checklists.** Tick `- [ ]` items right in the detail view; the file
  changes by one character. Tiles show `2/5` and a thin progress bar.
- **Pin.** `p` or the tile menu pins a tile right after the next one
  (`pinned: true` in the file).
- **Keyboard first.** `e` edit, `c` complete, `p` pin, `Delete`, arrows and
  `Alt+arrows` to move tiles; `?` shows the list.
- **Quick capture.** Global hotkey `Ctrl+Shift+Space` opens a one-line bar:
  `Check coil temp after run 3 #lab !high @tomorrow 09:30 ^"Lab 302"`.
- **Peek.** The board lives under your windows by default; `Ctrl+Alt+Shift+Space`
  (or a left click on the tray icon) lifts it to the front, and pressing it
  again or clicking elsewhere drops it back to the desktop.
- **Clawd.** A small pixel-art companion paces between the clock and the
  weather and keeps an eye on the board: he cheers when you complete a tip,
  sweats while something is overdue, sits back contentedly when nothing is
  left, and sleeps at night.
- **arXiv and DOI auto-fill.** `arxiv: '2401.12345'` (quoted) or `doi: 10.1109/...` in a
  tip fetches title, authors, year and venue into the file.
- **Recurring tips.** `repeat: weekly on mon at 10:00`. Pressing Done rolls the
  tip forward instead of closing it.
- **Tray icon, autostart, dark and light themes.** Only one copy runs: launching
  it again just brings the board to the front.
- **Update notice.** Once a day the app looks for a new release and says so
  with a toast. It never installs on its own; that stays one click in the tray.
- **Private by default.** Tips never leave your PC except via your own OneDrive
  (or any sync tool you choose). No tokens, no GitHub account needed.

## Quick start

### 1. Install

Grab the latest `Vindictive_x.y.z_x64-setup.exe` (per-user, no admin) or
`.msi` from [Releases](https://github.com/Zwl20085/vindictive/releases/latest)
and run it. Windows 10 21H2 or later with WebView2 (built into Windows 11).

The installer is not code-signed yet, so Windows SmartScreen may say
*Windows protected your PC*. Click **More info → Run anyway**.

**Updating.** From 0.3.0 on, right-click the tray icon → **Check for
updates…**. Vindictive downloads the newest signed installer from Releases,
installs it and restarts. Copies older than 0.3.0 need one manual install of
the new `setup.exe`. From 0.4.0 on the app also checks quietly shortly after
start and then daily, and shows one toast when a new version is out (turn it
off with **Check for updates in the background** in Settings).

### 2. Your tips folder (automatic)

On first launch Vindictive picks a tips folder automatically:
- If OneDrive is installed: `%OneDrive%\Vindictive`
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

Windows only: the app is built, tested and released for Windows 10 21H2+
and Windows 11. Linux and macOS builds are not supported yet (see Roadmap).

Prerequisites:

- [Rust stable](https://rustup.rs) (1.80 or later)
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
  with the *Desktop development with C++* workload (the Rust MSVC toolchain
  needs its linker)
- Node 20 or later (`.nvmrc` pins 20; Node 18 is end-of-life)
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
| `priority` | `low` `normal` `high` | tile size and score |
| `status` | `open` `done` | written by the app |
| `due` | `2026-10-15` or `2026-10-15 17:00` | bare date means 23:59 |
| `remind` | list of `-30m` `-2h` `-1d` `-1w` or absolute times | relative to `due` |
| `location` | text | shown on the tile and in detail |
| `links`, `images`, `tags` | lists | images relative to the tips folder |
| `repeat` | recurrence rule, see below | Done rolls `due` forward |
| `color` | hex `#RGB` or `#RRGGBB` | overrides the kind colour |
| `arxiv`, `doi` | id | fills the `paper` block |
| `size` | `sm` `md` `wide` | overrides the automatic tile size |
| `order` | number | manual board position, written by drag and drop |
| `pinned` | `true` | right after the next tile; written by Pin, removed by Unpin |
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
| `!high` `!low` | priority |
| `@today` `@tomorrow` `@nextweek` `@2026-10-15` | due date, 23:59 unless `HH:MM` follows |
| `^location` | location, quote for spaces: `^"Lab 302"` |
| `>task` `>deadline` `>note` `>reading` `>event` | kind |
| arXiv id, arXiv URL, DOI | becomes a reading tip and fetches metadata |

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
│   └── ...              tiles, detail view, settings, capture bar
├── src-tauri/src/
│   ├── core/            pure domain logic, no I/O, unit-tested
│   │   ├── tip.rs       Tip model, frontmatter round trip
│   │   ├── recur.rs     recurrence grammar
│   │   ├── nextup.rs    scoring
│   │   ├── deadline.rs  urgency levels
│   │   ├── capture.rs   quick-capture parser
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

- [ ] Linux and macOS builds (Tauri makes this mostly a CI matrix change)
- [ ] GitHub Issues as an alternative backend
- [ ] Obsidian plugin that mirrors the tile board in a side pane
- [ ] Calendar `.ics` export of deadlines and events
- [ ] Per-monitor docking and multi-board profiles

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md):
conventional commits, tests first, and the same commands CI runs.

## License

[MIT](LICENSE) © 2026 Wentao Zhang
