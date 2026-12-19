//! Text-level patching of a YAML frontmatter header (the text between the
//! `---` fences), so that a write changes only the keys that changed.
//!
//! The header is cut into top-level entries: a `key:` line at column 0 and
//! the lines that belong to it (indented lines, a compact `- item` list, and
//! blank lines between those). Comments and blank lines at column 0 between
//! entries belong to no entry and are never touched. A changed entry is
//! replaced by the serialiser's text for that one key; an entry that is no
//! longer written is removed; a new key is appended at the end.
//!
//! Anything this reading cannot be sure of (a quoted or complex key, a flow
//! collection continued at column 0, a document marker, duplicate keys, or
//! keys that do not match what the YAML parser sees) makes `entries` return
//! `None`, and the caller falls back to writing the whole header.

use std::ops::Range;

/// One top-level key and the byte range of its lines (with line endings).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub key: String,
    pub range: Range<usize>,
}

/// What to do with one key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    /// Write this text (LF line endings, ending in a newline) for the key.
    Set(String),
    /// Drop the key.
    Remove,
}

enum Line<'a> {
    Blank,
    /// Indented, or a compact `- item` list line: part of the entry above.
    Continuation,
    Comment,
    Key(&'a str),
}

/// The top-level entries of `header`, in order, or `None` when its shape
/// is not one this module rewrites safely.
pub fn entries(header: &str) -> Option<Vec<Entry>> {
    let mut found: Vec<Entry> = Vec::new();
    let mut offset = 0;
    for line in header.split_inclusive('\n') {
        let start = offset;
        offset += line.len();
        match classify(line.trim_end_matches(['\r', '\n']))? {
            Line::Blank | Line::Comment => {}
            Line::Continuation => found.last_mut()?.range.end = offset,
            Line::Key(key) => found.push(Entry {
                key: key.to_string(),
                range: start..offset,
            }),
        }
    }
    keys_match_parser(header, &found).then_some(found)
}

fn classify(line: &str) -> Option<Line<'_>> {
    if line.trim().is_empty() {
        return Some(Line::Blank);
    }
    if line.starts_with([' ', '\t']) || line == "-" || line.starts_with("- ") {
        return Some(Line::Continuation);
    }
    if line.starts_with('#') {
        return Some(Line::Comment);
    }
    key_of(line).map(Line::Key)
}

/// The plain key of a `key: value` / `key:` line.
fn key_of(line: &str) -> Option<&str> {
    const NOT_PLAIN: &[char] = &[
        '"', '\'', '?', '&', '*', '!', '|', '>', '%', '@', '`', '[', ']', '{', '}', ',', '-', ':',
        '.',
    ];
    if line.starts_with(NOT_PLAIN) {
        return None;
    }
    let bytes = line.as_bytes();
    let end = (0..bytes.len())
        .find(|&i| bytes[i] == b':' && matches!(bytes.get(i + 1), None | Some(b' ' | b'\t')))?;
    let key = line[..end].trim_end();
    (!key.is_empty() && !key.contains(" #")).then_some(key)
}

/// The keys found are exactly the parser's top-level string keys, in order.
fn keys_match_parser(header: &str, found: &[Entry]) -> bool {
    match super::frontmatter::from_yaml::<serde_yaml::Value>(header) {
        Ok(serde_yaml::Value::Null) => found.is_empty(),
        Ok(serde_yaml::Value::Mapping(map)) => {
            map.len() == found.len()
                && map
                    .keys()
                    .zip(found)
                    .all(|(k, e)| k.as_str() == Some(e.key.as_str()))
        }
        _ => false,
    }
}

/// `header` with `changes` applied to `entries` (from `entries(header)`).
/// New text uses `eol`; keys not in the header are appended in the order
/// given. Everything else is copied byte for byte.
pub fn patch(header: &str, entries: &[Entry], changes: &[(String, Change)], eol: &str) -> String {
    let change_of = |key: &str| changes.iter().find(|(k, _)| k == key).map(|(_, c)| c);
    let mut out = String::with_capacity(header.len() + 64);
    let mut cursor = 0;
    for entry in entries {
        let Some(change) = change_of(&entry.key) else {
            continue;
        };
        out.push_str(&header[cursor..entry.range.start]);
        if let Change::Set(text) = change {
            out.push_str(&with_eol(text, eol));
        }
        cursor = entry.range.end;
    }
    out.push_str(&header[cursor..]);
    let present = |key: &str| entries.iter().any(|e| e.key == key);
    for (key, change) in changes {
        let Change::Set(text) = change else { continue };
        if present(key) {
            continue;
        }
        if !out.is_empty() && !out.ends_with('\n') {
            out.push_str(eol);
        }
        out.push_str(&with_eol(text, eol));
    }
    out
}

fn with_eol(text: &str, eol: &str) -> String {
    if eol == "\n" {
        text.to_string()
    } else {
        text.replace('\n', eol)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(header: &str) -> Option<Vec<String>> {
        entries(header).map(|e| e.into_iter().map(|e| e.key).collect())
    }

    #[test]
    fn entries_cover_nested_lists_block_scalars_and_flow_collections() {
        let header = "# top\ntitle: T   # c\ntags:\n- a\n- b\n\nnotes: |\n  one\n\n  two\nagent:\n  v: 1\n  zz:\n    - 1\nflow: [a,\n  b]\n# tail\n";
        let found = entries(header).unwrap();
        let text: Vec<(&str, &str)> = found
            .iter()
            .map(|e| (e.key.as_str(), &header[e.range.clone()]))
            .collect();
        assert_eq!(
            text,
            vec![
                ("title", "title: T   # c\n"),
                ("tags", "tags:\n- a\n- b\n"),
                ("notes", "notes: |\n  one\n\n  two\n"),
                ("agent", "agent:\n  v: 1\n  zz:\n    - 1\n"),
                ("flow", "flow: [a,\n  b]\n"),
            ]
        );
    }

    #[test]
    fn shapes_it_cannot_be_sure_of_are_refused() {
        for header in [
            "\"title\": T\n",
            "? complex\n: value\n",
            "title: T\nflow: [a,\nb]\n",
            "title: T\ntitle: U\n",
            "  indented: first\n",
            "- a list\n",
            "title: T\n...\n",
            "true: x\ntitle: T\n",
            "&anchor key: v\n",
        ] {
            assert_eq!(keys(header), None, "{header:?}");
        }
        assert_eq!(keys(""), Some(vec![]));
        assert_eq!(keys("# only a comment\n\n"), Some(vec![]));
        assert_eq!(
            keys("url key: http://x\nk:v: 1\n"),
            Some(vec!["url key".into(), "k:v".into()])
        );
    }

    #[test]
    fn patch_replaces_removes_and_appends_only_what_it_is_told() {
        let header = "# keep me\ntitle: T   # c\nversion: 1.10\ntags: [a, b]\nzz: 0x1F\n";
        let found = entries(header).unwrap();
        let changes = vec![
            ("tags".to_string(), Change::Set("tags:\n- a\n".into())),
            ("version".to_string(), Change::Remove),
            ("pinned".to_string(), Change::Set("pinned: true\n".into())),
        ];
        assert_eq!(
            patch(header, &found, &changes, "\n"),
            "# keep me\ntitle: T   # c\ntags:\n- a\nzz: 0x1F\npinned: true\n"
        );
        let crlf = header.replace('\n', "\r\n");
        let found = entries(&crlf).unwrap();
        assert_eq!(
            patch(&crlf, &found, &changes, "\r\n"),
            "# keep me\r\ntitle: T   # c\r\ntags:\r\n- a\r\nzz: 0x1F\r\npinned: true\r\n"
        );
        assert_eq!(patch(header, &entries(header).unwrap(), &[], "\n"), header);
    }

    #[test]
    fn appending_to_an_empty_header_or_after_a_trailing_comment() {
        let set = vec![("a".to_string(), Change::Set("a: 1\n".into()))];
        assert_eq!(patch("", &[], &set, "\n"), "a: 1\n");
        let header = "t: x\n# end\n";
        assert_eq!(
            patch(header, &entries(header).unwrap(), &set, "\n"),
            "t: x\n# end\na: 1\n"
        );
    }
}
