//! Which tips folder the CLI works on: `--dir`, else `VINDICTIVE_TIPS_DIR`,
//! else the folder in the app's saved settings, else the default the app
//! picks on its first start. Nothing here creates a folder.

use std::path::{Path, PathBuf};

use crate::app::settings::Settings;
use crate::app::storage::Storage;
use crate::sync::folder::{default_folder, onedrive_root};

pub const ENV_DIR: &str = "VINDICTIVE_TIPS_DIR";
/// `identifier` in `tauri.conf.json`: the app data folder is named after it.
pub const APP_IDENTIFIER: &str = "dev.zhangwentao.vindictive";

/// Where the folder came from, for `path` and error messages.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Flag,
    Env,
    Settings,
    Default,
}

/// The inputs of the choice, gathered by `Inputs::from_system` (or by a test).
#[derive(Debug, Clone, Default)]
pub struct Inputs {
    pub flag: Option<PathBuf>,
    pub env: Option<String>,
    pub settings_folder: Option<String>,
    pub default: Option<PathBuf>,
}

impl Inputs {
    pub fn from_system(flag: Option<PathBuf>) -> Inputs {
        Inputs {
            flag,
            env: std::env::var(ENV_DIR).ok(),
            settings_folder: app_data_dir().map(|d| Storage::new(d).load_settings().folder),
            default: dirs::document_dir()
                .map(|docs| default_folder(onedrive_root().as_deref(), &docs)),
        }
    }
}

/// The folder to use and where it came from; `None` if nothing names one.
pub fn choose(inputs: &Inputs) -> Option<(PathBuf, Source)> {
    let text = |s: &Option<String>| {
        s.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
    };
    inputs
        .flag
        .clone()
        .filter(|p| !p.as_os_str().is_empty())
        .map(|p| (p, Source::Flag))
        .or_else(|| text(&inputs.env).map(|p| (p, Source::Env)))
        .or_else(|| text(&inputs.settings_folder).map(|p| (p, Source::Settings)))
        .or_else(|| inputs.default.clone().map(|p| (p, Source::Default)))
}

/// The app's data folder, as Tauri's `app_data_dir` resolves it.
fn app_data_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|d| d.join(APP_IDENTIFIER))
}

/// Settings of the installed app, for the template language.
pub fn app_settings() -> Settings {
    app_data_dir()
        .map(|d| Storage::new(d).load_settings())
        .unwrap_or_default()
}

/// `path` relative to the current directory made absolute, for messages.
pub fn absolute(path: &Path) -> PathBuf {
    std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn precedence_is_flag_env_settings_default() {
        let all = Inputs {
            flag: Some("F".into()),
            env: Some("E".into()),
            settings_folder: Some("S".into()),
            default: Some("D".into()),
        };
        assert_eq!(choose(&all), Some(("F".into(), Source::Flag)));
        let no_flag = Inputs {
            flag: None,
            ..all.clone()
        };
        assert_eq!(choose(&no_flag), Some(("E".into(), Source::Env)));
        let blank_env = Inputs {
            env: Some("  ".into()),
            ..no_flag.clone()
        };
        assert_eq!(choose(&blank_env), Some(("S".into(), Source::Settings)));
        let unset = Inputs {
            settings_folder: Some(String::new()),
            ..blank_env
        };
        assert_eq!(choose(&unset), Some(("D".into(), Source::Default)));
        assert_eq!(choose(&Inputs::default()), None);
    }

    #[test]
    fn identifier_matches_tauri_conf() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], APP_IDENTIFIER);
    }
}
