//! Pins the window capabilities to what the frontend really calls. Each
//! Tauri module the frontend imports needs the permissions listed here; a
//! new import fails this test until it is added here and granted in
//! `capabilities/default.json`, and a grant nothing uses fails it too.

use std::collections::BTreeSet;
use std::path::Path;

const CAPABILITY: &str = include_str!("../../capabilities/default.json");

/// Frontend module -> the permissions its calls need.
const NEEDS: &[(&str, &[&str])] = &[
    // `invoke` of the app's own commands: no grant (no app manifest).
    ("@tauri-apps/api/core", &[]),
    // `listen` and the unlisten function it returns.
    (
        "@tauri-apps/api/event",
        &["core:event:allow-listen", "core:event:allow-unlisten"],
    ),
    // `getCurrentWindow().listen` for the close-request hint
    // (`src/ui/close-hint.ts`): an event listen on this window, no window grant.
    (
        "@tauri-apps/api/window",
        &["core:event:allow-listen", "core:event:allow-unlisten"],
    ),
    // `openUrl` for http(s) links.
    (
        "@tauri-apps/plugin-opener",
        &["opener:allow-open-url", "opener:allow-default-urls"],
    ),
];

/// Granted for Tauri's own injected scripts, not for an import:
/// `data-tauri-drag-region` (drag, double-click maximize) and the debug
/// devtools toggle.
const BUILT_IN: &[&str] = &[
    "core:window:allow-start-dragging",
    "core:window:allow-internal-toggle-maximize",
    "core:webview:allow-internal-toggle-devtools",
];

fn imports(dir: &Path, found: &mut BTreeSet<String>) {
    for entry in std::fs::read_dir(dir).unwrap().map(Result::unwrap) {
        let path = entry.path();
        if path.is_dir() {
            imports(&path, found);
        } else if path.extension().is_some_and(|e| e == "ts")
            && !path.to_string_lossy().ends_with(".test.ts")
        {
            let text = std::fs::read_to_string(&path).unwrap();
            for part in text.split("'@tauri-apps/").skip(1) {
                let module = part.split('\'').next().unwrap();
                found.insert(format!("@tauri-apps/{module}"));
            }
        }
    }
}

#[test]
fn granted_permissions_are_exactly_what_the_frontend_uses() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src");
    let mut used = BTreeSet::new();
    imports(&src, &mut used);
    let known: BTreeSet<String> = NEEDS.iter().map(|(m, _)| m.to_string()).collect();
    assert_eq!(used, known, "a Tauri module import changed; update NEEDS");
    let want: BTreeSet<String> = NEEDS
        .iter()
        .flat_map(|(_, p)| p.iter())
        .chain(BUILT_IN)
        .map(|p| p.to_string())
        .collect();
    let capability: serde_json::Value = serde_json::from_str(CAPABILITY).unwrap();
    let granted: BTreeSet<String> = capability["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p.as_str().unwrap().to_string())
        .collect();
    assert_eq!(granted, want);
    assert_eq!(
        capability["windows"],
        serde_json::json!(["main", "capture"])
    );
}
