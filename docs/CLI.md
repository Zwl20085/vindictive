# Command line

`vindictive-cli.exe` is installed next to `Vindictive.exe` (in the same
folder) and works on the same tips folder from a terminal, a script or an AI
agent. It never talks to the running board: it changes files the same
conflict-safe way the board does, and an open board shows the change on its
next scan (a few seconds). Both can run at once.

```text
vindictive-cli [--dir PATH] [--json] <command> [args]
```

It is a separate console program because the board's exe is a Windows GUI
program. PowerShell neither waits for a GUI program nor captures its output,
and cmd reports its exit code as 0, so one exe could not serve both.

## Which folder

The first of these that is set wins:

1. `--dir PATH`
2. the environment variable `VINDICTIVE_TIPS_DIR` (the board app itself
   ignores it unless `VINDICTIVE_DATA_DIR` is set too; see
   [DATA-LOCATIONS](DATA-LOCATIONS.md))
3. the folder chosen in the app's Settings (`%APPDATA%\dev.zhangwentao.vindictive\settings.json`)
4. the default the app picks on its first start (`Vindictive` in OneDrive, else in Documents)

The CLI never creates the folder. If it does not exist, every command except
`path` fails with `no_folder`.

## Commands

Ids are the tip's file name without `.md`, as the board uses them
(`2026-10-01-camera-ready`). A trailing `.md` is allowed, and case is ignored
when that leaves exactly one tip. Anything else fails with a list of likely
ids (`candidates`). The CLI never guesses.

| Command | What it does |
| ------- | ------------ |
| `list` | Tips in board order: the next tip, then pinned ones, then the rest by score, all moved by any manual `order`. The next tip is marked `NEXT`. Filters: `--status open\|done\|all` (default `open`, which means what the board shows: open and not snoozed), `--kind K`, `--tag T`, `--stage todo\|doing\|blocked`, `--due overdue\|today\|week\|none`, `--due-before DATE`, `--search TEXT` (title, body, tags, location; ignores case). Filters combine. `--sort board\|due\|priority\|title` orders the result (default `board`; `due` puts tips without a due date last; ties keep board order). `--limit N` shows the first N; `total` still counts every match. |
| `next` | The tip the board marks as next, or nothing. |
| `summary` | Counts for the day and the next tip: `overdue`, `due_today`, `upcoming_7d`, `inbox` (open tips without a due date), `pinned`, `done_today`. |
| `show ID` | Every field and the body. |
| `add LINE…` | A new tip from a quick-capture line, exactly as in the capture window (`#tag`, `!high`, `@tomorrow 14:00`, `^place`, `>kind`, arXiv id or DOI). Flags `--kind`, `--priority`, `--due`, `--tags a,b`, `--location` override the line. `--body TEXT` (or `--body -`, or `--stdin`, to read stdin) sets the body. Without it the tip gets the same example body quick capture writes. |
| `edit ID` | Changes only the fields named: `--title`, `--kind`, `--priority`, `--due`, `--tags`, `--location`, `--body` (or `-`). An empty value (`--due ""`) clears the field. Other keys, including keys the app does not know, stay as they are. |
| `done ID…` | Completes the tip. A recurring tip moves to its next date, as on the board. |
| `reopen ID…` | Opens a completed tip again. |
| `snooze ID WHEN` | Hides the tip until `30m`, `2h`, `1d` or `1w` from now, or until a date or time (`2026-10-15` means 09:00 that day). The time must be in the future. |
| `delete ID…` | Moves the tip's file to the trash (`.trash/` in the tips folder, see [TIP-FORMAT](TIP-FORMAT.md#the-trash-trash)). Nothing in the trash is listed as a tip. |
| `trash [--empty]` | Lists deleted tips, newest first, with the name to restore them by. `--empty` deletes everything in the trash for good. |
| `restore NAME` | Moves a tip back from the trash, byte for byte (`.md` may be left off). If its name is taken by then, it gets the next free one (`name-2.md`). |
| `check ID N [--off]` | Ticks (or unticks) the Nth task-list item (`- [ ]`) of the body, counting from 1. Items in code blocks do not count. Only that one character of the file changes. |
| `pin ID`, `unpin ID` | Pins a tip (`pinned: true`, so it sorts right after the next one) or unpins it (removes the key). |
| `stage ID todo\|doing\|blocked` | Moves a tip to a Board column (`stage:`; `todo` removes the key). A tip already there is not rewritten. |
| `path` | Prints the tips folder in use. |

Dates are `YYYY-MM-DD` or `"YYYY-MM-DD HH:MM"`, local time. A bare date as a
due date means 23:59.

`--due` and `summary` count by the local day of the due date, as the board's
Today, Upcoming and Inbox views do: `overdue` is due on an earlier day,
`today` (`due_today`) is due today, also earlier today, `week` is today or
one of the next 7 days, `upcoming_7d` is one of the next 7 days (not today),
and `none` (`inbox`) has no due date. `summary` counts open tips (not done,
not snoozed), except `done_today`: tips completed today.

### Several ids

`done`, `reopen` and `delete` take one or more ids. With one id, nothing
changes. With several, each runs in turn against the tips as the earlier ones
left them (the same id twice is "already done", not a conflict), and a
failure does not stop the rest. The run succeeds only if every id did; if any
failed it ends with error code `partial` and exit code 1, and the per-id
results still come in `data` (see below). Without `--json`, the successful
lines go to stdout and the error, naming each failed id, to stderr.

## Output

Without `--json` the output is short text for people. Errors go to stderr as
`error: …`.

With `--json`, every command prints exactly one line on stdout:

```json
{"ok":true,"data":{ ... }}
{"ok":false,"error":{"code":"not_found","message":"no tip with id \"x\"","candidates":["..."]}}
```

`data` by command:

| Command | `data` |
| ------- | ------ |
| `list` | `{"tips":[Tip…],"next":"id"\|null,"broken":[{"path","error"}…],"total":n}` (`total`: matches before `--limit`) |
| `next` | `{"tip":Tip\|null}` |
| `summary` | `{"overdue","due_today","upcoming_7d","inbox","pinned","done_today","broken":n,"next":Tip\|null}` (numbers; `broken`: files that are not valid tips) |
| `show` | `{"tip":Tip}` with `body` |
| `add`, `edit`, `done`, `reopen`, `snooze`, `check`, `pin`, `unpin`, `stage` | `{"tip":Tip}` as written |
| `delete` | `{"id","path","trash"}` (`trash`: its name in the trash) |
| `done`, `reopen`, `delete` with several ids | `{"results":[{"id","ok":true,"data":{…}}\|{"id","ok":false,"error":{"code","message"}}…],"succeeded":n,"failed":m}`; each `data` is what the command gives for one id. On failure the envelope is `{"ok":false,"data":{…},"error":{"code":"partial",…}}` |
| `trash` | `{"items":[{"name","title","deleted_at"}…]}`, newest first; with `--empty`, `{"removed":n}` |
| `restore` | `{"path","tip":Tip\|null}` (`tip` is null if the file is not a valid tip) |
| `path` | `{"path","source":"flag"\|"env"\|"settings"\|"default","exists":bool}` |

A `Tip` has `id`, `path`, `title`, `kind`, `priority`, `status`, `stage`
(`todo`, `doing` or `blocked`, as stored; `todo` when the file has none) and
`next` (true for the board's next tip). It also has whichever of these are set:
`due`, `due_at`, `remind`, `location`, `tags`, `links`, `repeat`,
`snoozed_until`, `done_at`, `created`, `order`, `pinned`, `arxiv`, `doi`, `warnings`,
and `checklist` (`{"done":n,"total":m}`). `due` and the other plain fields
hold the file's text. `due_at` is the resolved local time,
`YYYY-MM-DDTHH:MM:SS`.

Error codes: `usage` and `invalid` (what was typed is wrong), `not_found`
(also: a name that is not in the trash),
`ambiguous`, `broken` (the file is not a valid tip), `conflict` (the file
changed on disk since it was read; run the command again), `exists`, `busy`
(another program holds the file), `no_folder`, `bad_path`, `io`, and
`partial` (a command on several ids where some failed; see `data.results`).

## Exit codes

| Code | Meaning |
| ---- | ------- |
| 0 | done |
| 1 | runtime failure: not found, conflict, broken file, missing folder, I/O |
| 2 | usage error: bad arguments, or a value the tip format refuses (`--due someday`) |

## For AI agents

Give the agent the path of `vindictive-cli.exe` and these rules:

1. `vindictive-cli summary --json` for the day at a glance, `vindictive-cli list --json` for the tips: read `data.tips`, and take `data.next` as the board's own choice. `list --due today --sort due --limit 10` keeps the answer short.
2. `vindictive-cli show <id> --json`: read the body before acting.
3. Change things with `add`, `edit`, `check <id> <n>` and `done <id>`, always with `--json`, and check `ok`.
4. On `conflict`, run `show` again and retry. On `not_found`, pick from `error.candidates`; never guess an id.
5. With several ids, check each `data.results[i].ok`; on `partial`, retry only the ids that failed.

```sh
vindictive-cli summary --json
vindictive-cli list --json --tag lab
vindictive-cli list --json --due overdue --sort due --limit 5
vindictive-cli show 2026-10-01-camera-ready --json
vindictive-cli check 2026-10-01-camera-ready 2 --json
vindictive-cli done 2026-10-01-camera-ready --json
printf '%s\n' '- [ ] step one' | vindictive-cli add "Follow up with Ada #lab @tomorrow" --stdin --json
vindictive-cli done 2026-10-01-camera-ready 2026-10-02-rebuttal --json
```
