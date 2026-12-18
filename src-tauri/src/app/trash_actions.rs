//! Tauri commands for the trash: delete moves a tip's file to `.trash/`,
//! and the trash can be listed, restored from and emptied. See
//! `sync::trash` for the layout on disk.

use tauri::{AppHandle, State};

use super::state::{now, AppState, BoardState};
use super::undo::{UndoAction, UndoEntry, UndoKind};
use crate::core::tip::Tip;
use crate::sync::folder::FolderStore;
use crate::sync::trash::TrashItem;

fn find(state: &AppState, id: &str) -> Result<Tip, String> {
    state.tip(id).ok_or_else(|| format!("tip {id} not found"))
}

/// Run blocking folder work off the async runtime.
async fn blocking<T: Send + 'static>(
    what: &str,
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("{what} failed: {e}"))?
}

/// Move a tip's file to the trash and drop it from the board. Returns the
/// tip's name in the trash.
pub async fn trash_tip(app: &AppHandle, state: &AppState, id: &str) -> Result<String, String> {
    let tip = find(state, id)?;
    let stamp = tip
        .sha
        .clone()
        .ok_or("this tip has not been loaded from its file yet; try again in a moment")?;
    let store = state.store()?;
    log::info!("vindictive: delete {id}");
    let path = tip.path.clone();
    let at = now();
    let base = stamp.clone();
    let trashed = blocking("delete", move || {
        store.trash(&path, &stamp, at).map_err(|e| e.to_string())
    })
    .await;
    match trashed {
        Ok(name) => {
            let id = id.to_string();
            state.with(|i| {
                i.undo.push(UndoEntry {
                    kind: UndoKind::Delete,
                    action: UndoAction::Restore {
                        trash_name: name.clone(),
                        path: tip.path.clone(),
                        base,
                    },
                })
            });
            state.update_board(|board| board.remove(&id));
            state.emit(app);
            Ok(name)
        }
        Err(e) => {
            let _ = state.sync(app).await;
            Err(e)
        }
    }
}

/// Bring `name` back from the trash and put it on the board at once.
/// Returns the path it has now (its original one unless that name was
/// taken) and its stamp when it was read back as a tip.
pub async fn restore_from_trash(
    app: &AppHandle,
    state: &AppState,
    name: &str,
) -> Result<(String, Option<String>), String> {
    let store = state.store()?;
    log::info!("vindictive: restore {name}");
    let name = name.to_string();
    let reader = store.clone();
    let restored = blocking("restore", move || {
        let rel = store.restore(&name).map_err(|e| e.to_string())?;
        Ok((rel.clone(), read_tip(&reader, &rel)))
    })
    .await?;
    let (rel, tip) = restored;
    let stamp = tip.as_ref().and_then(|t| t.sha.clone());
    match tip {
        Some(tip) => {
            state.update_board(|board| board.upsert(tip));
            state.emit(app);
        }
        // Not a valid tip (or busy): the scan reports or reads it.
        None => {
            let _ = state.sync(app).await;
        }
    }
    Ok((rel, stamp))
}

fn read_tip(store: &FolderStore, rel: &str) -> Option<Tip> {
    let (text, stamp) = store.read_text(rel).ok()?;
    Tip::parse(rel, Some(stamp), &text).ok()
}

/// Move a tip to the trash. Undo (or the trash list) brings it back.
#[tauri::command]
pub async fn delete_tip(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<BoardState, String> {
    trash_tip(&app, &state, &id).await?;
    Ok(state.snapshot())
}

/// Deleted tips, newest first.
#[tauri::command]
pub async fn list_trash(state: State<'_, AppState>) -> Result<Vec<TrashItem>, String> {
    let store = state.store()?;
    blocking("trash list", move || {
        store.list_trash().map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn restore_tip(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> Result<BoardState, String> {
    restore_from_trash(&app, &state, &name).await?;
    Ok(state.snapshot())
}

/// Delete everything in the trash for good; returns how many tips that was.
#[tauri::command]
pub async fn empty_trash(state: State<'_, AppState>) -> Result<usize, String> {
    let store = state.store()?;
    log::info!("vindictive: empty trash");
    blocking("emptying the trash", move || {
        store.empty_trash().map_err(|e| e.to_string())
    })
    .await
}

/// Purge trash entries older than 30 days. Run at startup and once a day;
/// failures are logged, never shown.
pub async fn purge(state: &AppState) {
    let Ok(store) = state.store() else {
        return;
    };
    let at = now();
    match blocking("purge", move || {
        store.purge_trash(at).map_err(|e| e.to_string())
    })
    .await
    {
        Ok(0) => {}
        Ok(n) => log::info!("trash: purged {n} tips deleted over 30 days ago"),
        Err(e) => log::warn!("trash purge: {e}"),
    }
}
