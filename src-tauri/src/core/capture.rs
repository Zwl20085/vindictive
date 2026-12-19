//! Parse the one-line quick-capture syntax into a new tip.
//!
//! ```text
//! Check coil temperature after run 3 #lab !high @tomorrow 09:00 ^"Lab 302"
//! pay rent friday 5pm p1        明天下午3点开会        water plants every monday
//! ```
//! - `#tag`            adds a tag (repeatable)
//! - `!high` / `!low`  sets priority; also `!!`, `p1` / `p2` / `p3`
//! - `@today`, `@tomorrow`, `@2026-10-15`, optionally followed by `HH:MM`
//! - `^location`       sets location; quote it for spaces
//! - `>kind`           one of task, deadline, note, reading, event
//! - a bare arXiv id / URL or DOI sets `arxiv` / `doi` and kind reading
//! - plain-word dates, times and repeats in English and Chinese
//!   (`core/plainword`); the rules for when a word counts are in
//!   docs/TIP-FORMAT.md, and `src/lib/capture-hint.ts` mirrors this file.
//!
//! Quoted text is never read as a plain word, and a leading backslash
//! (`\tomorrow`) keeps a word as written.

use std::sync::LazyLock;

use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use regex::Regex;

use super::plainword::{self, en, zh, Effect};
use super::recur;
use super::timeparse::{format_dt, parse_datetime};
use super::tip::{FrontMatter, Kind, Priority};

/// A captured date without a time means end of day, like a bare `due` date in
/// a tip file; `@today` typed in the afternoon must not be born overdue.
const DEFAULT_CAPTURE_TIME: (u32, u32) = (23, 59);

pub fn parse(input: &str, now: NaiveDateTime) -> Option<FrontMatter> {
    let today = now.date();
    let mut front = FrontMatter {
        created: Some(format_dt(now)),
        ..Default::default()
    };
    let tokens = tokenize(input);
    // Per token, what it adds to the title (`None`: nothing).
    let mut title: Vec<Option<String>> = vec![None; tokens.len()];
    // Words the English matchers may read, in order; `None` is a word they
    // must not read (quoted, escaped, Chinese), which ends a phrase.
    let mut slots: Vec<(usize, Option<String>)> = Vec::new();
    // Per slot: typed Title-Cased (a run of those can be a name, not a date).
    let mut cased: Vec<bool> = Vec::new();
    let mut hits: Vec<Hit> = Vec::new();

    for (i, tok) in tokens.iter().enumerate() {
        match classify(tok, now, &mut front) {
            Class::Literal(text) => {
                title[i] = Some(text);
                slots.push((i, None));
                cased.push(false);
            }
            Class::Sigil(effects) => {
                if !effects.is_empty() {
                    hits.push(Hit::at(i, 0, effects));
                }
            }
            Class::Word if tok.text.chars().any(zh::is_cjk) => {
                let found = zh::scan(&tok.text, today);
                let rest = zh::leftover(&tok.text, &found);
                for h in found {
                    hits.push(Hit::at(i, h.start, h.effects));
                }
                if let Some(rest) = rest {
                    title[i] = Some(rest);
                    slots.push((i, None));
                    cased.push(false);
                }
            }
            Class::Word => {
                title[i] = Some(tok.text.clone());
                slots.push((i, Some(en::norm(&tok.text))));
                cased.push(en::is_title_cased(&tok.text));
            }
        }
    }
    let (taken, found) = english_hits(&slots, &cased, today);
    for i in taken {
        title[i] = None;
    }
    hits.extend(found.into_iter().map(|(i, effects)| Hit::at(i, 0, effects)));

    let (due, repeat) = resolve(hits, now);
    if let Some(due) = due {
        front.due = Some(format_dt(due));
        if front.kind == Kind::Task {
            front.kind = Kind::Deadline;
        }
    }
    front.repeat = repeat;
    front.title = title.into_iter().flatten().collect::<Vec<_>>().join(" ");
    front.title = front.title.trim().to_string();
    if front.title.is_empty() {
        front.title = front
            .arxiv
            .as_ref()
            .map(|a| format!("arXiv {a}"))
            .or_else(|| front.doi.clone())
            .unwrap_or_default();
    }
    (!front.title.is_empty()).then_some(front)
}

/// A recognised phrase and where it starts (token, byte in token), which
/// orders phrases for "the last one wins".
struct Hit {
    pos: (usize, usize),
    effects: Vec<Effect>,
}

impl Hit {
    fn at(token: usize, byte: usize, effects: Vec<Effect>) -> Hit {
        Hit {
            pos: (token, byte),
            effects,
        }
    }
}

/// A token as typed: `text` without quote marks.
struct Token {
    text: String,
    /// The token opens with a quote: it is title text, whatever it says.
    lead_quote: bool,
    has_quote: bool,
}

enum Class {
    /// Goes into the title as is.
    Literal(String),
    /// A marker, applied to `front`; the date effects of an `@date`.
    Sigil(Vec<Effect>),
    /// An ordinary word: plain-word phrases may read it.
    Word,
}

const QUOTES: [char; 3] = ['"', '\u{201c}', '\u{201d}'];

fn tokenize(input: &str) -> Vec<Token> {
    let mut out = Vec::new();
    let mut cur = Token {
        text: String::new(),
        lead_quote: false,
        has_quote: false,
    };
    let mut raw_len = 0;
    let mut in_quotes = false;
    for c in input.chars() {
        if c.is_whitespace() && !in_quotes {
            if !cur.text.is_empty() {
                out.push(cur);
            }
            cur = Token {
                text: String::new(),
                lead_quote: false,
                has_quote: false,
            };
            raw_len = 0;
            continue;
        }
        if QUOTES.contains(&c) {
            in_quotes = !in_quotes;
            cur.has_quote = true;
            cur.lead_quote |= raw_len == 0;
        } else {
            cur.text.push(c);
        }
        raw_len += 1;
    }
    if !cur.text.is_empty() {
        out.push(cur);
    }
    out
}

/// Full-width markers typed under a Chinese IME count as their ASCII form.
fn normalise_marker(text: &str) -> String {
    let mut chars = text.chars();
    let first = match chars.next() {
        Some('＃') => '#',
        Some('！') => '!',
        Some('＠') => '@',
        Some('＾') => '^',
        Some('＞') => '>',
        _ => return text.to_string(),
    };
    std::iter::once(first).chain(chars).collect()
}

fn classify(tok: &Token, now: NaiveDateTime, front: &mut FrontMatter) -> Class {
    if let Some(rest) = tok.text.strip_prefix('\\').filter(|r| !r.is_empty()) {
        return Class::Literal(rest.to_string());
    }
    if tok.lead_quote {
        return Class::Literal(tok.text.clone());
    }
    let text = normalise_marker(&tok.text);
    if let Some(tag) = text.strip_prefix('#').filter(|t| !t.is_empty()) {
        front.tags.push(tag.to_string());
        return Class::Sigil(Vec::new());
    }
    if let Some(p) = priority(&text) {
        front.priority = p;
        return Class::Sigil(Vec::new());
    }
    if let Some(loc) = text.strip_prefix('^').filter(|l| !l.is_empty()) {
        front.location = Some(loc.to_string());
        return Class::Sigil(Vec::new());
    }
    if let Some(kind) = text.strip_prefix('>').and_then(parse_kind) {
        front.kind = kind;
        return Class::Sigil(Vec::new());
    }
    if let Some(dt) = text.strip_prefix('@').and_then(|d| parse_date_word(d, now)) {
        let mut effects = vec![Effect::Date(dt.date())];
        if dt.time() != default_time() {
            effects.push(Effect::Time(dt.time()));
        }
        return Class::Sigil(effects);
    }
    if let Some(id) = arxiv_id(&text) {
        front.arxiv = Some(id);
        front.kind = Kind::Reading;
        return Class::Sigil(Vec::new());
    }
    if let Some(d) = doi(&text) {
        front.doi = Some(d);
        front.kind = Kind::Reading;
        return Class::Sigil(Vec::new());
    }
    if tok.has_quote {
        return Class::Literal(tok.text.clone());
    }
    Class::Word
}

fn priority(text: &str) -> Option<Priority> {
    let lower = text.to_lowercase();
    match lower.as_str() {
        "!high" | "!h" | "!!" | "!！" | "p1" => Some(Priority::High),
        "!low" | "!l" | "p3" => Some(Priority::Low),
        "p2" => Some(Priority::Normal),
        _ => None,
    }
}

/// Plain-word phrases among `slots`: the tokens they take (connectors
/// included) and, per phrase, the token it starts at and its effects. A
/// phrase is read only where a date belongs: first the run of phrases that
/// ends the line, read from the right, where weak phrases count (markers are
/// not slots, so a trailing `#tag` never hides the end); then the run of
/// strong phrases that starts the line. A phrase in the middle, with title
/// words after it, stays in the title, except a clock time introduced by
/// `at` (`Meet Sam at 17:00 about budget`; `Fix the 10:30 bug` keeps its
/// time). An `at` / `on` / `by` just before a phrase goes with it.
/// `cased[k]`: slot `k` was typed Title-Cased.
fn english_hits(
    slots: &[(usize, Option<String>)],
    cased: &[bool],
    today: NaiveDate,
) -> (Vec<usize>, Vec<(usize, Vec<Effect>)>) {
    let words: Vec<Option<String>> = slots.iter().map(|(_, w)| w.clone()).collect();
    let is_connector = |k: usize| words[k].as_deref().is_some_and(en::is_connector);
    let mut taken = vec![false; words.len()];
    let mut found: Vec<(usize, Vec<Effect>)> = Vec::new();
    let mut end = words.len();
    while let Some((start, hit)) = phrase_ending_at(&words[..end], today) {
        if end_is_title(&words, cased, start, end) {
            break;
        }
        taken[start..end].iter_mut().for_each(|t| *t = true);
        found.push((slots[start].0, hit.effects));
        end = start;
        if end > 0 && is_connector(end - 1) {
            end -= 1;
            taken[end] = true;
        }
    }
    let mut j = 0;
    while j < end {
        let after_connector = is_connector(j)
            .then(|| en::longest_at(&words[..end], j + 1, today, true))
            .flatten();
        let start = if after_connector.is_some() { j + 1 } else { j };
        let Some(hit) = after_connector.or_else(|| en::longest_at(&words[..end], j, today, true))
        else {
            break;
        };
        taken[j..start + hit.len].iter_mut().for_each(|t| *t = true);
        found.push((slots[start].0, hit.effects));
        j = start + hit.len;
    }
    while j < end {
        match at_clock(&words[..end], j, today) {
            Some((start, len, effects)) => {
                taken[j..start + len].iter_mut().for_each(|t| *t = true);
                found.push((slots[start].0, effects));
                j = start + len;
            }
            None => j += 1,
        }
    }
    let tokens = (0..words.len())
        .filter(|&k| taken[k])
        .map(|k| slots[k].0)
        .collect();
    (tokens, found)
}

/// In the middle of the line: a strong clock time right after the `at` at
/// word `j`, as (first word of the phrase, its length, its effects). The
/// reading that covers more words wins (`at 10:30 pm` is 22:30); on a tie
/// the `at` phrase itself, so `at 5:30` is 17:30, as at the end of a line.
fn at_clock(
    words: &[Option<String>],
    j: usize,
    today: NaiveDate,
) -> Option<(usize, usize, Vec<Effect>)> {
    if words[j].as_deref() != Some("at") {
        return None;
    }
    let clock = |h: &en::Hit| h.effects.iter().all(|e| matches!(e, Effect::Time(_)));
    let phrase = en::longest_at(words, j, today, true).filter(|h| h.len > 1 && clock(h));
    let next = en::longest_at(words, j + 1, today, true).filter(clock);
    match (phrase, next) {
        (Some(p), Some(n)) if n.len + 1 > p.len => Some((j + 1, n.len, n.effects)),
        (Some(p), _) => Some((j, p.len, p.effects)),
        (None, n) => n.map(|n| (j + 1, n.len, n.effects)),
    }
}

/// The phrase `start..end` that ends the line is title text after all: a
/// bare `n/m` after a label noun (`Room 1/13`), or a Title-Cased run of
/// `en::TITLE_RUN` words or more ending with it, every word of the phrase
/// Title-Cased (`Watch The Day After Tomorrow`; not `Call Mom Tomorrow`).
fn end_is_title(words: &[Option<String>], cased: &[bool], start: usize, end: usize) -> bool {
    let word = |k: usize| words[k].as_deref();
    let label = end - start == 1
        && word(start).is_some_and(en::is_slash_word)
        && start > 0
        && word(start - 1).is_some_and(en::is_label_noun);
    if label {
        return true;
    }
    if !cased[start..end].iter().all(|&c| c) {
        return false;
    }
    let run = (0..end)
        .rev()
        .take_while(|&k| cased[k] && words[k].is_some())
        .count();
    run >= en::TITLE_RUN
}

/// The longest phrase that ends exactly at the end of `words`.
fn phrase_ending_at(words: &[Option<String>], today: NaiveDate) -> Option<(usize, en::Hit)> {
    let end = words.len();
    (end.saturating_sub(en::MAX_WORDS)..end).find_map(|start| {
        en::longest_at(words, start, today, false)
            .filter(|h| start + h.len == end)
            .map(|h| (start, h))
    })
}

/// The last date and the last time win, separately; a repeat takes the time
/// as its own and, without a date, starts at its first occurrence. `every
/// <unit>` takes its day from the date, else today.
fn resolve(mut hits: Vec<Hit>, now: NaiveDateTime) -> (Option<NaiveDateTime>, Option<String>) {
    hits.sort_by_key(|h| h.pos);
    let (mut date, mut time, mut evening) = (None, None, false);
    let mut rule: Option<Result<String, plainword::EveryUnit>> = None;
    for effect in hits.into_iter().flat_map(|h| h.effects) {
        match effect {
            Effect::Date(d) => (date, evening) = (Some(d), false),
            Effect::Evening(d) => (date, evening) = (Some(d), true),
            Effect::Time(t) => time = Some(t),
            Effect::Repeat(r) => rule = Some(Ok(r)),
            Effect::RepeatEvery(unit) => rule = Some(Err(unit)),
        }
    }
    let rule = rule
        .map(|r| r.unwrap_or_else(|unit| plainword::every_rule(unit, date.unwrap_or(now.date()))));
    let evening_time = plainword::hm(plainword::EVENING.0, plainword::EVENING.1);
    let time = time.or(evening.then_some(evening_time).flatten());
    if let Some(rule) = rule {
        let repeat = match time {
            Some(t) => format!("{rule} at {}", t.format("%H:%M")),
            None => rule,
        };
        let due = match date {
            Some(d) => Some(d.and_time(time.unwrap_or_else(default_time))),
            None => recur::next_occurrence(&repeat, now),
        };
        return (due, Some(repeat));
    }
    if let Some(d) = date {
        return (Some(d.and_time(time.unwrap_or_else(default_time))), None);
    }
    let due = time.and_then(|t| {
        let today = now.date().and_time(t);
        if today > now {
            Some(today)
        } else {
            today.checked_add_signed(Duration::days(1))
        }
    });
    (due, None)
}

fn default_time() -> NaiveTime {
    NaiveTime::from_hms_opt(DEFAULT_CAPTURE_TIME.0, DEFAULT_CAPTURE_TIME.1, 0)
        .unwrap_or(NaiveTime::MIN)
}

fn parse_kind(k: &str) -> Option<Kind> {
    match k.to_ascii_lowercase().as_str() {
        "task" => Some(Kind::Task),
        "deadline" | "due" => Some(Kind::Deadline),
        "note" => Some(Kind::Note),
        "reading" | "read" | "paper" => Some(Kind::Reading),
        "event" | "meeting" => Some(Kind::Event),
        _ => None,
    }
}

fn parse_date_word(d: &str, now: NaiveDateTime) -> Option<NaiveDateTime> {
    let base_time = NaiveTime::from_hms_opt(DEFAULT_CAPTURE_TIME.0, DEFAULT_CAPTURE_TIME.1, 0)?;
    match d.to_ascii_lowercase().as_str() {
        "today" | "tod" => Some(now.date().and_time(base_time)),
        "tomorrow" | "tom" | "tmr" => Some(
            now.checked_add_signed(Duration::days(1))?
                .date()
                .and_time(base_time),
        ),
        "nextweek" => Some(
            now.checked_add_signed(Duration::weeks(1))?
                .date()
                .and_time(base_time),
        ),
        other => parse_datetime(other, DEFAULT_CAPTURE_TIME),
    }
}

/// Extract an arXiv identifier from a bare id or an arxiv.org URL.
pub fn arxiv_id(tok: &str) -> Option<String> {
    static RE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)(?:arxiv\.org/(?:abs|pdf)/|arxiv:)?(\d{4}\.\d{4,5})(v\d+)?(?:\.pdf)?$")
            .expect("valid arxiv regex")
    });
    let caps = RE.captures(tok)?;
    let is_bare = !tok.contains('/') && !tok.contains(':');
    let is_url = tok.to_ascii_lowercase().contains("arxiv");
    (is_bare || is_url).then(|| caps[1].to_string())
}

/// Extract a DOI from a bare DOI or a doi.org URL.
pub fn doi(tok: &str) -> Option<String> {
    static RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)(10\.\d{4,9}/[^\s\]\)>]+)").expect("valid doi regex"));
    let m = RE.captures(tok)?;
    let d = m[1].trim_end_matches(['.', ',', ';']).to_string();
    Some(d)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dt(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    #[test]
    fn full_syntax() {
        let now = dt("2026-10-01 15:00");
        let f = parse(
            "Check coil temp after run 3 #lab #thermal !high @tomorrow 09:30 ^\"Lab 302\"",
            now,
        )
        .unwrap();
        assert_eq!(f.title, "Check coil temp after run 3");
        assert_eq!(f.tags, vec!["lab", "thermal"]);
        assert_eq!(f.priority, Priority::High);
        assert_eq!(f.due.as_deref(), Some("2026-10-02 09:30"));
        assert_eq!(f.location.as_deref(), Some("Lab 302"));
        assert_eq!(
            f.kind,
            Kind::Deadline,
            "a task with a date becomes a deadline"
        );
        assert_eq!(f.created.as_deref(), Some("2026-10-01 15:00"));
    }

    #[test]
    fn explicit_kind_and_absolute_date() {
        let now = dt("2026-10-01 15:00");
        let f = parse(">event Group meeting @2026-10-05 10:00", now).unwrap();
        assert_eq!(f.kind, Kind::Event);
        assert_eq!(f.due.as_deref(), Some("2026-10-05 10:00"));
        let f = parse("Plain note >note", now).unwrap();
        assert_eq!(f.kind, Kind::Note);
        assert!(f.due.is_none());
    }

    #[test]
    fn arxiv_and_doi_make_reading_tips() {
        let now = dt("2026-10-01 15:00");
        let f = parse("https://arxiv.org/abs/2401.12345v2", now).unwrap();
        assert_eq!(f.arxiv.as_deref(), Some("2401.12345"));
        assert_eq!(f.kind, Kind::Reading);
        assert_eq!(f.title, "arXiv 2401.12345");
        let f = parse("Read this 10.1109/TIE.2024.1234567", now).unwrap();
        assert_eq!(f.doi.as_deref(), Some("10.1109/TIE.2024.1234567"));
        assert_eq!(f.title, "Read this");
        let f = parse("https://doi.org/10.1000/xyz123.", now).unwrap();
        assert_eq!(f.doi.as_deref(), Some("10.1000/xyz123"));
    }

    #[test]
    fn unknown_markers_stay_in_title() {
        let now = dt("2026-10-01 15:00");
        let f = parse("Ask about !budget @noon >thing", now).unwrap();
        assert_eq!(f.title, "Ask about !budget @noon >thing");
    }

    #[test]
    fn empty_is_none() {
        let now = dt("2026-10-01 15:00");
        assert!(parse("   ", now).is_none());
        assert!(parse("#tag !high", now).is_none());
    }

    #[test]
    fn arxiv_id_forms() {
        assert_eq!(arxiv_id("2401.12345"), Some("2401.12345".into()));
        assert_eq!(arxiv_id("arXiv:2401.12345"), Some("2401.12345".into()));
        assert_eq!(
            arxiv_id("https://arxiv.org/pdf/2401.12345.pdf"),
            Some("2401.12345".into())
        );
        assert_eq!(arxiv_id("https://example.org/2401.12345"), None);
        assert_eq!(arxiv_id("1234.5"), None);
    }

    #[test]
    fn bare_capture_date_means_end_of_day() {
        let afternoon = dt("2026-10-02 15:00");
        let f = parse("Call supplier @today", afternoon).unwrap();
        assert_eq!(f.due.as_deref(), Some("2026-10-02 23:59"));
        let f = parse("Submit @2026-10-15", afternoon).unwrap();
        assert_eq!(f.due.as_deref(), Some("2026-10-15 23:59"));
        let f = parse("Standup @tomorrow 09:30", afternoon).unwrap();
        assert_eq!(f.due.as_deref(), Some("2026-10-03 09:30"));
    }

    #[test]
    fn invalid_time_stays_in_title() {
        let now = dt("2026-10-02 15:00");
        let f = parse("Run sweep @tomorrow 25:99", now).expect("tip still created");
        assert_eq!(f.title, "Run sweep 25:99");
        assert_eq!(f.due.as_deref(), Some("2026-10-03 23:59"));
        let f = parse("@today 24:00", now).expect("the bad time is the title");
        assert_eq!(f.title, "24:00");
    }

    /// The vectors shared with `src/lib/capture-hint.test.ts`.
    const VECTORS: &str = include_str!("../../../src/lib/capture-vectors.json");

    fn field<'a>(case: &'a serde_json::Value, key: &str) -> Option<&'a str> {
        case.get(key).and_then(|v| v.as_str())
    }

    fn check_vector(case: &serde_json::Value, default_now: &str) -> Result<(), String> {
        let input = field(case, "input").ok_or("no input")?;
        let now = dt(field(case, "now").unwrap_or(default_now));
        let title = field(case, "title").ok_or("no title")?;
        let Some(f) = parse(input, now) else {
            return title
                .is_empty()
                .then_some(())
                .ok_or(format!("no tip, expected title {title:?}"));
        };
        let mut wrong = Vec::new();
        let mut expect = |what: &str, got: Option<String>, want: Option<String>| {
            if got != want {
                wrong.push(format!("{what}: got {got:?}, want {want:?}"));
            }
        };
        expect("title", Some(f.title.clone()), Some(title.to_string()));
        expect("due", f.due.clone(), field(case, "due").map(String::from));
        expect(
            "repeat",
            f.repeat.clone(),
            field(case, "repeat").map(String::from),
        );
        let priority = format!("{:?}", f.priority).to_lowercase();
        let want_priority = field(case, "priority").unwrap_or("normal");
        expect("priority", Some(priority), Some(want_priority.into()));
        if let Some(tags) = case.get("tags").and_then(|t| t.as_array()) {
            let want: Vec<&str> = tags.iter().filter_map(|t| t.as_str()).collect();
            expect("tags", Some(f.tags.join("|")), Some(want.join("|")));
        }
        if let Some(loc) = field(case, "location") {
            expect("location", f.location.clone(), Some(loc.into()));
        }
        if let Some(kind) = field(case, "kind") {
            expect(
                "kind",
                Some(format!("{:?}", f.kind).to_lowercase()),
                Some(kind.into()),
            );
        }
        if title.is_empty() {
            wrong.push("a tip was made, expected none".into());
        }
        if let Some(rule) = f.repeat.as_deref() {
            if recur::parse(rule).is_none() {
                wrong.push(format!("repeat {rule:?} is not valid recur grammar"));
            }
        }
        wrong.is_empty().then_some(()).ok_or(wrong.join("; "))
    }

    #[test]
    fn shared_vectors() {
        let doc: serde_json::Value = serde_json::from_str(VECTORS).expect("vectors parse");
        let default_now = doc["defaultNow"].as_str().expect("defaultNow");
        let cases = doc["cases"].as_array().expect("cases");
        assert!(cases.len() >= 80, "keep at least 80 shared vectors");
        let failures: Vec<String> = cases
            .iter()
            .filter_map(|case| {
                check_vector(case, default_now)
                    .err()
                    .map(|e| format!("{}: {e}", case["name"]))
            })
            .collect();
        assert!(failures.is_empty(), "\n{}", failures.join("\n"));
    }
}
