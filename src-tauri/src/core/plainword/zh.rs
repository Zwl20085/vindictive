//! Chinese phrases, found inside a run of text (Chinese has no spaces to
//! split on). Every phrase here reads the same anywhere in the line, so they
//! are all strong; the guards below keep out the common words that merely
//! contain one (`说明天气`, `每周一次`, `一周一次`, `上周一`).

use std::sync::LazyLock;

use chrono::{NaiveDate, NaiveTime, Weekday};
use regex::{Captures, Regex};

use super::{
    daily, hm, in_next_week, month_day, monthly, next_monday, next_weekend, plus_days,
    this_weekend, upcoming, weekdays, weekly, yearly, Effect,
};

/// A phrase found in a word, as byte offsets into it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hit {
    pub start: usize,
    pub end: usize,
    pub effects: Vec<Effect>,
}

/// True for the characters that make a word worth scanning.
pub fn is_cjk(c: char) -> bool {
    matches!(c, '\u{3007}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}')
}

/// What is left of a word once its phrases are cut out, or `None` if only
/// punctuation remains.
pub fn leftover(word: &str, hits: &[Hit]) -> Option<String> {
    let mut out = String::new();
    let mut at = 0;
    for h in hits {
        out.push_str(&word[at..h.start]);
        at = h.end;
    }
    out.push_str(&word[at..]);
    let meaningful = out
        .chars()
        .any(|c| !c.is_whitespace() && !LEFTOVER_PUNCTUATION.contains(c));
    meaningful.then_some(out)
}

const LEFTOVER_PUNCTUATION: &str = ",.;:!?，。；：！？、";
const NUMERALS: &str = "0123456789零〇一二两三四五六七八九十百几";
/// A weekday word after one of these is a count or another week (`一周一次`,
/// `每周一次`, `上周一`, `这周一`), not the coming day.
const WEEK_PREV: &str = "0123456789零〇一二两三四五六七八九十百几每上这本个下";
/// A weekday word followed by one of these is a count: `每周一次`.
const WEEK_NEXT: &str = "次遍回趟共个";

/// Characters that, before the phrase's first character, make it the end of
/// another word (`说明` + `天`, `如今` + `天`, `然后` + `天`, `以下` + `周`).
fn blocked(first: char, prev: Option<char>) -> bool {
    let Some(p) = prev else {
        return false;
    };
    let list = match first {
        '明' => "说证表声发透聪文光鲜简英查阐指标注写讲申清黎失神昆精",
        '今' => "如至迄当而现古",
        '后' => "然最先之以前背落午随此日往",
        '下' => "以之一上底留放剩地手部",
        '周' | '星' | '礼' => WEEK_PREV,
        c if NUMERALS.contains(c) => NUMERALS,
        _ => "",
    };
    list.contains(p)
}

/// All phrases in `word`, left to right, never overlapping.
pub fn scan(word: &str, today: NaiveDate) -> Vec<Hit> {
    let mut out = Vec::new();
    let mut at = 0;
    while at < word.len() {
        let prev = word[..at].chars().next_back();
        let rest = &word[at..];
        let first = rest.chars().next().unwrap_or(' ');
        let found = (!blocked(first, prev))
            .then(|| phrase(rest, today))
            .flatten();
        match found {
            Some((len, effects)) => {
                out.push(Hit {
                    start: at,
                    end: at + len,
                    effects,
                });
                at += len;
            }
            None => at += first.len_utf8(),
        }
    }
    out
}

const NUM: &str = "([0-9]{1,2}|[零〇一二两三四五六七八九十]{1,3})";
const WEEKDAY: &str = "([一二三四五六日天])";
const WEEK: &str = "(?:周|星期|礼拜)";

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid capture regex")
}

static EVERY_DAY: LazyLock<Regex> = LazyLock::new(|| re("^每(?:天|日)"));
static EVERY_WORKDAY: LazyLock<Regex> = LazyLock::new(|| re("^每个?工作日"));
static EVERY_WEEKDAY: LazyLock<Regex> = LazyLock::new(|| re(&format!("^每个?{WEEK}{WEEKDAY}")));
static EVERY_MONTH: LazyLock<Regex> = LazyLock::new(|| re(&format!("^每个?月{NUM}(?:号|日)")));
static EVERY_YEAR: LazyLock<Regex> = LazyLock::new(|| re(&format!("^每年{NUM}月{NUM}(?:号|日)")));
static PERIOD: LazyLock<Regex> =
    LazyLock::new(|| re("^(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|今晚)"));
static TONIGHT: LazyLock<Regex> = LazyLock::new(|| re("^今晚"));
static DAY_WORD: LazyLock<Regex> = LazyLock::new(|| re("^(大后天|后天|今天|今日|明天|明日)"));
static NEXT_WEEKDAY: LazyLock<Regex> = LazyLock::new(|| re(&format!("^下个?{WEEK}{WEEKDAY}")));
static NEXT_WEEKEND: LazyLock<Regex> = LazyLock::new(|| re("^下个?周末"));
static WEEKEND: LazyLock<Regex> = LazyLock::new(|| re("^(?:这个?|本)?周末"));
static NEXT_WEEK: LazyLock<Regex> = LazyLock::new(|| re(&format!("^下个?{WEEK}")));
static WEEKDAY_RE: LazyLock<Regex> = LazyLock::new(|| re(&format!("^{WEEK}{WEEKDAY}")));
static DAYS_LATER: LazyLock<Regex> =
    LazyLock::new(|| re(&format!("^{NUM}(?:天|日)(?:以后|之后|后)")));
static WEEKS_LATER: LazyLock<Regex> =
    LazyLock::new(|| re(&format!("^{NUM}个?{WEEK}(?:以后|之后|后)")));
static MONTH_DAY: LazyLock<Regex> =
    LazyLock::new(|| re(&format!("^(?:([0-9]{{4}})年)?{NUM}月{NUM}(?:日|号)")));
static CLOCK: LazyLock<Regex> = LazyLock::new(|| {
    re(&format!(
        "^(?:{NUM}点(?:(半)|([0-9]{{1,2}})分?|([零〇一二两三四五六七八九十]{{1,3}})分|整|钟)?|([0-9]{{1,2}})[:：]([0-9]{{2}}))"
    ))
});

type Found = (usize, Vec<Effect>);

/// The phrase at the start of `rest`, trying each form in a fixed order.
fn phrase(rest: &str, today: NaiveDate) -> Option<Found> {
    repeat(rest)
        .or_else(|| period_time(rest, today))
        .or_else(|| day(rest, today))
        .or_else(|| week(rest, today))
        .or_else(|| later(rest, today))
        .or_else(|| bare_time(rest))
}

fn repeat(rest: &str) -> Option<Found> {
    let one = |len: usize, e: Effect| Some((len, vec![e]));
    if let Some(m) = EVERY_DAY.find(rest) {
        return one(m.end(), daily());
    }
    if let Some(m) = EVERY_WORKDAY.find(rest) {
        return one(m.end(), weekdays());
    }
    if let Some(c) = EVERY_WEEKDAY.captures(rest) {
        let end = c.get(0)?.end();
        return (!followed_by_count(rest, end))
            .then(|| one(end, weekly(weekday(&c, 1)?)))
            .flatten();
    }
    if let Some(c) = EVERY_MONTH.captures(rest) {
        return one(c.get(0)?.end(), monthly(number(&c, 1)?)?);
    }
    if let Some(c) = EVERY_YEAR.captures(rest) {
        return one(c.get(0)?.end(), yearly(number(&c, 1)?, number(&c, 2)?)?);
    }
    None
}

/// `下午3点半`, `晚上8点`, `今晚9点` (which also means today).
fn period_time(rest: &str, today: NaiveDate) -> Option<Found> {
    let p = PERIOD.captures(rest)?;
    let period = p.get(1)?.as_str();
    let after = p.get(0)?.end();
    let (len, h, m) = clock(&rest[after..])?;
    let t = hm(period_hour(period, h)?, m)?;
    let mut effects = vec![Effect::Time(t)];
    if period == "今晚" {
        effects.insert(0, Effect::Date(today));
    }
    Some((after + len, effects))
}

fn period_hour(period: &str, h: u32) -> Option<u32> {
    match period {
        "凌晨" => (h <= 6).then_some(h),
        "早上" | "早晨" | "上午" => (h <= 12).then_some(h),
        "中午" => match h {
            11..=14 => Some(h),
            1..=2 => Some(h + 12),
            _ => None,
        },
        "下午" | "傍晚" => match h {
            1..=11 => Some(h + 12),
            12..=23 => Some(h),
            _ => None,
        },
        _ => match h {
            6..=11 => Some(h + 12),
            18..=23 => Some(h),
            _ => None,
        },
    }
}

fn day(rest: &str, today: NaiveDate) -> Option<Found> {
    if let Some(m) = TONIGHT.find(rest) {
        return Some((m.end(), vec![Effect::Evening(today)]));
    }
    let c = DAY_WORD.captures(rest)?;
    let offset = match c.get(1)?.as_str() {
        "今天" | "今日" => 0,
        "明天" | "明日" => 1,
        "后天" => 2,
        _ => 3,
    };
    Some((
        c.get(0)?.end(),
        vec![Effect::Date(plus_days(today, offset)?)],
    ))
}

fn week(rest: &str, today: NaiveDate) -> Option<Found> {
    let date = |len: usize, d: Option<NaiveDate>| Some((len, vec![Effect::Date(d?)]));
    if let Some(c) = NEXT_WEEKDAY.captures(rest) {
        let end = c.get(0)?.end();
        return (!followed_by_count(rest, end))
            .then(|| date(end, in_next_week(today, weekday(&c, 1)?)))
            .flatten();
    }
    if let Some(m) = NEXT_WEEKEND.find(rest) {
        return date(m.end(), next_weekend(today));
    }
    if let Some(m) = WEEKEND.find(rest) {
        return date(m.end(), this_weekend(today));
    }
    if let Some(m) = NEXT_WEEK.find(rest) {
        let next = rest[m.end()..].chars().next();
        let names_a_day = next.is_some_and(|c| "一二三四五六日天末".contains(c));
        return (!names_a_day)
            .then(|| date(m.end(), next_monday(today)))
            .flatten();
    }
    let c = WEEKDAY_RE.captures(rest)?;
    let end = c.get(0)?.end();
    (!followed_by_count(rest, end))
        .then(|| date(end, upcoming(today, weekday(&c, 1)?)))
        .flatten()
}

/// `3天后`, `两周后`, `12月24日`, `2027年1月5日`.
fn later(rest: &str, today: NaiveDate) -> Option<Found> {
    let date = |len: usize, d: Option<NaiveDate>| Some((len, vec![Effect::Date(d?)]));
    if let Some(c) = DAYS_LATER.captures(rest) {
        return date(c.get(0)?.end(), plus_days(today, i64::from(number(&c, 1)?)));
    }
    if let Some(c) = WEEKS_LATER.captures(rest) {
        let days = i64::from(number(&c, 1)?) * 7;
        return date(c.get(0)?.end(), plus_days(today, days));
    }
    let c = MONTH_DAY.captures(rest)?;
    let year = match c.get(1) {
        Some(y) => Some(y.as_str().parse::<i32>().ok()?),
        None => None,
    };
    let d = month_day(today, number(&c, 2)?, number(&c, 3)?, year);
    date(c.get(0)?.end(), d)
}

/// A clock with no period word: `15:30` as written, `N点` only for 0 and
/// 13 to 23 (`3点` could be 03:00, 15:00 or "three points", so it is not read).
fn bare_time(rest: &str) -> Option<Found> {
    let (len, h, m) = clock(rest)?;
    let colon = rest[..len].contains([':', '：']);
    let unambiguous = colon || h == 0 || (13..=23).contains(&h);
    let t: NaiveTime = unambiguous.then(|| hm(h, m)).flatten()?;
    Some((len, vec![Effect::Time(t)]))
}

/// `3点`, `3点半`, `3点15分`, `三点`, `15:30` → (bytes, hour, minute).
fn clock(rest: &str) -> Option<(usize, u32, u32)> {
    let c = CLOCK.captures(rest)?;
    let len = c.get(0)?.end();
    if let (Some(h), Some(m)) = (c.get(5), c.get(6)) {
        return Some((len, h.as_str().parse().ok()?, m.as_str().parse().ok()?));
    }
    let h = number(&c, 1)?;
    let m = if c.get(2).is_some() {
        30
    } else if let Some(m) = c.get(3).or(c.get(4)) {
        cn_number(m.as_str())?
    } else {
        0
    };
    (m <= 59).then_some((len, h, m))
}

fn followed_by_count(rest: &str, end: usize) -> bool {
    rest[end..]
        .chars()
        .next()
        .is_some_and(|c| WEEK_NEXT.contains(c))
}

fn number(c: &Captures, i: usize) -> Option<u32> {
    cn_number(c.get(i)?.as_str())
}

fn weekday(c: &Captures, i: usize) -> Option<Weekday> {
    let wd = match c.get(i)?.as_str() {
        "一" => Weekday::Mon,
        "二" => Weekday::Tue,
        "三" => Weekday::Wed,
        "四" => Weekday::Thu,
        "五" => Weekday::Fri,
        "六" => Weekday::Sat,
        _ => Weekday::Sun,
    };
    Some(wd)
}

/// `15`, `五`, `十`, `十五`, `二十三`, `三十一`, `两` → the number; up to 99.
pub fn cn_number(s: &str) -> Option<u32> {
    if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) {
        return s.parse().ok();
    }
    let digit = |c: char| "零一二三四五六七八九".find(c).map(|i| (i / 3) as u32);
    let digit = |c: char| match c {
        '〇' => Some(0),
        '两' => Some(2),
        c => digit(c),
    };
    let chars: Vec<char> = s.chars().collect();
    match chars.iter().position(|&c| c == '十') {
        None if chars.len() == 1 => digit(chars[0]),
        None => None,
        Some(at) => {
            let (tens, units) = (&chars[..at], &chars[at + 1..]);
            let tens = match tens {
                [] => 1,
                [c] => digit(*c)?,
                _ => return None,
            };
            let units = match units {
                [] => 0,
                [c] => digit(*c)?,
                _ => return None,
            };
            Some(tens * 10 + units)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 18).unwrap()
    }

    #[test]
    fn chinese_numbers() {
        let cases = [
            ("十", 10),
            ("十五", 15),
            ("二十三", 23),
            ("三十一", 31),
            ("两", 2),
            ("〇", 0),
            ("12", 12),
        ];
        for (s, n) in cases {
            assert_eq!(cn_number(s), Some(n), "{s}");
        }
        assert_eq!(cn_number("十十"), None);
        assert_eq!(cn_number("一二"), None);
        assert_eq!(cn_number(""), None);
    }

    #[test]
    fn scan_splits_a_run_of_text() {
        let word = "明天下午3点半开会";
        let hits = scan(word, today());
        assert_eq!(hits.len(), 2);
        assert_eq!(&word[hits[0].start..hits[0].end], "明天");
        assert_eq!(&word[hits[1].start..hits[1].end], "下午3点半");
        assert_eq!(leftover(word, &hits).as_deref(), Some("开会"));
    }

    #[test]
    fn guards_keep_ordinary_words() {
        for word in [
            "说明天气",
            "每周一次",
            "一周一次",
            "上周一",
            "然后天晴",
            "3点",
        ] {
            assert!(scan(word, today()).is_empty(), "{word}");
        }
    }

    #[test]
    fn punctuation_alone_is_no_leftover() {
        let word = "明天，";
        let hits = scan(word, today());
        assert_eq!(leftover(word, &hits), None);
    }

    #[test]
    fn period_hours() {
        assert_eq!(period_hour("下午", 3), Some(15));
        assert_eq!(period_hour("下午", 15), Some(15));
        assert_eq!(period_hour("上午", 15), None);
        assert_eq!(period_hour("晚上", 8), Some(20));
        assert_eq!(period_hour("晚上", 12), None);
        assert_eq!(period_hour("中午", 1), Some(13));
        assert_eq!(period_hour("凌晨", 2), Some(2));
    }
}
