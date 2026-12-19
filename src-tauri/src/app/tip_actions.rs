//! Tauri commands for one-click changes on a tile or in the detail view:
//! pin, move to a board column and tick a checklist item. Like every command they return the fresh
//! `BoardState`.

use tauri::{AppHandle, State};

use super::state::{AppState, BoardState};
use super::trash_actions::restore_from_trash;
use super::undo::{self, UndoAction, UndoFailure, UndoKind, UndoReply};
use crate::core::checklist;
use crate::core::tip::{FrontMatter, Stage, Tip};
use crate::sync::folder::FolderError;
use crate::sync::trash::TRASH_DIR;

fn find(state: &AppState, id: &str) -> Result<Tip, String> {
    state.tip(id).ok_or_else(|| format!("tip {id} not found"))
}

/// Pin (`true`) or unpin a tip. A pinned tile sorts right after the next one.
#[tauri::command]
pub async fn set_pinned(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    pinned: bool,
) -> Result<BoardState, String> {
    let tip = find(&state, &id)?;
    if tip.front.pinned != pinned {
        let front = FrontMatter {
            pinned,
            ..tip.front.clone()
        };
        let message = if pinned { "pin" } else { "unpin" };
        state
            .save_tip_undoable(&app, tip.with_front(front), UndoKind::Pin, message)
            .await?;
    }
    Ok(state.snapshot())
}

/// Move a tip to a board column (`todo`, `doing`, `blocked`). A tip already
/// there is not rewritten. Done is not a stage: that is `mark_done`.
#[tauri::command]
pub async fn set_stage(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    stage: Stage,
) -> Result<BoardState, String> {
    let tip = find(&state, &id)?;
    if tip.front.stage != stage {
        let front = FrontMatter {
            stage,
            ..tip.front.clone()
        };
        state
            .save_tip_undoable(&app, tip.with_front(front), UndoKind::Stage, "stage")
            .await?;
    }
    Ok(state.snapshot())
}

/// Tick (`done`) or untick task-list item `n` (from 1) of the body. `base`
/// is the stamp the view was showing; only that one character of the file
/// changes, and a file changed on disk since is a conflict.
#[tauri::command]
pub async fn check_item(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    base: Option<String>,
    n: usize,
    done: bool,
) -> Result<BoardState, String> {
    let tip = find(&state, &id)?;
    let (tip, text) = checked_text(&state, &tip, base.as_deref(), n, done)?;
    if let Some(text) = text {
        state
            .save_tip_text_undoable(&app, tip, &text, UndoKind::Check, "check")
            .await?;
    }
    Ok(state.snapshot())
}

/// Take back the newest change of this session. Refused, with a plain
/// message in `error`, when the file changed since; the entry is dropped
/// then, since it can never apply. A passing failure (the file busy, the
/// folder offline) keeps the entry for the next try. One undo runs at a
/// time: a second Ctrl+Z waits for the first.
#[tauri::command]
pub async fn undo(app: AppHandle, state: State<'_, AppState>) -> Result<UndoReply, String> {
    let _turn = state.undo_turn().await;
    let Some(entry) = state.with(|i| i.undo.pop()) else {
        return Ok(UndoReply {
            state: state.snapshot(),
            undone: None,
            error: None,
        });
    };
    log::info!("vindictive: undo {:?}", entry.kind);
    let result = undo_entry(&app, &state, entry.action.clone()).await;
    if let Err(failure) = &result {
        log::warn!("undo refused: {}", failure.message);
    }
    let kind = entry.kind;
    state.with(|i| undo::settle(&mut i.undo, entry, result.as_ref().err()));
    let (undone, error) = match result {
        Ok(()) => (Some(kind), None),
        Err(failure) => (None, Some(failure.message)),
    };
    Ok(UndoReply {
        state: state.snapshot(),
        undone,
        error,
    })
}

/// Apply one undo step and point the next older entry for that file at
/// the fresh stamp.
async fn undo_entry(
    app: &AppHandle,
    state: &AppState,
    action: UndoAction,
) -> Result<(), UndoFailure> {
    let (back, base) = match action {
        UndoAction::Rewrite {
            path,
            before,
            base,
            written,
        } => (rewrite_back(app, state, path, before, written).await?, base),
        UndoAction::Restore {
            trash_name,
            path,
            base,
        } => match restore_from_trash(app, state, &trash_name).await {
            Ok((rel, stamp)) => ((rel == path).then_some(path).zip(stamp), base),
            Err(e) => {
                return Err(UndoFailure {
                    message: undo::restore_failed(&e),
                    permanent: !still_in_trash(state, &trash_name),
                })
            }
        },
    };
    // The file is back at the version the undone change was made over.
    if let Some((path, stamp)) = back {
        state.with(|i| i.undo.retarget(&path, &base, &stamp));
    }
    Ok(())
}

/// False once the trash entry is gone (restored or emptied elsewhere): an
/// undo of that delete can never apply.
fn still_in_trash(state: &AppState, trash_name: &str) -> bool {
    state
        .store()
        .is_ok_and(|s| s.root().join(TRASH_DIR).join(trash_name).is_file())
}

/// Put `before` back over `path`. Returns the path and its new stamp when
/// the text read back as a tip.
async fn rewrite_back(
    app: &AppHandle,
    state: &AppState,
    path: String,
    before: String,
    written: String,
) -> Result<Option<(String, String)>, UndoFailure> {
    let store = state.store().map_err(UndoFailure::passing)?;
    let rel = path.clone();
    let back = tauri::async_runtime::spawn_blocking(move || {
        undo::rewrite_back(&store, &rel, &before, &written)
    })
    .await
    .map_err(|e| UndoFailure::passing(format!("Can't undo: {e}")))?;
    match back {
        Ok(Some(tip)) => {
            let stamp = tip.sha.clone();
            state.update_board(|board| board.upsert(tip));
            state.emit(app);
            Ok(stamp.map(|s| (path, s)))
        }
        Ok(None) => {
            let _ = state.sync(app).await;
            Ok(None)
        }
        Err(e) => {
            // Show the file as it is now.
            let _ = state.sync(app).await;
            Err(e)
        }
    }
}

/// The tip and file text with item `n` set, or `None` when it already was.
fn checked_text(
    state: &AppState,
    tip: &Tip,
    base: Option<&str>,
    n: usize,
    done: bool,
) -> Result<(Tip, Option<String>), String> {
    let conflict = || FolderError::Conflict(tip.path.clone()).to_string();
    let stamp = tip
        .sha
        .as_deref()
        .filter(|s| Some(*s) == base)
        .ok_or_else(conflict)?;
    let (text, current) = state
        .store()?
        .read_text(&tip.path)
        .map_err(|e| e.to_string())?;
    if current != stamp {
        return Err(conflict());
    }
    let new = checklist::set_in_file(&text, n, done).map_err(|e| e.to_string())?;
    if new == text {
        return Ok((tip.clone(), None));
    }
    let parsed = Tip::parse(&tip.path, tip.sha.clone(), &new).map_err(|e| e.to_string())?;
    Ok((parsed, Some(new)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::settings::Settings;
    use crate::app::storage::Storage;
    use crate::sync::folder::FolderStore;

    const FILE: &str = "---\ntitle: T\nzz: keep\n---\n\nText\r\n- [ ] one\n- [ ] two\n";

    fn setup() -> (AppState, Tip, tempfile::TempDir, tempfile::TempDir) {
        let data = tempfile::tempdir().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let state = AppState::load(Storage::new(data.path().to_path_buf()));
        let settings = Settings {
            folder: folder.path().display().to_string(),
            ..Settings::default()
        };
        state.set_settings(settings).unwrap();
        std::fs::write(folder.path().join("t.md"), FILE).unwrap();
        let (text, stamp) = FolderStore::open(folder.path())
            .unwrap()
            .read_text("t.md")
            .unwrap();
        let tip = Tip::parse("t.md", Some(stamp), &text).unwrap();
        (state, tip, data, folder)
    }

    #[test]
    fn checking_changes_one_byte_and_needs_the_shown_stamp() {
        let (state, tip, _data, folder) = setup();
        let base = tip.sha.clone();
        let (parsed, text) = checked_text(&state, &tip, base.as_deref(), 2, true).unwrap();
        let text = text.unwrap();
        assert_eq!(text, FILE.replace("- [ ] two", "- [x] two"));
        assert_eq!(parsed.body, "\nText\r\n- [ ] one\n- [x] two\n");
        assert_eq!(
            parsed.sha, base,
            "written over the version it was read from"
        );
        // Already in that state: nothing to write.
        let (_, none) = checked_text(&state, &tip, base.as_deref(), 1, false).unwrap();
        assert!(none.is_none());
        // A view of an older version, or a file changed on disk: conflict.
        let err = checked_text(&state, &tip, Some("old"), 1, true).unwrap_err();
        assert!(err.contains("changed on disk"), "{err}");
        std::fs::write(folder.path().join("t.md"), FILE.replace("keep", "changed")).unwrap();
        assert!(checked_text(&state, &tip, base.as_deref(), 1, true).is_err());
        // A missing item is refused with the count.
        let (state, tip, _d, _f) = setup();
        let err = checked_text(&state, &tip, tip.sha.as_deref(), 3, true).unwrap_err();
        assert!(err.contains("2 task-list"), "{err}");
    }
}
