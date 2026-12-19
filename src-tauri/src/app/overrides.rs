//! Environment overrides for a run of the app that must not touch the
//! owner's real data, e.g. a test or a screenshot session:
//!
//! - `VINDICTIVE_TIPS_DIR`: the tips folder for this run (the same variable
//!   the CLI reads), honoured only together with `VINDICTIVE_DATA_DIR`, so
//!   the installed app never pairs a test folder with the real app data
//!   (a CLI user's shell profile may export it). It replaces the folder in
//!   memory only; it is written to `settings.json` only if Settings are
//!   saved during the run.
//! - `VINDICTIVE_DATA_DIR`: where `settings.json`, the tip cache, fired
//!   reminders and `window.json` live instead of the app data folder. Such a
//!   run is a sandbox: it never registers or removes the Windows autostart
//!   entry, which belongs to the installed app.
//!
//! See docs/DATA-LOCATIONS.md.

use std::path::PathBuf;
use std::sync::OnceLock;

pub const ENV_TIPS_DIR: &str = crate::cli::dir::ENV_DIR;
pub const ENV_DATA_DIR: &str = "VINDICTIVE_DATA_DIR";

static SANDBOX: OnceLock<bool> = OnceLock::new();

/// What the environment asks for. Blank values count as unset.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Overrides {
    pub tips_dir: Option<PathBuf>,
    pub data_dir: Option<PathBuf>,
}

impl Overrides {
    /// Read from `get` (the process environment in the app, a map in tests).
    pub fn from_env(get: impl Fn(&str) -> Option<String>) -> Overrides {
        let path = |name: &str| {
            get(name)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        };
        let data_dir = path(ENV_DATA_DIR);
        Overrides {
            // Only in a sandbox: a tips folder for this run next to the real
            // app data would mix a test folder into the owner's cache.
            tips_dir: data_dir.as_ref().and(path(ENV_TIPS_DIR)),
            data_dir,
        }
    }

    /// True when `VINDICTIVE_TIPS_DIR` is set without `VINDICTIVE_DATA_DIR`,
    /// so the app ignores it (worth a line in the log).
    pub fn ignored_tips_dir(get: impl Fn(&str) -> Option<String>) -> bool {
        let set = |name: &str| get(name).is_some_and(|v| !v.trim().is_empty());
        set(ENV_TIPS_DIR) && !set(ENV_DATA_DIR)
    }

    pub fn from_process() -> Overrides {
        Overrides::from_env(|name| std::env::var(name).ok())
    }

    /// The data folder to use: the override, else the app's own.
    pub fn data_dir_or(&self, app_data_dir: PathBuf) -> PathBuf {
        self.data_dir.clone().unwrap_or(app_data_dir)
    }

    /// Remember for this process whether it is a sandbox (a data folder override).
    pub fn mark_process(&self) {
        let _ = SANDBOX.set(self.data_dir.is_some());
    }
}

/// True in a run with `VINDICTIVE_DATA_DIR`: system-wide side effects
/// (the autostart entry) are skipped.
pub fn is_sandbox() -> bool {
    SANDBOX.get().copied().unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |name| map.get(name).cloned()
    }

    #[test]
    fn nothing_set_means_the_normal_app() {
        let o = Overrides::from_env(env(&[]));
        assert_eq!(o, Overrides::default());
        assert_eq!(o.data_dir_or("C:/real".into()), PathBuf::from("C:/real"));
    }

    #[test]
    fn both_variables_are_read_and_blank_counts_as_unset() {
        let o = Overrides::from_env(env(&[
            ("VINDICTIVE_TIPS_DIR", " C:/tmp/tips "),
            ("VINDICTIVE_DATA_DIR", "C:/tmp/data"),
        ]));
        assert_eq!(o.tips_dir, Some(PathBuf::from("C:/tmp/tips")));
        assert_eq!(
            o.data_dir_or("C:/real".into()),
            PathBuf::from("C:/tmp/data")
        );
        let blank = Overrides::from_env(env(&[("VINDICTIVE_DATA_DIR", "  ")]));
        assert_eq!(blank.data_dir, None);
    }

    #[test]
    fn the_tips_folder_alone_is_ignored_so_the_real_app_data_is_never_paired_with_it() {
        let alone = env(&[("VINDICTIVE_TIPS_DIR", "C:/tmp/tips")]);
        let o = Overrides::from_env(&alone);
        assert_eq!(o, Overrides::default());
        assert!(Overrides::ignored_tips_dir(&alone));
        let both = env(&[
            ("VINDICTIVE_TIPS_DIR", "C:/tmp/tips"),
            ("VINDICTIVE_DATA_DIR", "C:/tmp/data"),
        ]);
        assert!(!Overrides::ignored_tips_dir(&both));
        assert!(!Overrides::ignored_tips_dir(env(&[])));
    }

    #[test]
    fn the_tips_variable_is_the_one_the_cli_reads() {
        assert_eq!(ENV_TIPS_DIR, "VINDICTIVE_TIPS_DIR");
    }
}
