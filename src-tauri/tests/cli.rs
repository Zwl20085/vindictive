//! The built `vindictive-cli` binary as an agent calls it: arguments in,
//! one JSON line out through a pipe, the exit code back.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde_json::Value;

fn seeded() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let examples = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/tips");
    for entry in std::fs::read_dir(examples).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().and_then(|e| e.to_str()) == Some("md") {
            std::fs::copy(&path, dir.path().join(path.file_name().unwrap())).unwrap();
        }
    }
    dir
}

/// Exit code and the parsed single line of stdout.
fn vindictive(dir: &Path, args: &[&str], stdin: &str) -> (i32, Value) {
    use std::io::Write;
    let mut child = Command::new(env!("CARGO_BIN_EXE_vindictive-cli"))
        .args(args)
        .arg("--json")
        .env("VINDICTIVE_TIPS_DIR", dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(stdin.as_bytes())
        .unwrap();
    let out = child.wait_with_output().unwrap();
    let text = String::from_utf8(out.stdout).unwrap();
    assert_eq!(text.lines().count(), 1, "one JSON line: {text:?}");
    (
        out.status.code().unwrap(),
        serde_json::from_str(&text).unwrap(),
    )
}

#[test]
fn an_agent_session_through_pipes() {
    let dir = seeded();
    let (code, path) = vindictive(dir.path(), &["path"], "");
    assert_eq!((code, &path["data"]["source"]), (0, &Value::from("env")));

    let (code, added) = vindictive(
        dir.path(),
        &["add", "Check inverter logs #lab !high", "--body", "-"],
        "- [ ] read the log\n- [ ] file a bug\n",
    );
    assert_eq!(code, 0, "{added}");
    let id = added["data"]["tip"]["id"].as_str().unwrap().to_string();

    let (_, list) = vindictive(dir.path(), &["list"], "");
    let tips = list["data"]["tips"].as_array().unwrap();
    assert!(tips.len() >= 8, "{list}");
    assert!(tips.iter().any(|t| t["id"] == id.as_str()));
    assert_eq!(tips.iter().filter(|t| t["next"] == true).count(), 1);

    let (code, checked) = vindictive(dir.path(), &["check", &id, "1"], "");
    assert_eq!(code, 0);
    assert_eq!(checked["data"]["tip"]["checklist"]["done"], 1);
    let (code, done) = vindictive(dir.path(), &["done", &id], "");
    assert_eq!(
        (code, &done["data"]["tip"]["status"]),
        (0, &Value::from("done"))
    );
    let (_, finished) = vindictive(dir.path(), &["list", "--status", "done"], "");
    assert!(finished["data"]["tips"]
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t["id"] == id.as_str()));

    let (code, err) = vindictive(dir.path(), &["show", "no-such-tip"], "");
    assert_eq!((code, &err["ok"]), (1, &Value::from(false)));
    let (code, err) = vindictive(dir.path(), &["snooze", &id], "");
    assert_eq!((code, &err["error"]["code"]), (2, &Value::from("usage")));
}

#[test]
fn delete_and_restore_through_the_binary_keep_the_bytes() {
    let dir = seeded();
    let file = dir.path().join("group-meeting.md");
    let before = std::fs::read(&file).unwrap();
    let (code, stage) = vindictive(dir.path(), &["stage", "group-meeting", "blocked"], "");
    assert_eq!(
        (code, &stage["data"]["tip"]["stage"]),
        (0, &Value::from("blocked"))
    );
    let (_, staged) = vindictive(dir.path(), &["stage", "group-meeting", "todo"], "");
    assert_eq!(staged["data"]["tip"]["stage"], "todo");
    let after_stage = std::fs::read(&file).unwrap();

    let (code, deleted) = vindictive(dir.path(), &["delete", "group-meeting"], "");
    assert_eq!(code, 0, "{deleted}");
    assert!(!file.exists());
    let (_, list) = vindictive(dir.path(), &["list", "--status", "all"], "");
    assert!(!list["data"]["tips"]
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t["id"] == "group-meeting"));
    let (_, trash) = vindictive(dir.path(), &["trash"], "");
    let name = trash["data"]["items"][0]["name"]
        .as_str()
        .unwrap()
        .to_string();
    let (code, restored) = vindictive(dir.path(), &["restore", &name], "");
    assert_eq!(
        (code, &restored["data"]["path"]),
        (0, &Value::from("group-meeting.md"))
    );
    assert_eq!(std::fs::read(&file).unwrap(), after_stage);
    assert!(!before.is_empty());
}

#[test]
fn agent_additions_through_the_binary() {
    let dir = seeded();
    let (code, summary) = vindictive(dir.path(), &["summary"], "");
    assert_eq!(code, 0, "{summary}");
    for key in [
        "overdue",
        "due_today",
        "upcoming_7d",
        "inbox",
        "pinned",
        "done_today",
    ] {
        assert!(summary["data"][key].is_u64(), "{key}: {summary}");
    }
    let (_, list) = vindictive(dir.path(), &["list"], "");
    assert_eq!(summary["data"]["next"]["id"], list["data"]["next"]);

    let (_, limited) = vindictive(dir.path(), &["list", "--sort", "due", "--limit", "2"], "");
    assert_eq!(limited["data"]["tips"].as_array().unwrap().len(), 2);
    assert_eq!(
        limited["data"]["total"],
        list["data"]["tips"].as_array().unwrap().len()
    );

    let (code, added) = vindictive(
        dir.path(),
        &["add", "Notes from stdin", "--stdin"],
        "- [ ] one\n",
    );
    assert_eq!(code, 0, "{added}");
    let id = added["data"]["tip"]["id"].as_str().unwrap().to_string();
    assert_eq!(added["data"]["tip"]["checklist"]["total"], 1);

    let (code, batch) = vindictive(
        dir.path(),
        &["done", &id, "group-meeting", "no-such-tip"],
        "",
    );
    assert_eq!(code, 1, "{batch}");
    assert_eq!(batch["error"]["code"], "partial");
    assert_eq!(batch["data"]["succeeded"], 2);
    assert_eq!(batch["data"]["results"][2]["error"]["code"], "not_found");
    let (code, batch) = vindictive(dir.path(), &["delete", &id, "group-meeting"], "");
    assert_eq!((code, &batch["ok"]), (0, &Value::from(true)), "{batch}");
}
