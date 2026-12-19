//! The commands and flags added for agents: `summary`, the `list` date
//! filters with `--sort` and `--limit`, `add --stdin`, and several ids for
//! `done`, `reopen` and `delete`. Dates are relative to today, as the CLI
//! reads the real clock.

use std::path::Path;

use chrono::{Duration, Local, NaiveDate};
use serde_json::Value;

use super::tests::{cli, read, run_with};
use super::{EXIT_FAILURE, EXIT_OK, EXIT_USAGE};

fn today() -> NaiveDate {
    Local::now().date_naive()
}

fn day(offset: i64) -> String {
    (today() + Duration::days(offset))
        .format("%Y-%m-%d")
        .to_string()
}

fn write(dir: &Path, name: &str, front: &str) {
    let text = format!("---\n{front}---\nbody of {name}\n");
    std::fs::write(dir.join(format!("{name}.md")), text).unwrap();
}

/// overdue, today, soon (3 days), far (30 days), undated, a pinned undated
/// note, a tip done today and one done long ago.
fn dated_folder() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path();
    write(
        p,
        "overdue",
        &format!("title: Overdue thing\ndue: {}\n", day(-2)),
    );
    write(
        p,
        "today",
        &format!("title: Today thing\npriority: high\ndue: {}\n", day(0)),
    );
    write(
        p,
        "soon",
        &format!("title: A soon thing\ndue: {}\n", day(3)),
    );
    write(
        p,
        "far",
        &format!("title: Far thing\npriority: low\ndue: {}\n", day(30)),
    );
    write(p, "undated", "title: Undated thing\n");
    write(
        p,
        "pinned",
        "title: Pinned note\nkind: note\npinned: true\n",
    );
    write(
        p,
        "done-today",
        &format!("title: Finished\nstatus: done\ndone_at: {} 08:00\n", day(0)),
    );
    write(
        p,
        "done-old",
        &format!(
            "title: Finished long ago\nstatus: done\ndone_at: {} 08:00\n",
            day(-40)
        ),
    );
    dir
}

fn ids(v: &Value) -> Vec<String> {
    v["data"]["tips"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["id"].as_str().unwrap().to_string())
        .collect()
}

fn list(dir: &Path, extra: &[&str]) -> Value {
    let args: Vec<&str> = ["list", "--json"].iter().chain(extra).copied().collect();
    let run = cli(dir, &args);
    assert_eq!(run.code, EXIT_OK, "{}", run.out);
    run.json()
}

#[test]
fn list_due_filters() {
    let dir = dated_folder();
    let d = dir.path();
    assert_eq!(ids(&list(d, &["--due", "overdue"])), vec!["overdue"]);
    assert_eq!(ids(&list(d, &["--due", "today"])), vec!["today"]);
    let mut week = ids(&list(d, &["--due", "week"]));
    week.sort();
    assert_eq!(week, vec!["soon", "today"], "today through 7 days ahead");
    let mut none = ids(&list(d, &["--due", "none"]));
    none.sort();
    assert_eq!(none, vec!["pinned", "undated"]);
    // Filters combine; done tips only with --status.
    assert!(ids(&list(d, &["--due", "today", "--tag", "nope"])).is_empty());
    let mut done = ids(&list(d, &["--due", "none", "--status", "done"]));
    done.sort();
    assert_eq!(done, vec!["done-old", "done-today"]);
    let bad = cli(d, &["list", "--due", "tomorrow", "--json"]);
    assert_eq!(bad.code, EXIT_USAGE);
    assert_eq!(bad.json()["error"]["code"], "usage");
}

#[test]
fn list_sort_and_limit() {
    let dir = dated_folder();
    let d = dir.path();
    let by_due = list(d, &["--sort", "due"]);
    assert_eq!(
        ids(&by_due),
        vec!["overdue", "today", "soon", "far", "pinned", "undated"],
        "undated last, in board order"
    );
    assert_eq!(by_due["data"]["total"], 6);
    let limited = list(d, &["--sort", "due", "--limit", "2"]);
    assert_eq!(ids(&limited), vec!["overdue", "today"]);
    assert_eq!(limited["data"]["total"], 6, "matches before the limit");
    let by_title = ids(&list(d, &["--sort", "title"]));
    assert_eq!(
        by_title,
        vec!["soon", "far", "overdue", "pinned", "today", "undated"],
        "case-insensitive title order"
    );
    let by_priority = ids(&list(d, &["--sort", "priority"]));
    assert_eq!(by_priority.first().map(String::as_str), Some("today"));
    assert_eq!(by_priority.last().map(String::as_str), Some("far"));
    // The board's next tip is unaffected by sorting or limiting.
    let board = list(d, &[]);
    assert_eq!(limited["data"]["next"], board["data"]["next"]);
    for bad in [
        &["--limit", "0"][..],
        &["--limit", "x"],
        &["--sort", "size"],
    ] {
        let args: Vec<&str> = ["list", "--json"].iter().chain(bad).copied().collect();
        assert_eq!(cli(d, &args).code, EXIT_USAGE, "{bad:?}");
    }
    let text = cli(d, &["list", "--sort", "due", "--limit", "2"]).out;
    assert!(
        text.trim_end()
            .ends_with("(4 more; raise --limit to see them)"),
        "{text}"
    );
}

#[test]
fn summary_counts_the_day() {
    let dir = dated_folder();
    let run = cli(dir.path(), &["summary", "--json"]);
    assert_eq!(run.code, EXIT_OK, "{}", run.out);
    let data = &run.json()["data"];
    assert_eq!(data["overdue"], 1);
    assert_eq!(data["due_today"], 1);
    assert_eq!(data["upcoming_7d"], 1, "soon; far is past 7 days");
    assert_eq!(data["inbox"], 2, "undated and pinned");
    assert_eq!(data["pinned"], 1);
    assert_eq!(data["done_today"], 1);
    assert_eq!(data["broken"], 0);
    let next = list(dir.path(), &[])["data"]["next"].clone();
    assert_eq!(data["next"]["id"], next);
    let text = cli(dir.path(), &["summary"]).out;
    assert!(
        text.starts_with("overdue 1, today 1, next 7 days 1, inbox 2, pinned 1, done today 1"),
        "{text}"
    );
    assert!(text.contains("\nnext: "), "{text}");

    let empty = tempfile::tempdir().unwrap();
    let data = cli(empty.path(), &["summary", "--json"]).json()["data"].clone();
    assert_eq!(data["next"], Value::Null);
    assert_eq!(data["overdue"], 0);
}

#[test]
fn add_reads_the_body_from_stdin() {
    let dir = tempfile::tempdir().unwrap();
    let run = run_with(
        dir.path(),
        &["add", "Write the report", "--stdin", "--json"],
        "- [ ] outline\n- [ ] draft\n",
    );
    assert_eq!(run.code, EXIT_OK, "{}", run.out);
    let tip = &run.json()["data"]["tip"];
    assert_eq!(tip["checklist"]["total"], 2);
    let path = tip["path"].as_str().unwrap();
    assert!(read(dir.path(), path).ends_with("---\n\n- [ ] outline\n- [ ] draft\n"));
    let both = run_with(
        dir.path(),
        &["add", "X", "--stdin", "--body", "y", "--json"],
        "z",
    );
    assert_eq!(both.code, EXIT_USAGE);
}

fn status(dir: &Path, id: &str) -> String {
    let run = cli(dir, &["show", id, "--json"]);
    run.json()["data"]["tip"]["status"]
        .as_str()
        .unwrap()
        .to_string()
}

#[test]
fn one_id_keeps_the_single_shape() {
    let dir = dated_folder();
    let one = cli(dir.path(), &["done", "soon", "--json"]).json();
    assert_eq!(one["data"]["tip"]["id"], "soon");
    assert!(one["data"].get("results").is_none());
}

#[test]
fn several_ids_report_per_item() {
    let dir = dated_folder();
    let d = dir.path();
    let all = cli(d, &["done", "soon", "far", "--json"]);
    assert_eq!(all.code, EXIT_OK, "{}", all.out);
    let v = all.json();
    assert_eq!(v["ok"], true);
    let results = v["data"]["results"].as_array().unwrap();
    assert_eq!(results.len(), 2);
    assert_eq!(results[0]["id"], "soon");
    assert_eq!(results[0]["ok"], true);
    assert_eq!(results[1]["data"]["tip"]["status"], "done");
    assert_eq!(
        (v["data"]["succeeded"].clone(), v["data"]["failed"].clone()),
        (2.into(), 0.into())
    );

    // A failure in the middle does not stop the rest; the run fails.
    let mixed = cli(d, &["reopen", "soon", "nope", "far", "--json"]);
    assert_eq!(mixed.code, EXIT_FAILURE);
    let v = mixed.json();
    assert_eq!(v["ok"], false);
    assert_eq!(v["error"]["code"], "partial");
    let results = v["data"]["results"].as_array().unwrap();
    assert_eq!(results[1]["ok"], false);
    assert_eq!(results[1]["error"]["code"], "not_found");
    assert_eq!(results[2]["ok"], true);
    assert_eq!(
        (status(d, "soon"), status(d, "far")),
        ("open".into(), "open".into())
    );

    // The same id twice: the second sees the first's write, not a conflict.
    let twice = cli(d, &["done", "soon", "soon", "--json"]).json();
    assert_eq!(twice["ok"], true, "{twice}");
    assert_eq!(twice["data"]["results"][1]["data"]["tip"]["status"], "done");

    let deleted = cli(d, &["delete", "soon", "far", "--json"]).json();
    assert_eq!(deleted["ok"], true, "{deleted}");
    assert!(!d.join("soon.md").exists() && !d.join("far.md").exists());
    assert_eq!(deleted["data"]["results"][1]["data"]["path"], "far.md");
    let trash = cli(d, &["trash", "--json"]).json();
    assert_eq!(trash["data"]["items"].as_array().unwrap().len(), 2);

    let text = cli(d, &["done", "today", "gone"]);
    assert_eq!(text.code, EXIT_FAILURE);
    assert!(text.out.contains("done: "), "{}", text.out);
    assert!(text.err.contains("gone"), "{}", text.err);
}
