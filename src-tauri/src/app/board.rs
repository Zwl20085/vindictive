//! The in-memory board: the list of tips plus pure update operations.
//! Every update takes the board by value and returns the new one, so a
//! change moves the tips instead of copying all of them.

#[cfg(test)]
use std::collections::HashMap;
use std::collections::HashSet;

use crate::core::tip::Tip;
#[cfg(test)]
use crate::sync::folder::FileEntry;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Board {
    pub tips: Vec<Tip>,
}

/// What a sync needs to read, computed from the folder listing. `F` is
/// what names a file to read: its path, or its listing entry.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SyncPlan<F = String> {
    /// Files whose stamp is new or changed.
    pub to_fetch: Vec<F>,
    /// Paths that are no longer in the folder.
    pub removed: Vec<String>,
}

impl Board {
    pub fn new(tips: Vec<Tip>) -> Self {
        Self { tips }
    }

    pub fn get(&self, id: &str) -> Option<&Tip> {
        self.tips.iter().find(|t| t.id == id)
    }

    #[cfg(test)]
    pub fn plan(&self, files: &[FileEntry]) -> SyncPlan {
        let known: HashMap<&str, &str> = self
            .tips
            .iter()
            .map(|t| (t.path.as_str(), t.sha.as_deref().unwrap_or("")))
            .collect();
        let to_fetch = files
            .iter()
            .filter(|f| known.get(f.path.as_str()) != Some(&f.stamp.as_str()))
            .map(|f| f.path.clone())
            .collect();
        let present: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
        let removed = self
            .tips
            .iter()
            .filter(|t| !present.contains(t.path.as_str()))
            .map(|t| t.path.clone())
            .collect();
        SyncPlan { to_fetch, removed }
    }

    /// Apply fetched tips and removals. Returns the new board and the ids of
    /// tips that did not exist before (candidates for a "new tip" toast).
    /// Takes the board by value, so no tip is copied.
    pub fn apply(self, fetched: Vec<Tip>, removed: &[String]) -> (Board, Vec<String>) {
        let new_ids = {
            let ids: HashSet<&str> = self.tips.iter().map(|t| t.id.as_str()).collect();
            fetched
                .iter()
                .filter(|t| !ids.contains(t.id.as_str()))
                .map(|t| t.id.clone())
                .collect()
        };
        let replaced: HashSet<String> = fetched.iter().map(|t| t.path.clone()).collect();
        let removed: HashSet<&str> = removed.iter().map(String::as_str).collect();
        let tips = self
            .tips
            .into_iter()
            .filter(|t| !removed.contains(t.path.as_str()) && !replaced.contains(&t.path))
            .chain(fetched)
            .collect();
        (Board { tips }, new_ids)
    }

    /// Board without the tip `id`. Unknown ids are a no-op.
    pub fn remove(self, id: &str) -> Board {
        Board {
            tips: self.tips.into_iter().filter(|t| t.id != id).collect(),
        }
    }

    /// Replace one tip by id (or append if missing).
    pub fn upsert(self, tip: Tip) -> Board {
        let mut tips = self.tips;
        match tips.iter().position(|t| t.id == tip.id) {
            Some(i) => tips[i] = tip,
            None => tips.push(tip),
        }
        Board { tips }
    }

    #[cfg(test)]
    /// A file name that does not collide with a tip on the board.
    pub fn unique_file_name(&self, stem: &str) -> String {
        self.unique_file_name_where(stem, |_| false)
    }

    /// A file name that collides neither with a tip on the board nor with any
    /// name for which `taken` is true. The board only holds tips that parsed,
    /// so the caller passes a check against the folder itself (a broken or
    /// just-synced file is on disk but not here). Names are compared without
    /// case, as Windows and OneDrive do: `A.md` and `a.md` are the same file.
    pub fn unique_file_name_where(&self, stem: &str, taken: impl Fn(&str) -> bool) -> String {
        let ids: HashSet<String> = self.tips.iter().map(|t| t.id.to_lowercase()).collect();
        let free = |candidate: &str| {
            let name = format!("{candidate}.md");
            (!ids.contains(&candidate.to_lowercase()) && !taken(&name)).then_some(name)
        };
        free(stem)
            .into_iter()
            .chain((2..).filter_map(|n| free(&format!("{stem}-{n}"))))
            .next()
            .expect("unbounded iterator")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tip(path: &str, sha: &str) -> Tip {
        Tip::parse(path, Some(sha.into()), "---\ntitle: T\n---\n").unwrap()
    }
    fn file(path: &str, stamp: &str) -> FileEntry {
        FileEntry {
            path: path.into(),
            stamp: stamp.into(),
        }
    }

    #[test]
    fn plan_detects_new_changed_and_removed() {
        let board = Board::new(vec![tip("a.md", "1"), tip("b.md", "2"), tip("c.md", "3")]);
        let listing = vec![
            file("a.md", "1"),
            file("b.md", "changed"),
            file("d.md", "4"),
        ];
        let plan = board.plan(&listing);
        assert_eq!(plan.to_fetch, vec!["b.md", "d.md"]);
        assert_eq!(plan.removed, vec!["c.md"]);
    }

    #[test]
    fn old_repo_paths_are_replaced_without_new_ids() {
        // A cache from the GitHub era holds `tips/a.md`; the folder has `a.md`.
        let board = Board::new(vec![tip("tips/a.md", "sha")]);
        let plan = board.plan(&[file("a.md", "1")]);
        assert_eq!(plan.removed, vec!["tips/a.md"]);
        let (next, new_ids) = board.clone().apply(vec![tip("a.md", "1")], &plan.removed);
        assert_eq!(next.tips.len(), 1);
        assert!(new_ids.is_empty(), "same id, so no new-tip toast");
    }

    #[test]
    fn apply_merges_and_reports_new_ids() {
        let board = Board::new(vec![tip("tips/a.md", "1"), tip("tips/b.md", "2")]);
        let (next, new_ids) = board.clone().apply(
            vec![tip("tips/b.md", "9"), tip("tips/d.md", "4")],
            &["tips/a.md".into()],
        );
        let mut ids: Vec<&str> = next.tips.iter().map(|t| t.id.as_str()).collect();
        ids.sort();
        assert_eq!(ids, vec!["b", "d"]);
        assert_eq!(next.get("b").unwrap().sha.as_deref(), Some("9"));
        assert_eq!(new_ids, vec!["d"]);
        assert_eq!(board.tips.len(), 2, "original untouched");
    }

    #[test]
    fn apply_keeps_the_order_of_kept_tips_then_appends_fetched() {
        let board = Board::new(vec![
            tip("a.md", "1"),
            tip("b.md", "2"),
            tip("c.md", "3"),
            tip("d.md", "4"),
        ]);
        let (next, new_ids) =
            board.apply(vec![tip("b.md", "9"), tip("e.md", "5")], &["c.md".into()]);
        let order: Vec<(&str, Option<&str>)> = next
            .tips
            .iter()
            .map(|t| (t.path.as_str(), t.sha.as_deref()))
            .collect();
        assert_eq!(
            order,
            vec![
                ("a.md", Some("1")),
                ("d.md", Some("4")),
                ("b.md", Some("9")),
                ("e.md", Some("5")),
            ]
        );
        assert_eq!(new_ids, vec!["e"]);
    }

    #[test]
    fn remove_drops_one_tip() {
        let board = Board::new(vec![tip("tips/a.md", "1"), tip("tips/b.md", "2")]);
        let next = board.clone().remove("a");
        assert_eq!(next.tips.len(), 1);
        assert!(next.get("a").is_none());
        assert_eq!(board.remove("zzz").tips.len(), 2);
    }

    #[test]
    fn upsert_and_unique_names() {
        let board = Board::new(vec![tip("tips/a.md", "1")]);
        let next = board
            .upsert(tip("tips/a.md", "2"))
            .upsert(tip("tips/z.md", "3"));
        assert_eq!(next.tips.len(), 2);
        assert_eq!(next.get("a").unwrap().sha.as_deref(), Some("2"));
        assert_eq!(next.unique_file_name("a"), "a-2.md");
        assert_eq!(next.unique_file_name("q"), "q.md");
        let more = next.clone().upsert(tip("tips/a-2.md", "4"));
        assert_eq!(more.unique_file_name("a"), "a-3.md");
    }

    #[test]
    fn unique_names_avoid_files_not_on_the_board() {
        let board = Board::new(vec![tip("Report.md", "1")]);
        assert_eq!(
            board.unique_file_name("report"),
            "report-2.md",
            "ids compare without case"
        );
        // `report-2.md` exists on disk but failed to parse, so it is not a tip.
        let on_disk = ["report-2.md", "REPORT-3.md"];
        let taken = |name: &str| on_disk.iter().any(|f| f.eq_ignore_ascii_case(name));
        assert_eq!(board.unique_file_name_where("report", taken), "report-4.md");
        assert_eq!(board.unique_file_name_where("fresh", taken), "fresh.md");
    }
}
