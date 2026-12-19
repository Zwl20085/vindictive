//! Writing a tip back over the file it was read from, changing only what
//! changed: the keys whose value differs are patched in the original header
//! text (see `header`), everything else stays byte for byte, and the file's
//! BOM and line-ending style are kept. A body that did not change keeps its
//! exact bytes too.
//!
//! The result is checked by reading it back: if the patched header does not
//! give exactly the tip's frontmatter (an alias into a rewritten anchor,
//! say), or the header has a shape the patcher refuses, the whole header is
//! written by the serialiser instead, still with the file's BOM and line
//! endings. New files are not written here: `Tip::to_markdown` gives them
//! the canonical layout.

use serde_yaml::{Mapping, Value};

use super::frontmatter::{from_yaml, split};
use super::header::{self, Change};
use super::tip::{FrontMatter, Tip, TipError};

/// The pieces of a file around its header.
struct Parts<'a> {
    bom: &'a str,
    eol: &'static str,
    header: &'a str,
    /// The closing fence line, with its line ending if it has one.
    close: &'a str,
    body: &'a str,
}

impl<'a> Parts<'a> {
    fn of(text: &'a str) -> Option<Parts<'a>> {
        let (header, body) = split(text).ok()?;
        let bom = if text.starts_with('\u{feff}') {
            "\u{feff}"
        } else {
            ""
        };
        let eol = if text[bom.len()..].starts_with("---\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let header_end = offset_in(text, header) + header.len();
        let close = &text[header_end..offset_in(text, body)];
        Some(Parts {
            bom,
            eol,
            header,
            close,
            body,
        })
    }
}

/// Byte offset of `part`, a slice of `text`, within `text`.
fn offset_in(text: &str, part: &str) -> usize {
    part.as_ptr() as usize - text.as_ptr() as usize
}

impl Tip {
    /// The file text for this tip, written over `original`, the text of
    /// the file it was read from (same stamp). See the module notes.
    pub fn render_over(&self, original: &str) -> Result<String, TipError> {
        let Some(parts) = Parts::of(original) else {
            return self.to_markdown();
        };
        let header = match patched_header(parts.header, parts.eol, &self.front) {
            Some(patched) => patched,
            None => with_eol(&serde_yaml::to_string(&self.front)?, parts.eol),
        };
        let tail = if self.body == parts.body {
            format!("{}{}", parts.close, parts.body)
        } else {
            joined_body(&self.body, parts.eol)
        };
        Ok(format!("{}---{}{header}{tail}", parts.bom, parts.eol))
    }
}

/// `header` with only the keys whose value differs from `front` patched,
/// or `None` when that cannot be done safely.
fn patched_header(header: &str, eol: &str, front: &FrontMatter) -> Option<String> {
    let old: FrontMatter = from_yaml(header).ok()?;
    let (old, new) = (mapping(&old)?, mapping(front)?);
    let changes = changes(&old, &new)?;
    if changes.is_empty() {
        return Some(header.to_string());
    }
    let entries = header::entries(header)?;
    let patched = header::patch(header, &entries, &changes, eol);
    let back: FrontMatter = from_yaml(&patched).ok()?;
    (mapping(&back)? == new).then_some(patched)
}

/// The frontmatter as the serialiser writes it: key -> value, skipped
/// fields absent.
fn mapping(front: &FrontMatter) -> Option<Mapping> {
    match serde_yaml::to_value(front).ok()? {
        Value::Mapping(map) => Some(map),
        _ => None,
    }
}

/// Keys whose written value differs between `old` and `new`, in the order
/// the serialiser writes them, then keys no longer written.
fn changes(old: &Mapping, new: &Mapping) -> Option<Vec<(String, Change)>> {
    let mut out = Vec::new();
    for (key, value) in new {
        if old.get(key) != Some(value) {
            let mut one = Mapping::new();
            one.insert(key.clone(), value.clone());
            let text = serde_yaml::to_string(&one).ok()?;
            out.push((key.as_str()?.to_string(), Change::Set(text)));
        }
    }
    for key in old.keys().filter(|k| !new.contains_key(*k)) {
        out.push((key.as_str()?.to_string(), Change::Remove));
    }
    Some(out)
}

fn with_eol(text: &str, eol: &str) -> String {
    if eol == "\n" {
        text.to_string()
    } else {
        text.replace("\r\n", "\n").replace('\n', eol)
    }
}

/// The closing fence and a changed body, laid out as `to_markdown` does
/// (one blank line between), in the file's line endings. A body that
/// already has CRLF line endings is left as it is.
fn joined_body(body: &str, eol: &str) -> String {
    let body = body.trim_start_matches(['\r', '\n']);
    if body.is_empty() {
        return format!("---{eol}");
    }
    let body = if eol == "\n" || body.contains('\r') {
        body.to_string()
    } else {
        body.replace('\n', eol)
    };
    format!("---{eol}{eol}{body}")
}

#[cfg(test)]
#[path = "rewrite_tests.rs"]
mod tests;
