//! The CLI end to end against a temp folder: argument parsing, the folder
//! choice, every command, the JSON envelope and the exit codes.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use serde_json::Value;

use super::dir::Inputs;
use super::*;

pub(super) struct Run {
    pub(super) code: i32,
    pub(super) out: String,
    pub(super) err: String,
}

impl Run {
    pub(super) fn json(&self) -> Value {
        assert_eq!(self.out.lines().count(), 1, "one JSON line: {}", self.out);
        serde_json::from_str(&self.out).unwrap()
    }
}

pub(super) fn run_with(dir: &Path, args: &[&str], stdin: &str) -> Run {
    let argv: Vec<OsString> = std::iter::once("vindictive-cli")
        .chain(args.iter().copied())
        .map(OsString::from)
        .collect();
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let stdin = stdin.to_string();
    let mut read = || Ok(stdin.clone());
    // `--dir` absent means "nothing else configured" here, never the real app.
    let dir = dir.to_path_buf();
    let inputs = move |flag: Option<PathBuf>| Inputs {
        flag: flag.or_else(|| Some(dir.clone())),
        ..Inputs::default()
    };
    let code = run(argv, &mut out, &mut err, &mut read, &inputs);
    Run {
        code,
        out: String::from_utf8(out).unwrap(),
        err: String::from_utf8(err).unwrap(),
    }
}

pub(super) fn cli(dir: &Path, args: &[&str]) -> Run {
    run_with(dir, args, "")
}

const CAMERA: &str = "---
title: Submit camera-ready
kind: deadline
priority: high
status: open
due: 2026-10-15
tags:
- ecce
custom_key: keep me
nested:
  a: 1
---

Notes\r\n- [ ] regenerate Fig. 4
- [x] ORCID
- [ ] upload
";

fn folder() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("camera.md"), CAMERA).unwrap();
    let meeting = "---\ntitle: Group meeting\nkind: event\ndue: 2026-10-05 10:00\nrepeat: weekly on mon at 10:00\n---\n";
    std::fs::write(dir.path().join("meeting.md"), meeting).unwrap();
    dir
}

pub(super) fn read(dir: &Path, name: &str) -> String {
    std::fs::read_to_string(dir.join(name)).unwrap()
}

#[test]
fn json_envelope_and_exit_codes() {
    let dir = folder();
    let raw = cli(dir.path(), &["list", "--json"]);
    assert!(raw.out.starts_with(r#"{"ok":true,"data":{"#), "{}", raw.out);
    let ok = raw.json();
    assert_eq!(ok["ok"], true);
    assert!(ok["data"]["tips"].is_array());
    assert_eq!(ok.as_object().unwrap().len(), 2, "{ok}");

    let missing = cli(dir.path(), &["show", "camra", "--json"]);
    assert_eq!(missing.code, EXIT_FAILURE);
    let e = missing.json();
    assert_eq!(e["ok"], false);
    assert_eq!(e["error"]["code"], "not_found");
    assert!(e["error"]["message"].as_str().unwrap().contains("camra"));

    let fuzzy = cli(dir.path(), &["--json", "done", "camera-"]).json();
    assert_eq!(fuzzy["error"]["candidates"], serde_json::json!(["camera"]));
    assert_eq!(read(dir.path(), "camera.md"), CAMERA, "never a guess");

    let usage = cli(dir.path(), &["check", "camera", "--json"]);
    assert_eq!(usage.code, EXIT_USAGE);
    let prefix = r#"{"ok":false,"error":{"code":"usage","message":"#;
    assert!(usage.out.starts_with(prefix), "{}", usage.out);
    let message = usage.json()["error"]["message"]
        .as_str()
        .unwrap()
        .to_string();
    assert!(
        message.contains("<N>") && !message.contains("Usage:"),
        "{message}"
    );
    let usage = cli(dir.path(), &["frobnicate"]);
    assert_eq!(usage.code, EXIT_USAGE);
    assert!(
        usage.out.is_empty() && usage.err.contains("frobnicate"),
        "{}",
        usage.err
    );
    let invalid = cli(dir.path(), &["add", "x", "--due", "someday", "--json"]);
    assert_eq!(invalid.code, EXIT_USAGE);
    assert_eq!(invalid.json()["error"]["code"], "invalid");

    let help = cli(dir.path(), &["--help"]);
    assert_eq!(help.code, EXIT_OK);
    assert!(help.out.contains("snooze"), "{}", help.out);
}

#[test]
fn path_and_a_missing_folder() {
    let dir = folder();
    let p = cli(dir.path(), &["path", "--json"]).json();
    assert_eq!(p["data"]["source"], "flag");
    assert_eq!(p["data"]["exists"], true);
    let gone = dir.path().join("not-there");
    let gone_s = gone.to_str().unwrap();
    let r = cli(dir.path(), &["--dir", gone_s, "list", "--json"]);
    assert_eq!(r.code, EXIT_FAILURE);
    assert_eq!(r.json()["error"]["code"], "no_folder");
    assert!(!gone.exists(), "read commands never create the folder");
    assert_eq!(
        cli(dir.path(), &["--dir", gone_s, "path"]).out.trim(),
        gone_s
    );
}

#[test]
fn list_next_show() {
    let dir = folder();
    let list = cli(dir.path(), &["list"]);
    assert_eq!(list.code, EXIT_OK);
    assert!(list.out.contains("camera  [deadline !high"), "{}", list.out);
    assert!(list.out.contains("1/3"), "{}", list.out);
    let shown = cli(dir.path(), &["show", "camera", "--json"]).json();
    let body = shown["data"]["tip"]["body"].as_str().unwrap();
    assert!(
        body.contains("Notes\r\n- [ ] regenerate Fig. 4\n"),
        "{body:?}"
    );
    assert!(cli(dir.path(), &["next", "--json"]).json()["data"]["tip"]["id"].is_string());
}

#[test]
fn add_uses_the_capture_grammar_flags_and_stdin() {
    let dir = folder();
    let r = cli(
        dir.path(),
        &["add", "Buy", "coolant", "#lab", "!high", "--json"],
    )
    .json();
    let tip = &r["data"]["tip"];
    assert_eq!(tip["title"], "Buy coolant");
    assert_eq!(tip["priority"], "high");
    assert_eq!(tip["tags"], serde_json::json!(["lab"]));
    let path = tip["path"].as_str().unwrap();
    assert!(path.ends_with("-buy-coolant.md"), "{path}");
    assert!(
        read(dir.path(), path).contains("- [ ] "),
        "example body as in capture"
    );

    let r = run_with(
        dir.path(),
        &[
            "add",
            "Buy coolant",
            "--kind",
            "note",
            "--tags",
            "a, b",
            "--location",
            "Lab 302",
            "--due",
            "2026-10-20",
            "--body",
            "-",
            "--json",
        ],
        "From stdin\n",
    )
    .json();
    let tip = &r["data"]["tip"];
    assert!(
        tip["path"].as_str().unwrap().ends_with("-buy-coolant-2.md"),
        "{tip}"
    );
    assert_eq!(tip["kind"], "note");
    assert_eq!(tip["tags"], serde_json::json!(["a", "b"]));
    assert_eq!(tip["location"], "Lab 302");
    assert_eq!(tip["due"], "2026-10-20");
    let text = read(dir.path(), tip["path"].as_str().unwrap());
    assert!(text.ends_with("---\n\nFrom stdin\n"), "{text}");
}

#[test]
fn edit_changes_only_the_named_fields() {
    let dir = folder();
    let r = cli(
        dir.path(),
        &["edit", "camera", "--due", "2026-10-20 17:00", "--json"],
    );
    assert_eq!(r.code, EXIT_OK, "{}", r.out);
    let want = CAMERA.replace("due: 2026-10-15", "due: 2026-10-20 17:00");
    assert_eq!(
        read(dir.path(), "camera.md"),
        want,
        "unknown keys, other fields and the CRLF body intact"
    );
    cli(
        dir.path(),
        &["edit", "camera", "--title", "Renamed", "--tags", ""],
    );
    let text = read(dir.path(), "camera.md");
    assert!(
        text.contains("title: Renamed\n") && !text.contains("ecce"),
        "{text}"
    );
    assert!(
        text.contains("custom_key: keep me\nnested:\n  a: 1\n"),
        "{text}"
    );
    let none = cli(dir.path(), &["edit", "camera", "--json"]);
    assert_eq!(none.code, EXIT_USAGE);
}

#[test]
fn done_reopen_snooze_delete() {
    let dir = folder();
    let done = cli(dir.path(), &["done", "camera", "--json"]).json();
    assert_eq!(done["data"]["tip"]["status"], "done");
    assert!(read(dir.path(), "camera.md").contains("status: done\n"));
    let again = cli(dir.path(), &["done", "camera"]);
    assert!(again.out.starts_with("already done"), "{}", again.out);
    cli(dir.path(), &["reopen", "camera"]);
    assert_eq!(
        read(dir.path(), "camera.md"),
        CAMERA,
        "done then reopen: byte-identical"
    );

    // Recurring: rolled forward exactly as the board does.
    let rolled = cli(dir.path(), &["done", "meeting", "--json"]).json();
    assert_eq!(rolled["data"]["tip"]["status"], "open");
    assert_ne!(rolled["data"]["tip"]["due"], "2026-10-05 10:00");

    let s = cli(dir.path(), &["snooze", "camera", "2h", "--json"]).json();
    assert!(s["data"]["tip"]["snoozed_until"].is_string(), "{s}");
    let past = cli(dir.path(), &["snooze", "camera", "2000-01-01", "--json"]);
    assert_eq!(past.json()["error"]["code"], "invalid");

    let d = cli(dir.path(), &["delete", "camera", "--json"]).json();
    assert_eq!(d["data"]["id"], "camera");
    assert!(!dir.path().join("camera.md").exists());
}

#[test]
fn check_changes_exactly_one_byte() {
    let dir = folder();
    let r = cli(dir.path(), &["check", "camera", "3", "--json"]).json();
    assert_eq!(
        r["data"]["tip"]["checklist"],
        serde_json::json!({"done": 2, "total": 3})
    );
    let after = read(dir.path(), "camera.md");
    let diff: Vec<usize> = (0..CAMERA.len())
        .filter(|&i| after.as_bytes()[i] != CAMERA.as_bytes()[i])
        .collect();
    assert_eq!((after.len(), diff.len()), (CAMERA.len(), 1));
    cli(dir.path(), &["check", "camera", "3", "--off"]);
    assert_eq!(read(dir.path(), "camera.md"), CAMERA);
    let bad = cli(dir.path(), &["check", "camera", "9", "--json"]);
    assert_eq!(bad.json()["error"]["code"], "invalid");
}

#[test]
fn a_file_changed_after_loading_is_a_conflict() {
    let dir = folder();
    let store = FolderStore::open(dir.path()).unwrap();
    let loaded = store::load(&store).unwrap();
    // Another device rewrites the file (different length, so a new stamp).
    std::fs::write(
        dir.path().join("camera.md"),
        CAMERA.replace("keep me", "changed elsewhere"),
    )
    .unwrap();
    let ctx = Ctx {
        store: &store,
        loaded: &loaded,
        now: now(),
        zh: false,
    };
    assert_eq!(change::done(&ctx, "camera").unwrap_err().code, "conflict");
    assert_eq!(
        change::check(&ctx, "camera", 1, true).unwrap_err().code,
        "conflict"
    );
    assert!(read(dir.path(), "camera.md").contains("changed elsewhere"));
}

#[test]
fn pin_and_unpin() {
    let dir = folder();
    let r = cli(dir.path(), &["pin", "meeting", "--json"]).json();
    assert_eq!(r["data"]["tip"]["pinned"], true);
    assert!(read(dir.path(), "meeting.md").contains("\npinned: true\n"));
    let list = cli(dir.path(), &["list", "--json"]).json();
    let ids: Vec<&str> = list["data"]["tips"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        ids,
        vec!["camera", "meeting"],
        "pinned right after the next tip"
    );
    assert!(cli(dir.path(), &["pin", "meeting"])
        .out
        .starts_with("already pinned"));
    let before = read(dir.path(), "meeting.md");
    cli(dir.path(), &["unpin", "meeting"]);
    assert_eq!(
        read(dir.path(), "meeting.md"),
        before.replace("pinned: true\n", "")
    );
}

#[test]
fn stage_moves_columns_and_todo_restores_the_file() {
    let dir = folder();
    let r = cli(dir.path(), &["stage", "camera", "doing", "--json"]).json();
    assert_eq!(r["data"]["tip"]["stage"], "doing");
    assert!(read(dir.path(), "camera.md").contains("\nstage: doing\n"));
    let list = cli(dir.path(), &["list", "--stage", "doing", "--json"]).json();
    let tips = list["data"]["tips"].as_array().unwrap();
    assert_eq!(tips.len(), 1);
    assert_eq!(tips[0]["id"], "camera");
    let show = cli(dir.path(), &["show", "meeting", "--json"]).json();
    assert_eq!(show["data"]["tip"]["stage"], "todo", "always present");
    assert!(cli(dir.path(), &["stage", "camera", "Doing"])
        .out
        .starts_with("already doing"));
    // Done keeps the column; back to todo gives the original bytes.
    cli(dir.path(), &["done", "camera"]);
    assert!(read(dir.path(), "camera.md").contains("\nstage: doing\n"));
    cli(dir.path(), &["reopen", "camera"]);
    cli(dir.path(), &["stage", "camera", "todo"]);
    assert_eq!(read(dir.path(), "camera.md"), CAMERA);
    let bad = cli(dir.path(), &["stage", "camera", "done", "--json"]);
    assert_eq!(bad.code, EXIT_USAGE);
    assert_eq!(bad.json()["error"]["code"], "usage");
}

#[test]
fn delete_moves_to_the_trash_and_restore_is_byte_identical() {
    let dir = folder();
    let d = cli(dir.path(), &["delete", "camera", "--json"]).json();
    assert_eq!(d["data"]["trash"], "camera.md");
    assert!(!dir.path().join("camera.md").exists());
    assert_eq!(read(dir.path(), ".trash/camera.md"), CAMERA);
    // Never listed as a task, by any command.
    let list = cli(dir.path(), &["list", "--status", "all", "--json"]).json();
    let ids: Vec<&str> = list["data"]["tips"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, vec!["meeting"]);
    assert_eq!(
        cli(dir.path(), &["show", "camera", "--json"]).json()["error"]["code"],
        "not_found"
    );
    let trash = cli(dir.path(), &["trash", "--json"]).json();
    assert_eq!(trash["data"]["items"][0]["name"], "camera.md");
    assert_eq!(trash["data"]["items"][0]["title"], "Submit camera-ready");
    assert!(trash["data"]["items"][0]["deleted_at"].is_string());
    // `.md` may be left off.
    let r = cli(dir.path(), &["restore", "camera", "--json"]).json();
    assert_eq!(r["data"]["path"], "camera.md");
    assert_eq!(r["data"]["tip"]["id"], "camera");
    assert_eq!(read(dir.path(), "camera.md"), CAMERA);
    let again = cli(dir.path(), &["restore", "camera", "--json"]);
    assert_eq!(again.code, EXIT_FAILURE);
    assert_eq!(again.json()["error"]["code"], "not_found");
    assert_eq!(cli(dir.path(), &["trash"]).out.trim(), "the trash is empty");
}

#[test]
fn restore_onto_a_taken_name_and_empty_the_trash() {
    let dir = folder();
    cli(dir.path(), &["delete", "camera"]);
    std::fs::write(
        dir.path().join("camera.md"),
        "---\ntitle: New camera\n---\n",
    )
    .unwrap();
    let r = cli(dir.path(), &["restore", "camera.md", "--json"]).json();
    assert_eq!(r["data"]["path"], "camera-2.md");
    assert_eq!(read(dir.path(), "camera-2.md"), CAMERA);
    cli(dir.path(), &["delete", "camera"]);
    cli(dir.path(), &["delete", "meeting"]);
    let e = cli(dir.path(), &["trash", "--empty", "--json"]).json();
    assert_eq!(e["data"]["removed"], 2);
    assert!(
        cli(dir.path(), &["trash", "--json"]).json()["data"]["items"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}
