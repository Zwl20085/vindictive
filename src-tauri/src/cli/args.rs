//! Command-line grammar (clap derive). Kept free of behaviour so the help
//! text and `docs/CLI.md` can be checked against one place.

use std::path::PathBuf;

use clap::{Args, Parser, Subcommand, ValueEnum};

use crate::core::tip::{Kind, Priority, Stage};

#[derive(Debug, Parser)]
#[command(
    name = "vindictive-cli",
    version,
    about = "Read and change the tips of a Vindictive board from the command line.",
    after_help = "Ids are file names without .md, as the board uses them. See docs/CLI.md."
)]
pub struct Cli {
    /// Tips folder (overrides VINDICTIVE_TIPS_DIR and the app's settings).
    #[arg(long, global = true, value_name = "PATH")]
    pub dir: Option<PathBuf>,
    /// Print exactly one JSON object: {"ok":true,"data":..} or {"ok":false,"error":..}.
    #[arg(long, global = true)]
    pub json: bool,
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// List tips in board order; the next tip is marked NEXT.
    List(ListArgs),
    /// Show the tip the board marks as next.
    Next,
    /// Counts for the day (overdue, due today, next 7 days, inbox, pinned,
    /// done today) and the next tip.
    Summary,
    /// Show one tip with its body.
    Show { id: String },
    /// Create a tip from a quick-capture line (#tag !high @tomorrow ^place >kind).
    Add(AddArgs),
    /// Change the named fields of a tip; everything else stays as it is.
    Edit(EditArgs),
    /// Complete tips (a recurring tip moves to its next date).
    Done(Ids),
    /// Open completed tips again.
    Reopen(Ids),
    /// Hide a tip until a time: 30m, 2h, 1d, 1w, or "2026-10-15 09:00".
    Snooze { id: String, when: String },
    /// Move tips' files to the trash (.trash/ in the tips folder).
    Delete(Ids),
    /// List deleted tips, newest first; --empty deletes them for good.
    Trash {
        #[arg(long)]
        empty: bool,
    },
    /// Bring a deleted tip back, by its name in the trash (see `trash`).
    Restore { name: String },
    /// Tick (or with --off untick) the nth task-list item of the body, from 1.
    Check {
        id: String,
        n: usize,
        #[arg(long)]
        off: bool,
    },
    /// Pin a tip: it sorts right after the next tip.
    Pin { id: String },
    /// Unpin a tip.
    Unpin { id: String },
    /// Move a tip to a board column: todo, doing or blocked.
    Stage {
        id: String,
        #[arg(value_parser = parse_stage)]
        stage: Stage,
    },
    /// Print the tips folder in use.
    Path,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Default)]
pub enum StatusFilter {
    #[default]
    Open,
    Done,
    All,
}

/// One or more tip ids. With several, each is done in turn and the result
/// lists every id's outcome.
#[derive(Debug, Args)]
pub struct Ids {
    #[arg(value_name = "ID", required = true, num_args = 1..)]
    pub ids: Vec<String>,
}

/// `--due`: by the local day of the due date, as the board's views count.
#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum DueFilter {
    /// Due on an earlier day.
    Overdue,
    /// Due today (also earlier today).
    Today,
    /// Due today or in the next 7 days.
    Week,
    /// No due date.
    None,
}

/// `--sort`: the order of `list`. Ties keep board order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum, Default)]
pub enum SortKey {
    /// As the board shows them.
    #[default]
    Board,
    /// Earliest due first; tips without a due date last.
    Due,
    /// High priority first.
    Priority,
    /// By title, ignoring case.
    Title,
}

#[derive(Debug, Args)]
pub struct ListArgs {
    /// open: what the board shows (not snoozed); done; all.
    #[arg(long, value_enum, default_value_t = StatusFilter::Open)]
    pub status: StatusFilter,
    #[arg(long, value_parser = parse_kind)]
    pub kind: Option<Kind>,
    #[arg(long)]
    pub tag: Option<String>,
    /// Only tips in this board column: todo, doing or blocked.
    #[arg(long, value_parser = parse_stage)]
    pub stage: Option<Stage>,
    /// Only tips due before this date or time (YYYY-MM-DD [HH:MM]).
    #[arg(long, value_name = "DATE")]
    pub due_before: Option<String>,
    /// Case-insensitive text in the title, body, tags or location.
    #[arg(long)]
    pub search: Option<String>,
    /// Only tips due overdue (earlier days), today, week (today and the
    /// next 7 days) or none (no due date).
    #[arg(long, value_enum)]
    pub due: Option<DueFilter>,
    #[arg(long, value_enum, default_value_t = SortKey::Board)]
    pub sort: SortKey,
    /// Show at most N tips (after sorting); `total` still counts all matches.
    #[arg(long, value_name = "N", value_parser = parse_limit)]
    pub limit: Option<usize>,
}

/// Fields `add` and `edit` share. Lists are comma separated; an empty value
/// clears the field.
#[derive(Debug, Clone, Args, Default)]
pub struct FieldArgs {
    #[arg(long, value_parser = parse_kind)]
    pub kind: Option<Kind>,
    #[arg(long, value_parser = parse_priority)]
    pub priority: Option<Priority>,
    /// YYYY-MM-DD or "YYYY-MM-DD HH:MM"; "" clears it.
    #[arg(long)]
    pub due: Option<String>,
    /// Comma-separated tags; "" clears them.
    #[arg(long)]
    pub tags: Option<String>,
    /// "" clears it.
    #[arg(long)]
    pub location: Option<String>,
    /// Body text, or - to read it from stdin.
    #[arg(long)]
    pub body: Option<String>,
}

#[derive(Debug, Args)]
pub struct AddArgs {
    /// The quick-capture line, as in the capture window.
    #[arg(required = true, num_args = 1..)]
    pub line: Vec<String>,
    /// Read the body (notes) from stdin; same as --body -.
    #[arg(long, conflicts_with = "body")]
    pub stdin: bool,
    #[command(flatten)]
    pub fields: FieldArgs,
}

#[derive(Debug, Args)]
pub struct EditArgs {
    pub id: String,
    #[arg(long)]
    pub title: Option<String>,
    #[command(flatten)]
    pub fields: FieldArgs,
}

fn parse_kind(s: &str) -> Result<Kind, String> {
    match s.trim().to_ascii_lowercase().as_str() {
        "task" => Ok(Kind::Task),
        "deadline" => Ok(Kind::Deadline),
        "note" => Ok(Kind::Note),
        "reading" => Ok(Kind::Reading),
        "event" => Ok(Kind::Event),
        _ => Err("one of task, deadline, note, reading, event".into()),
    }
}

fn parse_stage(s: &str) -> Result<Stage, String> {
    match s.trim().to_ascii_lowercase().as_str() {
        "todo" => Ok(Stage::Todo),
        "doing" => Ok(Stage::Doing),
        "blocked" => Ok(Stage::Blocked),
        _ => Err("one of todo, doing, blocked".into()),
    }
}

fn parse_limit(s: &str) -> Result<usize, String> {
    match s.trim().parse::<usize>() {
        Ok(n) if n > 0 => Ok(n),
        _ => Err("a whole number from 1".into()),
    }
}

fn parse_priority(s: &str) -> Result<Priority, String> {
    match s.trim().to_ascii_lowercase().as_str() {
        "low" => Ok(Priority::Low),
        "normal" => Ok(Priority::Normal),
        "high" => Ok(Priority::High),
        _ => Err("one of low, normal, high".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use clap::CommandFactory;

    #[test]
    fn grammar_is_consistent() {
        Cli::command().debug_assert();
    }
}
