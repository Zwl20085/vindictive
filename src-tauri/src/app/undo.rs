//! Session undo: every change a command makes to a task's file is recorded
//! so Ctrl+Z (or a toast's Undo) can take it back. The stack lives in
//! memory only and is cleared when the tips folder changes.
//!
//! An entry holds the full file text from before the change and the stamp
//! the change wrote. Undo writes the old text back only if the file still
//! has that stamp; if anything changed it since (an editor, the CLI,
//! another PC through OneDrive), undo refuses and leaves the file alone.
//! Undoing a delete restores the file from the trash.
//!
//! Each entry also keeps the stamp its change was made over (`base`). When an
//! undo puts a file back to that version it gets a fresh stamp, so the next
//! older entry for the same file, which expects `base`, is pointed at the
//! fresh stamp (`UndoStack::retarget`). Without that, walking back two
//! changes to one task would always be refused as "changed since".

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
    /// `base` is the stamp the file had before the change.
    Rewrite {
        path: String,
        before: String,
        base: String,
        written: String,
    },
    /// Bring `trash_name` back from the trash; it was `path` with stamp `base`.
    Restore {
        trash_name: String,
        path: String,
        base: String,
    },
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

    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }

    /// An undo just put `path` back to the version that had stamp `was`,
    /// now under stamp `now`. If the newest remaining entry for `path`
    /// expects `was`, it expects `now` from here on; an entry expecting
    /// anything else (the file was changed elsewhere in between) is left to
    /// refuse as before.
    pub fn retarget(&mut self, path: &str, was: &str, now: &str) {
        let newest = self.entries.iter_mut().rev().find(|e| match &e.action {
            UndoAction::Rewrite { path: p, .. } | UndoAction::Restore { path: p, .. } => p == path,
        });
        if let Some(UndoEntry {
            action: UndoAction::Rewrite { written, .. },
            ..
        }) = newest
        {
            if written == was {
                *written = now.to_string();
            }
        }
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
    write_tip_file(store, tip, text, false, Some(kind))
}

/// Write `tip` and return the new stamp, plus an undo entry of `kind` when
/// asked for and the file existed before. With `over_file`, an existing
/// file is rewritten from its current text keeping its layout
/// (`Tip::render_over`), and `text` (the canonical text) is the fallback;
/// otherwise `text` is written as it is. A new file is always `text`.
pub fn write_tip_file(
    store: &FolderStore,
    tip: &Tip,
    text: &str,
    over_file: bool,
    kind: Option<UndoKind>,
) -> Result<(String, Option<UndoEntry>), FolderError> {
    let Some(base) = tip.sha.as_deref() else {
        return store.write_text(&tip.path, text, None).map(|s| (s, None));
    };
    let (before, written) = store.rewrite(&tip.path, base, |previous| match over_file {
        true => tip
            .render_over(previous)
            .unwrap_or_else(|_| text.to_string()),
        false => text.to_string(),
    })?;
    let entry = kind.map(|kind| UndoEntry {
        kind,
        action: UndoAction::Rewrite {
            path: tip.path.clone(),
            before,
            base: base.to_string(),
            written: written.clone(),
        },
    });
    Ok((written, entry))
}

/// Said when the file changed after the step being undone.
pub const CHANGED_SINCE: &str =
    "Can't undo: this task was changed since (in another app or on another PC), so it was left as it is.";

/// An undo that did not happen: why, and whether it never can (the file
/// changed since, the trash entry is gone). A passing failure (the file is
/// busy, the folder is offline) puts the entry back for the next try.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UndoFailure {
    pub message: String,
    pub permanent: bool,
}

impl UndoFailure {
    pub fn passing(message: impl Into<String>) -> UndoFailure {
        UndoFailure {
            message: message.into(),
            permanent: false,
        }
    }
}

/// Write a `Rewrite` entry's text back. Returns the tip as now on disk
/// (`None` if the old text does not parse, which a loaded tip's cannot).
pub fn rewrite_back(
    store: &FolderStore,
    path: &str,
    before: &str,
    written: &str,
) -> Result<Option<Tip>, UndoFailure> {
    match store.write_text(path, before, Some(written)) {
        Ok(stamp) => Ok(Tip::parse(path, Some(stamp), before).ok()),
        Err(FolderError::Conflict(_)) => Err(UndoFailure {
            message: CHANGED_SINCE.to_string(),
            permanent: true,
        }),
        Err(e) => Err(UndoFailure::passing(format!("Can't undo: {e}"))),
    }
}

/// After an undo of `entry`: a passing failure puts it back on top, so the
/// next Ctrl+Z tries it again; a permanent one drops it.
pub fn settle(stack: &mut UndoStack, entry: UndoEntry, failure: Option<&UndoFailure>) {
    if failure.is_some_and(|f| !f.permanent) {
        stack.push(entry);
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
                ..
            } => rewrite_back(store, path, before, written).map_err(|f| f.message),
            UndoAction::Restore { .. } => panic!("not a rewrite"),
        }
    }

    #[test]
    fn undo_of_a_recurring_done_restores_the_pre_done_text() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let tip = loaded(&store, "gm.md");
        let done = tip.complete(dt("2026-10-05 11:00")).unwrap();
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

    /// The board's done (`mark_done` -> `save_tip_undoable` ->
    /// `write_tip_file` over the file): only the moved keys change, and
    /// undo gives the exact bytes back.
    #[test]
    fn done_over_a_hand_written_file_changes_only_its_dates_and_undo_restores_it() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let tip = loaded(&store, "gm.md");
        let done = tip.complete(dt("2026-10-05 11:00")).unwrap();
        let canonical = done.to_markdown().unwrap();
        let (_, entry) =
            write_tip_file(&store, &done, &canonical, true, Some(UndoKind::Done)).unwrap();
        let want = RECURRING
            .replace("due: 2026-10-05 10:00", "due: 2026-10-12 10:00")
            .replace("stage: doing\r\n", "done_at: 2026-10-05 11:00\r\n");
        assert_eq!(
            std::fs::read_to_string(dir.path().join("gm.md")).unwrap(),
            want
        );
        undo_rewrite(&store, &entry.unwrap()).unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("gm.md")).unwrap(),
            RECURRING.as_bytes()
        );
        // A repeating task whose due cannot be read is refused before any write.
        let bad = "---\ntitle: R\ndue: next friday\nrepeat: daily\n---\n";
        std::fs::write(dir.path().join("bad.md"), bad).unwrap();
        assert!(loaded(&store, "bad.md")
            .complete(dt("2026-10-05 11:00"))
            .is_err());
        assert_eq!(
            std::fs::read_to_string(dir.path().join("bad.md")).unwrap(),
            bad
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

    /// One `undo` as the command runs it: take the newest entry back, then
    /// point the next older entry for that file at the fresh stamp.
    fn undo_step(store: &FolderStore, stack: &mut UndoStack) -> Result<(), String> {
        let entry = stack.pop().expect("an entry");
        let (path, base, stamp) = match entry.action {
            UndoAction::Rewrite {
                path,
                before,
                base,
                written,
            } => {
                let tip = rewrite_back(store, &path, &before, &written)
                    .map_err(|f| f.message)?
                    .unwrap();
                (path, base, tip.sha.unwrap())
            }
            UndoAction::Restore {
                trash_name,
                path,
                base,
            } => {
                let rel = store.restore(&trash_name).map_err(|e| e.to_string())?;
                assert_eq!(rel, path);
                (path, base, store.read_text(&rel).unwrap().1)
            }
        };
        stack.retarget(&path, &base, &stamp);
        Ok(())
    }

    /// Record a change to `rel` (its frontmatter text replaced by `text`).
    fn change(store: &FolderStore, stack: &mut UndoStack, rel: &str, text: &str) {
        let tip = loaded(store, rel);
        let (_, entry) = write_recorded(store, &tip, text, UndoKind::Edit).unwrap();
        stack.push(entry.unwrap());
    }

    #[test]
    fn two_changes_to_one_task_walk_back_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let mut stack = UndoStack::default();
        change(
            &store,
            &mut stack,
            "gm.md",
            "---\ntitle: Pinned\npinned: true\n---\n",
        );
        change(
            &store,
            &mut stack,
            "gm.md",
            "---\ntitle: Pinned and staged\npinned: true\nstage: doing\n---\n",
        );
        undo_step(&store, &mut stack).unwrap();
        assert!(std::fs::read_to_string(dir.path().join("gm.md"))
            .unwrap()
            .contains("title: Pinned\n"));
        undo_step(&store, &mut stack).unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("gm.md")).unwrap(),
            RECURRING.as_bytes()
        );
        assert!(stack.is_empty());
    }

    #[test]
    fn a_change_from_elsewhere_between_two_undos_is_still_refused() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let mut stack = UndoStack::default();
        change(&store, &mut stack, "gm.md", "---\ntitle: One\n---\n");
        // Another PC edits the file; our next change is made over that version.
        std::fs::write(
            dir.path().join("gm.md"),
            "---\ntitle: Theirs, longer\n---\n",
        )
        .unwrap();
        change(&store, &mut stack, "gm.md", "---\ntitle: Two\n---\n");
        undo_step(&store, &mut stack).unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.path().join("gm.md")).unwrap(),
            "---\ntitle: Theirs, longer\n---\n"
        );
        // Our first change was not what the file holds now: refused, file kept.
        assert_eq!(undo_step(&store, &mut stack).unwrap_err(), CHANGED_SINCE);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("gm.md")).unwrap(),
            "---\ntitle: Theirs, longer\n---\n"
        );
    }

    #[test]
    fn undo_a_delete_then_the_edit_before_it() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let mut stack = UndoStack::default();
        change(&store, &mut stack, "gm.md", "---\ntitle: Edited\n---\n");
        let tip = loaded(&store, "gm.md");
        let base = tip.sha.clone().unwrap();
        let name = store.trash("gm.md", &base, dt("2026-10-05 12:00")).unwrap();
        stack.push(UndoEntry {
            kind: UndoKind::Delete,
            action: UndoAction::Restore {
                trash_name: name,
                path: "gm.md".into(),
                base,
            },
        });
        undo_step(&store, &mut stack).unwrap();
        undo_step(&store, &mut stack).unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("gm.md")).unwrap(),
            RECURRING.as_bytes()
        );
    }

    #[test]
    fn retarget_touches_only_the_newest_entry_for_that_file_and_only_a_matching_stamp() {
        let rewrite = |path: &str, written: &str| UndoEntry {
            kind: UndoKind::Edit,
            action: UndoAction::Rewrite {
                path: path.into(),
                before: String::new(),
                base: "0".into(),
                written: written.into(),
            },
        };
        let mut stack = UndoStack::default();
        stack.push(rewrite("a.md", "s1"));
        stack.push(rewrite("a.md", "s1"));
        stack.push(rewrite("b.md", "s1"));
        stack.retarget("a.md", "s1", "s9");
        stack.retarget("a.md", "nope", "s8");
        let written: Vec<String> = std::iter::from_fn(|| stack.pop())
            .map(|e| match e.action {
                UndoAction::Rewrite { written, .. } => written,
                UndoAction::Restore { .. } => unreachable!(),
            })
            .collect();
        assert_eq!(written, ["s1", "s9", "s1"]);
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
    fn a_passing_failure_keeps_the_entry_a_conflict_drops_it() {
        let dir = tempfile::tempdir().unwrap();
        let store = FolderStore::open(dir.path()).unwrap();
        std::fs::write(dir.path().join("gm.md"), RECURRING).unwrap();
        let mut stack = UndoStack::default();
        change(&store, &mut stack, "gm.md", "---\ntitle: One\n---\n");
        let entry = stack.pop().unwrap();
        // The folder is gone for a moment (OneDrive unmounting): passing.
        let gone = FolderStore::open(dir.path()).unwrap();
        let moved = dir.path().with_extension("away");
        std::fs::rename(dir.path(), &moved).unwrap();
        let failure = undo_failure(&gone, &entry).unwrap_err();
        std::fs::rename(&moved, dir.path()).unwrap();
        assert!(!failure.permanent, "{failure:?}");
        settle(&mut stack, entry.clone(), Some(&failure));
        assert_eq!(stack.len(), 1, "back on the stack for the next Ctrl+Z");
        // It then applies.
        let entry = stack.pop().unwrap();
        undo_failure(&store, &entry).unwrap();
        settle(&mut stack, entry.clone(), None);
        assert!(stack.is_empty());
        // Changed since: permanent, dropped.
        std::fs::write(dir.path().join("gm.md"), "---\ntitle: Theirs!\n---\n").unwrap();
        let failure = undo_failure(&store, &entry).unwrap_err();
        assert_eq!(
            (failure.permanent, failure.message.as_str()),
            (true, CHANGED_SINCE)
        );
        settle(&mut stack, entry, Some(&failure));
        assert!(stack.is_empty());
    }

    fn undo_failure(store: &FolderStore, entry: &UndoEntry) -> Result<Option<Tip>, UndoFailure> {
        match &entry.action {
            UndoAction::Rewrite {
                path,
                before,
                written,
                ..
            } => rewrite_back(store, path, before, written),
            UndoAction::Restore { .. } => panic!("not a rewrite"),
        }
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
                    path: format!("{n}.md"),
                    base: "1-1".into(),
                },
            });
        }
        assert_eq!(stack.len(), MAX_UNDO);
        let newest = stack.pop().unwrap();
        assert_eq!(
            newest.action,
            UndoAction::Restore {
                trash_name: format!("{}.md", MAX_UNDO + 4),
                path: format!("{}.md", MAX_UNDO + 4),
                base: "1-1".into(),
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
