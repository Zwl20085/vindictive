//! Small JSON files under the app data directory: settings, tip cache,
//! and the set of reminders already fired.

use std::collections::BTreeSet;
use std::io::Write;
#[cfg(test)]
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::{de::DeserializeOwned, Serialize};

use super::app_window::WindowGeometry;
use super::settings::Settings;
use crate::core::tip::Tip;

pub const SETTINGS_FILE: &str = "settings.json";
pub const CACHE_FILE: &str = "tips-cache.json";
pub const FIRED_FILE: &str = "fired.json";
/// Size and place of the app-mode window.
pub const WINDOW_FILE: &str = "window.json";

/// Makes temp file names unique within this process.
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);
const RENAME_RETRIES: u64 = 5;
const RENAME_BACKOFF_MS: u64 = 20;

#[derive(Debug, Clone)]
pub struct Storage {
    dir: PathBuf,
}

impl Storage {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    #[cfg(test)]
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn load_settings(&self) -> Settings {
        let path = self.dir.join(SETTINGS_FILE);
        let Ok(text) = std::fs::read_to_string(&path) else {
            return Settings::default();
        };
        Settings::from_saved(&text)
            .unwrap_or_else(|| {
                log::warn!("ignoring corrupt {}", path.display());
                Settings::default()
            })
            .repaired()
    }

    pub fn save_settings(&self, s: &Settings) -> Result<(), String> {
        self.write(SETTINGS_FILE, s)
    }

    pub fn load_cache(&self) -> Vec<Tip> {
        let tips: Vec<Tip> = self.read(CACHE_FILE).unwrap_or_default();
        tips.into_iter().map(forget_legacy_agent_stamp).collect()
    }

    #[cfg(test)]
    pub fn save_cache(&self, tips: &[Tip]) -> Result<(), String> {
        let text = serde_json::to_string(tips).map_err(|e| e.to_string())?;
        self.write_text(CACHE_FILE, &text)
    }

    /// Save the cache from its already built (compact) JSON text. A failure
    /// is logged: the cache only speeds up the next start.
    pub fn save_cache_json(&self, text: &str) {
        if let Err(e) = self.write_text(CACHE_FILE, text) {
            log::warn!("cache not saved: {e}");
        }
    }

    pub fn load_fired(&self) -> BTreeSet<String> {
        self.read(FIRED_FILE).unwrap_or_default()
    }

    pub fn save_fired(&self, fired: &BTreeSet<String>) -> Result<(), String> {
        self.write(FIRED_FILE, fired)
    }

    pub fn load_window(&self) -> Option<WindowGeometry> {
        self.read(WINDOW_FILE)
    }

    pub fn save_window(&self, geometry: &WindowGeometry) -> Result<(), String> {
        self.write(WINDOW_FILE, geometry)
    }

    fn read<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        let path = self.dir.join(name);
        let text = std::fs::read_to_string(&path).ok()?;
        match serde_json::from_str(&text) {
            Ok(v) => Some(v),
            Err(e) => {
                log::warn!("ignoring corrupt {}: {e}", path.display());
                None
            }
        }
    }

    /// Write `value` as JSON to `name` atomically: a uniquely named temp
    /// file (so concurrent writers never share one) is flushed to disk and
    /// renamed over the target. The rename is retried briefly because on
    /// Windows a reader or virus scanner holding the target causes a
    /// transient sharing violation.
    fn write<T: Serialize>(&self, name: &str, value: &T) -> Result<(), String> {
        let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
        self.write_text(name, &text)
    }

    /// `write` for JSON text already built.
    fn write_text(&self, name: &str, text: &str) -> Result<(), String> {
        std::fs::create_dir_all(&self.dir).map_err(|e| format!("cannot create data dir: {e}"))?;
        let path = self.dir.join(name);
        let n = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let tmp = self
            .dir
            .join(format!("{name}.{}-{n}.tmp", std::process::id()));
        let written = (|| {
            let mut file = std::fs::File::create(&tmp)?;
            file.write_all(text.as_bytes())?;
            file.sync_all()
        })();
        if let Err(e) = written {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("cannot write {}: {e}", tmp.display()));
        }
        let mut attempt = 0;
        loop {
            match std::fs::rename(&tmp, &path) {
                Ok(()) => return Ok(()),
                Err(_) if attempt < RENAME_RETRIES => {
                    attempt += 1;
                    std::thread::sleep(Duration::from_millis(RENAME_BACKOFF_MS * attempt));
                }
                Err(e) => {
                    let _ = std::fs::remove_file(&tmp);
                    return Err(format!("cannot replace {}: {e}", path.display()));
                }
            }
        }
    }
}

/// Keys of a 0.6.x cache entry for an agent tip. Today they land in
/// `extra`, and `agent` there may be the old UI view, not the file's map.
const LEGACY_AGENT_KEYS: [&str; 3] = ["agent", "agent_state", "agent_yaml"];

/// A cached tip that may differ from its file loses its stamp: it cannot be
/// written back (a write without a stamp is a conflict), and the first scan
/// reads the file again.
fn forget_legacy_agent_stamp(tip: Tip) -> Tip {
    if LEGACY_AGENT_KEYS
        .iter()
        .any(|k| tip.front.extra.contains_key(*k))
    {
        Tip { sha: None, ..tip }
    } else {
        tip
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrips_all_files() {
        let tmp = tempfile::tempdir().unwrap();
        let st = Storage::new(tmp.path().join("nested"));
        assert_eq!(st.load_settings(), Settings::default());
        let s = Settings {
            folder: "C:/tips".into(),
            ..Default::default()
        };
        st.save_settings(&s).unwrap();
        assert_eq!(st.load_settings(), s);

        let tip = Tip::parse("tips/a.md", Some("s".into()), "---\ntitle: A\n---\nbody").unwrap();
        st.save_cache(std::slice::from_ref(&tip)).unwrap();
        assert_eq!(st.load_cache(), vec![tip]);

        let fired: BTreeSet<String> = ["a@1".to_string()].into_iter().collect();
        st.save_fired(&fired).unwrap();
        assert_eq!(st.load_fired(), fired);

        assert_eq!(st.load_window(), None);
        let at = WindowGeometry {
            x: -1200,
            y: 40,
            width: 1100,
            height: 760,
            maximized: true,
        };
        st.save_window(&at).unwrap();
        assert_eq!(st.load_window(), Some(at));
    }

    #[test]
    fn legacy_agent_cache_entries_lose_their_stamp() {
        let tmp = tempfile::tempdir().unwrap();
        let st = Storage::new(tmp.path().to_path_buf());
        // As 0.6.1 cached an agent tip, and a plain tip beside it.
        let cache = r#"[
          {"id":"survey","path":"survey.md","sha":"s1","title":"Survey","kind":"agent",
           "priority":"normal","status":"open","body":"Prompt\n","remind_at":[],
           "agent_state":"question","agent":{"v":1,"state":"question"},
           "agent_yaml":"v: 1\nstate: question\n"},
          {"id":"plain","path":"plain.md","sha":"s2","title":"Plain","kind":"task",
           "priority":"normal","status":"open","body":"","remind_at":[]}
        ]"#;
        std::fs::write(tmp.path().join(CACHE_FILE), cache).unwrap();
        let tips = st.load_cache();
        assert_eq!(tips.len(), 2);
        assert_eq!(tips[0].sha, None, "re-read from the file before any write");
        assert_eq!(tips[1].sha.as_deref(), Some("s2"));
    }

    #[test]
    fn an_existing_install_moves_to_app_mode_once() {
        use crate::app::settings::WindowMode;
        let tmp = tempfile::tempdir().unwrap();
        let st = Storage::new(tmp.path().to_path_buf());
        // No file: a new install, app mode without the notice.
        let fresh = st.load_settings();
        assert_eq!(fresh.window_mode, WindowMode::App);
        assert!(!fresh.window_notice);
        // A 0.7 file: app mode with the notice, until it is dismissed.
        std::fs::write(
            tmp.path().join(SETTINGS_FILE),
            r#"{"folder":"C:/tips","always_on_bottom":true,"dock":"left"}"#,
        )
        .unwrap();
        let moved = st.load_settings();
        assert_eq!(moved.window_mode, WindowMode::App);
        assert!(moved.window_notice);
        assert_eq!(st.load_settings(), moved, "told again until dismissed");
        let dismissed = Settings {
            window_notice: false,
            ..moved
        };
        st.save_settings(&dismissed).unwrap();
        assert_eq!(st.load_settings(), dismissed);
        // A switch back to the widget is kept.
        let widget = Settings {
            window_mode: WindowMode::Widget,
            ..dismissed
        };
        st.save_settings(&widget).unwrap();
        assert_eq!(st.load_settings(), widget);
    }

    #[test]
    fn corrupt_file_falls_back_to_default() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join(SETTINGS_FILE), "{not json").unwrap();
        let st = Storage::new(tmp.path().to_path_buf());
        assert_eq!(st.load_settings(), Settings::default());
    }

    #[test]
    fn concurrent_writes_never_clobber_each_other() {
        let tmp = tempfile::tempdir().unwrap();
        let st = Storage::new(tmp.path().to_path_buf());
        std::thread::scope(|scope| {
            for t in 0..8 {
                let st = &st;
                scope.spawn(move || {
                    for k in 0..20 {
                        let fired: BTreeSet<String> = [format!("{t}@{k}")].into_iter().collect();
                        st.save_fired(&fired).unwrap();
                    }
                });
            }
        });
        // The survivor is one complete write, and no temp files are left.
        assert_eq!(st.load_fired().len(), 1);
        let leftovers: Vec<_> = std::fs::read_dir(tmp.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "{leftovers:?}");
    }
}
