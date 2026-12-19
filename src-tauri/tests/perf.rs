//! Start-to-exit time of the `vindictive-cli` binary on large folders, as
//! an agent sees it. Ignored by default; run in release:
//!
//! ```text
//! cargo test --release --test perf -- --ignored --nocapture
//! ```

use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const SIZES: [usize; 2] = [2_000, 10_000];
const RUNS: usize = 5;

fn tip_text(n: usize) -> String {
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
    format!(
        "---\ntitle: Generated task number {n}\nkind: {kind}\npriority: {priority}\n{due}{status}\
         tags: [lab, t{}]\nlocation: Room {}\nobsidian_id: {n}\n---\n\n\
         Notes for task {n}.\n\n- [ ] first step\n- [x] second step\n",
        n % 13,
        n % 50
    )
}

fn run(dir: &Path, args: &[&str]) -> Duration {
    let start = Instant::now();
    // PERF_CLI_BIN times another build (say, the last release) on the same folders.
    let bin = std::env::var("PERF_CLI_BIN")
        .unwrap_or_else(|_| env!("CARGO_BIN_EXE_vindictive-cli").to_string());
    let out = Command::new(bin)
        .args(args)
        .arg("--json")
        .env("VINDICTIVE_TIPS_DIR", dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .unwrap();
    let took = start.elapsed();
    assert!(out.status.success(), "{args:?}: {out:?}");
    took
}

fn median(dir: &Path, args: &[&str]) -> Duration {
    let mut samples: Vec<Duration> = (0..RUNS).map(|_| run(dir, args)).collect();
    samples.sort();
    samples[RUNS / 2]
}

#[test]
#[ignore = "timing harness; run with --ignored --nocapture in release"]
fn perf_cli_start_to_exit() {
    for size in SIZES {
        let dir = tempfile::tempdir().unwrap();
        for n in 0..size {
            std::fs::write(dir.path().join(format!("task-{n:05}.md")), tip_text(n)).unwrap();
        }
        let mut commands: Vec<&[&str]> = vec![&["list"], &["next"]];
        if std::env::var("PERF_NEW_COMMANDS").is_ok() {
            commands.push(&["summary"]);
        }
        for args in commands {
            let d = median(dir.path(), args);
            println!(
                "PERF n={size:>5} cli {:<28} {:>9.2} ms",
                args.join(" "),
                d.as_secs_f64() * 1e3
            );
        }
    }
}
