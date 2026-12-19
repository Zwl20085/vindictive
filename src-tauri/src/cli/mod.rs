//! `vindictive <command>`: a command-line front end to the same tips folder
//! the board shows, for scripts and AI agents. See `docs/CLI.md`.
//!
//! The CLI never talks to the running app: it changes files through the
//! folder store's conflict-safe writes, and the board sees the change on its
//! next scan. It is its own console binary (`src/bin/vindictive-cli.rs`):
//! the board's exe is a GUI program, whose output and exit code Windows
//! shells do not reliably wait for or capture.

pub mod args;
mod batch;
mod change;
pub mod dir;
mod query;
mod store;
mod summary;
mod view;

#[cfg(test)]
mod agent_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod write_tests;

use std::ffi::OsString;
use std::io::{Read, Write};

use chrono::{Local, NaiveDateTime, Timelike};
use clap::error::ErrorKind;
use clap::Parser;
use serde_json::json;

use args::{Cli, Command, FieldArgs};
use change::Ctx;
use dir::{absolute, Inputs};
use store::CliError;

use crate::app::settings::Language;
use crate::sync::folder::FolderStore;

/// What a command produced: the JSON `data` and the human text.
#[derive(Debug)]
pub struct Outcome {
    pub data: serde_json::Value,
    pub text: String,
}

pub const EXIT_OK: i32 = 0;
pub const EXIT_FAILURE: i32 = 1;
pub const EXIT_USAGE: i32 = 2;

/// Entry point of `vindictive-cli`: run with the real stdio and return the
/// exit code.
pub fn main(args: Vec<OsString>) -> i32 {
    let stdout = std::io::stdout();
    let stderr = std::io::stderr();
    let mut stdin = || {
        let mut text = String::new();
        std::io::stdin().read_to_string(&mut text).map(|_| text)
    };
    let code = run(
        args,
        &mut stdout.lock(),
        &mut stderr.lock(),
        &mut stdin,
        &Inputs::from_system,
    );
    let _ = std::io::stdout().flush();
    code
}

/// Parse `args`, run the command, print the result; returns the exit code.
/// `stdin` reads `--body -`; `inputs` gathers the folder choice.
pub fn run(
    args: Vec<OsString>,
    out: &mut dyn Write,
    err: &mut dyn Write,
    stdin: &mut dyn FnMut() -> std::io::Result<String>,
    inputs: &dyn Fn(Option<std::path::PathBuf>) -> Inputs,
) -> i32 {
    let json = args.iter().skip(1).any(|a| a == "--json");
    let cli = match Cli::try_parse_from(&args) {
        Ok(cli) => cli,
        Err(e) if matches!(e.kind(), ErrorKind::DisplayHelp | ErrorKind::DisplayVersion) => {
            let _ = write!(out, "{e}");
            return EXIT_OK;
        }
        Err(e) if json => {
            let message = usage_message(&e.render().to_string());
            return report(Err(CliError::new("usage", message)), true, out, err);
        }
        Err(e) => {
            let _ = write!(err, "{}", e.render());
            return EXIT_USAGE;
        }
    };
    let result = execute(cli.command, cli.dir, stdin, inputs);
    report(result, json, out, err)
}

/// clap's error text on one line, without the `Usage:` block and hints.
fn usage_message(rendered: &str) -> String {
    rendered
        .lines()
        .take_while(|l| !l.starts_with("Usage:") && !l.starts_with("For more information"))
        .map(|l| l.trim().trim_start_matches("error: "))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// The JSON envelope, `ok` first.
#[derive(serde::Serialize)]
struct Envelope<'a> {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<&'a serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<ErrorBody<'a>>,
}

#[derive(serde::Serialize)]
struct ErrorBody<'a> {
    code: &'a str,
    message: &'a str,
    #[serde(skip_serializing_if = "<[String]>::is_empty")]
    candidates: &'a [String],
}

fn report(
    result: Result<Outcome, CliError>,
    json: bool,
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> i32 {
    let (envelope, code) = envelope(&result);
    let _ = match (&result, json) {
        (_, true) => writeln!(
            out,
            "{}",
            serde_json::to_string(&envelope).unwrap_or_else(|_| r#"{"ok":false}"#.into())
        ),
        (Ok(o), false) => writeln!(out, "{}", o.text),
        (Err(e), false) => {
            if let Some(lines) = e.partial.as_ref().map(|p| &p.1).filter(|t| !t.is_empty()) {
                let _ = writeln!(out, "{lines}");
            }
            writeln!(err, "error: {}", e.message)
        }
    };
    code
}

/// The JSON envelope for `result` and the exit code. A failure that still
/// has results (several ids, some failed) carries them as `data`.
fn envelope(result: &Result<Outcome, CliError>) -> (Envelope<'_>, i32) {
    match result {
        Ok(o) => {
            let envelope = Envelope {
                ok: true,
                data: Some(&o.data),
                error: None,
            };
            (envelope, EXIT_OK)
        }
        Err(e) => {
            let error = ErrorBody {
                code: e.code,
                message: &e.message,
                candidates: &e.candidates,
            };
            let envelope = Envelope {
                ok: false,
                data: e.partial.as_ref().map(|p| &p.0),
                error: Some(error),
            };
            let code = if e.is_usage() {
                EXIT_USAGE
            } else {
                EXIT_FAILURE
            };
            (envelope, code)
        }
    }
}

fn now() -> NaiveDateTime {
    let now = Local::now().naive_local();
    now.with_nanosecond(0).unwrap_or(now)
}

fn execute(
    command: Command,
    flag: Option<std::path::PathBuf>,
    stdin: &mut dyn FnMut() -> std::io::Result<String>,
    inputs: &dyn Fn(Option<std::path::PathBuf>) -> Inputs,
) -> Result<Outcome, CliError> {
    let inputs = inputs(flag);
    let (folder, source) = dir::choose(&inputs).ok_or_else(|| {
        CliError::new(
            "no_folder",
            "no tips folder: pass --dir or set VINDICTIVE_TIPS_DIR",
        )
    })?;
    let folder = absolute(&folder);
    if let Command::Path = command {
        return Ok(path_outcome(&folder, source));
    }
    let store = FolderStore::open(&folder)?;
    let loaded = store::load(&store)?;
    let ctx = Ctx {
        store: &store,
        loaded: &loaded,
        now: now(),
        zh: dir::app_settings().language == Language::Zh,
    };
    dispatch(command, &ctx, stdin)
}

/// Run a command that works on the loaded tips.
fn dispatch(
    command: Command,
    ctx: &Ctx,
    stdin: &mut dyn FnMut() -> std::io::Result<String>,
) -> Result<Outcome, CliError> {
    let (loaded, now) = (ctx.loaded, ctx.now);
    match command {
        Command::List(a) => query::list(loaded, &a, now),
        Command::Next => Ok(query::next(loaded, now)),
        Command::Summary => Ok(summary::summary(loaded, now)),
        Command::Show { id } => query::show(loaded, &id, now),
        Command::Add(mut a) => {
            if a.stdin {
                a.fields.body = Some("-".into());
            }
            a.fields = read_body(a.fields, stdin)?;
            change::add(ctx, &a)
        }
        Command::Edit(mut a) => {
            a.fields = read_body(a.fields, stdin)?;
            change::edit(ctx, &a)
        }
        Command::Done(a) => batch::run(ctx, &a.ids, change::done),
        Command::Reopen(a) => batch::run(ctx, &a.ids, change::reopen),
        Command::Snooze { id, when } => change::snooze(ctx, &id, &when),
        Command::Delete(a) => batch::run(ctx, &a.ids, change::delete),
        Command::Trash { empty: false } => change::trash_list(ctx),
        Command::Trash { empty: true } => change::trash_empty(ctx),
        Command::Restore { name } => change::restore(ctx, &name),
        Command::Check { id, n, off } => change::check(ctx, &id, n, !off),
        Command::Pin { id } => change::pin(ctx, &id, true),
        Command::Unpin { id } => change::pin(ctx, &id, false),
        Command::Stage { id, stage } => change::stage(ctx, &id, stage),
        // Answered before the folder is opened, in `execute`.
        Command::Path => Err(CliError::new("usage", "path needs no tips folder")),
    }
}

fn path_outcome(folder: &std::path::Path, source: dir::Source) -> Outcome {
    Outcome {
        text: folder.display().to_string(),
        data: json!({ "path": folder, "source": source, "exists": folder.is_dir() }),
    }
}

/// `--body -` reads the body from stdin.
fn read_body(
    fields: FieldArgs,
    stdin: &mut dyn FnMut() -> std::io::Result<String>,
) -> Result<FieldArgs, CliError> {
    match fields.body.as_deref() {
        Some("-") => {
            let body =
                stdin().map_err(|e| CliError::new("io", format!("cannot read stdin: {e}")))?;
            Ok(FieldArgs {
                body: Some(body),
                ..fields
            })
        }
        _ => Ok(fields),
    }
}
