//! Choose the single tip the researcher should do next.
//!
//! The rule is deliberately simple and explainable: urgency dominates,
//! priority breaks ties, then kind, then the earlier due date, then title.

use chrono::NaiveDateTime;

use super::deadline::{urgency, Urgency};
use super::tip::{Kind, Priority, Tip};

/// Numeric score; higher means do it sooner.
pub fn score(tip: &Tip, now: NaiveDateTime) -> i64 {
    let urgency_points = match urgency(tip.due_at, now) {
        Urgency::Overdue => 1000,
        Urgency::Critical => 500,
        Urgency::Soon => 200,
        Urgency::Later => 50,
        Urgency::None => 10,
    };
    let priority_points = match tip.front.priority {
        Priority::High => 30,
        Priority::Normal => 10,
        Priority::Low => 0,
    };
    let kind_points = match tip.front.kind {
        Kind::Deadline => 5,
        Kind::Event => 3,
        Kind::Task => 2,
        Kind::Reading => 1,
        Kind::Note => 0,
    };
    urgency_points + priority_points + kind_points
}

/// Tips eligible for the board: open and not snoozed.
pub fn visible(tips: &[Tip], now: NaiveDateTime) -> Vec<&Tip> {
    tips.iter()
        .filter(|t| t.is_open() && !t.is_snoozed(now))
        .collect()
}

/// The id of the tip to highlight as "next up", if any.
pub fn next_up(tips: &[Tip], now: NaiveDateTime) -> Option<String> {
    pick_next(&visible(tips, now), now).map(|t| t.id.clone())
}

/// The next tip among `shown`: highest score, then earlier due date, then
/// title; of equal tips the last one, as `Iterator::max_by` picks. Each
/// score is computed once.
fn pick_next<'a>(shown: &[&'a Tip], now: NaiveDateTime) -> Option<&'a Tip> {
    shown
        .iter()
        .map(|t| (score(t, now), *t))
        .max_by(|(sa, a), (sb, b)| {
            sa.cmp(sb)
                .then_with(|| b.due_at.cmp(&a.due_at))
                .then_with(|| b.front.title.cmp(&a.front.title))
        })
        .map(|(_, t)| t)
}

/// Board order: the next tip, then pinned tips, then the rest; within each
/// group highest score first, then earlier due date, then title. A manual
/// `order` (applied by the board on top of this ranking) still wins.
pub fn ordered(tips: &[Tip], now: NaiveDateTime) -> Vec<&Tip> {
    ranked(tips, now).1
}

/// `next_up` and `ordered` together, from one pass over the tips.
pub fn ranked(tips: &[Tip], now: NaiveDateTime) -> (Option<String>, Vec<&Tip>) {
    let mut v = visible(tips, now);
    let next = pick_next(&v, now).map(|t| t.id.as_str());
    let group = |t: &Tip| match (next == Some(t.id.as_str()), t.front.pinned) {
        (true, _) => 0u8,
        (false, true) => 1,
        (false, false) => 2,
    };
    // A stable sort on a key computed once per tip.
    v.sort_by_cached_key(|t| {
        (
            group(t),
            std::cmp::Reverse(score(t, now)),
            t.due_at,
            t.front.title.as_str(),
        )
    });
    (next.map(str::to_string), v)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::tip::FrontMatter;

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    fn tip(id: &str, kind: Kind, priority: Priority, due: Option<&str>) -> Tip {
        let front = FrontMatter {
            title: id.to_string(),
            kind,
            priority,
            due: due.map(str::to_string),
            ..Default::default()
        };
        Tip::from_parts(&format!("tips/{id}.md"), None, front, String::new())
    }

    /// The ranking as it was written before the keys were cached.
    fn ordered_reference(tips: &[Tip], now: NaiveDateTime) -> Vec<&Tip> {
        let next = next_up(tips, now);
        let group = |t: &Tip| match (next.as_deref() == Some(t.id.as_str()), t.front.pinned) {
            (true, _) => 0,
            (false, true) => 1,
            (false, false) => 2,
        };
        let mut v = visible(tips, now);
        v.sort_by(|a, b| {
            group(a)
                .cmp(&group(b))
                .then_with(|| score(b, now).cmp(&score(a, now)))
                .then_with(|| a.due_at.cmp(&b.due_at))
                .then_with(|| a.front.title.cmp(&b.front.title))
        });
        v
    }

    #[test]
    fn cached_ranking_matches_the_reference_on_a_mixed_board() {
        let now = dt("2026-10-01 12:00");
        let kinds = [
            Kind::Task,
            Kind::Deadline,
            Kind::Note,
            Kind::Reading,
            Kind::Event,
        ];
        let prios = [Priority::Low, Priority::Normal, Priority::High];
        let dues = [
            None,
            Some("2026-09-30"),
            Some("2026-10-01 18:00"),
            Some("2026-10-03"),
            Some("2026-12-01"),
        ];
        let tips: Vec<Tip> = (0..300)
            .map(|n| {
                // Repeated titles exercise the tie-breaks and stability.
                let t = tip(
                    &format!("t{}", n % 37),
                    kinds[n % 5],
                    prios[n % 3],
                    dues[n % 5],
                );
                let front = FrontMatter {
                    pinned: n % 11 == 0,
                    ..t.front.clone()
                };
                Tip::from_parts(&format!("tips/{n}.md"), None, front, String::new())
            })
            .collect();
        let ids = |v: Vec<&Tip>| v.iter().map(|t| t.path.clone()).collect::<Vec<_>>();
        assert_eq!(ids(ordered(&tips, now)), ids(ordered_reference(&tips, now)));
        let (next, _) = ranked(&tips, now);
        assert_eq!(next, next_up(&tips, now));
    }

    #[test]
    fn overdue_beats_high_priority() {
        let now = dt("2026-10-01 12:00");
        let tips = vec![
            tip("high-later", Kind::Task, Priority::High, Some("2026-12-01")),
            tip("overdue-low", Kind::Note, Priority::Low, Some("2026-09-30")),
        ];
        assert_eq!(next_up(&tips, now).as_deref(), Some("overdue-low"));
    }

    #[test]
    fn priority_breaks_ties_then_kind_then_due() {
        let now = dt("2026-10-01 12:00");
        let tips = vec![
            tip("a-normal", Kind::Task, Priority::Normal, None),
            tip("b-high", Kind::Task, Priority::High, None),
            tip("c-high-deadline", Kind::Deadline, Priority::High, None),
        ];
        assert_eq!(next_up(&tips, now).as_deref(), Some("c-high-deadline"));
        let tips = vec![
            tip("later", Kind::Task, Priority::Normal, Some("2026-10-05")),
            tip("sooner", Kind::Task, Priority::Normal, Some("2026-10-04")),
        ];
        assert_eq!(next_up(&tips, now).as_deref(), Some("sooner"));
    }

    #[test]
    fn done_and_snoozed_are_excluded() {
        let now = dt("2026-10-01 12:00");
        let done = tip("done", Kind::Task, Priority::High, Some("2026-09-01"))
            .complete(now)
            .unwrap();
        let snoozed = tip("snoozed", Kind::Task, Priority::High, Some("2026-09-01"))
            .snooze_until(dt("2026-10-01 13:00"));
        let plain = tip("plain", Kind::Note, Priority::Low, None);
        let tips = vec![done, snoozed, plain];
        assert_eq!(next_up(&tips, now).as_deref(), Some("plain"));
        assert_eq!(ordered(&tips, now).len(), 1);
        assert_eq!(next_up(&[], now), None);
    }

    #[test]
    fn ordered_is_descending_by_score() {
        let now = dt("2026-10-01 12:00");
        let tips = vec![
            tip("note", Kind::Note, Priority::Low, None),
            tip("soon", Kind::Task, Priority::Normal, Some("2026-10-05")),
            tip(
                "critical",
                Kind::Deadline,
                Priority::Normal,
                Some("2026-10-02"),
            ),
        ];
        let ids: Vec<&str> = ordered(&tips, now).iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["critical", "soon", "note"]);
    }

    #[test]
    fn pinned_tips_come_right_after_next_and_never_change_it() {
        let now = dt("2026-10-01 12:00");
        let pin = |t: Tip| {
            let front = FrontMatter {
                pinned: true,
                ..t.front.clone()
            };
            t.with_front(front)
        };
        let tips = vec![
            tip(
                "critical",
                Kind::Deadline,
                Priority::High,
                Some("2026-10-01 18:00"),
            ),
            tip("soon", Kind::Task, Priority::Normal, Some("2026-10-05")),
            pin(tip("pinned-note", Kind::Note, Priority::Low, None)),
            pin(tip("pinned-task", Kind::Task, Priority::Normal, None)),
        ];
        assert_eq!(next_up(&tips, now).as_deref(), Some("critical"));
        let ids: Vec<&str> = ordered(&tips, now).iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["critical", "pinned-task", "pinned-note", "soon"]);
        // A pinned tip that is also the next one is simply first.
        let mut first = tips.clone();
        first[0] = pin(first[0].clone());
        assert_eq!(ordered(&first, now)[0].id, "critical");
    }
}
