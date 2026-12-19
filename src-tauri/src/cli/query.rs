//! Read-only commands: `list`, `next`, `show`, `path`. Tips are shown in
//! the order the board shows them: by score (`core::nextup`), then moved by
//! any manual `order` the way `src/lib/order.ts` does it.

use std::collections::HashSet;

use chrono::NaiveDateTime;
use serde_json::json;

use super::args::{DueFilter, ListArgs, SortKey, StatusFilter};
use super::store::{find, CliError, Loaded};
use super::view::{full, line, TipView};
use super::Outcome;
use crate::core::nextup::{next_up, ordered};
use crate::core::timeparse::parse_due;
use crate::core::tip::{Priority, Status, Tip};

/// Days from today to the day of `at` (negative: an earlier day).
pub fn day_offset(at: NaiveDateTime, now: NaiveDateTime) -> i64 {
    (at.date() - now.date()).num_days()
}

/// `--due`: by the day of the due date, as the board's views count days.
fn due_matches(tip: &Tip, filter: DueFilter, now: NaiveDateTime) -> bool {
    let offset = tip.due_at.map(|d| day_offset(d, now));
    match filter {
        DueFilter::Overdue => offset.is_some_and(|o| o < 0),
        DueFilter::Today => offset == Some(0),
        DueFilter::Week => offset.is_some_and(|o| (0..=7).contains(&o)),
        DueFilter::None => tip.due_at.is_none(),
    }
}

/// `shown` (in board order) in the order `key` asks for; a stable sort, so
/// ties keep board order.
fn sorted(mut shown: Vec<&Tip>, key: SortKey) -> Vec<&Tip> {
    let rank = |p: Priority| match p {
        Priority::High => 0u8,
        Priority::Normal => 1,
        Priority::Low => 2,
    };
    match key {
        SortKey::Board => {}
        SortKey::Due => shown.sort_by_key(|t| (t.due_at.is_none(), t.due_at)),
        SortKey::Priority => shown.sort_by_key(|t| rank(t.front.priority)),
        SortKey::Title => shown.sort_by_cached_key(|t| t.front.title.to_lowercase()),
    }
    shown
}

/// Every tip in board order: the open, unsnoozed ones by score, then the
/// rest (snoozed and done) in file-name order.
fn board_order(tips: &[Tip], now: NaiveDateTime) -> Vec<&Tip> {
    let ranked = ordered(tips, now);
    let ids: HashSet<&str> = ranked.iter().map(|t| t.id.as_str()).collect();
    let rest = tips.iter().filter(|t| !ids.contains(t.id.as_str()));
    ranked.into_iter().chain(rest).collect()
}

/// `shown` moved by manual `order`: the sort key is `order` when it is a
/// finite number, else the position; ties keep the position.
fn manual_order(shown: Vec<&Tip>) -> Vec<&Tip> {
    let mut keyed: Vec<(f64, usize, &Tip)> = shown
        .into_iter()
        .enumerate()
        .map(|(i, t)| {
            (
                t.front.order.filter(|o| o.is_finite()).unwrap_or(i as f64),
                i,
                t,
            )
        })
        .collect();
    keyed.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    keyed.into_iter().map(|(_, _, t)| t).collect()
}

fn matches(tip: &Tip, args: &ListArgs, now: NaiveDateTime, cutoff: Option<NaiveDateTime>) -> bool {
    let f = &tip.front;
    let status = match args.status {
        StatusFilter::Open => tip.is_open() && !tip.is_snoozed(now),
        StatusFilter::Done => f.status == Status::Done,
        StatusFilter::All => true,
    };
    let kind = args.kind.map_or(true, |k| f.kind == k);
    let tag = args.tag.as_deref().map_or(true, |want| {
        f.tags
            .iter()
            .any(|t| t.eq_ignore_ascii_case(want.trim_start_matches('#')))
    });
    let stage = args.stage.map_or(true, |s| f.stage == s);
    let due = cutoff.map_or(true, |c| tip.due_at.is_some_and(|d| d < c))
        && args.due.map_or(true, |d| due_matches(tip, d, now));
    status
        && kind
        && tag
        && stage
        && due
        && args
            .search
            .as_deref()
            .map_or(true, |s| contains_text(tip, s))
}

/// Case-insensitive `needle` in the title, body, tags or location.
pub fn contains_text(tip: &Tip, needle: &str) -> bool {
    let needle = needle.trim().to_lowercase();
    let f = &tip.front;
    let hay = [
        f.title.as_str(),
        tip.body.as_str(),
        f.location.as_deref().unwrap_or(""),
    ];
    hay.iter().any(|h| h.to_lowercase().contains(&needle))
        || f.tags.iter().any(|t| t.to_lowercase().contains(&needle))
}

pub fn list(loaded: &Loaded, args: &ListArgs, now: NaiveDateTime) -> Result<Outcome, CliError> {
    let cutoff = match args.due_before.as_deref() {
        Some(text) => Some(parse_due(text).ok_or_else(|| {
            CliError::new("invalid", format!("--due-before: cannot read {text:?}"))
        })?),
        None => None,
    };
    let next = next_up(&loaded.tips, now);
    let shown: Vec<&Tip> = board_order(&loaded.tips, now)
        .into_iter()
        .filter(|t| matches(t, args, now, cutoff))
        .collect();
    let shown = sorted(manual_order(shown), args.sort);
    let total = shown.len();
    let views: Vec<TipView> = shown
        .into_iter()
        .take(args.limit.unwrap_or(usize::MAX))
        .map(|t| TipView::of(t, next.as_deref() == Some(t.id.as_str()), false))
        .collect();
    let mut text: Vec<String> = views.iter().map(line).collect();
    if text.is_empty() {
        text.push("no tips match".into());
    }
    if total > views.len() {
        let more = total - views.len();
        text.push(format!("({more} more; raise --limit to see them)"));
    }
    text.extend(
        loaded
            .broken
            .iter()
            .map(|b| format!("broken: {}: {}", b.path, b.error)),
    );
    Ok(Outcome {
        data: json!({ "tips": views, "next": next, "broken": loaded.broken, "total": total }),
        text: text.join("\n"),
    })
}

pub fn next(loaded: &Loaded, now: NaiveDateTime) -> Outcome {
    let tip = next_up(&loaded.tips, now)
        .and_then(|id| loaded.tips.iter().find(|t| t.id == id))
        .map(|t| TipView::of(t, true, false));
    let text = tip
        .as_ref()
        .map_or("nothing to do".into(), |v| line(v).trim_start().to_string());
    Outcome {
        data: json!({ "tip": tip }),
        text,
    }
}

pub fn show(loaded: &Loaded, id: &str, now: NaiveDateTime) -> Result<Outcome, CliError> {
    let tip = find(loaded, id)?;
    let is_next = next_up(&loaded.tips, now).as_deref() == Some(tip.id.as_str());
    let view = TipView::of(tip, is_next, true);
    Ok(Outcome {
        text: full(&view),
        data: json!({ "tip": view }),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    fn tip(id: &str, extra: &str) -> Tip {
        let text = format!("---\ntitle: {id}\n{extra}---\nbody of {id}\n");
        Tip::parse(&format!("{id}.md"), Some("s".into()), &text).unwrap()
    }

    fn args() -> ListArgs {
        ListArgs {
            status: StatusFilter::Open,
            kind: None,
            tag: None,
            stage: None,
            due_before: None,
            search: None,
            due: None,
            sort: SortKey::Board,
            limit: None,
        }
    }

    fn ids(o: &Outcome) -> Vec<String> {
        o.data["tips"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["id"].as_str().unwrap().to_string())
            .collect()
    }

    fn sample() -> Loaded {
        Loaded {
            tips: vec![
                tip("a-note", "kind: note\n"),
                tip(
                    "b-urgent",
                    "kind: deadline\npriority: high\ndue: 2026-10-02\ntags: [lab]\n",
                ),
                tip("c-task", "location: Lab 302\n"),
                tip("d-done", "status: done\n"),
                tip("e-snoozed", "snoozed_until: 2026-10-05 09:00\n"),
                tip("f-moved", "kind: note\norder: -1\nstage: doing\n"),
            ],
            broken: Vec::new(),
        }
    }

    #[test]
    fn list_is_in_board_order_with_next_marked() {
        let now = dt("2026-10-01 10:00");
        let out = list(&sample(), &args(), now).unwrap();
        // Score order is b, c, a, f; f's order -1 moves it to the front.
        assert_eq!(ids(&out), vec!["f-moved", "b-urgent", "c-task", "a-note"]);
        assert_eq!(out.data["next"], "b-urgent");
        assert_eq!(out.data["tips"][1]["next"], true);
        assert_eq!(out.data["tips"][0]["stage"], "doing");
        assert_eq!(out.data["tips"][1]["stage"], "todo", "always present");
        assert!(
            out.text
                .lines()
                .nth(1)
                .unwrap()
                .starts_with("NEXT  b-urgent"),
            "{}",
            out.text
        );
    }

    #[test]
    fn list_filters() {
        let now = dt("2026-10-01 10:00");
        let l = sample();
        let with = |f: &dyn Fn(&mut ListArgs)| {
            let mut a = args();
            f(&mut a);
            ids(&list(&l, &a, now).unwrap())
        };
        assert_eq!(with(&|a| a.status = StatusFilter::Done), vec!["d-done"]);
        assert_eq!(with(&|a| a.status = StatusFilter::All).len(), 6);
        assert_eq!(with(&|a| a.tag = Some("#LAB".into())), vec!["b-urgent"]);
        assert_eq!(
            with(&|a| a.stage = Some(crate::core::tip::Stage::Doing)),
            vec!["f-moved"]
        );
        assert_eq!(
            with(&|a| a.stage = Some(crate::core::tip::Stage::Todo)),
            vec!["b-urgent", "c-task", "a-note"]
        );
        assert_eq!(with(&|a| a.search = Some("lab 302".into())), vec!["c-task"]);
        assert_eq!(
            with(&|a| a.search = Some("BODY OF A".into())),
            vec!["a-note"]
        );
        assert_eq!(
            with(&|a| a.due_before = Some("2026-10-03".into())),
            vec!["b-urgent"]
        );
        assert_eq!(
            with(&|a| a.kind = Some(crate::core::tip::Kind::Note)),
            vec!["f-moved", "a-note"]
        );
        let none = list(
            &l,
            &ListArgs {
                search: Some("zzz".into()),
                ..args()
            },
            now,
        )
        .unwrap();
        assert_eq!(none.text, "no tips match");
        let bad = list(
            &l,
            &ListArgs {
                due_before: Some("soon".into()),
                ..args()
            },
            now,
        );
        assert_eq!(bad.unwrap_err().code, "invalid");
    }

    #[test]
    fn next_and_show() {
        let now = dt("2026-10-01 10:00");
        let l = sample();
        assert_eq!(next(&l, now).data["tip"]["id"], "b-urgent");
        assert_eq!(next(&Loaded::default(), now).text, "nothing to do");
        let shown = show(&l, "c-task", now).unwrap();
        assert_eq!(shown.data["tip"]["body"], "body of c-task\n");
        assert_eq!(shown.data["tip"]["next"], false);
        assert_eq!(show(&l, "nope", now).unwrap_err().code, "not_found");
    }
}
