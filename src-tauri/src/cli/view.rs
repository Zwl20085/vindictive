//! What the CLI prints about a tip: a JSON view built field by field (so an
//! odd unknown frontmatter key can never break the output) and a one-line
//! or full human form.

use chrono::NaiveDateTime;
use serde::Serialize;

use crate::core::checklist;
use crate::core::tip::{Kind, Priority, Stage, Status, Tip};

#[derive(Debug, Serialize)]
pub struct Progress {
    pub done: usize,
    pub total: usize,
}

/// One tip as `--json` shows it. Times ending in `_at` are resolved local
/// times (`YYYY-MM-DDTHH:MM:SS`); the others are the file's text.
#[derive(Debug, Serialize)]
pub struct TipView {
    pub id: String,
    pub path: String,
    pub title: String,
    pub kind: Kind,
    pub priority: Priority,
    pub status: Status,
    /// Board column as stored (`todo` when the file has no `stage`).
    pub stage: Stage,
    pub next: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub due: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub due_at: Option<NaiveDateTime>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub remind: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub links: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repeat: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snoozed_until: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order: Option<f64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arxiv: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub doi: Option<String>,
    /// Task-list items in the body, when there are any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checklist: Option<Progress>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
    /// Only in `show`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
}

impl TipView {
    pub fn of(tip: &Tip, next: bool, with_body: bool) -> TipView {
        let f = &tip.front;
        let (done, total) = checklist::progress(&tip.body);
        TipView {
            id: tip.id.clone(),
            path: tip.path.clone(),
            title: f.title.clone(),
            kind: f.kind,
            priority: f.priority,
            status: f.status,
            stage: f.stage,
            next,
            due: f.due.clone(),
            due_at: tip.due_at,
            remind: f.remind.clone(),
            location: f.location.clone(),
            tags: f.tags.clone(),
            links: f.links.clone(),
            repeat: f.repeat.clone(),
            snoozed_until: f.snoozed_until.clone(),
            done_at: f.done_at.clone(),
            created: f.created.clone(),
            order: f.order,
            pinned: f.pinned,
            arxiv: f.arxiv.clone(),
            doi: f.doi.clone(),
            checklist: (total > 0).then_some(Progress { done, total }),
            warnings: tip.warnings.clone(),
            body: with_body.then(|| tip.body.clone()),
        }
    }
}

fn kind_name(kind: Kind) -> &'static str {
    match kind {
        Kind::Task => "task",
        Kind::Deadline => "deadline",
        Kind::Note => "note",
        Kind::Reading => "reading",
        Kind::Event => "event",
    }
}

/// `NEXT  id  [deadline !high due 2026-10-15 23:59 2/5] Title #tag @ place`.
pub fn line(v: &TipView) -> String {
    let mut meta = vec![kind_name(v.kind).to_string()];
    match v.priority {
        Priority::High => meta.push("!high".into()),
        Priority::Low => meta.push("!low".into()),
        Priority::Normal => {}
    }
    if let Some(due) = &v.due_at {
        meta.push(format!("due {}", due.format("%Y-%m-%d %H:%M")));
    }
    if !v.stage.is_todo() {
        meta.push(v.stage.name().into());
    }
    if v.pinned {
        meta.push("pinned".into());
    }
    if v.status == Status::Done {
        meta.push("done".into());
    }
    if v.snoozed_until.is_some() {
        meta.push("snoozed".into());
    }
    if let Some(p) = &v.checklist {
        meta.push(format!("{}/{}", p.done, p.total));
    }
    let mut text = format!(
        "{:<5} {}  [{}] {}",
        if v.next { "NEXT" } else { "" },
        v.id,
        meta.join(" "),
        v.title
    );
    for tag in &v.tags {
        text.push_str(&format!(" #{tag}"));
    }
    if let Some(l) = &v.location {
        text.push_str(&format!(" @ {l}"));
    }
    text
}

/// Every field, one per line, then the body.
pub fn full(v: &TipView) -> String {
    let mut out = vec![
        line(v).trim_start().to_string(),
        format!("path: {}", v.path),
    ];
    let mut field = |name: &str, value: Option<String>| {
        if let Some(value) = value.filter(|s| !s.is_empty()) {
            out.push(format!("{name}: {value}"));
        }
    };
    field("due", v.due.clone());
    field("remind", Some(v.remind.join(", ")));
    field("repeat", v.repeat.clone());
    field("links", Some(v.links.join(" ")));
    field("snoozed until", v.snoozed_until.clone());
    field("done at", v.done_at.clone());
    field("created", v.created.clone());
    for w in &v.warnings {
        out.push(format!("warning: {w}"));
    }
    if let Some(body) = v.body.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
        out.push(String::new());
        out.push(body.to_string());
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn line_and_json_of_a_tip() {
        let text = "---\ntitle: Submit camera-ready\nkind: deadline\npriority: high\ndue: 2026-10-15\ntags: [ecce]\nlocation: Lab 302\nodd:\n  ~: null-key\n---\n\n- [x] a\n- [ ] b\n";
        let tip = Tip::parse("cr.md", Some("s".into()), text).unwrap();
        let v = TipView::of(&tip, true, false);
        assert_eq!(
            line(&v),
            "NEXT  cr  [deadline !high due 2026-10-15 23:59 1/2] Submit camera-ready #ecce @ Lab 302"
        );
        // The `~` key would break `serde_json::to_value(&tip)`; the view never carries it.
        let json = serde_json::to_value(&v).unwrap();
        assert_eq!(
            json["checklist"],
            serde_json::json!({"done": 1, "total": 2})
        );
        assert_eq!(json["kind"], "deadline");
        assert_eq!(json["due_at"], "2026-10-15T23:59:00");
        assert!(json.get("body").is_none());
        assert!(full(&TipView::of(&tip, false, true)).ends_with("- [x] a\n- [ ] b"));
    }
}
