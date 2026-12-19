//! English phrases, matched word by word. A phrase is *strong* when it reads
//! as a date at the start of a line too (`tomorrow`, `5pm`, `17:00`) and
//! *weak* when it is only trusted at the end of the line (`friday`,
//! `dec 24`, `at 5`, `every monday`); `core/capture.rs` applies that rule,
//! and keeps a phrase in the middle of the title as title text, except a
//! strong clock time right after `at` (`Meet Sam at 17:00 about budget`).

use std::sync::LazyLock;

use chrono::{NaiveDate, NaiveTime, Weekday};
use regex::Regex;

use super::{
    daily, hm, in_next_week, month_day, monthly, next_monday, next_weekend, plus_days,
    this_weekend, upcoming, weekdays, weekly, yearly, Effect, EveryUnit,
};

/// The longest phrase, in words: `every month on the 15th`.
pub const MAX_WORDS: usize = 5;

/// A phrase found at some word: how many words it spans and what it means.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hit {
    pub len: usize,
    pub effects: Vec<Effect>,
    pub strong: bool,
}

/// A word as the matchers see it: lower case, trailing punctuation dropped.
pub fn norm(word: &str) -> String {
    word.trim_end_matches([',', '.', ';', ':', '!', '?'])
        .to_lowercase()
}

/// `at`, `on`, `by` directly before a recognised phrase go with it.
pub fn is_connector(word: &str) -> bool {
    matches!(word, "at" | "on" | "by")
}

/// A Title-Cased run of at least this many words that ends the line with a
/// date word in it is a title: `Watch The Day After Tomorrow`. Three words
/// are not enough (`Call Mom Tomorrow` is read as due tomorrow).
pub const TITLE_RUN: usize = 4;

/// As typed, the word starts with an upper-case letter.
pub fn is_title_cased(word: &str) -> bool {
    word.chars().next().is_some_and(char::is_uppercase)
}

/// Nouns after which a bare `n/m` is a label, not a date: `Room 1/13`.
pub fn is_label_noun(word: &str) -> bool {
    matches!(
        word,
        "room"
            | "rm"
            | "bus"
            | "route"
            | "chapter"
            | "ch"
            | "section"
            | "sec"
            | "page"
            | "pg"
            | "issue"
            | "ticket"
            | "bay"
            | "gate"
            | "seat"
            | "row"
            | "table"
            | "flat"
            | "apt"
            | "apartment"
            | "unit"
            | "suite"
            | "platform"
            | "building"
            | "bldg"
            | "floor"
            | "level"
            | "lab"
            | "office"
            | "house"
            | "no"
            | "number"
            | "ward"
            | "bed"
            | "box"
            | "shelf"
            | "locker"
            | "door"
            | "block"
            | "step"
            | "part"
            | "figure"
            | "fig"
            | "question"
            | "q"
            | "exercise"
            | "ex"
            | "problem"
    )
}

/// `n/m` as typed: one or two digits each side.
pub fn is_slash_word(word: &str) -> bool {
    SLASH.is_match(word)
}

/// The longest phrase starting at word `j` and ending within `words`
/// (`None` slots are not words and end every phrase). On a tie the first
/// pattern listed wins. With `strong_only`, weak phrases are not considered.
pub fn longest_at(
    words: &[Option<String>],
    j: usize,
    today: NaiveDate,
    strong_only: bool,
) -> Option<Hit> {
    candidates(words, j, today)
        .into_iter()
        .filter(|h| h.strong || !strong_only)
        .fold(None, |best: Option<Hit>, h| match best {
            Some(b) if b.len >= h.len => Some(b),
            _ => Some(h),
        })
}

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid capture regex")
}

static CLOCK_24: LazyLock<Regex> = LazyLock::new(|| re(r"^([0-9]{1,2})[:：]([0-9]{2})$"));
static AMPM_ONE: LazyLock<Regex> =
    LazyLock::new(|| re(r"^([0-9]{1,2})(?:[:：]([0-9]{2}))?([ap])\.?m\.?$"));
static HOUR_MIN: LazyLock<Regex> = LazyLock::new(|| re(r"^([0-9]{1,2})(?:[:：]([0-9]{2}))?$"));
static AMPM_WORD: LazyLock<Regex> = LazyLock::new(|| re(r"^([ap])\.?m\.?$"));
static ISO: LazyLock<Regex> = LazyLock::new(|| re(r"^([0-9]{4})[-/]([0-9]{2})[-/]([0-9]{2})$"));
static SLASH: LazyLock<Regex> = LazyLock::new(|| re(r"^([0-9]{1,2})/([0-9]{1,2})$"));
static DAY: LazyLock<Regex> = LazyLock::new(|| re(r"^([0-9]{1,2})(?:st|nd|rd|th)?$"));
static YEAR: LazyLock<Regex> = LazyLock::new(|| re(r"^([0-9]{4})$"));
static COUNT: LazyLock<Regex> = LazyLock::new(|| re(r"^[0-9]{1,4}$"));

fn num(caps: &regex::Captures, i: usize) -> Option<u32> {
    caps.get(i)?.as_str().parse().ok()
}

fn hit(len: usize, effects: Vec<Effect>, strong: bool) -> Hit {
    Hit {
        len,
        effects,
        strong,
    }
}

fn candidates(words: &[Option<String>], j: usize, today: NaiveDate) -> Vec<Hit> {
    let w = |k: usize| words.get(j + k).and_then(|o| o.as_deref());
    let mut out = Vec::new();
    let Some(w0) = w(0) else {
        return out;
    };
    let prev = j.checked_sub(1).and_then(|p| words[p].as_deref());
    if let Some((effects, strong)) = one_word(w0, prev, today) {
        out.push(hit(1, effects, strong));
    }
    if let Some(w1) = w(1) {
        if let Some((effects, strong)) = two_words(w0, w1, today) {
            out.push(hit(2, effects, strong));
        }
        if let Some(w2) = w(2) {
            if let Some(effect) = three_words(w0, w1, w2, today) {
                out.push(hit(3, vec![effect], false));
            }
        }
    }
    if let (Some("every"), Some(w1), Some("on")) = (w(0), w(1), w(2)) {
        if let Some((len, effect)) = every_on(w1, w(3), w(4)) {
            out.push(hit(len, vec![effect], false));
        }
    }
    out
}

fn one_word(w: &str, prev: Option<&str>, today: NaiveDate) -> Option<(Vec<Effect>, bool)> {
    let date = |d: Option<NaiveDate>| d.map(|d| vec![Effect::Date(d)]);
    match w {
        "today" => return date(Some(today)).map(|e| (e, true)),
        "tomorrow" => return date(plus_days(today, 1)).map(|e| (e, true)),
        "tonight" => return Some((vec![Effect::Evening(today)], true)),
        "noon" => return hm(12, 0).map(|t| (vec![Effect::Time(t)], false)),
        "midnight" => return hm(0, 0).map(|t| (vec![Effect::Time(t)], false)),
        _ => {}
    }
    if let Some(d) = iso(w) {
        return Some((vec![Effect::Date(d)], true));
    }
    if let Some(t) = clock_24(w).or_else(|| ampm_one(w)) {
        return Some((vec![Effect::Time(t)], true));
    }
    if let Some(wd) = weekday(w) {
        let guarded = matches!(w, "sat" | "sun" | "wed");
        if guarded && !matches!(prev, Some("on" | "by")) {
            return None;
        }
        return date(upcoming(today, wd)).map(|e| (e, false));
    }
    slash_date(w, today).map(|d| (vec![Effect::Date(d)], false))
}

fn two_words(w0: &str, w1: &str, today: NaiveDate) -> Option<(Vec<Effect>, bool)> {
    let date = |d: Option<NaiveDate>| d.map(|d| (vec![Effect::Date(d)], false));
    if let (Some(caps), true) = (HOUR_MIN.captures(w0), AMPM_WORD.is_match(w1)) {
        let t = twelve_hour(
            num(&caps, 1)?,
            num(&caps, 2).unwrap_or(0),
            w1.starts_with('p'),
        )?;
        return Some((vec![Effect::Time(t)], true));
    }
    match (w0, w1) {
        ("at", _) => at_time(w1).map(|(t, strong)| (vec![Effect::Time(t)], strong)),
        ("next", "week") => date(next_monday(today)),
        ("next", "weekend") => date(next_weekend(today)),
        ("this", "weekend") => date(this_weekend(today)),
        ("next", _) => date(in_next_week(today, weekday(w1)?)),
        ("this", _) => date(upcoming(today, weekday(w1)?)),
        ("every", "day") => Some((vec![daily()], false)),
        ("every", "weekday") => Some((vec![weekdays()], false)),
        ("every", "week") => Some((vec![Effect::RepeatEvery(EveryUnit::Week)], false)),
        ("every", "month") => Some((vec![Effect::RepeatEvery(EveryUnit::Month)], false)),
        ("every", "year") => Some((vec![Effect::RepeatEvery(EveryUnit::Year)], false)),
        ("every", _) => Some((vec![weekly(weekday(w1)?)], false)),
        _ => {
            let (month, day) = month_and_day(w0, w1)?;
            date(month_day(today, month, day, None))
        }
    }
}

fn three_words(w0: &str, w1: &str, w2: &str, today: NaiveDate) -> Option<Effect> {
    if w0 == "in" {
        let n = count(w1)?;
        let days = match w2 {
            "day" | "days" => n,
            "week" | "weeks" => n * 7,
            _ => return None,
        };
        return plus_days(today, days).map(Effect::Date);
    }
    let (month, day) = month_and_day(w0, w1)?;
    let year: i32 = YEAR.captures(w2)?.get(1)?.as_str().parse().ok()?;
    month_day(today, month, day, Some(year)).map(Effect::Date)
}

/// `every month on [the] 15th`, `every year on mar 15` / `on 15 mar`; the
/// words after `every <unit> on`. Returns the phrase length in words.
fn every_on(unit: &str, a: Option<&str>, b: Option<&str>) -> Option<(usize, Effect)> {
    match unit {
        "month" => match (a?, b) {
            ("the", Some(b)) => Some((5, monthly(day_number(b)?)?)),
            (a, _) => Some((4, monthly(day_number(a)?)?)),
        },
        "year" => {
            let (month, day) = month_and_day(a?, b?)?;
            Some((5, yearly(month, day)?))
        }
        _ => None,
    }
}

fn count(w: &str) -> Option<i64> {
    match w {
        "a" | "an" | "one" => Some(1),
        _ if COUNT.is_match(w) => w.parse().ok(),
        _ => None,
    }
}

fn twelve_hour(h: u32, m: u32, pm: bool) -> Option<NaiveTime> {
    if !(1..=12).contains(&h) {
        return None;
    }
    hm(h % 12 + if pm { 12 } else { 0 }, m)
}

fn clock_24(w: &str) -> Option<NaiveTime> {
    let caps = CLOCK_24.captures(w)?;
    hm(num(&caps, 1)?, num(&caps, 2)?)
}

fn ampm_one(w: &str) -> Option<NaiveTime> {
    let caps = AMPM_ONE.captures(w)?;
    let pm = caps.get(3)?.as_str() == "p";
    twelve_hour(num(&caps, 1)?, num(&caps, 2).unwrap_or(0), pm)
}

/// The word after `at`. A one-digit hour from 1 to 7 with no am/pm is the
/// afternoon (`at 5`, `at 5:30`); otherwise the clock reads as written. A
/// bare hour is weak, an hour with minutes strong.
fn at_time(w: &str) -> Option<(NaiveTime, bool)> {
    let caps = HOUR_MIN.captures(w)?;
    let hour_text = caps.get(1)?.as_str();
    let h: u32 = hour_text.parse().ok()?;
    let afternoon = hour_text.len() == 1 && (1..=7).contains(&h);
    let h = if afternoon { h + 12 } else { h };
    match num(&caps, 2) {
        Some(m) => hm(h, m).map(|t| (t, true)),
        None => hm(h, 0).map(|t| (t, false)),
    }
}

fn iso(w: &str) -> Option<NaiveDate> {
    let caps = ISO.captures(w)?;
    let year: i32 = caps.get(1)?.as_str().parse().ok()?;
    NaiveDate::from_ymd_opt(year, num(&caps, 2)?, num(&caps, 3)?)
}

/// `a/b` is a date only when exactly one reading is a month and day, i.e.
/// one number is above 12: `12/24` and `24/12` are Dec 24, `3/4` is not read.
fn slash_date(w: &str, today: NaiveDate) -> Option<NaiveDate> {
    let caps = SLASH.captures(w)?;
    let (a, b) = (num(&caps, 1)?, num(&caps, 2)?);
    let (month, day) = match (a > 12, b > 12) {
        (true, false) => (b, a),
        (false, true) => (a, b),
        _ => return None,
    };
    month_day(today, month, day, None)
}

fn day_number(w: &str) -> Option<u32> {
    let d = num(&DAY.captures(w)?, 1)?;
    (1..=31).contains(&d).then_some(d)
}

fn month_and_day(a: &str, b: &str) -> Option<(u32, u32)> {
    match (month(a), month(b)) {
        (Some(m), None) => Some((m, day_number(b)?)),
        (None, Some(m)) => Some((m, day_number(a)?)),
        _ => None,
    }
}

fn month(w: &str) -> Option<u32> {
    let m = match w {
        "jan" | "january" => 1,
        "feb" | "february" => 2,
        "mar" | "march" => 3,
        "apr" | "april" => 4,
        "may" => 5,
        "jun" | "june" => 6,
        "jul" | "july" => 7,
        "aug" | "august" => 8,
        "sep" | "sept" | "september" => 9,
        "oct" | "october" => 10,
        "nov" | "november" => 11,
        "dec" | "december" => 12,
        _ => return None,
    };
    Some(m)
}

fn weekday(w: &str) -> Option<Weekday> {
    let wd = match w {
        "mon" | "monday" => Weekday::Mon,
        "tue" | "tues" | "tuesday" => Weekday::Tue,
        "wed" | "weds" | "wednesday" => Weekday::Wed,
        "thu" | "thur" | "thurs" | "thursday" => Weekday::Thu,
        "fri" | "friday" => Weekday::Fri,
        "sat" | "saturday" => Weekday::Sat,
        "sun" | "sunday" => Weekday::Sun,
        _ => return None,
    };
    Some(wd)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(s: &str) -> Vec<Option<String>> {
        s.split_whitespace().map(|w| Some(norm(w))).collect()
    }

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 18).unwrap()
    }

    #[test]
    fn longest_phrase_wins() {
        let w = words("every month on the 15th");
        let h = longest_at(&w, 0, today(), false).unwrap();
        assert_eq!(h.len, 5);
        assert_eq!(h.effects, vec![Effect::Repeat("monthly on 15".into())]);
        assert!(!h.strong);
    }

    #[test]
    fn strong_only_skips_weak_phrases() {
        let w = words("friday");
        assert!(longest_at(&w, 0, today(), true).is_none());
        assert!(longest_at(&w, 0, today(), false).is_some());
        let w = words("at 10 am");
        assert!(longest_at(&w, 0, today(), true).is_none(), "at 10 is weak");
        assert_eq!(longest_at(&w, 1, today(), true).unwrap().len, 2);
    }

    #[test]
    fn clock_forms() {
        assert_eq!(clock_24("9:30"), hm(9, 30));
        assert_eq!(clock_24("24:00"), None);
        assert_eq!(ampm_one("5:30pm"), hm(17, 30));
        assert_eq!(ampm_one("12a.m"), hm(0, 0));
        assert_eq!(ampm_one("13pm"), None);
        assert_eq!(at_time("5"), Some((hm(17, 0).unwrap(), false)));
        assert_eq!(at_time("05"), Some((hm(5, 0).unwrap(), false)));
        assert_eq!(at_time("8"), Some((hm(8, 0).unwrap(), false)));
        assert_eq!(at_time("5:30"), Some((hm(17, 30).unwrap(), true)));
        assert_eq!(at_time("24"), None);
    }

    #[test]
    fn guarded_weekdays_need_on_or_by() {
        let w = words("on sat");
        assert!(longest_at(&w, 1, today(), false).is_some());
        let w = words("the sat");
        assert!(longest_at(&w, 1, today(), false).is_none());
    }

    #[test]
    fn every_unit_and_title_helpers() {
        let w = words("every month");
        let h = longest_at(&w, 0, today(), false).unwrap();
        assert_eq!(h.effects, vec![Effect::RepeatEvery(EveryUnit::Month)]);
        assert!(!h.strong);
        assert!(is_title_cased("Tomorrow") && is_title_cased("Été"));
        assert!(!is_title_cased("tomorrow") && !is_title_cased("5pm") && !is_title_cased(""));
        assert!(is_label_noun("room") && !is_label_noun("ship"));
        assert!(is_slash_word("1/13") && !is_slash_word("2026/1/13"));
    }

    #[test]
    fn non_ascii_digits_are_not_numbers() {
        assert_eq!(clock_24("１:30"), None);
        assert_eq!(count("٣"), None);
    }
}
