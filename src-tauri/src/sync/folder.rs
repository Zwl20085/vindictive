//! Tips as Markdown files in one local folder, usually inside OneDrive so the
//! OneDrive client syncs them between machines. The app never talks to a
//! server: it reads and writes files, and OneDrive does the rest.
//!
//! Every file carries a *stamp* (modified time + length). A write names the
//! stamp it was based on; if the file changed on disk since (another PC, an
//! editor), the write is refused as a conflict instead of overwriting it.
//! The check is best effort: another program can still write between the
//! check and the rename, which is the window any file-based sync has.

use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use thiserror::Error;

pub use super::conflicts::conflict_summary;
use super::rename::rename_no_replace;

/// Sub-folder used when the user has not picked one.
pub const DEFAULT_FOLDER_NAME: &str = "Vindictive";
/// Attempts at replacing a file another program (OneDrive, antivirus, an
/// editor) briefly holds open.
const RENAME_ATTEMPTS: u32 = 5;
const RENAME_BACKOFF: Duration = Duration::from_millis(80);
/// Temp files older than this are leftovers of a crash and are removed.
const STALE_TMP: Duration = Duration::from_secs(60);
/// A task file larger than this is listed as broken, never read whole: no
/// hand-written task comes near it, and the scan reads changed files in
/// parallel on every tick.
pub const MAX_TIP_BYTES: u64 = 4 * 1024 * 1024;
/// Windows `ERROR_SHARING_VIOLATION`.
const SHARING_VIOLATION: i32 = 32;

/// Serialises check-write-rename and delete within this process, so two
/// quick actions on one tip cannot interleave.
pub(super) static WRITE_LOCK: Mutex<()> = Mutex::new(());
/// Makes every temp file name unique.
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Error)]
pub enum FolderError {
    #[error("tips folder {0} does not exist or is not a folder")]
    Missing(PathBuf),
    #[error("{0} changed on disk since it was loaded; reloaded, please retry")]
    Conflict(String),
    #[error("a file named {0} already exists in the tips folder")]
    Exists(String),
    #[error("{0} is being written by another program; it is read again on the next scan")]
    Changing(String),
    #[error("{0} is in use by another program (OneDrive or an editor); try again in a moment")]
    InUse(String),
    #[error("{0} is not in the trash; it may have been restored or emptied already")]
    NotInTrash(String),
    #[error("{0} is larger than 4 MiB, so it is not read as a task")]
    TooLarge(String),
    #[error("refusing path {0:?}: it must stay inside the tips folder")]
    BadPath(String),
    #[error("{what} {path}: {source}")]
    Io {
        what: &'static str,
        path: PathBuf,
        source: std::io::Error,
    },
}

pub type Result<T> = std::result::Result<T, FolderError>;

/// One tip file: its path relative to the folder and its current stamp.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileEntry {
    pub path: String,
    pub stamp: String,
}

impl FileEntry {
    #[cfg(test)]
    /// True if this file looks like a OneDrive conflict copy of another file
    /// in `listing` (`notes-DESKTOP-AB12CD3.md` next to `notes.md`).
    pub fn is_conflict_copy(&self, listing: &[FileEntry]) -> bool {
        super::conflicts::conflict_original(&self.path, listing).is_some()
    }
}

#[derive(Debug, Clone)]
pub struct FolderStore {
    root: PathBuf,
    /// `root` with links resolved, for the containment check in `resolve`.
    canonical_root: PathBuf,
}

impl FolderStore {
    /// A store over an existing folder.
    pub fn open(root: &Path) -> Result<Self> {
        if !root.is_dir() {
            return Err(FolderError::Missing(root.to_path_buf()));
        }
        let canonical_root = root
            .canonicalize()
            .map_err(|_| FolderError::Missing(root.to_path_buf()))?;
        Ok(Self {
            root: root.to_path_buf(),
            canonical_root,
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Every `*.md` file directly in the folder, skipping hidden files and
    /// the temporary files editors and OneDrive leave behind.
    pub fn list(&self) -> Result<Vec<FileEntry>> {
        let entries =
            std::fs::read_dir(&self.root).map_err(|e| io("cannot list", &self.root, e))?;
        let mut files: Vec<FileEntry> = entries
            .filter_map(|entry| entry.ok())
            .filter_map(|entry| {
                let name = entry.file_name().to_str()?.to_string();
                if is_tmp_name(&name) {
                    remove_if_stale(&entry.path());
                    return None;
                }
                if !is_tip_name(&name) {
                    return None;
                }
                let meta = entry.metadata().ok().filter(|m| m.is_file())?;
                Some(FileEntry {
                    stamp: stamp_of(&meta),
                    path: name,
                })
            })
            .collect();
        files.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(files)
    }

    /// File text and its stamp. The stamp is taken before and after the
    /// read; if they differ the file was being written and `Changing` is
    /// returned, so stale text is never recorded under a fresh stamp.
    pub fn read_text(&self, rel: &str) -> Result<(String, String)> {
        let path = self.resolve(rel)?;
        let meta = std::fs::metadata(&path).map_err(|e| io("cannot inspect", &path, e))?;
        if meta.len() > MAX_TIP_BYTES {
            return Err(FolderError::TooLarge(rel.to_string()));
        }
        let before = stamp_of(&meta);
        let text = std::fs::read_to_string(&path).map_err(|e| io("cannot read", &path, e))?;
        if self.stamp(&path)? != before {
            return Err(FolderError::Changing(rel.to_string()));
        }
        Ok((text, before))
    }

    /// `read_text` for a file just returned by `list`, without the full
    /// path resolution: a plain name that is still a regular file (not a
    /// link) with the listed stamp is read directly, and its stamp checked
    /// again after the read. Anything else (renamed, rewritten, replaced by
    /// a link) goes through `read_text`. Same result, same guarantees, one
    /// `canonicalize` fewer per file, which dominates a cold scan on Windows.
    pub fn read_listed(&self, entry: &FileEntry) -> Result<(String, String)> {
        let plain = !entry.path.is_empty()
            && !entry.path.contains(['/', '\\', ':'])
            && entry.path != ".."
            && entry.path != ".";
        let path = self.root.join(&entry.path);
        let listed_and_unchanged = plain
            && std::fs::symlink_metadata(&path).is_ok_and(|m| {
                m.is_file() && stamp_of(&m) == entry.stamp && m.len() <= MAX_TIP_BYTES
            });
        if !listed_and_unchanged {
            return self.read_text(&entry.path);
        }
        let text = std::fs::read_to_string(&path).map_err(|e| io("cannot read", &path, e))?;
        if self.stamp(&path)? != entry.stamp {
            return Err(FolderError::Changing(entry.path.clone()));
        }
        Ok((text, entry.stamp.clone()))
    }

    pub fn read_bytes(&self, rel: &str) -> Result<Vec<u8>> {
        let path = self.resolve(rel)?;
        std::fs::read(&path).map_err(|e| io("cannot read", &path, e))
    }

    /// Write `text` to `rel` and return the new stamp. `expected` is the stamp
    /// the edit was based on (`None` for a new file); a mismatch is a conflict.
    pub fn write_text(&self, rel: &str, text: &str, expected: Option<&str>) -> Result<String> {
        let path = self.resolve(rel)?;
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        self.check_unchanged(rel, &path, expected)?;
        self.write_checked(rel, &path, text, expected.is_none())
    }

    /// Like `write_text` over an existing file, also returning the text the
    /// file had just before (read under the same lock, after the stamp
    /// check): `(previous text, new stamp)`. Used to record an undo step.
    pub fn replace_text(&self, rel: &str, text: &str, expected: &str) -> Result<(String, String)> {
        self.rewrite(rel, expected, |_| text.to_string())
    }

    /// Like `replace_text`, with the new text made by `render` from the
    /// file's current text, read under the same lock after the stamp check
    /// (a tip written over the file it came from, keeping its layout).
    pub fn rewrite(
        &self,
        rel: &str,
        expected: &str,
        render: impl FnOnce(&str) -> String,
    ) -> Result<(String, String)> {
        let path = self.resolve(rel)?;
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        self.check_unchanged(rel, &path, Some(expected))?;
        let previous = std::fs::read_to_string(&path).map_err(|e| io("cannot read", &path, e))?;
        let text = render(&previous);
        let stamp = self.write_checked(rel, &path, &text, false)?;
        Ok((previous, stamp))
    }

    /// Write through a temp file and rename; the caller holds `WRITE_LOCK`
    /// and has checked the stamp. A new file (`create`) never replaces one
    /// that appeared since the check: that is `Exists`, and the caller
    /// picks the next free name.
    fn write_checked(&self, rel: &str, path: &Path, text: &str, create: bool) -> Result<String> {
        let n = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let tmp = path.with_file_name(format!(
            ".{}.{}-{n}.tmp",
            file_name(path),
            std::process::id()
        ));
        let result = write_durably(&tmp, text)
            .map_err(|e| io("cannot write", &tmp, e))
            // A rename keeps the temp file's time and length, so this is the
            // stamp of the new file even if something touches it right after.
            .and_then(|()| self.stamp(&tmp))
            .and_then(|stamp| place(rel, &tmp, path, create).map(|()| stamp));
        if result.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        result
    }

    #[cfg(test)]
    /// Delete `rel` if it is still the version with stamp `expected`.
    pub fn delete(&self, rel: &str, expected: &str) -> Result<()> {
        let path = self.resolve(rel)?;
        let _guard = WRITE_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        self.check_unchanged(rel, &path, Some(expected))?;
        retry_in_use(rel, || std::fs::remove_file(&path))
            .map_err(|e| e.unwrap_or_else(|e| io("cannot delete", &path, e)))
    }

    /// Absolute path of `rel`, refusing anything that could leave the folder:
    /// non-plain components, `:` (drive-relative paths and NTFS alternate
    /// data streams), and links or junctions that point outside it.
    pub fn resolve(&self, rel: &str) -> Result<PathBuf> {
        let bad = || FolderError::BadPath(rel.to_string());
        let rel_path = Path::new(rel);
        let ok = !rel.trim().is_empty()
            && !rel.contains(':')
            && rel_path
                .components()
                .all(|c| matches!(c, Component::Normal(_)));
        if !ok {
            return Err(bad());
        }
        let path = self.root.join(rel_path);
        // The deepest part that exists must resolve to inside the folder; a
        // file still to be created is checked through its parent folder.
        let mut probe = path.as_path();
        loop {
            match probe.canonicalize() {
                Ok(real) if real.starts_with(&self.canonical_root) => return Ok(path),
                Ok(_) => return Err(bad()),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    if probe == self.root {
                        return Err(FolderError::Missing(self.root.clone()));
                    }
                    probe = probe.parent().ok_or_else(bad)?;
                }
                Err(e) => return Err(io("cannot inspect", probe, e)),
            }
        }
    }

    pub(super) fn check_unchanged(
        &self,
        rel: &str,
        path: &Path,
        expected: Option<&str>,
    ) -> Result<()> {
        let current = match std::fs::metadata(path) {
            Ok(meta) => Some(stamp_of(&meta)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(io("cannot inspect", path, e)),
        };
        match (current.as_deref(), expected) {
            (current, expected) if current == expected => Ok(()),
            (Some(_), None) => Err(FolderError::Exists(rel.to_string())),
            _ => Err(FolderError::Conflict(rel.to_string())),
        }
    }

    fn stamp(&self, path: &Path) -> Result<String> {
        std::fs::metadata(path)
            .map(|m| stamp_of(&m))
            .map_err(|e| io("cannot inspect", path, e))
    }
}

/// The folder to use when the user has not picked one: `Vindictive` inside
/// OneDrive when OneDrive is set up, otherwise inside `fallback` (Documents).
pub fn default_folder(onedrive: Option<&str>, fallback: &Path) -> PathBuf {
    onedrive
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| fallback.to_path_buf())
        .join(DEFAULT_FOLDER_NAME)
}

/// The OneDrive root from the environment, personal account first. On
/// macOS, where OneDrive sets no variable, the File Provider folder under
/// `~/Library/CloudStorage` (personal `OneDrive-Personal` first).
pub fn onedrive_root() -> Option<String> {
    ["OneDriveConsumer", "OneDrive", "OneDriveCommercial"]
        .iter()
        .filter_map(|key| std::env::var(key).ok())
        .find(|p| !p.trim().is_empty())
        .or_else(macos_onedrive_root)
}

#[cfg(target_os = "macos")]
fn macos_onedrive_root() -> Option<String> {
    let storage = dirs::home_dir()?.join("Library").join("CloudStorage");
    let mut found: Vec<PathBuf> = std::fs::read_dir(storage)
        .ok()?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().starts_with("OneDrive"))
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    // Personal account first, then the rest by name for a stable choice.
    found.sort_by_key(|p| {
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        (!name.ends_with("-Personal"), name)
    });
    found.first().map(|p| p.display().to_string())
}

#[cfg(not(target_os = "macos"))]
fn macos_onedrive_root() -> Option<String> {
    None
}

/// Move `tmp` to `path`, retrying while another program holds a handle:
/// over the old file, or for a new file (`create`) only if `path` is still
/// free (`Exists` otherwise).
fn place(rel: &str, tmp: &Path, path: &Path, create: bool) -> Result<()> {
    let result = if create {
        retry_in_use(rel, || rename_no_replace(tmp, path))
    } else {
        retry_in_use(rel, || std::fs::rename(tmp, path))
    };
    result.map_err(|e| match e {
        Ok(folder_error) => folder_error,
        Err(e) if create && e.kind() == std::io::ErrorKind::AlreadyExists => {
            FolderError::Exists(rel.to_string())
        }
        Err(e) => io("cannot replace", path, e),
    })
}

/// Run `op`, retrying a few times on "in use" errors. The error is
/// `Err(Ok(InUse))` when it never got free, `Err(Err(io))` otherwise.
pub(super) fn retry_in_use(
    rel: &str,
    mut op: impl FnMut() -> std::io::Result<()>,
) -> std::result::Result<(), std::result::Result<FolderError, std::io::Error>> {
    for attempt in 1..=RENAME_ATTEMPTS {
        match op() {
            Ok(()) => return Ok(()),
            Err(e) if is_in_use(&e) && attempt < RENAME_ATTEMPTS => {
                std::thread::sleep(RENAME_BACKOFF * attempt);
            }
            Err(e) if is_in_use(&e) => return Err(Ok(FolderError::InUse(rel.to_string()))),
            Err(e) => return Err(Err(e)),
        }
    }
    Err(Ok(FolderError::InUse(rel.to_string())))
}

fn is_in_use(e: &std::io::Error) -> bool {
    e.kind() == std::io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(SHARING_VIOLATION)
}

/// `.name.md.<pid>-<n>.tmp`, written by `write_text`, and nothing else: a
/// user's own `.notes.tmp` is neither swept nor hidden from the trash list.
pub(super) fn is_tmp_name(name: &str) -> bool {
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let Some(inner) = name.strip_prefix('.').and_then(|n| n.strip_suffix(".tmp")) else {
        return false;
    };
    let Some((target, counter)) = inner.rsplit_once('.') else {
        return false;
    };
    let ids = counter.split_once('-');
    target.to_ascii_lowercase().ends_with(".md") && ids.is_some_and(|(p, n)| digits(p) && digits(n))
}

fn remove_if_stale(path: &Path) {
    let old = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .is_some_and(|age| age > STALE_TMP);
    if old {
        let _ = std::fs::remove_file(path);
    }
}

fn is_tip_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".md") && !name.starts_with('.') && !name.starts_with('~')
}

/// Write `text` to a new file and flush it to disk before it is renamed
/// over the original, so a crash cannot leave an empty tip behind.
pub(super) fn write_durably(path: &Path, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut file = std::fs::File::create(path)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()
}

/// Modification time (full precision, nanoseconds since the epoch) and
/// length. The filesystem's own clock is coarser than that (NTFS updates
/// in 100 ns units but can lag, FAT in 2 s), so two quick writes of the
/// same length can share a stamp; callers that must notice every save, like
/// the broken-file retry, also retry on a timer.
fn stamp_of(meta: &std::fs::Metadata) -> String {
    let nanos = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{nanos}-{}", meta.len())
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub(super) fn io(what: &'static str, path: &Path, source: std::io::Error) -> FolderError {
    FolderError::Io {
        what,
        path: path.to_path_buf(),
        source,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (FolderStore, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        (FolderStore::open(dir.path()).unwrap(), dir)
    }

    #[test]
    fn subfolders_such_as_questions_are_not_listed_or_touched() {
        let (s, dir) = store();
        std::fs::write(dir.path().join("a.md"), "x").unwrap();
        let questions = dir.path().join("questions");
        std::fs::create_dir(&questions).unwrap();
        let text = "---\ntitle: Q\n---\nAnswer:\n";
        std::fs::write(questions.join("q.md"), text).unwrap();
        let listed: Vec<String> = s.list().unwrap().into_iter().map(|e| e.path).collect();
        assert_eq!(listed, vec!["a.md"]);
        assert_eq!(
            std::fs::read_to_string(questions.join("q.md")).unwrap(),
            text
        );
    }

    #[test]
    fn missing_folder_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(
            FolderStore::open(&dir.path().join("nope")),
            Err(FolderError::Missing(_))
        ));
    }

    #[test]
    fn lists_only_visible_markdown_files() {
        let (s, dir) = store();
        for name in [
            "b.md",
            "a.MD",
            ".a.md.tmp",
            ".hidden.md",
            "~$lock.md",
            "x.txt",
        ] {
            std::fs::write(dir.path().join(name), "x").unwrap();
        }
        std::fs::create_dir(dir.path().join("figures.md")).unwrap();
        let names: Vec<String> = s.list().unwrap().into_iter().map(|f| f.path).collect();
        assert_eq!(names, vec!["a.MD", "b.md"]);
    }

    #[test]
    fn write_then_read_roundtrips_with_matching_stamps() {
        let (s, _dir) = store();
        let stamp = s.write_text("a.md", "hello", None).unwrap();
        let (text, read_stamp) = s.read_text("a.md").unwrap();
        assert_eq!(text, "hello");
        assert_eq!(read_stamp, stamp);
        assert_eq!(s.list().unwrap()[0].stamp, stamp);
        let next = s.write_text("a.md", "hello again", Some(&stamp)).unwrap();
        assert_ne!(next, stamp);
        assert_eq!(s.read_text("a.md").unwrap().0, "hello again");
    }

    #[test]
    fn a_file_over_the_cap_is_refused_without_reading_it() {
        let (s, dir) = store();
        let big = std::fs::File::create(dir.path().join("big.md")).unwrap();
        big.set_len(MAX_TIP_BYTES + 1).unwrap();
        drop(big);
        assert!(matches!(
            s.read_text("big.md"),
            Err(FolderError::TooLarge(_))
        ));
        let entry = s.list().unwrap().remove(0);
        let err = s.read_listed(&entry).unwrap_err();
        assert!(matches!(err, FolderError::TooLarge(_)), "{err}");
        assert!(err.to_string().contains("larger than 4 MiB"), "{err}");
        let at_cap = std::fs::File::create(dir.path().join("cap.md")).unwrap();
        at_cap.set_len(MAX_TIP_BYTES).unwrap();
        drop(at_cap);
        assert!(s.read_text("cap.md").is_ok(), "exactly the cap is read");
    }

    #[test]
    fn read_listed_matches_read_text() {
        let (s, dir) = store();
        s.write_text("a.md", "alpha", None).unwrap();
        std::fs::write(dir.path().join("b.md"), "beta").unwrap();
        for entry in s.list().unwrap() {
            assert_eq!(
                s.read_listed(&entry).unwrap(),
                s.read_text(&entry.path).unwrap()
            );
        }
    }

    #[test]
    fn read_listed_rereads_a_file_changed_since_the_listing() {
        let (s, dir) = store();
        s.write_text("a.md", "one", None).unwrap();
        let entry = s.list().unwrap().remove(0);
        std::fs::write(dir.path().join("a.md"), "changed after listing").unwrap();
        let (text, stamp) = s.read_listed(&entry).unwrap();
        assert_eq!(text, "changed after listing");
        assert_ne!(stamp, entry.stamp, "the fresh stamp, never the listed one");
        assert_eq!(stamp, s.list().unwrap()[0].stamp);
    }

    #[test]
    fn read_listed_refuses_what_read_text_refuses() {
        let (s, _dir) = store();
        for bad in ["../x.md", "a/../../x.md", "C:x.md", ".."] {
            let entry = FileEntry {
                path: bad.into(),
                stamp: "1-1".into(),
            };
            assert!(s.read_listed(&entry).is_err(), "{bad}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn read_listed_does_not_follow_links_out_of_the_folder() {
        let (s, dir) = store();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.md"), "secret").unwrap();
        let link = dir.path().join("link.md");
        // Creating symlinks needs Developer Mode or admin; skip without it.
        if std::os::windows::fs::symlink_file(outside.path().join("secret.md"), &link).is_err() {
            return;
        }
        let meta = std::fs::metadata(&link).unwrap();
        let entry = FileEntry {
            path: "link.md".into(),
            stamp: stamp_of(&meta),
        };
        assert!(matches!(
            s.read_listed(&entry),
            Err(FolderError::BadPath(_))
        ));
    }

    #[test]
    fn stale_or_missing_base_is_a_conflict() {
        let (s, dir) = store();
        let stamp = s.write_text("a.md", "one", None).unwrap();
        // Another machine (via OneDrive) rewrites the file.
        std::fs::write(dir.path().join("a.md"), "changed elsewhere!").unwrap();
        assert!(matches!(
            s.write_text("a.md", "mine", Some(&stamp)),
            Err(FolderError::Conflict(_))
        ));
        assert!(matches!(
            s.write_text("a.md", "new", None),
            Err(FolderError::Exists(_))
        ));
        assert_eq!(s.read_text("a.md").unwrap().0, "changed elsewhere!");
        let leftovers = std::fs::read_dir(dir.path())
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .ends_with(".tmp")
            })
            .count();
        assert_eq!(leftovers, 0);
    }

    #[test]
    fn stale_temp_files_are_swept_fresh_ones_kept() {
        let (s, dir) = store();
        let fresh = dir.path().join(".a.md.1-1.tmp");
        std::fs::write(&fresh, "x").unwrap();
        let stale = dir.path().join(".b.md.1-2.tmp");
        let file = std::fs::File::create(&stale).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(3600))
            .unwrap();
        drop(file);
        assert!(s.list().unwrap().is_empty());
        assert!(fresh.exists());
        assert!(!stale.exists());
    }

    #[test]
    fn a_new_file_never_replaces_one_that_appeared_after_the_check() {
        let (_s, dir) = store();
        let (tmp, path) = (dir.path().join(".a.md.1-1.tmp"), dir.path().join("a.md"));
        std::fs::write(&tmp, "mine").unwrap();
        std::fs::write(&path, "theirs, arrived just now").unwrap();
        let err = place("a.md", &tmp, &path, true).unwrap_err();
        assert!(matches!(err, FolderError::Exists(_)), "{err}");
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "theirs, arrived just now"
        );
        // An existing file being rewritten is replaced as before.
        place("a.md", &tmp, &path, false).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "mine");
    }

    #[test]
    fn the_sweep_removes_only_the_apps_own_temp_files() {
        let (s, dir) = store();
        let old = SystemTime::now() - Duration::from_secs(3600);
        let names = [
            (".a.md.123-4.tmp", true),
            (".Notes.MD.9-0.tmp", true),
            (".notes.tmp", false),
            (".a.md.tmp", false),
            (".a.md.12x-4.tmp", false),
            (".a.txt.1-2.tmp", false),
            (".a.md.1-.tmp", false),
            ("a.md.1-2.tmp", false),
        ];
        for (name, _) in names {
            let file = std::fs::File::create(dir.path().join(name)).unwrap();
            file.set_modified(old).unwrap();
        }
        s.list().unwrap();
        for (name, swept) in names {
            assert_eq!(!dir.path().join(name).exists(), swept, "{name}");
        }
    }

    #[test]
    fn concurrent_writes_never_collide_on_temp_files() {
        let (s, _dir) = store();
        let first = s.write_text("a.md", "0", None).unwrap();
        let handles: Vec<_> = (0..8)
            .map(|i| {
                let s = s.clone();
                let base = first.clone();
                std::thread::spawn(move || s.write_text("a.md", &"x".repeat(i + 2), Some(&base)))
            })
            .collect();
        let ok = handles
            .into_iter()
            .map(|h| h.join().unwrap())
            .filter(Result::is_ok)
            .count();
        assert_eq!(ok, 1, "exactly one write wins; the rest see a conflict");
    }

    #[test]
    fn replace_text_returns_the_previous_text_and_checks_the_stamp() {
        let (s, _dir) = store();
        let first = s.write_text("a.md", "one\r\n", None).unwrap();
        let (previous, second) = s.replace_text("a.md", "two", &first).unwrap();
        assert_eq!(previous, "one\r\n");
        assert_eq!(
            s.read_text("a.md").unwrap(),
            ("two".to_string(), second.clone())
        );
        assert!(matches!(
            s.replace_text("a.md", "three", &first),
            Err(FolderError::Conflict(_))
        ));
        assert!(matches!(
            s.replace_text("new.md", "x", &second),
            Err(FolderError::Conflict(_))
        ));
        assert_eq!(s.read_text("a.md").unwrap().0, "two");
    }

    #[test]
    fn delete_checks_the_stamp() {
        let (s, dir) = store();
        let stamp = s.write_text("a.md", "one", None).unwrap();
        assert!(s.delete("a.md", "0-0").is_err());
        s.delete("a.md", &stamp).unwrap();
        assert!(!dir.path().join("a.md").exists());
    }

    #[test]
    fn paths_cannot_escape() {
        let (s, _dir) = store();
        for bad in ["", "../x.md", "/etc/x", "a/../../x", "./a.md", "C:\\x.md"] {
            assert!(s.resolve(bad).is_err(), "{bad}");
        }
        assert!(s.resolve("figures/plot.png").is_ok());
    }

    #[test]
    fn colons_and_streams_are_refused() {
        let (s, _dir) = store();
        for bad in ["a.md:evil", "a.md::$DATA", "C:x.md", "sub/b:c.md"] {
            assert!(
                matches!(s.resolve(bad), Err(FolderError::BadPath(_))),
                "{bad}"
            );
        }
    }

    #[test]
    fn existing_and_new_files_resolve_inside_the_folder() {
        let (s, dir) = store();
        std::fs::write(dir.path().join("a.md"), "x").unwrap();
        assert_eq!(s.resolve("a.md").unwrap(), dir.path().join("a.md"));
        assert_eq!(s.resolve("new.md").unwrap(), dir.path().join("new.md"));
        assert_eq!(
            s.resolve("no/such/dir/x.md").unwrap(),
            dir.path().join("no/such/dir/x.md")
        );
    }

    #[cfg(windows)]
    #[test]
    fn links_out_of_the_folder_are_refused() {
        let (s, dir) = store();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.md"), "x").unwrap();
        // Creating symlinks needs Developer Mode or admin; skip without it.
        if std::os::windows::fs::symlink_dir(outside.path(), dir.path().join("out")).is_err() {
            return;
        }
        assert!(matches!(
            s.resolve("out/secret.md"),
            Err(FolderError::BadPath(_))
        ));
        assert!(matches!(
            s.resolve("out/new.md"),
            Err(FolderError::BadPath(_))
        ));
    }

    #[test]
    fn writes_leave_no_temp_files_behind() {
        let (s, dir) = store();
        s.write_text("a.md", "durable", None).unwrap();
        let names: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["a.md"]);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("a.md")).unwrap(),
            "durable"
        );
    }

    #[test]
    fn default_folder_prefers_onedrive() {
        let docs = Path::new("C:/Users/me/Documents");
        assert_eq!(
            default_folder(Some("C:/Users/me/OneDrive"), docs),
            Path::new("C:/Users/me/OneDrive").join(DEFAULT_FOLDER_NAME)
        );
        assert_eq!(
            default_folder(Some("  "), docs),
            docs.join(DEFAULT_FOLDER_NAME)
        );
        assert_eq!(default_folder(None, docs), docs.join(DEFAULT_FOLDER_NAME));
    }
}
