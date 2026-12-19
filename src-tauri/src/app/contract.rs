//! Pins the JSON the frontend receives over IPC. Each value is serialised
//! exactly as a Tauri command returns it and compared with
//! `tests/fixtures/ipc-contract.json`, which the TypeScript tests
//! (`src/mock/contract.test.ts`) load too: a renamed or new key fails here
//! until the fixture is updated, and then fails there until `types.ts` and the
//! browser mock agree. Regenerate with `UPDATE_IPC_FIXTURE=1 cargo test contract`.

use chrono::NaiveDateTime;
use serde_json::{json, Value};

use super::settings::Settings;
use super::state::BoardState;
use super::undo::{UndoKind, UndoReply};
use crate::core::tip::Tip;
use crate::sync::trash::TrashItem;

const FIXTURE: &str = include_str!("../../tests/fixtures/ipc-contract.json");
const FIXTURE_PATH: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/tests/fixtures/ipc-contract.json"
);

const TIP_TEXT: &str = "---
title: Submit camera-ready
kind: deadline
priority: high
due: 2026-12-20 17:00
remind: [-1d]
tags: [ecce, paper]
pinned: true
stage: doing
order: 2.5
project: thesis
id: 20240101
---
Upload the PDF.

- [x] Fix Fig. 4
- [ ] Upload
";

fn at(text: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M").unwrap()
}

fn open_tip() -> Tip {
    Tip::parse(
        "2026-12-18-camera-ready.md",
        Some("stamp-1".into()),
        TIP_TEXT,
    )
    .unwrap()
}

/// A done task with no stage key: `stage` must still be in the JSON.
fn done_tip() -> Tip {
    let text = "---\ntitle: Book the room\n---\n";
    Tip::parse("book-the-room.md", Some("stamp-2".into()), text)
        .unwrap()
        .complete(at("2026-12-17 09:30"))
        .unwrap()
}

fn board() -> BoardState {
    BoardState {
        tips: vec![open_tip(), done_tip()],
        next_up: Some("2026-12-18-camera-ready".into()),
        last_sync: Some(at("2026-12-18 10:00")),
        sync_error: None,
        settings: Settings {
            folder: "C:\\Users\\me\\OneDrive\\Tasks".into(),
            ..Settings::default()
        },
        now: at("2026-12-18 10:05"),
        can_undo: true,
    }
}

fn actual() -> Value {
    let reply = |undone, error: Option<&str>| UndoReply {
        state: BoardState {
            can_undo: false,
            ..board()
        },
        undone,
        error: error.map(str::to_string),
    };
    let trash = TrashItem {
        name: "old-note.md".into(),
        title: "Old note".into(),
        deleted_at: at("2026-12-18 09:00"),
    };
    json!({
        "board": board(),
        "undo_done": reply(Some(UndoKind::Stage), None),
        "undo_nothing": reply(None, None),
        "undo_refused": reply(None, Some(super::undo::CHANGED_SINCE)),
        "trash": [trash],
        "empty_trash": 3usize,
        "settings": Settings::default(),
    })
}

#[test]
fn ipc_json_matches_the_shared_fixture() {
    let actual = actual();
    if std::env::var_os("UPDATE_IPC_FIXTURE").is_some() {
        let text = serde_json::to_string_pretty(&actual).unwrap() + "\n";
        std::fs::write(FIXTURE_PATH, text).unwrap();
        return;
    }
    let expected: Value = serde_json::from_str(FIXTURE).expect("fixture is JSON");
    assert_eq!(
        actual,
        expected,
        "IPC JSON changed; if on purpose, regenerate the fixture and update types.ts and the mock:\n{}",
        serde_json::to_string_pretty(&actual).unwrap()
    );
}

#[test]
fn contract_points_the_frontend_relies_on() {
    let v = actual();
    let tip = &v["board"]["tips"][0];
    let done = &v["board"]["tips"][1];
    // Stage is always present, `todo` included.
    assert_eq!(tip["stage"], "doing");
    assert_eq!(done["stage"], "todo");
    // Timestamps: `_at` values are naive ISO without a zone; `done_at` is the frontmatter form.
    assert_eq!(tip["due_at"], "2026-12-20T17:00:00");
    assert_eq!(v["trash"][0]["deleted_at"], "2026-12-18T09:00:00");
    assert_eq!(done["done_at"], "2026-12-17 09:30");
    // A refused undo: `undone` null and `error` set; nothing to undo: no `error` key.
    assert_eq!(v["undo_refused"]["undone"], Value::Null);
    assert!(v["undo_refused"]["error"].is_string());
    assert!(v["undo_nothing"].get("error").is_none());
    assert_eq!(v["empty_trash"], 3);
}
