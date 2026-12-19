//! The CLI's view of the tips folder: read every tip, find one by id, write
//! one back. Files go file -> `Tip` -> file through the same conflict-safe
//! `FolderStore` the board uses; nothing passes through JSON.

use crate::core::tip::Tip;
use crate::sync::folder::{FolderError, FolderStore};
use crate::sync::par;

/// A failure, with the stable `code` the JSON envelope carries.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliError {
    pub code: &'static str,
    pub message: String,
    /// Ids the user may have meant (unknown or ambiguous id).
    pub candidates: Vec<String>,
    /// Partial results that still go out with the error (a command on
    /// several ids where some failed): JSON `data`, and lines for stdout.
    pub partial: Option<Box<(serde_json::Value, String)>>,
}

impl CliError {
    pub fn new(code: &'static str, message: impl Into<String>) -> CliError {
        CliError {
            code,
            message: message.into(),
            candidates: Vec::new(),
            partial: None,
        }
    }

    /// True for mistakes in what was typed (exit code 2): a malformed
    /// command line, or a value the tip format refuses. Retrying the same
    /// command cannot succeed.
    pub fn is_usage(&self) -> bool {
        matches!(self.code, "usage" | "invalid")
    }
}

impl From<FolderError> for CliError {
    fn from(e: FolderError) -> CliError {
        let code = match &e {
            FolderError::Missing(_) => "no_folder",
            FolderError::Conflict(_) => "conflict",
            FolderError::Exists(_) => "exists",
            FolderError::Changing(_) | FolderError::InUse(_) => "busy",
            FolderError::BadPath(_) => "bad_path",
            FolderError::NotInTrash(_) => "not_found",
            FolderError::TooLarge(_) => "broken",
            FolderError::Io { .. } => "io",
        };
        CliError::new(code, e.to_string())
    }
}

/// A file in the folder that is not a valid tip.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Broken {
    pub path: String,
    pub error: String,
}

#[derive(Debug, Clone, Default)]
pub struct Loaded {
    /// Tips that parsed, in file-name order, each with its file stamp.
    pub tips: Vec<Tip>,
    pub broken: Vec<Broken>,
}

/// Read every tip file of the folder, several files at a time.
pub fn load(store: &FolderStore) -> Result<Loaded, CliError> {
    let listing = store.list()?;
    let read = par::map(&listing, |entry| {
        store
            .read_listed(entry)
            .map_err(|e| e.to_string())
            .and_then(|(text, stamp)| {
                Tip::parse(&entry.path, Some(stamp), &text).map_err(|e| e.to_string())
            })
    });
    let mut loaded = Loaded::default();
    for (entry, read) in listing.into_iter().zip(read) {
        match read {
            Ok(tip) => loaded.tips.push(tip),
            Err(error) => loaded.broken.push(Broken {
                path: entry.path,
                error,
            }),
        }
    }
    Ok(loaded)
}

impl Loaded {
    /// This set with `tip` in place of the tip at its path (or added).
    /// Used by commands that change several tips in one run.
    pub fn with_tip(mut self, tip: Tip) -> Loaded {
        match self.tips.iter().position(|t| t.path == tip.path) {
            Some(i) => self.tips[i] = tip,
            None => self.tips.push(tip),
        }
        self
    }

    /// This set without the tip at `path`.
    pub fn without(mut self, path: &str) -> Loaded {
        self.tips.retain(|t| t.path != path);
        self
    }
}

/// The tip with id `query` (a trailing `.md` is allowed). Ids match exactly,
/// or ignoring case when that is unambiguous, as file names on Windows do.
/// Anything else is an error that lists likely ids; it never guesses.
pub fn find<'a>(loaded: &'a Loaded, query: &str) -> Result<&'a Tip, CliError> {
    let q = query.trim();
    let q = q.strip_suffix(".md").unwrap_or(q);
    if let Some(tip) = loaded.tips.iter().find(|t| t.id == q) {
        return Ok(tip);
    }
    let folded: Vec<&Tip> = loaded
        .tips
        .iter()
        .filter(|t| t.id.eq_ignore_ascii_case(q))
        .collect();
    match folded.as_slice() {
        [tip] => return Ok(tip),
        [] => {}
        many => {
            let candidates: Vec<String> = many.iter().map(|t| t.id.clone()).collect();
            return Err(CliError {
                message: format!(
                    "id {q:?} is ambiguous; it differs only in case from: {}",
                    candidates.join(", ")
                ),
                candidates,
                ..CliError::new("ambiguous", "")
            });
        }
    }
    if let Some(b) = loaded.broken.iter().find(|b| b.path == format!("{q}.md")) {
        return Err(CliError::new(
            "broken",
            format!("{} is not a valid tip: {}", b.path, b.error),
        ));
    }
    let needle = q.to_lowercase();
    let candidates: Vec<String> = loaded
        .tips
        .iter()
        .filter(|t| {
            !needle.is_empty()
                && (t.id.to_lowercase().contains(&needle)
                    || t.front.title.to_lowercase().contains(&needle))
        })
        .map(|t| t.id.clone())
        .collect();
    let message = if candidates.is_empty() {
        format!("no tip with id {q:?}")
    } else {
        format!(
            "no tip with id {q:?}; did you mean one of: {}",
            candidates.join(", ")
        )
    };
    Err(CliError {
        candidates,
        ..CliError::new("not_found", message)
    })
}

/// Write `tip` back over the version it was read from (its stamp); a file
/// changed since is a conflict. Returns the tip with its new stamp.
/// The file keeps its own layout: only the keys that changed are rewritten
/// (`Tip::render_over`); a new file gets the canonical one.
pub fn save(store: &FolderStore, tip: Tip) -> Result<Tip, CliError> {
    let canonical = tip
        .to_markdown()
        .map_err(|e| CliError::new("io", e.to_string()))?;
    let Some(base) = tip.sha.as_deref() else {
        return save_text(store, tip, &canonical);
    };
    let (_, stamp) = store.rewrite(&tip.path, base, |previous| {
        tip.render_over(previous).unwrap_or(canonical)
    })?;
    Ok(Tip {
        sha: Some(stamp),
        ..tip
    })
}

/// Like `save`, with the file text given.
pub fn save_text(store: &FolderStore, tip: Tip, text: &str) -> Result<Tip, CliError> {
    let stamp = store.write_text(&tip.path, text, tip.sha.as_deref())?;
    Ok(Tip {
        sha: Some(stamp),
        ..tip
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn loaded(ids: &[&str]) -> Loaded {
        Loaded {
            tips: ids
                .iter()
                .map(|id| {
                    let text = format!("---\ntitle: Title of {id}\n---\n");
                    Tip::parse(&format!("{id}.md"), None, &text).unwrap()
                })
                .collect(),
            broken: vec![Broken {
                path: "bad.md".into(),
                error: "tip has no title".into(),
            }],
        }
    }

    #[test]
    fn ids_match_exactly_or_by_case_when_unique() {
        let l = loaded(&["camera-ready", "Camera", "camera"]);
        assert_eq!(find(&l, "camera-ready").unwrap().id, "camera-ready");
        assert_eq!(find(&l, "camera-ready.md").unwrap().id, "camera-ready");
        assert_eq!(find(&l, "CAMERA-READY").unwrap().id, "camera-ready");
        // `Camera` and `camera` both fold to `CAMERA`: no guess.
        let err = find(&l, "CAMERA").unwrap_err();
        assert_eq!(err.code, "ambiguous");
        assert_eq!(err.candidates, vec!["Camera", "camera"]);
    }

    #[test]
    fn unknown_ids_list_candidates_or_say_not_found() {
        let l = loaded(&["2026-10-01-camera-ready", "2026-10-02-rebuttal"]);
        let err = find(&l, "camera").unwrap_err();
        assert_eq!(err.code, "not_found");
        assert_eq!(err.candidates, vec!["2026-10-01-camera-ready"]);
        let err = find(&l, "zzz").unwrap_err();
        assert_eq!(err.code, "not_found");
        assert!(err.candidates.is_empty());
        let err = find(&l, "bad").unwrap_err();
        assert_eq!(err.code, "broken");
        assert!(err.message.contains("no title"), "{}", err.message);
    }
}
