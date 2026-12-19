//! Marking a tip done. A recurring tip rolls forward instead of closing:
//! past the current due date, so finishing early still advances it.
//!
//! Rolling forward rewrites only what has to move. `due` gets the next
//! occurrence, in the shape it was written in: a date-only due stays
//! date-only unless the rule names a time (`at 10:00`). Reminders written
//! as an offset (`-1d`) are relative to `due` and stay as written; absolute
//! ones move by the same step as `due`; anything that does not parse is kept
//! for the user to fix. A recurring tip whose `due` does not parse is
//! refused: there is no date to roll from, and guessing one would lose it.

use chrono::{NaiveDateTime, TimeDelta};

use super::recur;
use super::timeparse::{format_dt, is_date_only, is_offset, parse_due, parse_remind};
use super::tip::{FrontMatter, Stage, Status, Tip, TipError};

impl Tip {
    /// Mark done at `now`; see the module notes for recurring tips.
    pub fn complete(&self, now: NaiveDateTime) -> Result<Tip, TipError> {
        let mut front = self.front.clone();
        front.snoozed_until = None;
        front.done_at = Some(format_dt(now));
        let Some(rule) = front.repeat.clone() else {
            front.status = Status::Done;
            return Ok(self.with_front(front));
        };
        if let (Some(raw), None) = (front.due.as_deref(), self.due_at) {
            return Err(TipError::CannotRoll(format!(
                "cannot move this repeating task to its next date: its due {raw:?} is not a \
                 date; fix the due date first (the file was left as it is)"
            )));
        }
        let after = self.due_at.map_or(now, |due| due.max(now));
        match recur::next_occurrence(&rule, after) {
            Some(next) => Ok(self.with_front(rolled(front, self.due_at, next, &rule))),
            None => {
                front.status = Status::Done;
                Ok(self.with_front(front))
            }
        }
    }
}

/// `front` moved to the occurrence at `next`, from the old parsed due.
fn rolled(
    mut front: FrontMatter,
    old_due: Option<NaiveDateTime>,
    next: NaiveDateTime,
    rule: &str,
) -> FrontMatter {
    // The next occurrence starts over in the first column.
    front.stage = Stage::Todo;
    let date_only = front.due.as_deref().is_some_and(is_date_only) && !recur::has_time(rule);
    let due = if date_only {
        next.format("%Y-%m-%d").to_string()
    } else {
        format_dt(next)
    };
    let shift = old_due.zip(parse_due(&due)).map(|(old, new)| new - old);
    front.due = Some(due);
    front.remind = front
        .remind
        .iter()
        .filter_map(|raw| shifted_reminder(raw, shift))
        .collect();
    front
}

/// One `remind` entry after a roll by `shift`. Offsets and unparseable
/// entries are kept as written, and so is an absolute one when there is
/// no old due to measure the step from. An absolute entry that would leave
/// the date range is dropped.
fn shifted_reminder(raw: &str, shift: Option<TimeDelta>) -> Option<String> {
    if is_offset(raw) {
        return Some(raw.to_string());
    }
    let (Some(at), Some(shift)) = (parse_remind(raw, None), shift) else {
        return Some(raw.to_string());
    };
    let moved = at.checked_add_signed(shift)?;
    let whole_days = shift.num_seconds() % 86_400 == 0;
    Some(if is_date_only(raw) && whole_days {
        moved.format("%Y-%m-%d").to_string()
    } else {
        format_dt(moved)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    fn parse(text: &str) -> Tip {
        Tip::parse("r.md", None, text).unwrap()
    }

    #[test]
    fn a_recurring_tip_with_an_unreadable_due_is_refused() {
        let tip = parse("---\ntitle: R\ndue: next friday\nremind:\n- 2026-10-05 09:30\n- someday\nrepeat: daily at 10:00\n---\n");
        let err = tip.complete(dt("2026-10-05 11:00")).unwrap_err();
        let text = err.to_string();
        assert!(text.contains("next friday"), "{text}");
        assert!(text.contains("fix the due date"), "{text}");
    }

    #[test]
    fn offsets_stay_unparseable_reminders_are_kept_and_date_only_stays_date_only() {
        let tip = parse("---\ntitle: R\ndue: 2026-10-05\nremind:\n- -1d\n- someday\n- 2026-10-04 18:00\n- 2026-10-03\nrepeat: weekly on mon\n---\n");
        let done = tip.complete(dt("2026-10-05 11:00")).unwrap();
        assert_eq!(done.front.status, Status::Open);
        assert_eq!(done.front.due.as_deref(), Some("2026-10-12"));
        assert_eq!(done.due_at, Some(dt("2026-10-12 23:59")));
        assert_eq!(
            done.front.remind,
            vec!["-1d", "someday", "2026-10-11 18:00", "2026-10-10"]
        );
        assert_eq!(
            done.remind_at,
            vec![
                dt("2026-10-10 09:00"),
                dt("2026-10-11 18:00"),
                dt("2026-10-11 23:59")
            ]
        );
    }

    #[test]
    fn a_rule_with_a_time_turns_a_date_only_due_into_a_date_and_time() {
        let tip = parse("---\ntitle: R\ndue: 2026-10-05\nremind: [2026-10-05 09:00]\nrepeat: daily at 10:00\n---\n");
        let done = tip.complete(dt("2026-10-05 11:00")).unwrap();
        assert_eq!(done.front.due.as_deref(), Some("2026-10-06 10:00"));
        // The step is from the old due (23:59) to the new one (10:00 next day).
        assert_eq!(done.front.remind, vec!["2026-10-05 19:01"]);
    }

    #[test]
    fn a_timed_due_moves_absolute_reminders_by_the_same_step() {
        let tip = parse("---\ntitle: G\ndue: 2026-10-05 10:00\nremind: [2026-10-05 09:30, -15m]\nrepeat: weekly on mon at 10:00\n---\n");
        let done = tip.complete(dt("2026-10-05 11:00")).unwrap();
        assert_eq!(done.front.due.as_deref(), Some("2026-10-12 10:00"));
        assert_eq!(done.front.remind, vec!["2026-10-12 09:30", "-15m"]);
    }

    #[test]
    fn without_a_due_absolute_reminders_are_kept_as_written() {
        let tip = parse("---\ntitle: N\nremind: [2026-10-05 09:30]\nrepeat: daily\n---\n");
        let done = tip.complete(dt("2026-10-05 11:00")).unwrap();
        assert_eq!(done.front.due.as_deref(), Some("2026-10-06 09:00"));
        assert_eq!(done.front.remind, vec!["2026-10-05 09:30"]);
    }

    #[test]
    fn plain_and_unparseable_rules_close_the_tip() {
        let plain = parse("---\ntitle: P\ndue: someday\n---\n");
        let done = plain.complete(dt("2026-10-05 11:00")).unwrap();
        assert_eq!(done.front.status, Status::Done);
        assert_eq!(done.front.due.as_deref(), Some("someday"));
        let bad_rule = parse("---\ntitle: B\ndue: 2026-10-05\nrepeat: fortnightly\n---\n");
        let done = bad_rule.complete(dt("2026-10-05 11:00")).unwrap();
        assert_eq!(done.front.status, Status::Done);
    }
}
