//! What CLI writes do to hand-written files: only the keys that changed
//! move, in the file's own text, and a repeating task that cannot roll is
//! refused without touching the file.

use super::tests::{cli, read};
use super::EXIT_USAGE;

/// A hand-written file: BOM, CRLF, a comment, a trailing comment, odd
/// spellings and an unknown key out of order.
const MEETING: &str = "\u{feff}---\r\n# weekly sync\r\ntitle: Group meeting   # weekly\r\nkind: Event\r\ndue: 2026-10-05 10:00\r\nremind: [-30m, 2026-10-05 09:00]\r\nrepeat: weekly on mon at 10:00\r\nversion: 1.10\r\ncolor: 0x1F\r\nzeta: keep\r\n---\r\n\r\nAgenda\r\n";

#[test]
fn done_on_a_hand_written_repeating_task_changes_only_its_dates() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("meeting.md"), MEETING).unwrap();
    let r = cli(dir.path(), &["done", "meeting", "--json"]);
    assert_eq!(r.code, 0, "{}", r.out);
    let tip = &r.json()["data"]["tip"];
    let done_at = tip["done_at"].as_str().unwrap().to_string();
    // The next Monday after today, at 10:00; the reminder keeps its 09:00.
    let due = tip["due"].as_str().unwrap().to_string();
    assert!(
        due.ends_with(" 10:00") && due.as_str() > "2026-10-05",
        "{due}"
    );
    let day = &due[..10];
    let want = MEETING
        .replace("due: 2026-10-05 10:00", &format!("due: {due}"))
        .replace(
            "remind: [-30m, 2026-10-05 09:00]\r\n",
            &format!("remind:\r\n- -30m\r\n- {day} 09:00\r\n"),
        )
        .replace(
            "zeta: keep\r\n---",
            &format!("zeta: keep\r\ndone_at: {done_at}\r\n---"),
        );
    assert_eq!(read(dir.path(), "meeting.md"), want);
}

#[test]
fn done_on_a_repeating_task_with_an_unreadable_due_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let text = "---\ntitle: R\ndue: next friday\nremind:\n- 2026-10-05 09:30\n- someday\nrepeat: daily at 10:00\n---\n";
    std::fs::write(dir.path().join("r.md"), text).unwrap();
    let r = cli(dir.path(), &["done", "r", "--json"]);
    assert_eq!(r.code, EXIT_USAGE, "{}", r.out);
    let e = r.json();
    assert_eq!(e["error"]["code"], "invalid");
    assert!(
        e["error"]["message"]
            .as_str()
            .unwrap()
            .contains("next friday"),
        "{e}"
    );
    assert_eq!(read(dir.path(), "r.md"), text, "file untouched");
}

#[test]
fn edit_and_pin_leave_every_other_line_alone() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("meeting.md"), MEETING).unwrap();
    assert_eq!(cli(dir.path(), &["pin", "meeting"]).code, 0);
    let pinned = MEETING.replace("zeta: keep\r\n---", "zeta: keep\r\npinned: true\r\n---");
    assert_eq!(read(dir.path(), "meeting.md"), pinned);
    assert_eq!(cli(dir.path(), &["unpin", "meeting"]).code, 0);
    assert_eq!(read(dir.path(), "meeting.md"), MEETING, "byte-identical");
    let r = cli(dir.path(), &["edit", "meeting", "--location", "Room 4"]);
    assert_eq!(r.code, 0, "{}", r.out);
    let located = MEETING.replace("zeta: keep\r\n---", "zeta: keep\r\nlocation: Room 4\r\n---");
    assert_eq!(read(dir.path(), "meeting.md"), located);
}
