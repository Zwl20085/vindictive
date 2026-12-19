//! Commands that write: `add`, `edit`, `done`, `reopen`, `snooze`, `delete`,
//! `check`, `pin`, `unpin`, `stage`, `trash`, `restore`. Each reads the tips fresh, changes one file through the folder
//! store's conflict check, and reports the tip as written. The running board
//! picks the change up on its next scan.

use chrono::NaiveDateTime;
use serde_json::json;

use super::args::{AddArgs, EditArgs, FieldArgs};
use super::store::{find, save, save_text, CliError, Loaded};
use super::view::{line, TipView};
use super::Outcome;
use crate::app::board::Board;
use crate::core::edit::{self, TipEdit};
use crate::core::timeparse::{format_dt, parse_datetime, parse_offset};
use crate::core::tip::{slugify, FrontMatter, Stage, Status, Tip};
use crate::core::{capture, checklist, template};
use crate::sync::folder::{FolderError, FolderStore};

/// Longest quick-capture line, as in the capture window.
const MAX_CAPTURE_CHARS: usize = 500;

/// What a write command needs besides its arguments.
pub struct Ctx<'a> {
    pub store: &'a FolderStore,
    pub loaded: &'a Loaded,
    pub now: NaiveDateTime,
    /// Example bodies in Chinese (the app's language setting).
    pub zh: bool,
}

fn invalid(message: impl Into<String>) -> CliError {
    CliError::new("invalid", message)
}

fn written(verb: &str, tip: &Tip) -> Outcome {
    let view = TipView::of(tip, false, false);
    Outcome {
        text: format!("{verb}: {}", line(&view).trim_start()),
        data: json!({ "tip": view }),
    }
}

/// `form` with the fields named on the command line changed.
fn with_fields(form: TipEdit, title: Option<&str>, f: &FieldArgs) -> TipEdit {
    let opt = |v: &Option<String>, old: Option<String>| match v.as_deref() {
        Some(s) if s.trim().is_empty() => None,
        Some(s) => Some(s.to_string()),
        None => old,
    };
    TipEdit {
        title: title.map_or(form.title.clone(), str::to_string),
        kind: f.kind.unwrap_or(form.kind),
        priority: f.priority.unwrap_or(form.priority),
        due: opt(&f.due, form.due.clone()),
        location: opt(&f.location, form.location.clone()),
        tags: f.tags.as_deref().map_or(form.tags.clone(), split_list),
        body: f.body.clone().unwrap_or(form.body.clone()),
        ..form
    }
}

fn split_list(text: &str) -> Vec<String> {
    text.split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect()
}

fn names_a_field(title: Option<&str>, f: &FieldArgs) -> bool {
    title.is_some()
        || f.kind.is_some()
        || f.priority.is_some()
        || f.due.is_some()
        || f.tags.is_some()
        || f.location.is_some()
        || f.body.is_some()
}

pub fn add(ctx: &Ctx, args: &AddArgs) -> Result<Outcome, CliError> {
    let text = args.line.join(" ");
    let text = text.trim();
    if text.chars().count() > MAX_CAPTURE_CHARS {
        return Err(invalid(format!(
            "keep the line under {MAX_CAPTURE_CHARS} characters"
        )));
    }
    let front = capture::parse(text, ctx.now).ok_or_else(|| invalid("no title in that line"))?;
    let captured = Tip::from_parts("new.md", None, front, String::new());
    let fields = FieldArgs {
        body: None,
        ..args.fields.clone()
    };
    let front = edit::apply(
        &captured,
        with_fields(TipEdit::from_tip(&captured), None, &fields),
    )
    .map_err(invalid)?
    .front;
    let stem = format!("{}-{}", ctx.now.format("%Y-%m-%d"), slugify(&front.title));
    let render = |path: &str| match &args.fields.body {
        Some(body) => template::render_with_body(path, front.clone(), body, ctx.zh, false),
        None => template::render(path, front.clone(), ctx.zh, true),
    };
    let board = Board::new(ctx.loaded.tips.clone());
    let mut taken: Option<String> = None;
    for _ in 0..2 {
        let path = board.unique_file_name_where(&stem, |name| {
            taken
                .as_deref()
                .is_some_and(|t| t.eq_ignore_ascii_case(name))
                || ctx.store.resolve(name).map(|p| p.exists()).unwrap_or(false)
        });
        let (tip, text) = render(&path).map_err(|e| invalid(e.to_string()))?;
        match ctx.store.write_text(&path, &text, None) {
            Ok(stamp) => {
                return Ok(written(
                    "added",
                    &Tip {
                        sha: Some(stamp),
                        ..tip
                    },
                ))
            }
            Err(FolderError::Exists(_)) => taken = Some(path),
            Err(e) => return Err(e.into()),
        }
    }
    Err(CliError::new(
        "exists",
        "could not find a free file name; try again",
    ))
}

pub fn edit(ctx: &Ctx, args: &EditArgs) -> Result<Outcome, CliError> {
    if !names_a_field(args.title.as_deref(), &args.fields) {
        return Err(CliError::new(
            "usage",
            "name at least one field to change, e.g. --due 2026-10-15",
        ));
    }
    let tip = find(ctx.loaded, &args.id)?;
    let form = with_fields(TipEdit::from_tip(tip), args.title.as_deref(), &args.fields);
    let edited = edit::apply(tip, form).map_err(invalid)?;
    // The form unifies line ends; a body that was not named stays byte for byte.
    let edited = match args.fields.body {
        Some(_) => edited,
        None => Tip {
            body: tip.body.clone(),
            ..edited
        },
    };
    Ok(written("edited", &save(ctx.store, edited)?))
}

/// What a command did to the folder, so a run over several ids can keep
/// its view of the tips current between them.
#[derive(Debug)]
pub enum Effect {
    Saved(Box<Tip>),
    Removed(String),
    Unchanged,
}

/// A command over one id, reporting its effect.
pub type Step = fn(&Ctx, &str) -> Result<(Outcome, Effect), CliError>;

fn saved(verb: &str, tip: Tip) -> (Outcome, Effect) {
    (written(verb, &tip), Effect::Saved(Box::new(tip)))
}

pub fn done(ctx: &Ctx, id: &str) -> Result<(Outcome, Effect), CliError> {
    let tip = find(ctx.loaded, id)?;
    if tip.front.status == Status::Done {
        return Ok((written("already done", tip), Effect::Unchanged));
    }
    let done = tip.complete(ctx.now).map_err(|e| invalid(e.to_string()))?;
    let tip = save(ctx.store, done)?;
    let verb = if tip.is_open() {
        "done, moved to its next date"
    } else {
        "done"
    };
    Ok(saved(verb, tip))
}

pub fn reopen(ctx: &Ctx, id: &str) -> Result<(Outcome, Effect), CliError> {
    let tip = find(ctx.loaded, id)?;
    if tip.is_open() && tip.front.done_at.is_none() {
        return Ok((written("already open", tip), Effect::Unchanged));
    }
    Ok(saved("reopened", save(ctx.store, tip.reopen())?))
}

/// `30m`, `2h`, `1d`, `1w` (a leading `+` is allowed) from now, or a date
/// or time (`2026-10-15` means 09:00 that day). Must be in the future.
pub fn snooze_time(when: &str, now: NaiveDateTime) -> Result<NaiveDateTime, CliError> {
    let w = when.trim();
    let offset = if w.starts_with(|c: char| c.is_ascii_digit()) && !w.contains(['-', ':', ' ']) {
        parse_offset(&format!("+{w}"))
    } else {
        parse_offset(w).filter(|_| w.starts_with('+'))
    };
    let at = match offset {
        Some(d) => now.checked_add_signed(d),
        None => parse_datetime(w, (9, 0)),
    }
    .ok_or_else(|| {
        invalid(format!(
            "cannot read {when:?}; use 30m, 2h, 1d, 1w or 2026-10-15 09:00"
        ))
    })?;
    if at <= now {
        return Err(invalid(format!("{} is not in the future", format_dt(at))));
    }
    Ok(at)
}

pub fn snooze(ctx: &Ctx, id: &str, when: &str) -> Result<Outcome, CliError> {
    let until = snooze_time(when, ctx.now)?;
    let tip = find(ctx.loaded, id)?;
    Ok(written(
        "snoozed",
        &save(ctx.store, tip.snooze_until(until))?,
    ))
}

pub fn delete(ctx: &Ctx, id: &str) -> Result<(Outcome, Effect), CliError> {
    let tip = find(ctx.loaded, id)?;
    let stamp = tip
        .sha
        .as_deref()
        .ok_or_else(|| CliError::new("conflict", "tip has no stamp"))?;
    let name = ctx.store.trash(&tip.path, stamp, ctx.now)?;
    let outcome = Outcome {
        text: format!(
            "deleted: {} (in the trash as {name}; `restore {name}` brings it back)",
            tip.id
        ),
        data: json!({ "id": tip.id, "path": tip.path, "trash": name }),
    };
    Ok((outcome, Effect::Removed(tip.path.clone())))
}

/// Deleted tips, newest first.
pub fn trash_list(ctx: &Ctx) -> Result<Outcome, CliError> {
    let items = ctx.store.list_trash()?;
    let text = if items.is_empty() {
        "the trash is empty".to_string()
    } else {
        items
            .iter()
            .map(|i| {
                format!(
                    "{}  {}  {}",
                    i.deleted_at.format("%Y-%m-%d %H:%M"),
                    i.name,
                    i.title
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
    };
    Ok(Outcome {
        text,
        data: json!({ "items": items }),
    })
}

/// Delete everything in the trash for good.
pub fn trash_empty(ctx: &Ctx) -> Result<Outcome, CliError> {
    let removed = ctx.store.empty_trash()?;
    Ok(Outcome {
        text: format!("emptied the trash: {removed} tips deleted for good"),
        data: json!({ "removed": removed }),
    })
}

/// Move `name` (as `trash` lists it; `.md` may be left off) back into the
/// folder byte for byte, under the next free name if its own is taken.
pub fn restore(ctx: &Ctx, name: &str) -> Result<Outcome, CliError> {
    let name = name.trim();
    let name = if name.to_ascii_lowercase().ends_with(".md") {
        name.to_string()
    } else {
        format!("{name}.md")
    };
    let rel = ctx.store.restore(&name)?;
    let tip = ctx
        .store
        .read_text(&rel)
        .ok()
        .and_then(|(text, stamp)| Tip::parse(&rel, Some(stamp), &text).ok());
    let view = tip.as_ref().map(|t| TipView::of(t, false, false));
    let text = match &view {
        Some(v) => format!("restored: {}", line(v).trim_start()),
        None => format!("restored: {rel}"),
    };
    Ok(Outcome {
        text,
        data: json!({ "path": rel, "tip": view }),
    })
}

/// Tick (`on`) or untick task-list item `n` of the body. Only that one
/// character of the file changes.
pub fn check(ctx: &Ctx, id: &str, n: usize, on: bool) -> Result<Outcome, CliError> {
    let tip = find(ctx.loaded, id)?;
    let (text, stamp) = ctx.store.read_text(&tip.path)?;
    if tip.sha.as_deref() != Some(stamp.as_str()) {
        return Err(FolderError::Conflict(tip.path.clone()).into());
    }
    let new = checklist::set_in_file(&text, n, on).map_err(|e| invalid(e.to_string()))?;
    let parsed = Tip::parse(&tip.path, Some(stamp), &new).map_err(|e| invalid(e.to_string()))?;
    if new == text {
        return Ok(written(
            if on {
                "already ticked"
            } else {
                "already unticked"
            },
            &parsed,
        ));
    }
    let saved = save_text(ctx.store, parsed, &new)?;
    Ok(written(if on { "ticked" } else { "unticked" }, &saved))
}

/// Pin (`on`) or unpin a tip; a tip already in that state is not rewritten.
pub fn pin(ctx: &Ctx, id: &str, on: bool) -> Result<Outcome, CliError> {
    let tip = find(ctx.loaded, id)?;
    if tip.front.pinned == on {
        return Ok(written(
            if on { "already pinned" } else { "not pinned" },
            tip,
        ));
    }
    let front = FrontMatter {
        pinned: on,
        ..tip.front.clone()
    };
    let saved = save(ctx.store, tip.with_front(front))?;
    Ok(written(if on { "pinned" } else { "unpinned" }, &saved))
}

/// Move a tip to a board column; a tip already there is not rewritten.
pub fn stage(ctx: &Ctx, id: &str, stage: Stage) -> Result<Outcome, CliError> {
    let tip = find(ctx.loaded, id)?;
    if tip.front.stage == stage {
        return Ok(written(&format!("already {}", stage.name()), tip));
    }
    let front = FrontMatter {
        stage,
        ..tip.front.clone()
    };
    let saved = save(ctx.store, tip.with_front(front))?;
    Ok(written(&format!("moved to {}", stage.name()), &saved))
}
