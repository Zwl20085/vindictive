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
| `p1` `p2` `p3`, `!!` | priority high / normal / low; `!!` is high     |

### Plain words

Beside the markers, the line understands dates, times and repeats written
as words, in English and Chinese:

```
pay rent friday 5pm p1          Call mom tomorrow at 9am       Buy gifts dec 24
Standup every weekday at 9:30   Renew visa in 2 weeks          Hike this weekend
明天下午3点开会                  下周五 答辩                     每周一 例会
```

| Kind     | English                                                        | Chinese |
| -------- | -------------------------------------------------------------- | ------- |
| day      | `today` `tomorrow` `tonight` (20:00), `monday`…`sunday` and `mon`…`sun`, `next friday`, `this friday`, `next week`, `this weekend`, `next weekend`, `in 3 days`, `in 2 weeks`, `dec 24`, `24 dec`, `dec 24 2027`, `12/24`, `2026-12-24` | `今天` `明天` `后天` `大后天` `今晚` (20:00), `周一`…`周日` / `星期一`…`星期日` / `礼拜X`, `下周X`, `下周`, `这周末` / `周末`, `下周末`, `3天后`, `两周后`, `12月24日`, `2027年1月5日` |
| time     | `5pm` `5:30pm` `5 pm` `17:00` `9:30`, `at 5`, `noon` `midnight` | `上午` `下午` `晚上` `中午` `早上` `凌晨` + `3点` / `3点半` / `3点15分` / `三点` / `3:30`; `15点`, `15:30` |
| priority | `p1` `p2` `p3` `!!`                                            |         |
| repeat   | `every day`, `every weekday`, `every monday`, `every week`, `every month`, `every year`, `every month on the 15th`, `every year on mar 15` | `每天`, `每个工作日`, `每周一`, `每月15号`, `每年3月15日` |

What the words mean:

- A weekday is the next day with that name, **today included** (`friday` on
  a Friday is today). `next friday` is the Friday of the following week
  (weeks run Monday to Sunday); `next week` is that week's Monday. `this
  weekend` is this week's Saturday, or today on a Sunday. Note that the
  marker `@nextweek` keeps its old meaning, seven days from today.
- A month and day without a year is the first such date from today on, so
  late in December `jan 5` is next year's; `feb 29` waits for a leap year;
  an impossible day (`feb 30`) is not a date.
- A date without a time is due at 23:59, as before. A time without a date
  is today, or tomorrow if that time has already passed (the current
  minute counts as passed). `tonight` is today at 20:00 unless a time is
  also given.
- After `at`, a one-digit hour from 1 to 7 with no am/pm is the afternoon:
  `at 5` is 17:00, `at 5:30` is 17:30. Written `05:30` or `5:30am` it is
  morning, and a clock time with no `at` reads as a 24-hour clock (`9:30`
  is 09:30). `12am` is 00:00, `12pm` is 12:00.
- A repeat is written to `repeat` in the grammar above (`every monday` →
  `weekly on mon`, `每月15号` → `monthly on 15`), with a time if one is
  given (`weekly on mon at 08:00`). With no date, the tip is due at the
  rule's first occurrence after now. `every week`, `every month` and `every
  year` repeat on the weekday, day or month-day of the date given (`pay rent
  friday 5pm every month` → `monthly on 18 at 17:00` when that Friday is the
  18th), or of today without one.

### When a word is not read

The line never guesses. A word that could be read two ways stays in the
title, and you can remove a wrong chip or quote the word.

1. **Where a date belongs: the start or the end.** An English date, time
   or repeat is read only at the end of the line, as a run of phrases the
   line ends with (markers such as `#tag`, `!high`, `^place` or `@date`
   after them do not count), or at the start, as a run of *strong* phrases:
   `today`, `tomorrow`, `tonight`, ISO dates (`2026-12-24`) and clock times
   (`17:00`, `9:30`, `5pm`, `5 pm`, `at 5:30`). Everything else (weekday
   names, `next …`, `this …`, `in N days`, month names with a day, `12/24`,
   `at 5`, `noon`, `midnight`, and English `every …` repeats) is read only
   at the end. A phrase in the middle with more title words after it stays
   in the title, however strong, with one exception: a clock time right
   after `at` (`17:00`, `9:30`, `5pm`, `10:30 pm`) is read anywhere, so
   `Meet Sam at 17:00 about budget` is due 17:00 with the title `Meet Sam
   about budget` (`at 5:30` is 17:30 there too; a bare `at 5` or `at noon`
   in the middle stays). So `pay rent friday 5pm #home` is due Friday
   17:00 and `tomorrow call mum` tomorrow, while `Fix the 10:30 bug`,
   `Watch Tonight Show`, `monday blues article`, `every day review` and
   `results in 3 days of data` keep their words. Two more cases keep a
   line-ending phrase in the title: a run of four or more Title-Cased
   words that ends with it (`Watch The Day After Tomorrow`; but `Buy Gifts
   Dec 24` is read, since a number is not Title-Cased, and so are `Call Mom
   Tomorrow` and, as a known trade-off, `Read Before Midnight`, which are
   only three words; quote or escape the word to keep it), and a bare
   `n/m` right after a label noun such as room,
   chapter, page, issue, gate, seat or table (`Room 1/13`). Chinese phrases
   are read wherever they are, as before.
2. **Words that are also ordinary words** need more than their spelling:
   `may` (and every month name) only with a day number (`may 3`, never
   `may need to call Sam`); `sat`, `sun` and `wed` only right after `on`
   or `by` (`call Sam on sat`), or as `next sat`, `this sat`, `every sat`
   (`sat with the team`, `watch the sun` stay). A numeric date `a/b` is
   read only when one number is above 12, so it has a single reading
   (`12/24` and `24/12` are Dec 24; `3/4` stays).
3. **Chinese** is found inside a run of text, since it has no spaces. A
   phrase is not read when the character before it makes it the end of
   another word: `说明天气` (说明), `如今天`, `然后天`; a weekday after a
   number or `每` / `上` / `这` / `本` / `下` / `个` (`一周一次`, `上周一`),
   or followed by `次` / `遍` / `回` / `趟` / `共` / `个` (`每周一次`). A
   bare hour `3点` is not read (03:00, 15:00, or "three points"): write
   `下午3点`, `15点` or `15:00`.
4. **Quotes and backslash.** Text in quotes is never read as a date, time,
   priority or repeat, and the quote marks are dropped from the title
   (`Read "Tomorrow never dies" tonight`). A leading backslash keeps one
   word as written, markers included: `\tomorrow`, `\#hashtag`, `\p1`.
5. **The last one wins.** If the line has several dates, the last one is
   the day; if several times, the last one is the time; the same for
   priority, location and kind. `@tomorrow call mom friday` is due Friday.
   Every recognised phrase leaves the title, including the ones that lost.
6. **Tidy title.** What remains, single-spaced, is the title. An `at`,
   `on` or `by` directly before a removed English phrase goes with it
   (`Meet Sam at 17:00 about budget` → `Meet Sam about budget`). Before a
   marker or a Chinese phrase it stays, as it always has.

The parser lives in `src-tauri/src/core/capture.rs` and `core/plainword/`;
the capture bar's live chips come from `src/lib/capture-hint.ts`. Both are
tested against the same cases in `src/lib/capture-vectors.json`.

## Time semantics

All times are local wall-clock times. A bare date as `due` means 23:59 that
day; a bare date as `remind` means 09:00.
