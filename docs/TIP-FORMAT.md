# Tip file format

One Markdown file per tip, YAML frontmatter on top. Everything except `title`
is optional. Unknown keys are preserved when the app writes the file back.

```markdown
---
title: Submit ECCE camera-ready
kind: deadline            # task | deadline | note | reading | event
priority: high            # low | normal | high
status: open              # open | done
due: 2026-10-15           # date → 23:59, or "2026-10-15 17:00"
remind:
  - -1d                   # relative to due: -30m -2h -1d -1w
  - 2026-10-13 09:00      # or absolute
location: Lab 302, bench 4
links:
  - https://ecce.org/authors
tags: [ecce, paper]
images:
  - figures/coil-thermal.png     # relative to the tips folder
  - figures/ac-loss-sweep.svg    # png, jpg, gif, webp, svg, or an https URL
repeat: weekly on mon at 10:00   # daily | weekdays | weekly on mon,thu | monthly on 1 | yearly on 03-15
color: "#FF0097"                 # optional tile colour override
size: md                         # optional tile size override: sm | md | wide
highlight: [camera-ready, ORCID] # words or phrases to mark on the tile and in the body
order: 2.5                       # optional manual position, written by drag and drop
pinned: true                     # optional: right after the next tile; omitted when false
stage: doing                     # optional board column: todo | doing | blocked; omitted when todo
arxiv: '2401.12345'              # quoted, see below; or
doi: 10.1109/TIE.2024.1234567
---

Body in **Markdown**. Checklists, images, links all work.

- [ ] regenerate Fig. 4 with the 12 kHz data
- [ ] update author ORCID

![hotspot](figures/coil-thermal.png)

<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40">
  <polyline fill="none" stroke="#E0762B" stroke-width="2" points="4,36 40,28 80,14 116,6"/>
</svg>
```

## Quote arXiv ids

Write `arxiv: '2401.12345'`, with quotes. Unquoted, YAML reads `2401.10000`
as the number 2401.1 and drops the trailing zeros; the app rebuilds the id
when it can, but it adds a warning asking you to quote it. Ids with a prefix
or version (`arXiv:2401.10000v2`) are text already and need no quotes.

## Warnings

Problems the app finds while reading a tip, such as a `due` or `remind` that
does not parse, a `repeat` rule it does not understand, or an unquoted arXiv
id, are collected as a `warnings` list and shown in the tile's detail view.
The tip still loads with the bad value ignored. Warnings are derived on every
read and never written to the file; fix the frontmatter and they disappear.

## Files from 0.6.x agent tips

Boards 0.6.0 and 0.6.1 had a `kind: agent` and an `agent:` map written by an
external runner. Both are gone. Such a file still loads, as a `task`; when the
board next writes it, `kind` is written as `task`, and the `agent:` map is kept
like any other unknown key. Files in a `questions/` subfolder are not read.

## Pinned tips

`pinned: true` puts a tile right after the next tile, ahead of the rest. A
manual `order` still wins, and pinning never changes which tile is next.
`true` and `false` are read in any case; an empty value means false; any
other value is an error shown on the board, never read as "unpinned". The
key is written only while the tip is pinned, so files without it are left
byte for byte as they were.

## Stage (board column)

`stage` is the column a task sits in on the Board view: `todo`, `doing` or
`blocked`. No `stage`, or an empty one, means `todo`. Case and spaces are
forgiven (`stage: Doing`); any other value, such as `done`, is an error shown
on the board. The key is written only when it is not `todo`, so files that
never used it are left byte for byte as they were.

Done is not a stage: it is `status: done`. Completing a task keeps its
`stage`, so reopening it puts it back in the column it came from. A
recurring task that rolls forward to its next date goes back to `todo`
(the key is removed).

## The trash (`.trash/`)

Deleting a task in the app or with `vindictive-cli delete` does not erase
its file. The file is moved, unchanged, into a `.trash` folder inside the
tips folder, and a small text file `<name>.deleted` is written next to it:

```text
deleted_at: 2026-12-18T10:00:00
original: 2026-10-01-camera-ready.md
```

`deleted_at` is the local time of the delete. `original` is the file's name
in the tips folder; it differs from the name in the trash only when a file
of the same name was already there (the second one becomes `name-2.md`).
Lines the app does not know are ignored.

- The folder scan only reads `*.md` files directly in the tips folder, so
  nothing in `.trash/` is ever shown as a task, by the app or the CLI.
- The trash is inside the tips folder on purpose: OneDrive carries it to
  your other machines too.
- Restoring (Undo, the trash list, or `vindictive-cli restore NAME`) moves
  the file back byte for byte under its original name, or under the next
  free name (`name-2.md`) if that one is taken by then.
- Entries are removed for good 30 days after their `deleted_at`, checked when
  the app starts and once a day. The file's own modified time is not used: a
  move keeps the time from before the delete. A trashed file whose sidecar
  is missing is kept until the trash is emptied.
- Emptying the trash (Settings, or `vindictive-cli trash --empty`) deletes
  everything in `.trash/` at once.

## Tile colour and size

- `color` takes a hex colour, `#RGB` or `#RRGGBB` (case-insensitive, quote it
  in YAML because `#` starts a comment). Anything else, such as `red` or
  `rgb(…)`, is kept in the file but ignored, and the tile uses its kind or
  deadline colour. Text is light or dark, whichever contrasts more with the
  tile (WCAG contrast ratio).
- `size` takes `sm` (1x1), `md` (2x2) or `wide` (4x2 grid units). Any other
  value, or no `size`, means automatic: `wide` for the next-up tip, `md` for
  high priority or a deadline within seven days, `sm` for the rest.
- `order` is a number; tiles with an `order` are placed by it, the rest by
  score.

## Highlight words

`highlight` is a list of words or phrases (a single value is a one-item
list). Each one is marked with a flat highlight wherever it appears in the
tile's subtitle and in the body. Matching ignores case. The global list in
Settings → **Highlight words** applies to every tip, on top of the tip's own
list. Entries saved from the app are trimmed, duplicates (ignoring case) and
blank entries are dropped, and each must be 2 to 64 characters, at most 32
of them.

```yaml
highlight: [rebuttal, Reviewer 2]
```

## The `paper` block

Written by the app after an arXiv or Crossref lookup, but you can write it
by hand too (for a paper with no arXiv id or DOI). `title` is required
inside the block; the rest is optional.

```yaml
paper:
  title: "Attention Is All You Need"
  authors: [Ashish Vaswani, Noam Shazeer]   # list of names
  year: 2017                                 # integer
  venue: NeurIPS                             # journal or conference
  url: https://arxiv.org/abs/1706.03762
```

## Figures

- `images` entries appear as a thumbnail strip in the tile's detail view and
  the first one is ghosted onto the tile itself when it is `md` or `wide`.
  Click a thumbnail to view it full-window.
- Body images (`![alt](path)`) are resolved the same way and also open the
  viewer. Relative paths are resolved from the tips folder. Only `https:`,
  relative and `data:` sources load; `http:`, `//host/...`, UNC paths
  (`\\server\share`) and `srcset` are stripped.
- Inline `<svg>` in the body is rendered as-is after sanitising: scripts,
  event handlers, `<style>` and `<foreignObject>` are removed.

## New tips

A tip created from the capture bar or the "+" tile starts as a template:
the keys you typed, a commented reference of every optional key, and an
example body (checklist, figure, links). Edit or delete what you do not
need. The comments last until the app rewrites the file (Done, snooze, or
when the file is modified); by then they have done their job.

A tip created with the full new-tip form gets no commented reference (the
form already shows every key). Its body is what you typed, or, if you left
it blank, a short skeleton for its kind: a checklist line for a task,
"What is due" and a checklist for a deadline, "Why read it / Key claims /
Notes" for reading, "Agenda / Notes" for an event, and nothing for a note.

## Keys the app writes

| Key             | Written when                                              |
| --------------- | --------------------------------------------------------- |
| `status`, `done_at` | you press **Done** on a non-recurring tip             |
| `due`, `remind` | you press **Done** on a recurring tip (rolled forward)    |
| `snoozed_until` | you press **Snooze**                                      |
| `paper`         | arXiv / Crossref metadata was fetched                     |
| `created`       | the tip was made with quick capture or the new-tip form   |
| `color`, `size` | you pick a swatch or size in the tile's detail view       |
| `order`         | you drag a tile to a new place on the board               |
| `pinned`        | you pin a tile (`true`); unpinning removes the key        |
| `stage`         | you move a task to another board column; `todo` removes the key; a recurring Done removes it |
| body `- [ ]`    | you tick a checklist item in the detail view or with `vindictive-cli check`: only that one character changes |

## Quick-capture syntax

```
Check coil temperature after run 3 #lab !high @tomorrow 09:30 ^"Lab 302"
```

| Token          | Meaning                                              |
| -------------- | ---------------------------------------------------- |
| `#tag`         | add a tag                                            |
| `!high` `!low` | priority                                             |
| `@today` `@tomorrow` `@nextweek` `@2026-10-15` | due date, optional `HH:MM` after it |
| `^location`    | location, quote for spaces                           |
| `>kind`        | `>task` `>deadline` `>note` `>reading` `>event`      |
| arXiv id / URL, DOI | becomes a reading tip and fetches metadata      |

## Time semantics

All times are local wall-clock times. A bare date as `due` means 23:59 that
day; a bare date as `remind` means 09:00.
