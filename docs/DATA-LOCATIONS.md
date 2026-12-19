# Where Vindictive keeps things

`%APPDATA%` is the roaming profile (`C:\Users\<you>\AppData\Roaming`), which
is where Tauri's `app_data_dir()` points on Windows; `%LOCALAPPDATA%` is
`AppData\Local`. The JSON file names are defined in
`src-tauri/src/app/storage.rs`.

| What | Location |
| --- | --- |
| Settings | `%APPDATA%\dev.zhangwentao.vindictive\settings.json` |
| Offline tip cache | `%APPDATA%\dev.zhangwentao.vindictive\tips-cache.json` |
| Fired reminders | `%APPDATA%\dev.zhangwentao.vindictive\fired.json` |
| App window size and place | `%APPDATA%\dev.zhangwentao.vindictive\window.json` (app mode only; delete it to reopen at the default size) |
| Log files | `%LOCALAPPDATA%\dev.zhangwentao.vindictive\logs\` |
| WebView2 data (browser cache) | `%LOCALAPPDATA%\dev.zhangwentao.vindictive\EBWebView\` |
| Tips | Wherever you set the tips folder (default: `%OneDrive%\Vindictive` or `Documents\Vindictive`) |
| Deleted tips | `.trash\` inside the tips folder, each with a `<name>.deleted` sidecar; purged 30 days after deletion (see `docs/TIP-FORMAT.md`) |

`settings.json` gained `window_mode` (`app` or `widget`), `window_notice`
and `density` in 0.8. A file without `window_mode` is from an earlier
version: it is read as app mode with `window_notice: true` (the one-time
notice), and every other key is kept as saved, so switching back to the
desktop widget restores the old layer, dock and peek hotkey.

## Running against other folders (tests, screenshots)

Two environment variables point a run of the app away from your real data:

| Variable | Effect |
| --- | --- |
| `VINDICTIVE_TIPS_DIR` | The tips folder for this run (the CLI reads the same variable). The app honours it only when `VINDICTIVE_DATA_DIR` is set too, so a value exported for the CLI never points the installed app, with its real settings and cache, at another folder. It replaces the folder in memory only; it reaches `settings.json` only if you save Settings during the run. The CLI honours it on its own, as before. |
| `VINDICTIVE_DATA_DIR` | Where `settings.json`, `tips-cache.json`, `fired.json` and `window.json` live instead of `%APPDATA%\dev.zhangwentao.vindictive`. A run with it never registers or removes the Windows autostart entry. |

Log files still go to `%LOCALAPPDATA%\dev.zhangwentao.vindictive\logs\`. To keep
the WebView2 cache apart as well, set WebView2's own
`WEBVIEW2_USER_DATA_FOLDER`. The single-instance lock is per app, so close an
installed Vindictive first: a second copy only brings the first to the front.

```powershell
$env:VINDICTIVE_DATA_DIR = "$env:TEMP\vindictive-test\data"
$env:VINDICTIVE_TIPS_DIR = "$env:TEMP\vindictive-test\tips"
$env:WEBVIEW2_USER_DATA_FOLDER = "$env:TEMP\vindictive-test\webview"
npm start
```

Images referenced in tips are files in the same tips folder or subfolders
(e.g., `figures/plot.png` → `%OneDrive%\Vindictive\figures\plot.png`).

Copies upgraded from the GitHub-backed 0.2.x versions may also have an
`edit\` folder and an `edits.json` file in `%APPDATA%\dev.zhangwentao.vindictive`.
Current versions do not use them; they are safe to delete.
