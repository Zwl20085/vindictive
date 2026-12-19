//! Plain-word dates, times and repeats in the quick-capture line, English
//! (`en`) and Chinese (`zh`). The rules, and why each one is as strict as it
//! is, are in docs/TIP-FORMAT.md. `src/lib/capture-hint.ts` is a line-by-line
//! mirror; both are held to `src/lib/capture-vectors.json`.
//!
//! Recognisers only report what a phrase means (`Effect`); `core/capture.rs`
//! decides which phrase wins and turns the result into `due` and `repeat`.

use chrono::{Datelike, Duration, NaiveDate, NaiveTime, Weekday};

pub mod en;
pub mod zh;

/// What one recognised phrase says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    Date(NaiveDate),
    Time(NaiveTime),
    /// `tonight` / `今晚`: that day, at `EVENING` unless a time is also given.
    Evening(NaiveDate),
    /// A rule in the `core/recur.rs` grammar, without its `at HH:MM`.
    Repeat(String),
    /// `every week` / `every month` / `every year`: a repeat whose day comes
    /// from the due date, else today (`every_rule`).
    RepeatEvery(EveryUnit),
}

/// The unit of an `every <unit>` repeat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EveryUnit {
    Week,
    Month,
    Year,
}

/// The rule `every <unit>` stands for on day `d`: `weekly on fri`,
/// `monthly on 25`, `yearly on 12-25`.
pub fn every_rule(unit: EveryUnit, d: NaiveDate) -> String {
    match unit {
        EveryUnit::Week => format!("weekly on {}", day_code(d.weekday())),
        EveryUnit::Month => format!("monthly on {}", d.day()),
        EveryUnit::Year => format!("yearly on {:02}-{:02}", d.month(), d.day()),
    }
}

/// The time `tonight` stands for.
pub const EVENING: (u32, u32) = (20, 0);
/// `in N days` and friends stop here: a larger offset is not a plan, it is a typo.
const MAX_OFFSET_DAYS: i64 = 3650;
/// How many years ahead a month-day without a year may land (Feb 29 needs up to 8).
const MONTH_DAY_YEARS: i32 = 8;

pub fn hm(h: u32, m: u32) -> Option<NaiveTime> {
    NaiveTime::from_hms_opt(h, m, 0)
}

pub fn plus_days(d: NaiveDate, n: i64) -> Option<NaiveDate> {
    if !(0..=MAX_OFFSET_DAYS).contains(&n) {
        return None;
    }
    d.checked_add_signed(Duration::days(n))
}

fn monday_index(d: NaiveDate) -> i64 {
    i64::from(d.weekday().num_days_from_monday())
}

/// The next day named `wd`, today included.
pub fn upcoming(today: NaiveDate, wd: Weekday) -> Option<NaiveDate> {
    let ahead = (i64::from(wd.num_days_from_monday()) - monday_index(today)).rem_euclid(7);
    plus_days(today, ahead)
}

/// Monday of the following week (weeks run Monday to Sunday).
pub fn next_monday(today: NaiveDate) -> Option<NaiveDate> {
    plus_days(today, 7 - monday_index(today))
}

/// The day named `wd` in the following week: `next friday`, `下周五`.
pub fn in_next_week(today: NaiveDate, wd: Weekday) -> Option<NaiveDate> {
    plus_days(next_monday(today)?, i64::from(wd.num_days_from_monday()))
}

/// Saturday of this week; on a Sunday, today.
pub fn this_weekend(today: NaiveDate) -> Option<NaiveDate> {
    if today.weekday() == Weekday::Sun {
        Some(today)
    } else {
        upcoming(today, Weekday::Sat)
    }
}

pub fn next_weekend(today: NaiveDate) -> Option<NaiveDate> {
    in_next_week(today, Weekday::Sat)
}

/// A month and day, in `year` if given, else the first such date from today on.
pub fn month_day(today: NaiveDate, month: u32, day: u32, year: Option<i32>) -> Option<NaiveDate> {
    match year {
        Some(y) => NaiveDate::from_ymd_opt(y, month, day),
        None => (0..=MONTH_DAY_YEARS)
            .filter_map(|k| NaiveDate::from_ymd_opt(today.year() + k, month, day))
            .find(|d| *d >= today),
    }
}

fn day_code(wd: Weekday) -> &'static str {
    match wd {
        Weekday::Mon => "mon",
        Weekday::Tue => "tue",
        Weekday::Wed => "wed",
        Weekday::Thu => "thu",
        Weekday::Fri => "fri",
        Weekday::Sat => "sat",
        Weekday::Sun => "sun",
    }
}

pub fn daily() -> Effect {
    Effect::Repeat("daily".into())
}

pub fn weekdays() -> Effect {
    Effect::Repeat("weekdays".into())
}

pub fn weekly(wd: Weekday) -> Effect {
    Effect::Repeat(format!("weekly on {}", day_code(wd)))
}

pub fn monthly(day: u32) -> Option<Effect> {
    (1..=31)
        .contains(&day)
        .then(|| Effect::Repeat(format!("monthly on {day}")))
}

/// Checked against a leap year, as `core/recur.rs` does: `02-29` is allowed.
pub fn yearly(month: u32, day: u32) -> Option<Effect> {
    NaiveDate::from_ymd_opt(2024, month, day)
        .map(|_| Effect::Repeat(format!("yearly on {month:02}-{day:02}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn week_arithmetic() {
        let fri = d("2026-12-18");
        assert_eq!(upcoming(fri, Weekday::Fri), Some(fri));
        assert_eq!(upcoming(fri, Weekday::Thu), Some(d("2026-12-24")));
        assert_eq!(next_monday(fri), Some(d("2026-12-21")));
        assert_eq!(in_next_week(fri, Weekday::Fri), Some(d("2026-12-25")));
        assert_eq!(this_weekend(fri), Some(d("2026-12-19")));
        let sun = d("2026-12-20");
        assert_eq!(this_weekend(sun), Some(sun));
        assert_eq!(next_weekend(sun), Some(d("2026-12-26")));
        assert_eq!(next_monday(sun), Some(d("2026-12-21")));
    }

    #[test]
    fn month_day_rolls_forward_and_rejects_impossible_days() {
        let today = d("2026-12-18");
        assert_eq!(month_day(today, 12, 18, None), Some(today));
        assert_eq!(month_day(today, 12, 17, None), Some(d("2027-12-17")));
        assert_eq!(month_day(today, 2, 29, None), Some(d("2028-02-29")));
        assert_eq!(month_day(today, 2, 30, None), None);
        assert_eq!(month_day(today, 2, 29, Some(2027)), None);
    }

    #[test]
    fn offsets_are_bounded() {
        let today = d("2026-12-18");
        assert_eq!(plus_days(today, -1), None);
        assert_eq!(plus_days(today, MAX_OFFSET_DAYS + 1), None);
        assert!(plus_days(today, MAX_OFFSET_DAYS).is_some());
    }

    #[test]
    fn repeat_rules_parse_in_recur() {
        let rules = [
            daily(),
            weekdays(),
            weekly(Weekday::Sun),
            monthly(31).unwrap(),
            yearly(2, 29).unwrap(),
        ];
        for rule in rules {
            let Effect::Repeat(text) = rule else {
                panic!("not a repeat")
            };
            assert!(super::super::recur::parse(&text).is_some(), "{text}");
        }
        assert_eq!(monthly(0), None);
        assert_eq!(yearly(2, 30), None);
    }

    #[test]
    fn every_unit_rules_take_the_day_and_parse_in_recur() {
        let fri = d("2026-12-18");
        assert_eq!(every_rule(EveryUnit::Week, fri), "weekly on fri");
        assert_eq!(every_rule(EveryUnit::Month, fri), "monthly on 18");
        assert_eq!(
            every_rule(EveryUnit::Year, d("2027-02-05")),
            "yearly on 02-05"
        );
        for unit in [EveryUnit::Week, EveryUnit::Month, EveryUnit::Year] {
            let rule = every_rule(unit, fri);
            assert!(super::super::recur::parse(&rule).is_some(), "{rule}");
        }
    }
}
