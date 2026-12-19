//! OneDrive conflict copies: when two machines change one file before
//! syncing, OneDrive keeps both by renaming one side. These are spotted by
//! name so the sync dot can point at them; they stay on the board as tips.

use std::collections::HashMap;

use super::folder::FileEntry;

/// The file in `listing` that `name` is a OneDrive conflict copy of, if any.
///
/// OneDrive keeps both sides of a conflict by renaming one to
/// `<stem>-<ComputerName>[-<n>].<ext>`; Explorer-style copies are
/// `<stem> (<n>).<ext>`. A name only counts when the original is also in
/// the listing, so an ordinary file like `plan-B.md` is not flagged unless
/// `plan.md` exists too.
#[cfg(test)]
pub fn conflict_original<'a>(name: &str, listing: &'a [FileEntry]) -> Option<&'a str> {
    original_by(name, |original| {
        listing
            .iter()
            .find(|f| f.path.eq_ignore_ascii_case(original))
            .map(|f| f.path.as_str())
    })
}

/// `conflict_original` with the lookup of a candidate name given.
fn original_by<'a>(name: &str, lookup: impl Fn(&str) -> Option<&'a str>) -> Option<&'a str> {
    let (stem, ext) = name.rsplit_once('.')?;
    conflict_stems(stem)
        .into_iter()
        .find_map(|base| lookup(&format!("{base}.{ext}")))
}

/// Every conflict copy in `listing`, paired with its original. Names are
/// looked up in an index (case folded, first spelling wins, as a scan of
/// the listing finds), so a large folder is not scanned once per file.
pub fn conflict_copies(listing: &[FileEntry]) -> Vec<(&str, &str)> {
    let mut index: HashMap<String, &str> = HashMap::with_capacity(listing.len());
    for f in listing {
        index
            .entry(f.path.to_ascii_lowercase())
            .or_insert(f.path.as_str());
    }
    let lookup = |name: &str| index.get(&name.to_ascii_lowercase()).copied();
    listing
        .iter()
        .filter_map(|f| Some((f.path.as_str(), original_by(&f.path, lookup)?)))
        .collect()
}

/// One line for the sync summary, `None` when there are no conflict copies.
pub fn conflict_summary(listing: &[FileEntry]) -> Option<String> {
    let copies = conflict_copies(listing);
    let (first, original) = copies.first()?;
    let more = match copies.len() {
        1 => String::new(),
        n => format!(" and {} more", n - 1),
    };
    Some(format!(
        "OneDrive kept a conflict copy: {first} (of {original}){more}; merge and delete the copy"
    ))
}

/// Stems `stem` could be a conflict copy of, most specific first.
fn conflict_stems(stem: &str) -> Vec<&str> {
    let mut out = Vec::new();
    // `notes (2)`
    if let Some(base) = stem.strip_suffix(')').and_then(|s| {
        let (base, n) = s.rsplit_once(" (")?;
        (!n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())).then_some(base)
    }) {
        out.push(base);
    }
    // `notes-DESKTOP-AB12CD3`, `notes-WORKPC-2`: try every `-` as the split.
    for (i, _) in stem.match_indices('-') {
        let (base, suffix) = (&stem[..i], &stem[i + 1..]);
        if !base.is_empty() && is_computer_name_suffix(suffix) {
            out.push(base);
        }
    }
    out
}

/// A Windows computer name as OneDrive writes it, upper case, optionally
/// followed by `-<n>`: at most 15 characters of `A-Z`, `0-9` and `-`,
/// with at least one letter.
fn is_computer_name_suffix(suffix: &str) -> bool {
    let host = match suffix.rsplit_once('-') {
        Some((host, n)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) => host,
        _ => suffix,
    };
    let shaped = |s: &str| {
        (1..=15).contains(&s.len())
            && !s.starts_with('-')
            && !s.ends_with('-')
            && s.bytes().any(|b| b.is_ascii_uppercase())
            && s.bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'-')
    };
    shaped(host) || shaped(suffix)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries(names: &[&str]) -> Vec<FileEntry> {
        names
            .iter()
            .map(|n| FileEntry {
                path: n.to_string(),
                stamp: "1-1".into(),
            })
            .collect()
    }

    #[test]
    fn detects_onedrive_conflict_copies() {
        let listing = entries(&[
            "notes.md",
            "notes-DESKTOP-AB12CD3.md",
            "plan.md",
            "plan-LAPTOP-9X-2.md",
            "todo (1).md",
            "todo.md",
            "2026-10-01-coil.md",
            "2026-10-01-coil-check.md",
            "orphan-DESKTOP-ZZ.md",
            "report-B.md",
        ]);
        let copies = conflict_copies(&listing);
        assert_eq!(
            copies,
            vec![
                ("notes-DESKTOP-AB12CD3.md", "notes.md"),
                ("plan-LAPTOP-9X-2.md", "plan.md"),
                ("todo (1).md", "todo.md"),
            ]
        );
        assert!(listing[1].is_conflict_copy(&listing));
        assert!(!listing[0].is_conflict_copy(&listing));
        assert!(
            !listing[7].is_conflict_copy(&listing),
            "lower-case slug is not a computer name"
        );
        assert!(!listing[8].is_conflict_copy(&listing), "no original");
        let summary = conflict_summary(&listing).unwrap();
        assert!(summary.contains("notes-DESKTOP-AB12CD3.md (of notes.md) and 2 more"));
        assert_eq!(conflict_summary(&entries(&["a.md"])), None);
    }

    #[test]
    fn computer_name_shapes() {
        for ok in ["DESKTOP-AB12CD3", "WORKPC", "PC-2", "LAPTOP-9X-12"] {
            assert!(is_computer_name_suffix(ok), "{ok}");
        }
        for no in ["check", "Desktop", "123", "-X", "X-", "ABCDEFGHIJKLMNOPQ"] {
            assert!(!is_computer_name_suffix(no), "{no}");
        }
    }
}
