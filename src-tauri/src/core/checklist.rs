//! Task-list items (`- [ ] item`, `- [x] item`) in a tip's Markdown body:
//! count them and tick or untick one in place. Toggling rewrites only the
//! one character between the brackets, so every other byte of the file stays
//! as it was. Items inside fenced code blocks are not items.
//!
//! `src/lib/checklist.ts` mirrors `items` for the board; keep them in step.

use std::sync::LazyLock;

use regex::Regex;

/// A list marker (`-`, `*`, `+`, `1.` or `1)`), optional indent, then `[ ]`,
/// `[x]` or `[X]`, then a space or tab (as GitHub and `marked` read them).
static ITEM: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\][ \t]").expect("valid regex")
});

/// One task-list item: byte offset of the mark between the brackets, and
/// whether it is ticked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Item {
    pub mark: usize,
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ChecklistError {
    #[error("item {n} does not exist: the text has {total} task-list item(s)")]
    NoSuchItem { n: usize, total: usize },
}

/// Every task-list item of `text`, in order.
pub fn items(text: &str) -> Vec<Item> {
    let mut found = Vec::new();
    let mut fence: Option<&str> = None;
    let mut offset = 0;
    for raw in text.split_inclusive('\n') {
        let line = raw.trim_end_matches(['\n', '\r']);
        let trimmed = line.trim_start();
        let opener = ["```", "~~~"].into_iter().find(|f| trimmed.starts_with(f));
        match (fence, opener) {
            (Some(open), Some(f)) if f == open => fence = None,
            (Some(_), _) => {}
            (None, Some(f)) => fence = Some(f),
            (None, None) => {
                if let Some(m) = ITEM.captures(line).and_then(|c| c.get(1)) {
                    found.push(Item {
                        mark: offset + m.start(),
                        done: m.as_str() != " ",
                    });
                }
            }
        }
        offset += raw.len();
    }
    found
}

/// `(ticked, total)` task-list items in `text`.
pub fn progress(text: &str) -> (usize, usize) {
    let all = items(text);
    (all.iter().filter(|i| i.done).count(), all.len())
}

/// `text` with item `n` (1-based) ticked (`done`) or unticked. An item that
/// is already in that state leaves the text unchanged; a ticked `X` stays
/// `X` when asked to tick.
pub fn set(text: &str, n: usize, done: bool) -> Result<String, ChecklistError> {
    let all = items(text);
    let item = n
        .checked_sub(1)
        .and_then(|i| all.get(i))
        .ok_or(ChecklistError::NoSuchItem {
            n,
            total: all.len(),
        })?;
    if item.done == done {
        return Ok(text.to_string());
    }
    let mark = if done { "x" } else { " " };
    let mut out = String::with_capacity(text.len());
    out.push_str(&text[..item.mark]);
    out.push_str(mark);
    out.push_str(&text[item.mark + 1..]);
    Ok(out)
}

/// Tick or untick item `n` in the body of a whole tip file. The frontmatter
/// is never touched; only the body's items count.
pub fn set_in_file(file: &str, n: usize, done: bool) -> Result<String, ChecklistError> {
    let start = body_start(file);
    let body = set(&file[start..], n, done)?;
    Ok(format!("{}{body}", &file[..start]))
}

/// Byte offset where the body starts: after the closing `---` line of the
/// frontmatter, or 0 when the file has none (as `frontmatter::split` reads it).
fn body_start(file: &str) -> usize {
    match super::frontmatter::split(file) {
        Ok((_, body)) => file.len() - body.len(),
        Err(_) => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BODY: &str = "Intro\n\n- [ ] one\n* [x] two\n  + [X] nested\n1. [ ] numbered\n2) [ ] paren\n- [ ]\n\n```\n- [ ] in code\n```\n~~~md\n- [ ] tilde code\n```\n- [ ] still code\n~~~\n- [] not an item\n-[ ] not an item\n- [ ]x not an item\n\t- [ ] tab indent\r\n- [ ] crlf\r\n";

    #[test]
    fn finds_items_outside_code() {
        let all = items(BODY);
        let done: Vec<bool> = all.iter().map(|i| i.done).collect();
        assert_eq!(
            done,
            vec![false, true, true, false, false, false, false],
            "{all:?}"
        );
        assert_eq!(progress(BODY), (2, 7));
        assert_eq!(progress("no items"), (0, 0));
    }

    #[test]
    fn set_changes_exactly_one_byte() {
        for n in 1..=7 {
            for done in [true, false] {
                let out = set(BODY, n, done).unwrap();
                assert_eq!(out.len(), BODY.len());
                let diff: Vec<usize> = (0..BODY.len())
                    .filter(|&i| out.as_bytes()[i] != BODY.as_bytes()[i])
                    .collect();
                assert!(diff.len() <= 1, "n={n} done={done} {diff:?}");
                assert_eq!(items(&out)[n - 1].done, done);
            }
        }
        // Already in that state: unchanged, and a capital X is kept.
        assert_eq!(set(BODY, 3, true).unwrap(), BODY);
    }

    #[test]
    fn missing_items_are_errors() {
        assert_eq!(
            set(BODY, 0, true),
            Err(ChecklistError::NoSuchItem { n: 0, total: 7 })
        );
        assert_eq!(
            set(BODY, 8, true),
            Err(ChecklistError::NoSuchItem { n: 8, total: 7 })
        );
    }

    #[test]
    fn set_in_file_ignores_the_frontmatter() {
        let file = "---\ntitle: T\nnote: |\n  - [ ] in yaml\n---\n\n- [ ] body item\n";
        let out = set_in_file(file, 1, true).unwrap();
        assert_eq!(
            out,
            "---\ntitle: T\nnote: |\n  - [ ] in yaml\n---\n\n- [x] body item\n"
        );
        assert!(set_in_file(file, 2, true).is_err());
        // Unicode before the item keeps byte offsets right.
        let zh = "---\ntitle: 任务\n---\n\n说明 ✓\n- [ ] 第一\n";
        assert_eq!(
            set_in_file(zh, 1, true).unwrap(),
            "---\ntitle: 任务\n---\n\n说明 ✓\n- [x] 第一\n"
        );
    }
}
