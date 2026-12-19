//! Writing one tip from a command: the file first (off the async runtime),
//! then the board with the new stamp, then the window.
//!
//! `save_tip*` rewrite an existing file from its current text, so a
//! hand-written header keeps its comments, key order and spelling and only
//! the keys that changed move (`Tip::render_over`). `save_tip_text*` write
//! the text they are given, for the new-tip template, the raw editor and a
//! checklist tick.

use tauri::{AppHandle, Runtime};

use super::AppState;
use crate::app::undo::{self, UndoKind};
use crate::core::tip::Tip;

impl AppState {
    /// Write a tip to its file and update the board with the new stamp.
    pub async fn save_tip<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        tip: Tip,
        message: &str,
    ) -> Result<Tip, String> {
        let text = tip.to_markdown().map_err(|e| e.to_string())?;
        self.write_tip(app, tip, text, true, message, None).await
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
        self.write_tip(app, tip, text.to_string(), false, message, None)
            .await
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
        self.write_tip(app, tip, text, true, message, Some(kind))
            .await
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
        self.write_tip(app, tip, text.to_string(), false, message, Some(kind))
            .await
    }

    /// `text` is the canonical text (with `over_file`) or the exact text.
    async fn write_tip<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        tip: Tip,
        text: String,
        over_file: bool,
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
        let target = tip.clone();
        let written = tauri::async_runtime::spawn_blocking(move || {
            undo::write_tip_file(&store, &target, &text, over_file, undo_kind)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("write failed: {e}"))?;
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
}
