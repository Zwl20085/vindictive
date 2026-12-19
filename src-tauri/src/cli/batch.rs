//! `done`, `reopen` and `delete` over several ids. One id behaves exactly as
//! before. With several, each id runs in turn against the tips as the
//! earlier ones left them (so the same id twice is "already done", not a
//! conflict), a failure does not stop the rest, and the result lists every
//! id's outcome:
//!
//! ```json
//! {"results":[{"id","ok":true,"data":{..}}|{"id","ok":false,"error":{..}}],
//!  "succeeded":n,"failed":m}
//! ```
//!
//! If any id failed, the command fails (`partial`, exit code 1) and the
//! results still go out as `data`.

use serde_json::{json, Value};

use super::change::{Ctx, Effect, Step};
use super::store::{CliError, Loaded};
use super::Outcome;

pub fn run(ctx: &Ctx, ids: &[String], step: Step) -> Result<Outcome, CliError> {
    if let [id] = ids {
        return step(ctx, id).map(|(outcome, _)| outcome);
    }
    let mut loaded: Loaded = ctx.loaded.clone();
    let mut results = Vec::with_capacity(ids.len());
    let mut lines = Vec::new();
    let mut failures = Vec::new();
    for id in ids {
        let here = Ctx {
            loaded: &loaded,
            ..*ctx
        };
        match step(&here, id) {
            Ok((outcome, effect)) => {
                results.push(json!({ "id": id, "ok": true, "data": outcome.data }));
                lines.push(outcome.text);
                loaded = match effect {
                    Effect::Saved(tip) => loaded.with_tip(*tip),
                    Effect::Removed(path) => loaded.without(&path),
                    Effect::Unchanged => loaded,
                };
            }
            Err(e) => {
                results.push(json!({ "id": id, "ok": false, "error": error_json(&e) }));
                failures.push(format!("{id}: {}", e.message));
            }
        }
    }
    let data = json!({
        "results": results,
        "succeeded": ids.len() - failures.len(),
        "failed": failures.len(),
    });
    let text = lines.join("\n");
    if failures.is_empty() {
        return Ok(Outcome { data, text });
    }
    let message = format!(
        "{} of {} failed: {}",
        failures.len(),
        ids.len(),
        failures.join("; ")
    );
    Err(CliError {
        partial: Some(Box::new((data, text))),
        ..CliError::new("partial", message)
    })
}

fn error_json(e: &CliError) -> Value {
    let mut error = json!({ "code": e.code, "message": e.message });
    if !e.candidates.is_empty() {
        error["candidates"] = json!(e.candidates);
    }
    error
}
