//! Property-style tests of `Tip::render_over`: for many hand-written
//! headers, "load, change one field, save" differs from the original only
//! in that field's lines, and "load, save" gives the same bytes.

use super::*;
use crate::core::tip::{Kind, Paper, Priority, Stage, Status};

/// Hand-written headers, LF, without fences.
const HEADERS: &[&str] = &[
    "title: T\n",
    "# my note\nzeta: 1\ntitle: Ünïcødé 读论文 🚀   # trailing comment\nversion: 1.10\nhex: 0x1F\noct: 0o17\nwhen: 2024-01-01T10:00:00Z\nyes_word: yes\nnul: ~\nemoji_key: \"🚀\"\nanchor: &a [1, 2]\nref: *a\nmultiline: |\n  keep\n\n  this\n",
    "title: 'Quoted title'\nkind: Event\npriority: HIGH\ndue: 2026-10-05\nremind: [-1d, someday, 2026-10-04 09:00]\nlocation: \"Lab 302\"\ntags: [a,\n  b, c]\nrepeat: weekly on mon\n# between\ncustom: {x: 1, y: [2, 3]}\n",
    "title: Survey\nkind: agent\nstatus: open\nagent:\n  v: 1\n  zz_future:\n    nested:\n    - 1\n    - 2\n  zz_note: keep me\ntags:\n- lit\npinned: false\nstage: todo\n",
    "status: open\ntitle: Odd order\n\n\nnotes: >\n  folded\n  text\nlinks:\n  - https://example.org/a\n  - https://example.org/b\norder: 2.50\nsnoozed_until: 2026-10-01 09:00\n",
    "title: T\nbig: 123456789012345678901234567890\nneg: -0x10\n",
];

type Mutation = (&'static str, fn(&mut FrontMatter));

const MUTATIONS: &[Mutation] = &[
    ("title", |f| f.title = "New title".into()),
    ("kind", |f| f.kind = Kind::Note),
    ("priority", |f| f.priority = Priority::Low),
    ("status", |f| f.status = Status::Done),
    ("due", |f| f.due = Some("2027-01-01 10:00".into())),
    ("remind", |f| f.remind = vec!["-2h".into()]),
    ("tags", |f| f.tags = vec!["x".into(), "y".into()]),
    ("pinned", |f| f.pinned = !f.pinned),
    ("stage", |f| f.stage = Stage::Blocked),
    ("snoozed_until", |f| {
        f.snoozed_until = Some("2027-02-02 08:00".into())
    }),
    ("location", |f| f.location = None),
    ("order", |f| f.order = Some(3.5)),
    ("paper", |f| {
        f.paper = Some(Paper {
            title: "P".into(),
            ..Paper::default()
        })
    }),
    ("zeta", |f| {
        f.extra
            .insert("zeta".into(), Value::String("changed".into()));
    }),
    ("done_at", |f| f.done_at = Some("2026-10-05 11:00".into())),
];

/// Every header as LF, CRLF, and with a BOM, each with a body.
fn files() -> Vec<String> {
    let mut out = Vec::new();
    for header in HEADERS {
        let lf = format!("---\n{header}---\n\nBody line\n- [ ] item\n");
        out.push(format!("\u{feff}{}", lf.replace('\n', "\r\n")));
        out.push(lf.replace('\n', "\r\n"));
        out.push(lf);
    }
    out
}

fn written(front: &FrontMatter) -> Mapping {
    mapping(front).unwrap()
}

/// The header with the entries for `keys` cut out.
fn without(text: &str, keys: &[String]) -> String {
    let parts = Parts::of(text).unwrap();
    let found = header::entries(parts.header).expect("patched header is readable");
    let mut out = String::new();
    let mut cursor = 0;
    for e in found.iter().filter(|e| keys.contains(&e.key)) {
        out.push_str(&parts.header[cursor..e.range.start]);
        cursor = e.range.end;
    }
    out.push_str(&parts.header[cursor..]);
    out
}

#[test]
fn saving_without_a_change_is_byte_identical() {
    for text in files() {
        let tip = Tip::parse("t.md", None, &text).unwrap();
        assert_eq!(tip.render_over(&text).unwrap(), text);
    }
}

#[test]
fn changing_one_field_changes_only_its_lines() {
    for text in files() {
        let tip = Tip::parse("t.md", None, &text).unwrap();
        for (name, mutate) in MUTATIONS {
            let mut front = tip.front.clone();
            mutate(&mut front);
            let out = tip.with_front(front.clone()).render_over(&text).unwrap();
            let what = format!("{name} on {text:?}\n->\n{out:?}");
            let back = Tip::parse("t.md", None, &out).expect(&what);
            assert_eq!(written(&back.front), written(&front), "{what}");
            assert_eq!(back.body, tip.body, "{what}");
            let changed: Vec<String> = changes(&written(&tip.front), &written(&front))
                .unwrap()
                .into_iter()
                .map(|(k, _)| k)
                .collect();
            assert!(changed.len() <= 1, "{what}: {changed:?}");
            assert_eq!(without(&out, &changed), without(&text, &changed), "{what}");
            let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
            let lone_lf = out.replace("\r\n", "").contains('\n');
            assert!(eol == "\n" || !lone_lf, "line endings kept: {what}");
            assert_eq!(out.starts_with('\u{feff}'), text.starts_with('\u{feff}'));
        }
    }
}

#[test]
fn a_header_the_patcher_refuses_falls_back_to_the_serialiser_keeping_bom_and_crlf() {
    let text = "\u{feff}---\r\n\"title\": T\r\nzz: 1.10\r\n---\r\n\r\nBody\r\n";
    let tip = Tip::parse("t.md", None, text).unwrap();
    assert_eq!(tip.render_over(text).unwrap(), text, "no change: untouched");
    let pinned = tip.with_front(FrontMatter {
        pinned: true,
        ..tip.front.clone()
    });
    let out = pinned.render_over(text).unwrap();
    assert!(out.starts_with("\u{feff}---\r\ntitle: T\r\n"), "{out:?}");
    assert!(out.contains("pinned: true\r\n"), "{out:?}");
    assert!(out.ends_with("---\r\n\r\nBody\r\n"), "{out:?}");
    assert!(!out.replace("\r\n", "").contains('\n'), "{out:?}");
}

#[test]
fn an_alias_into_a_rewritten_anchor_falls_back_rather_than_break() {
    let text = "---\ntitle: T\ntags: &t [a]\nhighlight: *t\n---\n";
    let tip = Tip::parse("t.md", None, text).unwrap();
    let front = FrontMatter {
        tags: vec!["b".into()],
        ..tip.front.clone()
    };
    let out = tip.with_front(front.clone()).render_over(text).unwrap();
    let back = Tip::parse("t.md", None, &out).unwrap();
    assert_eq!(written(&back.front), written(&front), "{out}");
}

#[test]
fn a_changed_body_uses_the_file_line_endings_and_one_blank_line() {
    let text = "---\r\ntitle: T\r\n---\r\nold\r\n";
    let tip = Tip::parse("t.md", None, text).unwrap();
    let edited = Tip {
        body: "new\nlines\n".into(),
        ..tip.clone()
    };
    assert_eq!(
        edited.render_over(text).unwrap(),
        "---\r\ntitle: T\r\n---\r\n\r\nnew\r\nlines\r\n"
    );
    let emptied = Tip {
        body: "\n".into(),
        ..tip
    };
    assert_eq!(
        emptied.render_over(text).unwrap(),
        "---\r\ntitle: T\r\n---\r\n"
    );
}

#[test]
fn defaults_are_not_injected_and_new_keys_append_in_serialiser_order() {
    let text = "---\ntitle: T\n# end\n---\n";
    let tip = Tip::parse("t.md", None, text).unwrap();
    let front = FrontMatter {
        pinned: true,
        status: Status::Done,
        done_at: Some("2026-10-05 11:00".into()),
        ..tip.front.clone()
    };
    assert_eq!(
        tip.with_front(front).render_over(text).unwrap(),
        "---\ntitle: T\n# end\nstatus: done\npinned: true\ndone_at: 2026-10-05 11:00\n---\n"
    );
}

#[test]
fn text_that_is_not_a_frontmatter_file_gets_the_canonical_layout() {
    let tip = Tip::parse("t.md", None, "---\ntitle: T\n---\nbody\n").unwrap();
    assert_eq!(
        tip.render_over("no fences here").unwrap(),
        tip.to_markdown().unwrap()
    );
}
