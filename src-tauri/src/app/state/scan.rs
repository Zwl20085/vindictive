//! One scan of the tips folder: list it, read the files whose stamp is new
//! (several at a time), and fold the result into the board.
//!
//! The lock is taken only for short sections; files are read without it.
//! A tip a command wrote while the scan was reading is newer than what the
//! scan read, and wins.

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use super::{AppState, Broken};
use crate::app::board::SyncPlan;
use crate::core::tip::Tip;
use crate::sync::folder::{conflict_summary, FileEntry, FolderError, FolderStore};
use crate::sync::par;

/// More new tips than this in one scan is a bulk arrival (a folder that came
/// back, a big copy), not something to toast about tip by tip.
const MAX_ANNOUNCED_NEW_TIPS: usize = 10;
/// From this many new tips on, they are also a bulk arrival when they make
/// up more than half of the board.
const BULK_MIN_NEW_TIPS: usize = 3;
/// A broken file whose stamp has not changed is still read again after
/// this long: a quick fix of the same length can land in the same
/// filesystem timestamp tick and leave the stamp as it was. Each failed
/// retry doubles the wait, up to `BROKEN_RETRY_MAX`.
pub(super) const BROKEN_RETRY: Duration = Duration::from_secs(5);
pub(super) const BROKEN_RETRY_MAX: Duration = Duration::from_secs(5 * 60);

/// The board's `(path, stamp)` pairs, all a scan needs of it.
type Seen = Vec<(String, Option<String>)>;

/// What reading one changed file gave.
enum Fetched {
    Tip(Box<Tip>),
    /// Not loadable: the stamp that failed, why, and whether a retry on a
    /// timer can help (not for a file over the size cap: fixing it changes
    /// its length, so its stamp).
    Broken(String, String, bool),
    /// Being written right now; the next scan reads the finished file.
    Changing,
}

/// A broken file is due for another read at `now` (its stamp unchanged).
pub(super) fn retry_due(broken: &Broken, now: Instant) -> bool {
    broken
        .retry_after
        .is_some_and(|wait| now.saturating_duration_since(broken.last_attempt) >= wait)
}

/// The wait before the next timed retry of a file that failed again with
/// stamp `stamp`, after `previous` (its last failure, if any).
fn next_retry(previous: Option<&Broken>, stamp: &str, timer: bool) -> Option<Duration> {
    if !timer {
        return None;
    }
    let wait = match previous
        .filter(|b| b.stamp == stamp)
        .and_then(|b| b.retry_after)
    {
        Some(last) => (last * 2).min(BROKEN_RETRY_MAX),
        None => BROKEN_RETRY,
    };
    Some(wait)
}

impl AppState {
    /// Rescan the folder: `(board changed, ids of new tips)`.
    pub(crate) fn sync_inner(&self) -> Result<(bool, Vec<String>), String> {
        let store = self.store()?;
        // Board first, listing second: a tip created in between is then in
        // the listing (and read), never mistaken for a deleted one. Only the
        // path -> stamp pairs are taken, not the whole board.
        let seen: Seen = self.with(|i| {
            i.board
                .tips
                .iter()
                .map(|t| (t.path.clone(), t.sha.clone()))
                .collect()
        });
        let listing = store.list().map_err(|e| e.to_string())?;
        // The copies stay on the board as tips; the summary only flags them.
        let conflicts = conflict_summary(&listing);
        self.with(|i| i.conflicts = conflicts);
        if !self.empty_folder_confirmed(&listing, &seen) {
            return Ok((false, Vec::new()));
        }
        let plan = self.plan_scan(&seen, &listing);
        if plan.to_fetch.is_empty() && plan.removed.is_empty() {
            return Ok((false, Vec::new()));
        }
        let fetched = fetch(&store, &plan.to_fetch);
        let tips = self.record_fetched(fetched);
        Ok(self.fold_in(&seen, tips, &plan.removed))
    }

    /// False while an empty listing over a non-empty board waits for a
    /// second scan to agree, so a folder that briefly vanishes (OneDrive
    /// unmounting) does not wipe the board.
    fn empty_folder_confirmed(&self, listing: &[FileEntry], seen: &Seen) -> bool {
        if !listing.is_empty() || seen.is_empty() {
            self.with(|i| i.pending_wipe = false);
            return true;
        }
        let confirmed = self.with(|i| {
            let confirmed = i.pending_wipe;
            i.pending_wipe = !confirmed;
            confirmed
        });
        if !confirmed {
            log::warn!(
                "tips folder is empty but the board has {} tips; waiting for the next scan",
                seen.len()
            );
        }
        confirmed
    }

    /// What to read and what is gone, leaving out broken files that have
    /// not changed. A broken file is retried once it changes (or is gone),
    /// and also every `BROKEN_RETRY`, since a quick same-length fix can keep
    /// the stamp. An entry being retried stays (with its error) until the
    /// read succeeds, so the sync dot does not flicker.
    fn plan_scan(&self, seen: &Seen, listing: &[FileEntry]) -> SyncPlan<FileEntry> {
        let stamps: HashMap<&str, &str> = listing
            .iter()
            .map(|f| (f.path.as_str(), f.stamp.as_str()))
            .collect();
        let now_instant = Instant::now();
        let skipped: HashSet<String> = self.with(|i| {
            i.broken
                .retain(|path, b| stamps.get(path.as_str()) == Some(&b.stamp.as_str()));
            i.broken
                .iter()
                .filter(|(_, b)| !retry_due(b, now_instant))
                .map(|(path, _)| path.clone())
                .collect()
        });
        let mut plan = plan(seen, listing);
        plan.to_fetch.retain(|f| !skipped.contains(&f.path));
        plan
    }

    /// Note which files are broken and which loaded again; returns the tips.
    fn record_fetched(&self, fetched: Vec<(String, Fetched)>) -> Vec<Tip> {
        let attempt = Instant::now();
        self.with(|i| {
            fetched
                .into_iter()
                .filter_map(|(path, result)| match result {
                    Fetched::Tip(tip) => {
                        i.broken.remove(&path);
                        Some(*tip)
                    }
                    Fetched::Broken(stamp, reason, timer) => {
                        let retry_after = next_retry(i.broken.get(&path), &stamp, timer);
                        let broken = Broken {
                            stamp,
                            reason,
                            last_attempt: attempt,
                            retry_after,
                        };
                        i.broken.insert(path, broken);
                        None
                    }
                    Fetched::Changing => None,
                })
                .collect()
        })
    }

    /// Apply `fetched` and `removed` to the *current* board, skipping any
    /// tip a command wrote while the files were read: that write is newer.
    /// Returns whether the board changed and the new ids worth announcing.
    /// A change marks the offline cache for the next `flush_cache`.
    fn fold_in(&self, seen: &Seen, fetched: Vec<Tip>, removed: &[String]) -> (bool, Vec<String>) {
        // First tip per path wins, as `Iterator::find` did before.
        let seen: HashMap<&str, &Option<String>> = seen
            .iter()
            .rev()
            .map(|(p, sha)| (p.as_str(), sha))
            .collect();
        self.with(|i| {
            let current = std::mem::take(&mut i.board);
            let (fetched, removed, changed) = {
                let now: HashMap<&str, &Tip> = current
                    .tips
                    .iter()
                    .rev()
                    .map(|t| (t.path.as_str(), t))
                    .collect();
                let untouched =
                    |path: &str| now.get(path).map(|t| &t.sha) == seen.get(path).copied();
                let fetched: Vec<Tip> =
                    fetched.into_iter().filter(|t| untouched(&t.path)).collect();
                let removed: Vec<String> =
                    removed.iter().filter(|p| untouched(p)).cloned().collect();
                // A removed path is on the board (it was seen and is
                // untouched); a fetched tip changes the board unless it is
                // equal to the one there.
                let changed = !removed.is_empty()
                    || fetched.iter().any(|t| now.get(t.path.as_str()) != Some(&t));
                (fetched, removed, changed)
            };
            let had_tips = !current.tips.is_empty();
            if !changed {
                i.board = current;
                return (false, Vec::new());
            }
            let (next, new_ids) = current.apply(fetched, &removed);
            i.board = next;
            i.image_cache.clear();
            i.cache_dirty = true;
            (true, announced(had_tips, new_ids, i.board.tips.len()))
        })
    }
}

/// Read and parse the changed files, several at a time.
fn fetch(store: &FolderStore, entries: &[FileEntry]) -> Vec<(String, Fetched)> {
    par::map(entries, |entry| {
        let result = match store.read_listed(entry) {
            Ok((text, stamp)) => match Tip::parse(&entry.path, Some(stamp.clone()), &text) {
                Ok(tip) => Fetched::Tip(Box::new(tip)),
                Err(e) => Fetched::Broken(stamp, e.to_string(), true),
            },
            Err(FolderError::Changing(_)) => Fetched::Changing,
            Err(e @ FolderError::TooLarge(_)) => {
                Fetched::Broken(entry.stamp.clone(), e.to_string(), false)
            }
            Err(e) => Fetched::Broken(entry.stamp.clone(), e.to_string(), true),
        };
        (entry.path.clone(), result)
    })
}

/// The new ids to toast about: none on the first load, none in a bulk
/// arrival.
fn announced(had_tips: bool, new_ids: Vec<String>, total: usize) -> Vec<String> {
    if !had_tips {
        Vec::new()
    } else if is_bulk(new_ids.len(), total) {
        log::info!("{} new tips at once; not announcing them", new_ids.len());
        Vec::new()
    } else {
        new_ids
    }
}

/// What to read and what is gone, from the board's `(path, stamp)` pairs
/// and the folder listing. Same result as `Board::plan`, without needing a
/// copy of the board, and keeping each listed stamp with its path.
pub(super) fn plan(seen: &[(String, Option<String>)], files: &[FileEntry]) -> SyncPlan<FileEntry> {
    let known: HashMap<&str, &str> = seen
        .iter()
        .map(|(p, sha)| (p.as_str(), sha.as_deref().unwrap_or("")))
        .collect();
    let to_fetch = files
        .iter()
        .filter(|f| known.get(f.path.as_str()) != Some(&f.stamp.as_str()))
        .cloned()
        .collect();
    let present: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
    let removed = seen
        .iter()
        .filter(|(p, _)| !present.contains(p.as_str()))
        .map(|(p, _)| p.clone())
        .collect();
    SyncPlan { to_fetch, removed }
}

/// `new` tips arriving on a board of `total` (counting them) are a bulk
/// arrival: too many to toast one by one.
pub(super) fn is_bulk(new: usize, total: usize) -> bool {
    new > MAX_ANNOUNCED_NEW_TIPS || (new >= BULK_MIN_NEW_TIPS && new * 2 > total)
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::super::{broken_summary, now, sync_summary};
    use super::*;
    use crate::app::board::Board;
    use crate::app::settings::Settings;
    use crate::app::storage::Storage;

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
    fn scan_loads_changes_and_reports_quiet_folders() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        let store = FolderStore::open(folder.path()).unwrap();
        store
            .write_text(
                "a.md",
                "---
title: A
---
",
                None,
            )
            .unwrap();

        let (changed, new_ids) = state.sync_inner().unwrap();
        assert!(changed);
        assert!(new_ids.is_empty(), "first load announces nothing");
        assert_eq!(state.board().get("a").unwrap().front.title, "A");

        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));

        store
            .write_text(
                "b.md",
                "---
title: B
---
",
                None,
            )
            .unwrap();
        assert_eq!(state.sync_inner().unwrap(), (true, vec!["b".to_string()]));

        std::fs::remove_file(folder.path().join("a.md")).unwrap();
        assert!(state.sync_inner().unwrap().0);
        assert!(state.board().get("a").is_none());
    }

    #[test]
    fn a_changed_scan_marks_the_cache_and_a_flush_writes_it() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        write_tip(folder.path(), "a.md", "A");
        state.sync_inner().unwrap();
        assert!(state.with(|i| i.cache_dirty));
        state.flush_cache();
        assert!(!state.with(|i| i.cache_dirty));
        let cached = state.storage().load_cache();
        assert_eq!(cached, state.with(|i| i.board.tips.clone()));
        // A restart from the cache finds nothing to read.
        let restarted = state_in(folder.path(), data.path());
        assert_eq!(restarted.with(|i| i.board.tips.len()), 1);
        assert_eq!(restarted.sync_inner().unwrap(), (false, vec![]));
        assert!(
            !restarted.with(|i| i.cache_dirty),
            "a quiet scan writes nothing"
        );
    }

    #[test]
    fn a_rewrite_with_the_same_text_is_still_a_change_of_stamp() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        write_tip(folder.path(), "a.md", "A");
        state.sync_inner().unwrap();
        let before = state.tip("a").unwrap().sha;
        let path = folder.path().join("a.md");
        write_tip(folder.path(), "a.md", "A");
        std::fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(std::time::SystemTime::now() + Duration::from_secs(5))
            .unwrap();
        assert_eq!(state.sync_inner().unwrap(), (true, vec![]));
        assert_ne!(
            state.tip("a").unwrap().sha,
            before,
            "new stamp, so writes do not conflict"
        );
    }

    #[test]
    fn broken_files_are_skipped_until_saved_again() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        std::fs::write(
            folder.path().join("bad.md"),
            "---
title: [unclosed
---
",
        )
        .unwrap();
        state.sync_inner().unwrap();
        assert!(state.board().get("bad").is_none());
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        let summary = state.with(|i| broken_summary(&i.broken)).unwrap();
        assert!(summary.starts_with("cannot load bad.md"), "{summary}");
        std::fs::write(
            folder.path().join("bad.md"),
            "---
title: Fixed now
---
",
        )
        .unwrap();
        // The fix has the same length; on a fast machine both writes can
        // share a timestamp tick, so move the clock on explicitly.
        set_mtime(
            &folder.path().join("bad.md"),
            std::time::SystemTime::now() + Duration::from_secs(2),
        );
        state.sync_inner().unwrap();
        assert_eq!(state.board().get("bad").unwrap().front.title, "Fixed now");
        assert!(state.with(|i| i.broken.is_empty()));
    }

    fn set_mtime(path: &Path, when: std::time::SystemTime) {
        std::fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(when)
            .unwrap();
    }

    #[test]
    fn broken_files_are_retried_when_the_stamp_cannot_tell() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        let path = folder.path().join("bad.md");
        std::fs::write(&path, "---\ntitle: [unclosed\n---\n").unwrap();
        let first = std::fs::metadata(&path).unwrap().modified().unwrap();
        state.sync_inner().unwrap();
        assert!(state.with(|i| i.broken.contains_key("bad.md")));

        // Same length, same modification time: the stamp is unchanged.
        std::fs::write(&path, "---\ntitle: Fixed now\n---\n").unwrap();
        set_mtime(&path, first);
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        assert!(state.board().get("bad").is_none(), "skipped while recent");
        let summary = state.with(|i| sync_summary(&i.broken, None)).unwrap();
        assert!(summary.starts_with("cannot load bad.md"), "{summary}");

        // Once the retry interval has passed, it is read again.
        state.with(|i| {
            let b = i.broken.get_mut("bad.md").unwrap();
            b.last_attempt = b.last_attempt.checked_sub(BROKEN_RETRY).unwrap();
        });
        assert!(state.sync_inner().unwrap().0);
        assert_eq!(state.board().get("bad").unwrap().front.title, "Fixed now");
        assert!(state.with(|i| i.broken.is_empty()));
    }

    #[test]
    fn retry_is_due_after_the_interval() {
        let t = Instant::now();
        let at = |last_attempt, retry_after| Broken {
            stamp: "1-1".into(),
            reason: "x".into(),
            last_attempt,
            retry_after,
        };
        let b = at(t, Some(BROKEN_RETRY));
        assert!(!retry_due(&b, t));
        assert!(!retry_due(&b, t + BROKEN_RETRY - Duration::from_millis(1)));
        assert!(retry_due(&b, t + BROKEN_RETRY));
        // A clock that seems to run backwards never triggers a retry.
        assert!(!retry_due(&at(t + BROKEN_RETRY, Some(BROKEN_RETRY)), t));
        // No timed retry at all: only a new stamp brings it back.
        assert!(!retry_due(&at(t, None), t + BROKEN_RETRY_MAX * 10));
    }

    #[test]
    fn failed_retries_back_off_and_a_new_stamp_starts_over() {
        let b = |stamp: &str, retry_after| Broken {
            stamp: stamp.into(),
            reason: "x".into(),
            last_attempt: Instant::now(),
            retry_after,
        };
        assert_eq!(next_retry(None, "s", true), Some(BROKEN_RETRY));
        let first = b("s", Some(BROKEN_RETRY));
        assert_eq!(next_retry(Some(&first), "s", true), Some(BROKEN_RETRY * 2));
        let long = b("s", Some(BROKEN_RETRY_MAX));
        assert_eq!(next_retry(Some(&long), "s", true), Some(BROKEN_RETRY_MAX));
        assert_eq!(next_retry(Some(&long), "new", true), Some(BROKEN_RETRY));
        assert_eq!(next_retry(None, "s", false), None, "over the cap");
    }

    #[test]
    fn a_file_over_the_size_cap_is_broken_and_not_reread_until_it_changes() {
        use crate::sync::folder::MAX_TIP_BYTES;
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        let path = folder.path().join("huge.md");
        std::fs::File::create(&path)
            .unwrap()
            .set_len(MAX_TIP_BYTES + 1)
            .unwrap();
        state.sync_inner().unwrap();
        let summary = state.with(|i| broken_summary(&i.broken)).unwrap();
        assert!(
            summary.contains("huge.md") && summary.contains("4 MiB"),
            "{summary}"
        );
        // Long past any timed retry, it is still not read again.
        state.with(|i| {
            let b = i.broken.get_mut("huge.md").unwrap();
            assert_eq!(b.retry_after, None);
            b.last_attempt = b.last_attempt.checked_sub(BROKEN_RETRY_MAX).unwrap();
        });
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        // Cut down to a real task: a new stamp, read at once.
        std::fs::write(&path, "---\ntitle: Small now\n---\n").unwrap();
        assert!(state.sync_inner().unwrap().0);
        assert_eq!(state.board().get("huge").unwrap().front.title, "Small now");
    }

    #[test]
    fn missing_folder_is_reported() {
        let data = tempfile::tempdir().unwrap();
        let state = state_in(&data.path().join("gone"), data.path());
        assert!(state.sync_inner().is_err());
        let unset = AppState::load(Storage::new(data.path().to_path_buf()));
        assert!(unset.store().unwrap_err().contains("Settings"));
    }

    #[test]
    fn non_utf8_files_are_reported_not_retried() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        std::fs::write(folder.path().join("gbk.md"), [0xC4u8, 0xE3, 0xBA, 0xC3]).unwrap();
        state.sync_inner().unwrap();
        assert!(state.with(|i| i.broken.contains_key("gbk.md")));
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
    }

    fn write_tip(folder: &Path, name: &str, title: &str) {
        std::fs::write(folder.join(name), format!("---\ntitle: {title}\n---\n")).unwrap();
    }

    #[test]
    fn empty_folder_wipes_only_after_two_scans() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        write_tip(folder.path(), "a.md", "A");
        write_tip(folder.path(), "b.md", "B");
        state.sync_inner().unwrap();

        // The folder blinks out for one scan and comes back: nothing changes
        // and nothing is announced as new.
        std::fs::remove_file(folder.path().join("a.md")).unwrap();
        std::fs::remove_file(folder.path().join("b.md")).unwrap();
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        assert_eq!(state.with(|i| i.board.tips.len()), 2);
        write_tip(folder.path(), "a.md", "A");
        write_tip(folder.path(), "b.md", "B");
        let (_, new_ids) = state.sync_inner().unwrap();
        assert!(new_ids.is_empty(), "{new_ids:?}");
        assert!(!state.with(|i| i.pending_wipe));

        // Empty on two scans in a row: really emptied.
        std::fs::remove_file(folder.path().join("a.md")).unwrap();
        std::fs::remove_file(folder.path().join("b.md")).unwrap();
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        assert!(state.sync_inner().unwrap().0);
        assert!(state.with(|i| i.board.tips.is_empty()));
        assert!(!state.with(|i| i.pending_wipe));
    }

    #[test]
    fn trashed_tips_are_never_scanned_and_the_wipe_guard_holds() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        write_tip(folder.path(), "a.md", "A");
        write_tip(folder.path(), "b.md", "B");
        state.sync_inner().unwrap();
        let store = FolderStore::open(folder.path()).unwrap();
        let at = now();
        // Deleted from the app: the file goes to the trash and the tip off
        // the board at once.
        let stamp = state.tip("a").unwrap().sha.unwrap();
        store.trash("a.md", &stamp, at).unwrap();
        state.update_board(|b| b.remove("a"));
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        assert!(state.tip("a").is_none(), "the trashed copy is not read");
        // Deleting the last tip leaves an empty listing and an empty board,
        // so there is nothing for the two-scan guard to hold back.
        let stamp = state.tip("b").unwrap().sha.unwrap();
        store.trash("b.md", &stamp, at).unwrap();
        state.update_board(|b| b.remove("b"));
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        assert!(!state.with(|i| i.pending_wipe));
        assert!(state.with(|i| i.board.tips.is_empty()));
        // Deleted elsewhere (the CLI) while the board still shows it: the
        // trash folder does not count as content, and the guard still asks
        // for a second empty scan.
        store.restore("b.md").unwrap();
        state.sync_inner().unwrap();
        let stamp = state.tip("b").unwrap().sha.unwrap();
        store.trash("b.md", &stamp, at).unwrap();
        assert_eq!(state.sync_inner().unwrap(), (false, vec![]));
        assert!(state.with(|i| i.pending_wipe));
        assert!(state.sync_inner().unwrap().0);
        assert!(state.with(|i| i.board.tips.is_empty()));
    }

    #[test]
    fn bulk_arrivals_are_not_announced() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        write_tip(folder.path(), "a.md", "A");
        write_tip(folder.path(), "b.md", "B");
        state.sync_inner().unwrap();

        // Three new tips on a board of two: more than half, so a bulk arrival.
        for n in 0..3 {
            write_tip(folder.path(), &format!("x{n}.md"), "X");
        }
        let (changed, new_ids) = state.sync_inner().unwrap();
        assert!(changed);
        assert!(new_ids.is_empty(), "{new_ids:?}");

        // One more is announced as usual.
        write_tip(folder.path(), "c.md", "C");
        assert_eq!(state.sync_inner().unwrap(), (true, vec!["c".to_string()]));

        assert!(is_bulk(11, 1000));
        assert!(!is_bulk(10, 1000));
        assert!(!is_bulk(2, 3));
        assert!(is_bulk(3, 5));
        assert!(!is_bulk(3, 6));
    }

    #[test]
    fn plan_matches_board_plan() {
        let tips: Vec<Tip> = [("a.md", "1"), ("b.md", "2"), ("c.md", "3")]
            .iter()
            .map(|(p, sha)| Tip::parse(p, Some(sha.to_string()), "---\ntitle: T\n---\n").unwrap())
            .collect();
        let board = Board::new(tips);
        let listing: Vec<FileEntry> = [("a.md", "1"), ("b.md", "changed"), ("d.md", "4")]
            .iter()
            .map(|(p, s)| FileEntry {
                path: p.to_string(),
                stamp: s.to_string(),
            })
            .collect();
        let seen: Vec<(String, Option<String>)> = board
            .tips
            .iter()
            .map(|t| (t.path.clone(), t.sha.clone()))
            .collect();
        let ours = plan(&seen, &listing);
        let theirs = board.plan(&listing);
        let paths: Vec<String> = ours.to_fetch.iter().map(|f| f.path.clone()).collect();
        assert_eq!(paths, theirs.to_fetch);
        assert_eq!(ours.removed, theirs.removed);
        assert_eq!(
            ours.to_fetch[0].stamp, "changed",
            "listed stamps travel along"
        );
    }

    #[test]
    fn conflict_copies_are_flagged_and_kept() {
        let folder = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), data.path());
        write_tip(folder.path(), "a.md", "A");
        write_tip(folder.path(), "a-DESKTOP-AB12CD3.md", "A");
        state.sync_inner().unwrap();
        let conflicts = state.with(|i| i.conflicts.clone());
        let summary = state.with(|i| sync_summary(&i.broken, i.conflicts.as_deref()));
        assert_eq!(summary, conflicts);
        assert!(conflicts
            .unwrap()
            .contains("a-DESKTOP-AB12CD3.md (of a.md)"));
        assert_eq!(
            state.with(|i| i.board.tips.len()),
            2,
            "copies are not hidden"
        );
        let broken: HashMap<String, Broken> = [(
            "b.md".to_string(),
            Broken {
                stamp: "s".to_string(),
                reason: "bad".to_string(),
                last_attempt: Instant::now(),
                retry_after: Some(BROKEN_RETRY),
            },
        )]
        .into();
        assert_eq!(
            sync_summary(&broken, Some("c")).as_deref(),
            Some("cannot load b.md: bad; c")
        );
        assert_eq!(sync_summary(&HashMap::new(), None), None);
    }
}
