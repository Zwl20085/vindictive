//! Timing harness for the board's hot paths on large folders. Ignored by
//! default; run in release for meaningful numbers:
//!
//! ```text
//! cargo test --release --lib app::perf -- --ignored --nocapture --test-threads 1
//! ```
//!
//! Everything runs in temp dirs. The Tauri side (event emit, IPC) is
//! replaced by what it costs in Rust: building the `BoardState` and
//! serialising it to JSON, once for the event and once for the reply.

use std::path::Path;
use std::time::{Duration, Instant};

use super::board::Board;
use super::notify;
use super::settings::Settings;
use super::state::{now, AppState};
use super::storage::Storage;
use super::undo::{self, UndoKind};

const SIZES: [usize; 2] = [2_000, 10_000];
const RUNS: usize = 7;

/// One generated tip file: varied kinds, dates, tags, a body with a
/// checklist, and a key the app does not know.
pub(crate) fn tip_text(n: usize) -> String {
    let kind = ["task", "deadline", "note", "reading", "event"][n % 5];
    let priority = ["low", "normal", "high"][n % 3];
    let day = 1 + n % 28;
    let month = 1 + (n / 28) % 12;
    let due = match n % 4 {
        0 => String::new(),
        1 => format!("due: 2026-{month:02}-{day:02}\n"),
        2 => format!("due: 2026-{month:02}-{day:02} 14:30\nremind: [-1h]\n"),
        _ => format!("due: 2027-{month:02}-{day:02}\n"),
    };
    let status = if n.is_multiple_of(7) {
        "status: done\n"
    } else {
        ""
    };
    let pinned = if n.is_multiple_of(97) {
        "pinned: true\n"
    } else {
        ""
    };
    format!(
        "---\ntitle: Generated task number {n}\nkind: {kind}\npriority: {priority}\n{due}{status}{pinned}\
         tags: [lab, t{}]\nlocation: Room {}\nobsidian_id: {n}\n---\n\n\
         Notes for task {n}, written so the body is not trivially short.\n\n\
         - [ ] first step\n- [x] second step\n- [ ] third step\n",
        n % 13,
        n % 50
    )
}

pub(crate) fn seed(dir: &Path, count: usize) {
    for n in 0..count {
        std::fs::write(dir.join(format!("task-{n:05}.md")), tip_text(n)).unwrap();
    }
}

fn median(mut samples: Vec<Duration>) -> Duration {
    samples.sort();
    samples[samples.len() / 2]
}

fn time<T>(mut f: impl FnMut() -> T) -> Duration {
    let samples = (0..RUNS)
        .map(|_| {
            let start = Instant::now();
            std::hint::black_box(f());
            start.elapsed()
        })
        .collect();
    median(samples)
}

fn report(size: usize, what: &str, d: Duration) {
    println!(
        "PERF n={size:>5} {what:<34} {:>9.2} ms",
        d.as_secs_f64() * 1e3
    );
}

fn state_in(folder: &Path, data: &Path) -> AppState {
    let state = AppState::load(Storage::new(data.to_path_buf()));
    let settings = Settings {
        folder: folder.display().to_string(),
        ..Default::default()
    };
    state.with(|i| i.settings = settings);
    state
}

/// The work `mark_done` does around the file write, minus Tauri.
fn mark_done(state: &AppState, id: &str) {
    let store = state.store().unwrap();
    let tip = state.tip(id).unwrap();
    let done = tip.complete(now()).unwrap();
    let text = done.to_markdown().unwrap();
    // Over the file, as `save_tip_undoable` writes: only changed keys move.
    let (stamp, entry) =
        undo::write_tip_file(&store, &done, &text, true, Some(UndoKind::Done)).unwrap();
    if let Some(entry) = entry {
        state.with(|i| i.undo.push(entry));
    }
    let saved = super::super::core::tip::Tip {
        sha: Some(stamp),
        ..done
    };
    state.update_board(move |b| b.upsert(saved));
    // `emit` (event) and the command's reply each build and send a state.
    let emitted = serde_json::to_string(&state.snapshot()).unwrap();
    let replied = serde_json::to_string(&state.snapshot()).unwrap();
    std::hint::black_box((emitted, replied));
}

/// Undo the done above, so every timed run writes the same change.
fn reopen_file(state: &AppState, id: &str) {
    let store = state.store().unwrap();
    let tip = state.tip(id).unwrap();
    let open = tip.reopen();
    let text = open.to_markdown().unwrap();
    let (stamp, _) = undo::write_tip_file(&store, &open, &text, true, None).unwrap();
    let saved = super::super::core::tip::Tip {
        sha: Some(stamp),
        ..open
    };
    state.update_board(move |b| b.upsert(saved));
}

fn bench_size(size: usize) {
    let folder = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    seed(folder.path(), size);

    let cold = time(|| {
        let fresh = tempfile::tempdir().unwrap();
        let state = state_in(folder.path(), fresh.path());
        state.sync_inner().unwrap()
    });
    report(size, "cold scan (empty cache)", cold);

    let state = state_in(folder.path(), data.path());
    state.sync_inner().unwrap();
    // As the scheduler's tick does right after its scan.
    state.flush_cache();
    report(size, "quiet rescan", time(|| state.sync_inner().unwrap()));

    let warm = time(|| {
        let s = state_in(folder.path(), data.path());
        s.sync_inner().unwrap()
    });
    report(size, "warm start (cache) + first scan", warm);

    let target = folder.path().join("task-00001.md");
    let mut flip = 0u32;
    let external = time(|| {
        flip += 1;
        let text = tip_text(1).replace("first step", &format!("step v{flip:04}"));
        std::fs::write(&target, text).unwrap();
        let file = std::fs::File::options().write(true).open(&target).unwrap();
        file.set_modified(std::time::SystemTime::now() + Duration::from_secs(flip as u64))
            .unwrap();
        drop(file);
        state.sync_inner().unwrap()
    });
    report(size, "rescan after one external edit", external);

    let write = time(|| {
        mark_done(&state, "task-00002");
        reopen_file(&state, "task-00002");
    });
    report(size, "done + reopen end to end (2 writes)", write);

    let original = tip_text(2);
    let parsed = super::super::core::tip::Tip::parse("t.md", None, &original).unwrap();
    let done = parsed.complete(now()).unwrap();
    report(
        size,
        "render one done tip over its file",
        time(|| done.render_over(&original).unwrap()),
    );
    report(
        size,
        "render one done tip canonically",
        time(|| done.to_markdown().unwrap()),
    );
    report(size, "snapshot only", time(|| state.snapshot()));
    report(
        size,
        "serialise board tips only",
        time(|| state.with(|i| serde_json::to_string(&i.board.tips).unwrap())),
    );
    report(
        size,
        "snapshot + serialise",
        time(|| serde_json::to_string(&state.snapshot()).unwrap()),
    );
    report(
        size,
        "save cache",
        time(|| {
            state.with(|i| i.cache_dirty = true);
            state.flush_cache()
        }),
    );
    report(
        size,
        "upsert one tip",
        time(|| {
            let tip = state.tip("task-00003").unwrap();
            state.update_board(|b| b.upsert(tip))
        }),
    );
    let at = now();
    report(
        size,
        "reminder check (tick)",
        time(|| state.with(|i| notify::due_reminders(&i.board.tips, &i.fired, at))),
    );
    let board: Board = state.board();
    let removed: Vec<String> = board.tips.iter().map(|t| t.path.clone()).collect();
    let samples = (0..RUNS)
        .map(|_| {
            let copy = board.clone();
            let start = Instant::now();
            std::hint::black_box(copy.apply(Vec::new(), &removed));
            start.elapsed()
        })
        .collect();
    report(size, "apply: remove all", median(samples));
}

#[test]
#[ignore = "timing harness; run with --ignored --nocapture in release"]
fn perf_board_paths() {
    for size in SIZES {
        bench_size(size);
    }
}
