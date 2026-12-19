//! Shared application state and the sync engine.
//!
//! Locking discipline: the mutex is held only for short, non-async sections.
//! File reads and writes always happen on a cloned snapshot.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Instant;

use chrono::{Local, NaiveDateTime, Timelike};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::board::Board;
use super::settings::Settings;
use super::storage::Storage;
use super::undo::{self, UndoKind, UndoStack};
use crate::core::nextup::ranked;
use crate::core::tip::Tip;
use crate::sync::folder::FolderStore;
use crate::sync::weather::Weather;

mod scan;

pub const EVENT_BOARD_UPDATED: &str = "board-updated";
const IMAGE_CACHE_MAX: usize = 64;
/// Weather older than this is refetched.
pub const WEATHER_FRESH_MINUTES: i64 = 20;

/// A file that could not be loaded.
#[derive(Debug, Clone)]
pub struct Broken {
    /// The stamp that failed.
    pub stamp: String,
    /// Why, shown in the sync dot.
    pub reason: String,
    /// When it was last read.
    pub last_attempt: Instant,
}

#[derive(Debug, Default)]
pub struct Inner {
    pub settings: Settings,
    pub board: Board,
    pub last_sync: Option<NaiveDateTime>,
    pub sync_error: Option<String>,
    pub fired: BTreeSet<String>,
    pub image_cache: HashMap<String, String>,
    /// Last weather result and the place it was fetched for.
    pub weather: Option<(String, Weather)>,
    /// Files that could not be loaded, by path. They are skipped until
    /// saved again (or `BROKEN_RETRY` has passed) and shown as a sync error.
    pub broken: HashMap<String, Broken>,
    /// The last scan found the folder empty while the board had tips. The
    /// removal is applied only if the next scan is empty too, so a folder
    /// that briefly vanishes (OneDrive unmounting) does not wipe the board.
    pub pending_wipe: bool,
    /// OneDrive conflict copies in the last listing, as one line.
    pub conflicts: Option<String>,
    /// Changes this session can take back, newest last.
    pub undo: UndoStack,
    /// The board changed since the offline cache was last written. The
    /// cache is written by `flush_cache` (every scheduler tick, after its
    /// scan, and on quit), not on every change: it only speeds up the next
    /// start, and a stale entry is read again from its file by the first
    /// scan (its stamp differs).
    pub cache_dirty: bool,
}

pub struct AppState {
    inner: Mutex<Inner>,
    storage: Storage,
    syncing: AtomicBool,
    /// A sync was asked for while one was running; it scans once more.
    rescan: AtomicBool,
}

/// Everything the frontend needs, in one payload. Mirrors `src/types.ts`.
#[derive(Debug, Clone, Serialize)]
pub struct BoardState {
    pub tips: Vec<Tip>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_up: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_sync: Option<NaiveDateTime>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sync_error: Option<String>,
    pub settings: Settings,
    pub now: NaiveDateTime,
    /// True when `undo` has something to take back.
    pub can_undo: bool,
}

/// Local wall-clock time, truncated to whole seconds so it serialises as
/// `YYYY-MM-DDTHH:MM:SS`, the shape the frontend parses.
pub fn now() -> NaiveDateTime {
    let t = Local::now().naive_local();
    t.with_nanosecond(0).unwrap_or(t)
}

impl AppState {
    pub fn load(storage: Storage) -> Self {
        let inner = Inner {
            settings: storage.load_settings(),
            board: Board::new(storage.load_cache()),
            fired: storage.load_fired(),
            ..Default::default()
        };
        Self {
            inner: Mutex::new(inner),
            storage,
            syncing: AtomicBool::new(false),
            rescan: AtomicBool::new(false),
        }
    }

    pub fn storage(&self) -> &Storage {
        &self.storage
    }

    /// Run `f` with the lock held. Poisoned locks are recovered.
    pub fn with<T>(&self, f: impl FnOnce(&mut Inner) -> T) -> T {
        let mut guard = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        f(&mut guard)
    }

    pub fn settings(&self) -> Settings {
        self.with(|i| i.settings.clone())
    }

    #[cfg(test)]
    /// A full copy of the board. Prefer `tip` or `with` for lookups.
    pub fn board(&self) -> Board {
        self.with(|i| i.board.clone())
    }

    /// A copy of one tip, without copying the rest of the board.
    pub fn tip(&self, id: &str) -> Option<Tip> {
        self.with(|i| i.board.get(id).cloned())
    }

    pub fn snapshot(&self) -> BoardState {
        let now = now();
        self.with(|i| {
            let (next_up, open) = ranked(&i.board.tips, now);
            let open_ids: HashSet<&str> = open.iter().map(|t| t.id.as_str()).collect();
            let hidden = i
                .board
                .tips
                .iter()
                .filter(|t| !open_ids.contains(t.id.as_str()));
            BoardState {
                next_up,
                tips: open.iter().copied().chain(hidden).cloned().collect(),
                last_sync: i.last_sync,
                sync_error: i.sync_error.clone(),
                settings: i.settings.clone(),
                now,
                can_undo: !i.undo.is_empty(),
            }
        })
    }

    pub fn emit<R: Runtime>(&self, app: &AppHandle<R>) {
        if let Err(e) = app.emit(EVENT_BOARD_UPDATED, self.snapshot()) {
            log::error!("emit failed: {e}");
        }
    }

    /// The tips folder from current settings.
    pub fn store(&self) -> Result<FolderStore, String> {
        let settings = self.settings();
        if !settings.is_configured() {
            return Err("Pick a tips folder in Settings first.".into());
        }
        FolderStore::open(Path::new(&settings.folder)).map_err(|e| e.to_string())
    }

    pub fn replace_board(&self, board: Board) {
        self.update_board(|_| board);
    }

    /// Replace the board with `f(current board)` under one lock, so the
    /// change cannot race with a sync applying its own result in between.
    /// `f` gets the board by value, so an update moves the tips instead of
    /// copying them. The offline cache follows at the next `flush_cache`.
    pub fn update_board(&self, f: impl FnOnce(Board) -> Board) {
        self.with(|i| {
            i.board = f(std::mem::take(&mut i.board));
            i.cache_dirty = true;
        });
    }

    /// Write the offline cache if the board changed since it was last
    /// written. The JSON is built under the lock (no copy of the board) and
    /// written to disk after it is released.
    pub fn flush_cache(&self) {
        let text = self.with(|i| {
            if !i.cache_dirty {
                return None;
            }
            i.cache_dirty = false;
            cache_json(&i.board.tips)
        });
        if let Some(text) = text {
            self.storage.save_cache_json(&text);
        }
    }

    pub fn set_settings(&self, settings: Settings) -> Result<(), String> {
        self.storage.save_settings(&settings)?;
        self.with(|i| i.settings = settings);
        Ok(())
    }

    pub fn record_fired(&self, keys: impl IntoIterator<Item = String>, now: NaiveDateTime) {
        let fired = self.with(|i| {
            i.fired.extend(keys);
            i.fired = super::notify::prune_fired(&i.fired, now);
            i.fired.clone()
        });
        if let Err(e) = self.storage.save_fired(&fired) {
            log::warn!("fired set not saved: {e}");
        }
    }

    pub fn cache_image(&self, key: &str, data_url: &str) {
        self.with(|i| {
            if i.image_cache.len() >= IMAGE_CACHE_MAX {
                i.image_cache.clear();
            }
            i.image_cache.insert(key.to_string(), data_url.to_string());
        });
    }

    pub fn cached_image(&self, key: &str) -> Option<String> {
        self.with(|i| i.image_cache.get(key).cloned())
    }

    /// Weather for `place` if it was fetched less than `WEATHER_FRESH_MINUTES` ago.
    pub fn fresh_weather(&self, place: &str, now: NaiveDateTime) -> Option<Weather> {
        self.with(|i| {
            let (for_place, w) = i.weather.as_ref()?;
            let age = now - w.fetched_at;
            (for_place == place && age < chrono::Duration::minutes(WEATHER_FRESH_MINUTES))
                .then(|| w.clone())
        })
    }

    pub fn cache_weather(&self, place: &str, weather: Weather) {
        self.with(|i| i.weather = Some((place.to_string(), weather)));
    }

    /// Rescan the folder and read any changed files. Returns ids of tips
    /// that were not on the board before (empty on the very first load).
    /// The UI is only told when the board or the error state changed, so the
    /// frequent rescans cost nothing while the folder is quiet.
    ///
    /// A call made while another sync runs returns at once, and the running
    /// sync scans once more afterwards, so the request is never lost.
    pub async fn sync<R: Runtime>(&self, app: &AppHandle<R>) -> Result<Vec<String>, String> {
        coalesced(&self.syncing, &self.rescan, || self.sync_once(app))
    }

    fn sync_once<R: Runtime>(&self, app: &AppHandle<R>) -> Result<Vec<String>, String> {
        let result = self.sync_inner();
        let error = match &result {
            Err(e) => Some(e.clone()),
            Ok(_) => self.with(|i| sync_summary(&i.broken, i.conflicts.as_deref())),
        };
        let error_changed = self.with(|i| {
            let changed = i.sync_error != error;
            i.sync_error = error.clone();
            i.last_sync = Some(now());
            changed
        });
        if let (Some(e), true) = (&error, error_changed) {
            log::warn!("sync: {e}");
        }
        if matches!(&result, Ok((true, _))) || error_changed {
            self.emit(app);
        }
        result.map(|(_, new_ids)| new_ids)
    }

    /// Write a tip to its file and update the board with the new stamp.
    pub async fn save_tip<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        tip: Tip,
        message: &str,
    ) -> Result<Tip, String> {
        let text = tip.to_markdown().map_err(|e| e.to_string())?;
        self.save_tip_text(app, tip, &text, message).await
    }

    /// Like `save_tip`, but writes `text` verbatim (used for the new-tip
    /// template, whose comments the serialiser would drop). `message` is the
    /// action for the log ("done", "edit"); it must not hold tip content.
    pub async fn save_tip_text<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        tip: Tip,
        text: &str,
        message: &str,
    ) -> Result<Tip, String> {
        self.write_tip(app, tip, text, message, None).await
    }

    /// `save_tip` for a user's change: the file's previous text is recorded
    /// so `undo` can put it back.
    pub async fn save_tip_undoable<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        tip: Tip,
        kind: UndoKind,
        message: &str,
    ) -> Result<Tip, String> {
        let text = tip.to_markdown().map_err(|e| e.to_string())?;
        self.write_tip(app, tip, &text, message, Some(kind)).await
    }

    /// `save_tip_text` for a user's change, recorded for `undo`.
    pub async fn save_tip_text_undoable<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        tip: Tip,
        text: &str,
        kind: UndoKind,
        message: &str,
    ) -> Result<Tip, String> {
        self.write_tip(app, tip, text, message, Some(kind)).await
    }

    async fn write_tip<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        tip: Tip,
        text: &str,
        message: &str,
        undo_kind: Option<UndoKind>,
    ) -> Result<Tip, String> {
        let store = self.store()?;
        if let Some(reason) = self.with(|i| i.broken.get(&tip.path).map(|b| b.reason.clone())) {
            return Err(format!(
                "{} has an error; fix it in the editor and save first ({reason})",
                tip.path
            ));
        }
        log::info!("vindictive: {message} {}", tip.id);
        let written = {
            let (text, target) = (text.to_string(), tip.clone());
            tauri::async_runtime::spawn_blocking(move || {
                match undo_kind {
                    Some(kind) => undo::write_recorded(&store, &target, &text, kind),
                    None => store
                        .write_text(&target.path, &text, target.sha.as_deref())
                        .map(|stamp| (stamp, None)),
                }
                .map_err(|e| e.to_string())
            })
            .await
            .map_err(|e| format!("write failed: {e}"))?
        };
        match written {
            Ok((stamp, entry)) => {
                let saved = Tip {
                    sha: Some(stamp),
                    ..tip
                };
                if let Some(entry) = entry {
                    self.with(|i| i.undo.push(entry));
                }
                let upserted = saved.clone();
                self.update_board(move |board| board.upsert(upserted));
                self.emit(app);
                Ok(saved)
            }
            Err(e) => {
                // Usually a conflict: the file changed on disk. Reload it so
                // the board shows the current version, then report.
                let _ = self.sync(app).await;
                Err(e)
            }
        }
    }

    pub fn from_app<R: Runtime>(app: &AppHandle<R>) -> tauri::State<'_, AppState> {
        app.state::<AppState>()
    }
}

/// Clears the "sync running" flag when dropped, even on a panic.
struct Running<'a>(&'a AtomicBool);

impl<'a> Running<'a> {
    fn start(flag: &'a AtomicBool) -> Option<Self> {
        (!flag.swap(true, Ordering::SeqCst)).then_some(Self(flag))
    }
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Run `once` unless a run is already going; then ask that run to go again
/// instead. New ids from every pass are returned together.
fn coalesced(
    running: &AtomicBool,
    rescan: &AtomicBool,
    mut once: impl FnMut() -> Result<Vec<String>, String>,
) -> Result<Vec<String>, String> {
    let mut new_ids = Vec::new();
    loop {
        let Some(guard) = Running::start(running) else {
            rescan.store(true, Ordering::SeqCst);
            return Ok(new_ids);
        };
        rescan.store(false, Ordering::SeqCst);
        new_ids.extend(once()?);
        drop(guard);
        // A request came in while we ran: go again (or, if another caller
        // has started meanwhile, leave the request to it).
        if !rescan.swap(false, Ordering::SeqCst) {
            return Ok(new_ids);
        }
    }
}

/// The offline cache's text for `tips`; `None` (logged) if it cannot be
/// built, which leaves the previous cache in place.
fn cache_json(tips: &[Tip]) -> Option<String> {
    serde_json::to_string(tips)
        .map_err(|e| log::warn!("cache not built: {e}"))
        .ok()
}

/// Broken files and conflict copies together, for the sync dot.
fn sync_summary(broken: &HashMap<String, Broken>, conflicts: Option<&str>) -> Option<String> {
    match (broken_summary(broken), conflicts) {
        (Some(b), Some(c)) => Some(format!("{b}; {c}")),
        (b, c) => b.or_else(|| c.map(str::to_string)),
    }
}

/// One line about files that could not be loaded, for the sync dot.
fn broken_summary(broken: &HashMap<String, Broken>) -> Option<String> {
    let mut paths: Vec<&String> = broken.keys().collect();
    paths.sort();
    let first = paths.first()?;
    let reason = &broken[*first].reason;
    let more = match paths.len() {
        1 => String::new(),
        n => format!(" (and {} more)", n - 1),
    };
    Some(format!("cannot load {first}: {reason}{more}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state_in(folder: &Path, data: &Path) -> AppState {
        let state = AppState::load(Storage::new(data.to_path_buf()));
        let settings = Settings {
            folder: folder.display().to_string(),
            ..Default::default()
        };
        state.with(|i| i.settings = settings);
        state
    }

    #[test]
    fn board_state_says_whether_undo_has_something() {
        use super::super::undo::{UndoAction, UndoEntry};
        let data = tempfile::tempdir().unwrap();
        let state = AppState::load(Storage::new(data.path().to_path_buf()));
        let json = serde_json::to_value(state.snapshot()).unwrap();
        assert_eq!(json["can_undo"], false);
        state.with(|i| {
            i.undo.push(UndoEntry {
                kind: UndoKind::Delete,
                action: UndoAction::Restore {
                    trash_name: "a.md".into(),
                    path: "a.md".into(),
                    base: "1-1".into(),
                },
            })
        });
        assert!(state.snapshot().can_undo);
        assert_eq!(
            serde_json::to_value(state.snapshot()).unwrap()["can_undo"],
            true
        );
    }

    #[test]
    fn sync_requested_while_running_runs_again() {
        let running = AtomicBool::new(false);
        let rescan = AtomicBool::new(false);
        let mut passes = 0;
        let ids = coalesced(&running, &rescan, || {
            passes += 1;
            if passes == 1 {
                // Someone asks for a sync while this pass runs.
                assert_eq!(coalesced(&running, &rescan, || unreachable!()), Ok(vec![]));
            }
            Ok(vec![format!("p{passes}")])
        })
        .unwrap();
        assert_eq!(passes, 2);
        assert_eq!(ids, vec!["p1", "p2"]);
        assert!(!running.load(Ordering::SeqCst));
        assert!(!rescan.load(Ordering::SeqCst));
    }

    #[test]
    fn upsert_and_lookup_without_copying_the_board() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        let tip = Tip::parse("a.md", Some("1".into()), "---\ntitle: A\n---\n").unwrap();
        state.update_board(|b| b.upsert(tip.clone()));
        assert_eq!(state.tip("a"), Some(tip.clone()));
        assert!(state.storage().load_cache().is_empty(), "written on flush");
        state.flush_cache();
        assert_eq!(state.storage().load_cache(), vec![tip]);
        // Nothing changed since: no rewrite.
        std::fs::remove_file(
            state
                .storage()
                .dir()
                .join(super::super::storage::CACHE_FILE),
        )
        .unwrap();
        state.flush_cache();
        assert!(state.storage().load_cache().is_empty());
        assert!(state.tip("missing").is_none());
    }

    #[test]
    fn running_flag_resets_on_drop() {
        let flag = AtomicBool::new(false);
        {
            let _a = Running::start(&flag).unwrap();
            assert!(Running::start(&flag).is_none());
        }
        assert!(Running::start(&flag).is_some());
    }
}
