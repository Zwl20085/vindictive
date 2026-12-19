//! The trash: `<tips folder>/.trash/`. Deleting a tip moves its file there
//! unchanged and writes a sidecar `<name>.deleted` with the deletion time.
//! The trash lives inside the tips folder on purpose, so OneDrive carries it
//! to the other machines too. The folder scan never reads it (it is a
//! hidden sub-folder), so a trashed tip is never shown as a task.
//!
//! Restoring moves the file back byte for byte; if its name is taken by
//! then, it gets the next free name (`name-2.md`). Entries are purged 30
//! days after the deletion time in their sidecar (not the file's modified
//! time, which a move keeps from before the delete).

use std::path::{Path, PathBuf};

use chrono::{Duration, NaiveDateTime};
use serde::Serialize;

use super::folder::{
    io, is_tmp_name, retry_in_use, write_durably, FolderError, FolderStore, Result, WRITE_LOCK,
};
use super::rename::rename_no_replace;
use crate::core::tip::Tip;

/// Names tried before giving up when each is taken between the free-name
/// check and the move.
const NAME_ATTEMPTS: usize = 16;
/// Sub-folder of the tips folder holding deleted tips.
pub const TRASH_DIR: &str = ".trash";
/// Suffix of the sidecar next to each trashed file.
pub const SIDECAR_SUFFIX: &str = ".deleted";
/// Entries older than this (by their sidecar time) are purged.
pub const PURGE_AFTER_DAYS: i64 = 30;
/// How the deletion time is written in the sidecar (local time).
const TIME_FORMAT: &str = "%Y-%m-%dT%H:%M:%S";

/// One deleted tip, as the trash list shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TrashItem {
    /// File name inside `.trash/`; what `restore` takes.
    pub name: String,
    /// The tip's title, or the file name when the file does not parse.
    pub title: String,
    /// When it was deleted (local time). For an entry whose sidecar is
    /// missing or unreadable, the file's modified time.
    pub deleted_at: NaiveDateTime,
}

/// What a sidecar says.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Sidecar {
    deleted_at: NaiveDateTime,
    /// The name the file had in the tips folder, when it differs from its
    /// name in the trash (a second `a.md` deleted is `.trash/a-2.md`).
    original: Option<String>,
}

impl Sidecar {
    fn render(&self, trash_name: &str) -> String {
        let mut text = format!("deleted_at: {}\n", self.deleted_at.format(TIME_FORMAT));
        let original = self.original.as_deref().unwrap_or(trash_name);
        text.push_str(&format!("original: {original}\n"));
        text
    }

    /// `deleted_at: <time>` and an optional `original: <name>`, one per
    /// line; unknown lines are ignored. `None` without a readable time.
    fn parse(text: &str) -> Option<Sidecar> {
        let mut deleted_at = None;
        let mut original = None;
        for line in text.lines() {
            let Some((key, value)) = line.split_once(':') else {
                continue;
            };
            let value = value.trim();
            match key.trim() {
                "deleted_at" => {
                    deleted_at = NaiveDateTime::parse_from_str(value, TIME_FORMAT).ok();
                }
                "original" if is_plain_md_name(value) => original = Some(value.to_string()),
                _ => {}
            }
        }
        Some(Sidecar {
            deleted_at: deleted_at?,
            original,
        })
    }
}

/// A bare `*.md` file name: no folders, no drive or stream (`:`), not hidden.
fn is_plain_md_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains(['/', '\\', ':'])
        && !name.starts_with('.')
        && name != ".."
        && name.to_ascii_lowercase().ends_with(".md")
}

fn sidecar_name(name: &str) -> String {
    format!("{name}{SIDECAR_SUFFIX}")
}

/// `name`, else `stem-2.md`, `stem-3.md`, ... : the first `taken` refuses.
fn free_name(name: &str, taken: impl Fn(&str) -> bool) -> String {
    let stem = name
        .get(..name.len().saturating_sub(3))
        .filter(|_| name.to_ascii_lowercase().ends_with(".md"))
        .unwrap_or(name);
    std::iter::once(name.to_string())
        .chain((2..).map(|n| format!("{stem}-{n}.md")))
        .find(|candidate| !taken(candidate))
        .expect("unbounded iterator")
}

fn modified(path: &Path) -> Option<NaiveDateTime> {
    let time = std::fs::metadata(path).and_then(|m| m.modified()).ok()?;
    Some(chrono::DateTime::<chrono::Local>::from(time).naive_local())
}

impl FolderStore {
    fn trash_dir(&self) -> PathBuf {
        self.root().join(TRASH_DIR)
    }

    /// Move tip file `rel` (directly in the folder) to the trash if it is
    /// still the version with stamp `expected`. Returns its name in the trash.
    pub fn trash(&self, rel: &str, expected: &str, now: NaiveDateTime) -> Result<String> {
        if !is_plain_md_name(rel) {
            return Err(FolderError::BadPath(rel.to_string()));
        }
        let path = self.resolve(rel)?;
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        self.check_unchanged(rel, &path, Some(expected))?;
        let dir = self.trash_dir();
        std::fs::create_dir_all(&dir).map_err(|e| io("cannot create", &dir, e))?;
        let taken = |n: &str| dir.join(n).exists() || dir.join(sidecar_name(n)).exists();
        trash_as(rel, &path, &dir, now, taken)
    }

    /// Every tip in the trash, newest deletion first.
    pub fn list_trash(&self) -> Result<Vec<TrashItem>> {
        let dir = self.trash_dir();
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(io("cannot list", &dir, e)),
        };
        let mut items: Vec<TrashItem> = entries
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.metadata().is_ok_and(|m| m.is_file()))
            .filter_map(|entry| entry.file_name().to_str().map(str::to_string))
            .filter(|name| is_plain_md_name(name) && !is_tmp_name(name))
            .map(|name| self.trash_item(&dir, name))
            .collect();
        items.sort_by(|a, b| b.deleted_at.cmp(&a.deleted_at).then(a.name.cmp(&b.name)));
        Ok(items)
    }

    fn trash_item(&self, dir: &Path, name: String) -> TrashItem {
        let path = dir.join(&name);
        let deleted_at = read_sidecar(dir, &name)
            .map(|s| s.deleted_at)
            .or_else(|| modified(&path))
            .unwrap_or_default();
        let title = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| Tip::parse(&name, None, &text).ok())
            .map(|tip| tip.front.title)
            .unwrap_or_else(|| name.trim_end_matches(".md").to_string());
        TrashItem {
            name,
            title,
            deleted_at,
        }
    }

    /// Move `name` from the trash back into the folder, byte for byte, under
    /// its original name, or the next free one if that is taken. Returns the
    /// name it now has in the folder.
    pub fn restore(&self, name: &str) -> Result<String> {
        let name = name.trim();
        if !is_plain_md_name(name) {
            return Err(FolderError::BadPath(name.to_string()));
        }
        let dir = self.trash_dir();
        let source = self.resolve(&format!("{TRASH_DIR}/{name}"))?;
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        if !source.is_file() {
            return Err(FolderError::NotInTrash(name.to_string()));
        }
        let original = read_sidecar(&dir, name)
            .and_then(|s| s.original)
            .unwrap_or_else(|| name.to_string());
        let root = self.root().to_path_buf();
        let target_name = restore_as(&source, &root, &original, |n| root.join(n).exists())?;
        let _ = std::fs::remove_file(dir.join(sidecar_name(name)));
        Ok(target_name)
    }

    /// Delete everything in the trash for good. Returns how many tips
    /// (trashed `.md` files) were removed.
    pub fn empty_trash(&self) -> Result<usize> {
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        let dir = self.trash_dir();
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
            Err(e) => return Err(io("cannot list", &dir, e)),
        };
        let mut removed = 0;
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            if !entry.metadata().is_ok_and(|m| m.is_file()) {
                continue;
            }
            std::fs::remove_file(&path).map_err(|e| io("cannot delete", &path, e))?;
            let name = entry.file_name();
            if name.to_str().is_some_and(is_plain_md_name) {
                removed += 1;
            }
        }
        let _ = std::fs::remove_dir(&dir);
        Ok(removed)
    }

    /// Remove entries deleted more than `PURGE_AFTER_DAYS` before `now`, by
    /// their sidecar time. A file without a readable sidecar is kept (only
    /// emptying the trash removes it); a sidecar whose file is gone is
    /// removed once it is that old too. Returns how many tips were purged.
    pub fn purge_trash(&self, now: NaiveDateTime) -> Result<usize> {
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        let dir = self.trash_dir();
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
            Err(e) => return Err(io("cannot list", &dir, e)),
        };
        let cutoff = now - Duration::days(PURGE_AFTER_DAYS);
        let mut purged = 0;
        for entry in entries.filter_map(|e| e.ok()) {
            let Some(file) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            let Some(name) = file.strip_suffix(SIDECAR_SUFFIX) else {
                continue;
            };
            let old = read_sidecar(&dir, name).is_some_and(|s| s.deleted_at < cutoff);
            if !old || !is_plain_md_name(name) {
                continue;
            }
            let trashed = dir.join(name);
            if trashed.is_file() {
                std::fs::remove_file(&trashed).map_err(|e| io("cannot delete", &trashed, e))?;
                purged += 1;
            }
            let sidecar = entry.path();
            std::fs::remove_file(&sidecar).map_err(|e| io("cannot delete", &sidecar, e))?;
        }
        Ok(purged)
    }
}

/// Move tip `rel` (at `path`) into the trash folder `dir` under its name or
/// the next free one, sidecar first: a crash in between leaves a sidecar
/// without a file, which the purge removes, never a trashed file without
/// its time. `taken` is the free-name check.
fn trash_as(
    rel: &str,
    path: &Path,
    dir: &Path,
    now: NaiveDateTime,
    taken: impl Fn(&str) -> bool,
) -> Result<String> {
    let sidecar_path = |name: &str| dir.join(sidecar_name(name));
    let write_sidecar = |name: &str| {
        let sidecar = Sidecar {
            deleted_at: now,
            original: (name != rel).then(|| rel.to_string()),
        };
        write_durably(&sidecar_path(name), &sidecar.render(name))
            .map_err(|e| io("cannot write", &sidecar_path(name), e))
    };
    let drop_sidecar = |name: &str| {
        let _ = std::fs::remove_file(sidecar_path(name));
    };
    let target = Target {
        what: "cannot move to the trash",
        dir,
        wanted: rel,
    };
    move_to_free_name(&target, path, taken, write_sidecar, drop_sidecar)
}

/// Move `source` from the trash into `root` as `original` or the next free name.
fn restore_as(
    source: &Path,
    root: &Path,
    original: &str,
    taken: impl Fn(&str) -> bool,
) -> Result<String> {
    let target = Target {
        what: "cannot restore",
        dir: root,
        wanted: original,
    };
    move_to_free_name(&target, source, taken, |_| Ok(()), |_| {})
}

/// Where `move_to_free_name` puts a file, and how its failure reads.
struct Target<'a> {
    what: &'static str,
    dir: &'a Path,
    wanted: &'a str,
}

/// Move `from` to `target.dir` under `target.wanted` or the next free name,
/// never replacing a file: a name that `taken` saw free but another program
/// took before the move is skipped, and the next one tried. `prepare` runs
/// before each try and `unprepare` after a failed one.
fn move_to_free_name(
    target: &Target,
    from: &Path,
    taken: impl Fn(&str) -> bool,
    prepare: impl Fn(&str) -> Result<()>,
    unprepare: impl Fn(&str),
) -> Result<String> {
    let mut lost: Vec<String> = Vec::new();
    for _ in 0..NAME_ATTEMPTS {
        let name = free_name(target.wanted, |n| lost.iter().any(|l| l == n) || taken(n));
        prepare(&name)?;
        let to = target.dir.join(&name);
        match retry_in_use(&name, || rename_no_replace(from, &to)) {
            Ok(()) => return Ok(name),
            Err(Err(e)) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                unprepare(&name);
                lost.push(name);
            }
            Err(e) => {
                unprepare(&name);
                return Err(e.unwrap_or_else(|e| io(target.what, from, e)));
            }
        }
    }
    Err(FolderError::Exists(target.wanted.to_string()))
}

fn read_sidecar(dir: &Path, name: &str) -> Option<Sidecar> {
    let text = std::fs::read_to_string(dir.join(sidecar_name(name))).ok()?;
    Sidecar::parse(&text)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CAMERA: &[u8] =
        b"---\r\ntitle: Submit camera-ready\r\ncustom: keep\r\n---\r\n\r\nBody \xE2\x9C\x93\n";

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    fn store() -> (FolderStore, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        (FolderStore::open(dir.path()).unwrap(), dir)
    }

    fn stamp_of(s: &FolderStore, rel: &str) -> String {
        s.list()
            .unwrap()
            .into_iter()
            .find(|f| f.path == rel)
            .unwrap()
            .stamp
    }

    #[test]
    fn trash_is_never_listed_as_tips() {
        let (s, dir) = store();
        std::fs::write(dir.path().join("a.md"), CAMERA).unwrap();
        std::fs::write(dir.path().join("b.md"), "---\ntitle: B\n---\n").unwrap();
        let name = s
            .trash("a.md", &stamp_of(&s, "a.md"), dt("2026-12-18 10:00"))
            .unwrap();
        assert_eq!(name, "a.md");
        let listed: Vec<String> = s.list().unwrap().into_iter().map(|f| f.path).collect();
        assert_eq!(
            listed,
            vec!["b.md"],
            "the trash folder and its files are not tips"
        );
        assert!(dir.path().join(".trash/a.md").is_file());
        assert!(dir.path().join(".trash/a.md.deleted").is_file());
        // Even when everything is trashed, the folder lists as empty.
        s.trash("b.md", &stamp_of(&s, "b.md"), dt("2026-12-18 10:01"))
            .unwrap();
        assert!(s.list().unwrap().is_empty());
    }

    #[test]
    fn restore_is_byte_identical() {
        let (s, dir) = store();
        std::fs::write(dir.path().join("camera.md"), CAMERA).unwrap();
        let name = s
            .trash(
                "camera.md",
                &stamp_of(&s, "camera.md"),
                dt("2026-12-18 10:00"),
            )
            .unwrap();
        assert!(!dir.path().join("camera.md").exists());
        assert_eq!(
            std::fs::read(dir.path().join(".trash").join(&name)).unwrap(),
            CAMERA
        );
        let items = s.list_trash().unwrap();
        assert_eq!(
            items,
            vec![TrashItem {
                name: "camera.md".into(),
                title: "Submit camera-ready".into(),
                deleted_at: dt("2026-12-18 10:00"),
            }]
        );
        assert_eq!(s.restore(&name).unwrap(), "camera.md");
        assert_eq!(std::fs::read(dir.path().join("camera.md")).unwrap(), CAMERA);
        assert!(s.list_trash().unwrap().is_empty());
        assert!(!dir.path().join(".trash/camera.md.deleted").exists());
        // Gone from the trash: a second restore says so.
        assert!(matches!(s.restore(&name), Err(FolderError::NotInTrash(_))));
    }

    #[test]
    fn name_clashes_get_unique_names_both_ways() {
        let (s, dir) = store();
        let first = b"---\ntitle: First\n---\n";
        let second = b"---\ntitle: Second\n---\n";
        std::fs::write(dir.path().join("a.md"), first).unwrap();
        let t1 = s
            .trash("a.md", &stamp_of(&s, "a.md"), dt("2026-12-18 10:00"))
            .unwrap();
        std::fs::write(dir.path().join("a.md"), second).unwrap();
        let t2 = s
            .trash("a.md", &stamp_of(&s, "a.md"), dt("2026-12-18 11:00"))
            .unwrap();
        assert_eq!((t1.as_str(), t2.as_str()), ("a.md", "a-2.md"));
        let names: Vec<String> = s
            .list_trash()
            .unwrap()
            .into_iter()
            .map(|i| i.name)
            .collect();
        assert_eq!(names, vec!["a-2.md", "a.md"], "newest first");
        // The second goes back under its original name.
        assert_eq!(s.restore("a-2.md").unwrap(), "a.md");
        assert_eq!(std::fs::read(dir.path().join("a.md")).unwrap(), second);
        // The first finds `a.md` taken and gets the next free name.
        assert_eq!(s.restore("a.md").unwrap(), "a-2.md");
        assert_eq!(std::fs::read(dir.path().join("a-2.md")).unwrap(), first);
    }

    /// A name seen free but taken before the move (OneDrive bringing a file
    /// in) is never overwritten: the next free name is used.
    #[test]
    fn a_name_taken_after_the_check_is_skipped_never_replaced() {
        let (_s, dir) = store();
        let trash = dir.path().join(TRASH_DIR);
        std::fs::create_dir_all(&trash).unwrap();
        std::fs::write(trash.join("a.md"), "already trashed").unwrap();
        std::fs::write(dir.path().join("a.md"), "deleting this").unwrap();
        let now = dt("2026-12-18 10:00");
        let says_free = |_: &str| false;
        let name = trash_as("a.md", &dir.path().join("a.md"), &trash, now, says_free).unwrap();
        assert_eq!(name, "a-2.md");
        assert_eq!(
            std::fs::read_to_string(trash.join("a.md")).unwrap(),
            "already trashed"
        );
        assert_eq!(
            std::fs::read_to_string(trash.join("a-2.md")).unwrap(),
            "deleting this"
        );
        assert!(!trash.join("a.md.deleted").exists(), "lost try cleaned up");
        let sidecar = read_sidecar(&trash, "a-2.md").unwrap();
        assert_eq!(sidecar.original.as_deref(), Some("a.md"));
        // Restore onto a name taken after the check.
        std::fs::write(dir.path().join("a.md"), "new file").unwrap();
        let back = restore_as(&trash.join("a-2.md"), dir.path(), "a.md", says_free).unwrap();
        assert_eq!(back, "a-2.md");
        assert_eq!(
            std::fs::read_to_string(dir.path().join("a.md")).unwrap(),
            "new file"
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("a-2.md")).unwrap(),
            "deleting this"
        );
    }

    #[test]
    fn trash_checks_the_stamp_and_refuses_bad_names() {
        let (s, dir) = store();
        std::fs::write(dir.path().join("a.md"), "one").unwrap();
        let err = s.trash("a.md", "0-0", dt("2026-12-18 10:00")).unwrap_err();
        assert!(matches!(err, FolderError::Conflict(_)), "{err}");
        assert!(dir.path().join("a.md").exists());
        assert!(!dir.path().join(".trash").exists(), "nothing left behind");
        for bad in ["../a.md", ".trash/a.md", "a.txt", "", "C:a.md"] {
            assert!(s.trash(bad, "x", dt("2026-12-18 10:00")).is_err(), "{bad}");
            assert!(s.restore(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn purge_uses_the_sidecar_time_not_the_file_time() {
        let (s, dir) = store();
        for name in ["old.md", "new.md"] {
            std::fs::write(dir.path().join(name), "---\ntitle: T\n---\n").unwrap();
        }
        s.trash("old.md", &stamp_of(&s, "old.md"), dt("2026-11-01 09:00"))
            .unwrap();
        s.trash("new.md", &stamp_of(&s, "new.md"), dt("2026-12-10 09:00"))
            .unwrap();
        // A file with no sidecar (lost in sync) is kept by the purge.
        std::fs::write(dir.path().join(".trash/orphan.md"), "x").unwrap();
        // A sidecar whose file is gone is cleaned up once old.
        std::fs::write(
            dir.path().join(".trash/gone.md.deleted"),
            "deleted_at: 2026-01-01T00:00:00\n",
        )
        .unwrap();
        // Both files have fresh modified times; only the sidecars are old.
        assert_eq!(s.purge_trash(dt("2026-12-18 10:00")).unwrap(), 1);
        let names: Vec<String> = s
            .list_trash()
            .unwrap()
            .into_iter()
            .map(|i| i.name)
            .collect();
        assert!(names.contains(&"new.md".to_string()) && names.contains(&"orphan.md".to_string()));
        assert!(!names.contains(&"old.md".to_string()));
        assert!(!dir.path().join(".trash/old.md.deleted").exists());
        assert!(!dir.path().join(".trash/gone.md.deleted").exists());
        // Exactly 30 days is not yet older than 30 days.
        assert_eq!(s.purge_trash(dt("2027-01-09 09:00")).unwrap(), 0);
        assert_eq!(s.purge_trash(dt("2027-01-09 09:01")).unwrap(), 1);
        // No trash folder at all: nothing to do.
        let (empty, _d) = store();
        assert_eq!(empty.purge_trash(dt("2026-12-18 10:00")).unwrap(), 0);
        assert!(empty.list_trash().unwrap().is_empty());
    }

    #[test]
    fn empty_trash_removes_everything_and_counts_tips() {
        let (s, dir) = store();
        for name in ["a.md", "b.md"] {
            std::fs::write(dir.path().join(name), "---\ntitle: T\n---\n").unwrap();
            s.trash(name, &stamp_of(&s, name), dt("2026-12-18 10:00"))
                .unwrap();
        }
        assert_eq!(s.empty_trash().unwrap(), 2);
        assert!(s.list_trash().unwrap().is_empty());
        assert!(!dir.path().join(".trash").exists());
        assert_eq!(s.empty_trash().unwrap(), 0);
    }

    #[test]
    fn sidecars_parse_leniently() {
        let s = Sidecar::parse("deleted_at: 2026-12-18T10:00:00\noriginal: a.md\nfuture: x\n");
        assert_eq!(
            s,
            Some(Sidecar {
                deleted_at: dt("2026-12-18 10:00"),
                original: Some("a.md".into()),
            })
        );
        assert_eq!(Sidecar::parse("original: a.md\n"), None);
        let unsafe_original =
            Sidecar::parse("deleted_at: 2026-12-18T10:00:00\noriginal: ../x.md\n");
        assert_eq!(unsafe_original.unwrap().original, None);
        let round = Sidecar {
            deleted_at: dt("2026-12-18 10:00"),
            original: None,
        };
        assert_eq!(
            round.render("b.md"),
            "deleted_at: 2026-12-18T10:00:00\noriginal: b.md\n"
        );
        assert_eq!(
            Sidecar::parse(&round.render("b.md")).unwrap().deleted_at,
            round.deleted_at
        );
    }
}
