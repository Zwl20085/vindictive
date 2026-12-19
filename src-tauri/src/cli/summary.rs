//! `summary`: the day at a glance, counted the way the board's views count
//! (by the local day of the due date), plus the board's next tip.

use chrono::NaiveDateTime;
use serde::Serialize;
use serde_json::json;

use super::query::day_offset;
use super::store::Loaded;
use super::view::{line, TipView};
use super::Outcome;
use crate::core::nextup::next_up;
use crate::core::timeparse::parse_due;
use crate::core::tip::{Status, Tip};

/// How far ahead `upcoming_7d` looks, in days after today.
const UPCOMING_DAYS: i64 = 7;

/// The counts `summary` reports. Open means what the board shows: not done
/// and not snoozed.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Counts {
    /// Open, due on an earlier day.
    pub overdue: usize,
    /// Open, due today (also earlier today).
    pub due_today: usize,
    /// Open, due on one of the next 7 days (not today).
    pub upcoming_7d: usize,
    /// Open, without a due date (the board's Inbox).
    pub inbox: usize,
    /// Open and pinned.
    pub pinned: usize,
    /// Completed today (`done_at` is today).
    pub done_today: usize,
    /// Files in the folder that are not valid tips.
    pub broken: usize,
}

pub fn counts(loaded: &Loaded, now: NaiveDateTime) -> Counts {
    let open = |t: &&Tip| t.is_open() && !t.is_snoozed(now);
    let shown: Vec<&Tip> = loaded.tips.iter().filter(open).collect();
    let by_day = |want: &dyn Fn(i64) -> bool| {
        shown
            .iter()
            .filter(|t| t.due_at.is_some_and(|d| want(day_offset(d, now))))
            .count()
    };
    let done_today = loaded
        .tips
        .iter()
        .filter(|t| t.front.status == Status::Done)
        .filter_map(|t| t.front.done_at.as_deref().and_then(parse_due))
        .filter(|at| day_offset(*at, now) == 0)
        .count();
    Counts {
        overdue: by_day(&|o| o < 0),
        due_today: by_day(&|o| o == 0),
        upcoming_7d: by_day(&|o| (1..=UPCOMING_DAYS).contains(&o)),
        inbox: shown.iter().filter(|t| t.due_at.is_none()).count(),
        pinned: shown.iter().filter(|t| t.front.pinned).count(),
        done_today,
        broken: loaded.broken.len(),
    }
}

pub fn summary(loaded: &Loaded, now: NaiveDateTime) -> Outcome {
    let c = counts(loaded, now);
    let next = next_up(&loaded.tips, now)
        .and_then(|id| loaded.tips.iter().find(|t| t.id == id))
        .map(|t| TipView::of(t, true, false));
    let mut text = format!(
        "overdue {}, today {}, next 7 days {}, inbox {}, pinned {}, done today {}",
        c.overdue, c.due_today, c.upcoming_7d, c.inbox, c.pinned, c.done_today
    );
    match &next {
        Some(v) => text.push_str(&format!("\nnext: {}", line(v).trim_start())),
        None => text.push_str("\nnext: nothing to do"),
    }
    if c.broken > 0 {
        text.push_str(&format!("\n{} broken files (see `list`)", c.broken));
    }
    let mut data = json!(c);
    data["next"] = json!(next);
    Outcome { data, text }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    fn tip(id: &str, extra: &str) -> Tip {
        let text = format!("---\ntitle: {id}\n{extra}---\n");
        Tip::parse(&format!("{id}.md"), Some("s".into()), &text).unwrap()
    }

    #[test]
    fn counts_by_day_like_the_board() {
        let now = dt("2026-10-10 15:00");
        let loaded = Loaded {
            tips: vec![
                tip("yesterday", "due: 2026-10-09 23:00\n"),
                tip("this-morning", "due: 2026-10-10 09:00\n"),
                tip("tonight", "due: 2026-10-10\n"),
                tip("in-7-days", "due: 2026-10-17\n"),
                tip("in-8-days", "due: 2026-10-18\n"),
                tip("inbox", "pinned: true\n"),
                tip(
                    "snoozed",
                    "snoozed_until: 2026-10-11 09:00\ndue: 2026-10-01\n",
                ),
                tip("done-now", "status: done\ndone_at: 2026-10-10 14:00\n"),
                tip(
                    "done-before",
                    "status: done\ndone_at: 2026-10-09 14:00\ndue: 2026-10-01\n",
                ),
            ],
            broken: Vec::new(),
        };
        assert_eq!(
            counts(&loaded, now),
            Counts {
                overdue: 1,
                due_today: 2,
                upcoming_7d: 1,
                inbox: 1,
                pinned: 1,
                done_today: 1,
                broken: 0,
            }
        );
        let out = summary(&loaded, now);
        assert_eq!(out.data["next"]["id"], "yesterday");
        assert_eq!(out.data["due_today"], 2);
    }
}
