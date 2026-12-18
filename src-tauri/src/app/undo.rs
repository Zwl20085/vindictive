//! Session undo: every change a command makes to a task's file is recorded
//! so Ctrl+Z (or a toast's Undo) can take it back. The stack lives in
//! memory only and is cleared when the tips folder changes.
//!
//! An entry holds the full file text from before the change and the stamp
//! the change wrote. Undo writes the old text back only if the file still
//! has that stamp; if anything changed it since (an editor, the CLI,
//! another PC through OneDrive), undo refuses and leaves the file alone.
//! Undoing a delete restores the file from the trash.

use serde::Serialize;

use super::state::BoardState;
use crate::core::tip::Tip;
use crate::sync::folder::{FolderError, FolderStore};

/// Entries kept; the oldest is dropped past this.
pub const MAX_UNDO: usize = 50;

/// What an undo takes back, as the frontend names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum UndoKind {
    Done,
    Reopen,
    Delete,
    Snooze,
    Edit,
    Stage,
    Pin,
    Check,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UndoAction {
    /// Write `before` back over `path` if the file still has stamp `written`.
    Rewrite {
        path: String,
        before: String,
        written: String,
    },
    /// Bring `trash_name` back from the trash.
    Restore { trash_name: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UndoEntry {
    pub kind: UndoKind,
    pub action: UndoAction,
}

/// Newest entry last.
#[derive(Debug, Clone, Default)]
pub struct UndoStack {
    entries: Vec<UndoEntry>,
}

impl UndoStack {
    pub fn push(&mut self, entry: UndoEntry) {
        self.entries.push(entry);
        if self.entries.len() > MAX_UNDO {
            let extra = self.entries.len() - MAX_UNDO;
            self.entries.drain(..extra);
        }
    }

    pub fn pop(&mut self) -> Option<UndoEntry> {
        self.entries.pop()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }
}

/// Reply of the `undo` command. `undone` is null when there was nothing to
/// undo, and also when the undo was refused; then `error` says why.
#[derive(Debug, Clone, Serialize)]
pub struct UndoReply {
    pub state: BoardState,
    pub undone: Option<UndoKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Write `text` for `tip` over the version it was read from and return the
/// new stamp, plus the undo entry for it when the file existed before.
/// A tip without a stamp is a new file: written, nothing to undo.
pub fn write_recorded(
    store: &FolderStore,
    tip: &Tip,
    text: &str,
    kind: UndoKind,
) -> Result<(String, Option<UndoEntry>), FolderError> {
    let Some(base) = tip.sha.as_deref() else {
        return store.write_text(&tip.path, text, None).map(|s| (s, None));
    };
    let (before, written) = store.replace_text(&tip.path, text, base)?;
    let entry = UndoEntry {
        kind,
        action: UndoAction::Rewrite {
            path: tip.path.clone(),
            before,
            written: written.clone(),
        },
    };
    Ok((written, Some(entry)))
}

/// Said when the file changed after the step being undone.
pub const CHANGED_SINCE: &str =
    "Can't undo: this task was changed since (in another app or on another PC), so it was left as it is.";

/// Write a `Rewrite` entry's text back. Returns the tip as now on disk
/// (`None` if the old text does not parse, which a loaded tip's cannot).
pub fn rewrite_back(
    store: &FolderStore,
    path: &str,
    before: &str,
    written: &str,
) -> Result<Option<Tip>, String> {
    match store.write_text(path, before, Some(written)) {
        Ok(stamp) => Ok(Tip::parse(path, Some(stamp), before).ok()),
        Err(FolderError::Conflict(_)) => Err(CHANGED_SINCE.to_string()),
        Err(e) => Err(format!("Can't undo: {e}")),
    }
}

/// Plain words for a failed restore from the trash.
pub fn restore_failed(e: &str) -> String {
    format!("Can't undo the delete: {e}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDateTime;

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    /// Hand-written, not in the app's canonical form, so a rewrite of the
    /// frontmatter would change it: undo must give these exact bytes back.
    const RECURRING: &str = "---\r\ntitle: Group meeting   # weekly\r\nkind: event\r\ndue: 2026-10-05 10:00\r\nremind: [-30m]\r\nrepeat: weekly on mon at 10:00\r\nstage: doing\r\n---\r\n\r\nAgenda\r\n";

    fn loaded(store: &FolderStore, rel: &str) -> Tip {
        let (text, stamp) = store.read_text(rel).unwrap();
        Tip::parse(rel, Some(stamp), &text).unwrap()
    }

    fn undo_rewrite(store: &FolderStore, entry: &UndoEntry) -> Result<Option<Tip>, String> {
        match &entry.action {
            UndoAction::Rewrite {
                path,
                before,
                written,
            } => rewrite_back(store, path, before, written),
            UndoAction::Restore { .. } => panic!("not a rewrite"),
        }
    }

    #[test]
    fn undo_of_a_recurring_done_restores_the_pre_done_text() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let tip = loaded(&store, "gm.md");
        let done = tip.complete(dt("2026-10-05 11:00"));
        assert_eq!(done.front.due.as_deref(), Some("2026-10-12 10:00"));
        let text = done.to_markdown().unwrap();
        let (stamp, entry) = write_recorded(&store, &done, &text, UndoKind::Done).unwrap();
        let entry = entry.unwrap();
        assert_eq!(entry.kind, UndoKind::Done);
        assert_ne!(
            std::fs::read_to_string(dir.path().join("gm.md")).unwrap(),
            RECURRING
        );
        let back = undo_rewrite(&store, &entry).unwrap().unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("gm.md")).unwrap(),
            RECURRING.as_bytes()
        );
        assert_eq!(back.front.due.as_deref(), Some("2026-10-05 10:00"));
        assert_eq!(back.front.stage, crate::core::tip::Stage::Doing);
        assert_ne!(back.sha.as_deref(), Some(stamp.as_str()));
        assert_eq!(
            back.sha,
            loaded(&store, "gm.md").sha,
            "the board gets the new stamp"
        );
    }

    #[test]
    fn undo_conflict_refusal_leaves_the_file_alone() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let tip = loaded(&store, "gm.md");
        let pinned = tip.with_front(crate::core::tip::FrontMatter {
            pinned: true,
            ..tip.front.clone()
        });
        let text = pinned.to_markdown().unwrap();
        let (_, entry) = write_recorded(&store, &pinned, &text, UndoKind::Pin).unwrap();
        // Someone else edits the file after the pin (a different length,
        // so a different stamp).
        let theirs = format!("{text}\nAdded on another PC.\n");
        std::fs::write(dir.path().join("gm.md"), &theirs).unwrap();
        let err = undo_rewrite(&store, &entry.unwrap()).unwrap_err();
        assert_eq!(err, CHANGED_SINCE);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("gm.md")).unwrap(),
            theirs
        );
        // A file deleted since is refused the same way, and not re-created.
        let (_, entry) = {
            let tip = loaded(&store, "gm.md");
            write_recorded(&store, &tip, "---\ntitle: T\n---\n", UndoKind::Edit).unwrap()
        };
        std::fs::remove_file(dir.path().join("gm.md")).unwrap();
        assert_eq!(
            undo_rewrite(&store, &entry.unwrap()).unwrap_err(),
            CHANGED_SINCE
        );
        assert!(!dir.path().join("gm.md").exists());
    }

    #[test]
    fn a_stale_base_is_a_conflict_before_anything_is_recorded() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("a.md"), "---\ntitle: A\n---\n").unwrap();
        let tip = Tip {
            sha: Some("0-0".into()),
            ..loaded(&store, "a.md")
        };
        let err = write_recorded(&store, &tip, "x", UndoKind::Edit).unwrap_err();
        assert!(matches!(err, FolderError::Conflict(_)));
        // A new file has nothing to undo.
        let new = Tip::parse("b.md", None, "---\ntitle: B\n---\n").unwrap();
        let (_, entry) =
            write_recorded(&store, &new, "---\ntitle: B\n---\n", UndoKind::Edit).unwrap();
        assert!(entry.is_none());
    }

    #[test]
    fn the_stack_is_bounded_and_last_in_first_out() {
        let mut stack = UndoStack::default();
        assert!(stack.is_empty());
        for n in 0..(MAX_UNDO + 5) {
            stack.push(UndoEntry {
                kind: UndoKind::Snooze,
                action: UndoAction::Restore {
                    trash_name: format!("{n}.md"),
                },
            });
        }
        assert_eq!(stack.len(), MAX_UNDO);
        let newest = stack.pop().unwrap();
        assert_eq!(
            newest.action,
            UndoAction::Restore {
                trash_name: format!("{}.md", MAX_UNDO + 4)
            }
        );
        stack.clear();
        assert!(stack.pop().is_none());
    }

    #[test]
    fn kinds_serialise_as_the_frontend_names_them() {
        let names: Vec<String> = [
            UndoKind::Done,
            UndoKind::Reopen,
            UndoKind::Delete,
            UndoKind::Snooze,
            UndoKind::Edit,
            UndoKind::Stage,
            UndoKind::Pin,
            UndoKind::Check,
        ]
        .iter()
        .map(|k| {
            serde_json::to_value(k)
                .unwrap()
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
        assert_eq!(
            names,
            ["done", "reopen", "delete", "snooze", "edit", "stage", "pin", "check"]
        );
    }
}
