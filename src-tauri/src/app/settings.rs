//! User settings, persisted as JSON in the app config directory.

use serde::{Deserialize, Serialize};

use std::path::Path;

use tauri_plugin_global_shortcut::Shortcut;

use crate::core::edit::highlight_words;
use crate::sync::weather::MAX_LOCATION_CHARS;

pub const MIN_COLUMNS: u32 = 2;
pub const MAX_COLUMNS: u32 = 6;
/// Window opacity range, percent. Below the minimum the board is unusable.
pub const MIN_WINDOW_OPACITY: u8 = 20;
pub const MAX_WINDOW_OPACITY: u8 = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Dock {
    Left,
    #[default]
    Right,
    Free,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    Dark,
    Light,
    Nerv,
    Cobalt,
    Paper,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    En,
    Zh,
}

/// How the board window behaves.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum WindowMode {
    /// A normal framed, resizable window with a taskbar button that opens
    /// in front and remembers its size and position.
    #[default]
    App,
    /// The desktop widget of 0.7 and before: frameless, docked to a screen
    /// edge, optionally always on top or bottom, with the peek hotkey.
    Widget,
}

/// Row height of the lists.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Density {
    #[default]
    Comfortable,
    Compact,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Absolute path of the folder holding the tip files, normally inside
    /// OneDrive. Empty until the first start fills in the default.
    pub folder: String,
    /// Global shortcut for quick capture.
    pub hotkey: String,
    /// Global shortcut that "peeks" at the board (raises it above other
    /// windows when it lives on the bottom layer); blank turns it off.
    pub board_hotkey: String,
    pub dock: Dock,
    pub always_on_top: bool,
    /// Keep the board beneath every other window (desktop widget style).
    /// Mutually exclusive with `always_on_top`.
    pub always_on_bottom: bool,
    pub autostart: bool,
    pub notify_new_tips: bool,
    pub theme: Theme,
    pub columns: u32,
    /// UI language of the board and capture windows.
    pub language: Language,
    /// Place name for the weather panel; empty turns weather off.
    pub weather_location: String,
    /// Show the clock / date / weather panel above the tiles.
    pub show_panel: bool,
    /// Command that opens a file for "Edit locally"; blank means the system
    /// default application for `.md`.
    pub editor_command: String,
    /// Resize the window height to fit the tiles (up to the work area).
    pub fit_height: bool,
    /// Background opacity of the whole window, percent (20..=100). Text stays solid.
    pub window_opacity: u8,
    /// Look for a new release in the background and say so with a toast.
    /// Installing stays a manual step (tray: "Check for updates…").
    pub auto_update_check: bool,
    /// Words or phrases highlighted on every tile and body, on top of each
    /// tip's own `highlight:` list. Same rules as that list.
    pub highlight_words: Vec<String>,
    /// App window or desktop widget. The peek hotkey, the window layers
    /// (`always_on_top`, `always_on_bottom`), docking and fit-height apply
    /// only to the widget. Missing in a settings file means `app`.
    pub window_mode: WindowMode,
    /// True after an existing install was moved to app mode, until the user
    /// dismisses the one-time notice about it.
    pub window_notice: bool,
    pub density: Density,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            folder: String::new(),
            hotkey: "Ctrl+Shift+Space".into(),
            board_hotkey: "Ctrl+Alt+Shift+Space".into(),
            dock: Dock::Right,
            always_on_top: false,
            always_on_bottom: true,
            autostart: true,
            notify_new_tips: true,
            theme: Theme::Dark,
            columns: 4,
            language: Language::En,
            weather_location: "Nottingham".into(),
            show_panel: true,
            editor_command: "code".into(),
            fit_height: true,
            window_opacity: 50,
            auto_update_check: true,
            highlight_words: Vec::new(),
            window_mode: WindowMode::App,
            window_notice: false,
            density: Density::Comfortable,
        }
    }
}

impl Settings {
    /// Settings written before "always on bottom" existed (or by hand) may
    /// ask for both layers; "on top" was the explicit choice, so it wins.
    pub fn repaired(self) -> Settings {
        if self.always_on_top && self.always_on_bottom {
            Settings {
                always_on_bottom: false,
                ..self
            }
        } else {
            self
        }
    }

    /// Settings read from a saved file, as JSON. A file from before window
    /// modes (no `window_mode` key) is an existing install: it moves to app
    /// mode and gets the one-time notice. `None` if the text is not settings.
    pub fn from_saved(text: &str) -> Option<Settings> {
        let value: serde_json::Value = serde_json::from_str(text).ok()?;
        let migrating = value.is_object() && value.get("window_mode").is_none();
        let settings: Settings = serde_json::from_value(value).ok()?;
        Some(if migrating {
            Settings {
                window_mode: WindowMode::App,
                window_notice: true,
                ..settings
            }
        } else {
            settings
        })
    }

    pub fn is_widget(&self) -> bool {
        self.window_mode == WindowMode::Widget
    }

    /// The settings the window, hotkey and peek code act on. In widget mode
    /// they are these settings unchanged; in app mode the peek hotkey and
    /// both window layers are off (the stored values stay for a switch back).
    pub fn for_windows(&self) -> Settings {
        if self.is_widget() {
            self.clone()
        } else {
            Settings {
                board_hotkey: String::new(),
                always_on_top: false,
                always_on_bottom: false,
                ..self.clone()
            }
        }
    }

    /// True once a tips folder is set.
    pub fn is_configured(&self) -> bool {
        !self.folder.trim().is_empty()
    }

    /// Validate and normalise. Returns a new, cleaned `Settings`.
    pub fn validated(&self) -> Result<Settings, String> {
        let mut s = self.clone();
        s.folder = s.folder.trim().to_string();
        if s.is_configured() && !Path::new(&s.folder).is_absolute() {
            return Err(format!(
                "tips folder must be a full path such as C:/Users/you/OneDrive/Vindictive, not {:?}",
                s.folder
            ));
        }
        if !(MIN_COLUMNS..=MAX_COLUMNS).contains(&s.columns) {
            return Err(format!(
                "columns must be between {MIN_COLUMNS} and {MAX_COLUMNS}"
            ));
        }
        s.hotkey = s.hotkey.trim().to_string();
        if s.hotkey.is_empty() {
            return Err("hotkey cannot be empty".into());
        }
        let capture = parse_shortcut("hotkey", &s.hotkey)?;
        s.board_hotkey = s.board_hotkey.trim().to_string();
        if !s.board_hotkey.is_empty() && parse_shortcut("board hotkey", &s.board_hotkey)? == capture
        {
            return Err("the board hotkey must be different from the capture hotkey".into());
        }
        s.weather_location = s
            .weather_location
            .trim()
            .chars()
            .take(MAX_LOCATION_CHARS)
            .collect();
        s.editor_command = s.editor_command.trim().to_string();
        if !(MIN_WINDOW_OPACITY..=MAX_WINDOW_OPACITY).contains(&s.window_opacity) {
            return Err(format!(
                "window opacity must be between {MIN_WINDOW_OPACITY} and {MAX_WINDOW_OPACITY} percent"
            ));
        }
        if s.always_on_top && s.always_on_bottom {
            return Err("always on top and always on bottom cannot both be on".into());
        }
        s.highlight_words = highlight_words(std::mem::take(&mut s.highlight_words))?;
        Ok(s)
    }
}

fn parse_shortcut(what: &str, text: &str) -> Result<Shortcut, String> {
    text.parse::<Shortcut>()
        .map_err(|e| format!("{what} {text:?} is not valid: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_saved_with_show_done_still_load() {
        // Up to 0.7.0 the board had a "show done" switch; the Done view
        // replaced it. A saved file that still has the key loads as before.
        let saved = r#"{"folder":"C:/tips","columns":5,"show_done":true,"language":"zh"}"#;
        let s: Settings = serde_json::from_str(saved).unwrap();
        assert_eq!(s.folder, "C:/tips");
        assert_eq!(s.columns, 5);
        assert_eq!(s.language, Language::Zh);
        assert!(!serde_json::to_string(&s).unwrap().contains("show_done"));
    }

    #[test]
    fn defaults_are_valid() {
        let s = Settings::default().validated().unwrap();
        assert!(s.folder.is_empty());
        assert!(!s.is_configured());
    }

    #[test]
    fn validation_catches_bad_values() {
        let s = Settings {
            columns: 9,
            ..Default::default()
        };
        assert!(s.validated().is_err());
        let s = Settings {
            folder: "relative/tips".into(),
            ..Default::default()
        };
        assert!(s.validated().is_err());
        let s = Settings {
            hotkey: "  ".into(),
            ..Default::default()
        };
        assert!(s.validated().is_err());
    }

    #[test]
    fn hotkey_must_parse() {
        let s = Settings {
            hotkey: "Ctrl+Shift+Space".into(),
            ..Default::default()
        };
        assert!(s.validated().is_ok());
        let s = Settings {
            hotkey: "Ctrl+Banana".into(),
            ..Default::default()
        };
        assert!(s.validated().is_err());
    }

    #[test]
    fn board_hotkey_is_optional_but_must_parse_and_differ() {
        let s = Settings::default().validated().unwrap();
        assert_eq!(s.board_hotkey, "Ctrl+Alt+Shift+Space");
        let off = Settings {
            board_hotkey: "   ".into(),
            ..Default::default()
        }
        .validated()
        .unwrap();
        assert_eq!(off.board_hotkey, "", "blank turns the peek hotkey off");
        let bad = Settings {
            board_hotkey: "Ctrl+Banana".into(),
            ..Default::default()
        };
        assert!(bad.validated().is_err());
        let same = Settings {
            hotkey: "Ctrl+Shift+K".into(),
            board_hotkey: " ctrl+shift+k ".into(),
            ..Default::default()
        };
        let err = same.validated().unwrap_err();
        assert!(err.contains("different"), "{err}");
    }

    #[test]
    fn settings_from_0_3_get_the_new_keys() {
        let s: Settings = serde_json::from_str(
            r#"{"folder":"D:/tips","hotkey":"Ctrl+Shift+Space","always_on_bottom":true,"window_opacity":50}"#,
        )
        .unwrap();
        assert_eq!(s.board_hotkey, "Ctrl+Alt+Shift+Space");
        assert!(s.auto_update_check);
        assert!(s.validated().is_ok());
        let off: Settings =
            serde_json::from_str(r#"{"auto_update_check":false,"board_hotkey":""}"#).unwrap();
        assert!(!off.auto_update_check);
        assert_eq!(off.validated().unwrap().board_hotkey, "");
    }

    #[test]
    fn normalises_the_folder() {
        let s = Settings {
            folder: "  C:/Users/me/OneDrive/Vindictive  ".into(),
            ..Default::default()
        }
        .validated()
        .unwrap();
        assert_eq!(s.folder, "C:/Users/me/OneDrive/Vindictive");
        assert!(s.is_configured());
    }

    #[test]
    fn old_github_settings_still_load() {
        let s: Settings = serde_json::from_str(
            r#"{"owner":"x","repo":"y","branch":"main","dir":"tips","poll_seconds":60,"push_interval_minutes":60,"theme":"light"}"#,
        )
        .unwrap();
        assert_eq!(s.theme, Theme::Light);
        assert!(!s.is_configured());
    }

    #[test]
    fn json_roundtrip_with_missing_keys() {
        let s: Settings = serde_json::from_str(r#"{"folder":"D:/tips"}"#).unwrap();
        assert_eq!(s.folder, "D:/tips");
        assert_eq!(s.language, Language::En);
        assert!(s.show_panel);
        assert_eq!(s.editor_command, "code");
        assert!(s.fit_height);
        assert!(!s.always_on_top);
        assert!(s.always_on_bottom);
        assert!(s.autostart);
        assert_eq!(s.window_opacity, 50);
        let dim = Settings {
            window_opacity: 5,
            ..Default::default()
        };
        assert!(dim.validated().is_err());
        assert_eq!(s.weather_location, "Nottingham");
        let text = serde_json::to_string(&s).unwrap();
        assert_eq!(serde_json::from_str::<Settings>(&text).unwrap(), s);
    }

    #[test]
    fn highlight_words_default_empty_and_are_cleaned() {
        let s: Settings = serde_json::from_str(r#"{"folder":"D:/tips"}"#).unwrap();
        assert!(s.highlight_words.is_empty());
        let text = serde_json::to_string(&s).unwrap();
        assert!(text.contains("\"highlight_words\":[]"), "{text}");
        assert_eq!(serde_json::from_str::<Settings>(&text).unwrap(), s);
        let s: Settings = serde_json::from_str(
            r#"{"highlight_words":[" deadline ","Deadline","","Reviewer 2"]}"#,
        )
        .unwrap();
        assert_eq!(
            s.validated().unwrap().highlight_words,
            vec!["deadline", "Reviewer 2"]
        );
        let short = Settings {
            highlight_words: vec!["x".into()],
            ..Default::default()
        };
        assert!(short.validated().unwrap_err().contains("too short"));
    }

    #[test]
    fn top_and_bottom_are_exclusive() {
        let both = Settings {
            always_on_top: true,
            always_on_bottom: true,
            ..Default::default()
        };
        assert!(both.validated().is_err());
        let bottom = Settings::default().validated().unwrap();
        assert!(bottom.always_on_bottom, "on bottom by default");
        assert!(!bottom.always_on_top);
        // An old file that only says "on top" gets the new default too, and
        // is repaired rather than left invalid.
        let old: Settings = serde_json::from_str(r#"{"always_on_top":true}"#).unwrap();
        let fixed = old.repaired();
        assert!(fixed.always_on_top && !fixed.always_on_bottom);
        assert!(fixed.validated().is_ok());
        let parsed: Settings = serde_json::from_str(r#"{"always_on_bottom":true}"#).unwrap();
        assert!(parsed.always_on_bottom);
    }

    #[test]
    fn language_and_weather_fields() {
        let s: Settings =
            serde_json::from_str(r#"{"language":"zh","weather_location":"  Tokyo  "}"#).unwrap();
        assert_eq!(s.language, Language::Zh);
        let clean = s.validated().unwrap();
        assert_eq!(clean.weather_location, "Tokyo");
        assert!(serde_json::to_string(&clean)
            .unwrap()
            .contains("\"language\":\"zh\""));
        assert!(serde_json::from_str::<Settings>(r#"{"language":"fr"}"#).is_err());
        let long = Settings {
            weather_location: "x".repeat(200),
            ..Default::default()
        }
        .validated()
        .unwrap();
        assert_eq!(long.weather_location.chars().count(), MAX_LOCATION_CHARS);
    }

    /// A settings file exactly as 0.7.0 wrote it (every key of that
    /// version, pretty-printed by `Storage::write`).
    const SAVED_0_7_0: &str = r#"{
  "folder": "C:\\Users\\me\\OneDrive\\Vindictive",
  "hotkey": "Ctrl+Shift+Space",
  "board_hotkey": "Ctrl+Alt+Shift+Space",
  "dock": "left",
  "always_on_top": false,
  "always_on_bottom": true,
  "autostart": true,
  "notify_new_tips": true,
  "theme": "nerv",
  "columns": 4,
  "language": "zh",
  "weather_location": "Nottingham",
  "show_panel": true,
  "editor_command": "code",
  "fit_height": true,
  "window_opacity": 50,
  "auto_update_check": true,
  "highlight_words": ["deadline"]
}"#;

    #[test]
    fn default_window_mode_is_app() {
        let s = Settings::default();
        assert_eq!(s.window_mode, WindowMode::App);
        assert!(!s.window_notice, "a new install has nothing to be told");
        assert_eq!(s.density, Density::Comfortable);
        assert!(s.validated().is_ok());
        let json = serde_json::to_value(&s).unwrap();
        assert_eq!(json["window_mode"], "app");
        assert_eq!(json["window_notice"], false);
        assert_eq!(json["density"], "comfortable");
        // Keys missing from what the frontend sends read as the defaults.
        let sent: Settings = serde_json::from_str(r#"{"folder":"D:/tips"}"#).unwrap();
        assert_eq!(sent.window_mode, WindowMode::App);
        assert!(!sent.window_notice);
    }

    #[test]
    fn old_settings_files_load_in_app_mode_with_the_notice() {
        let old_shapes = [
            SAVED_0_7_0,
            // 0.7.0 with the 0.6 "show done" switch still in it.
            r#"{"folder":"C:/tips","columns":5,"show_done":true,"language":"zh"}"#,
            // 0.3.x
            r#"{"folder":"D:/tips","hotkey":"Ctrl+Shift+Space","always_on_bottom":true,"window_opacity":50}"#,
            // 0.2.x, the GitHub era.
            r#"{"owner":"x","repo":"y","branch":"main","dir":"tips","poll_seconds":60,"theme":"light"}"#,
        ];
        for text in old_shapes {
            let s = Settings::from_saved(text).unwrap();
            assert_eq!(s.window_mode, WindowMode::App, "{text}");
            assert!(s.window_notice, "{text}");
            assert_eq!(s.density, Density::Comfortable);
            assert!(s.clone().repaired().validated().is_ok(), "{text}");
        }
        let s = Settings::from_saved(SAVED_0_7_0).unwrap();
        // Everything else is read as saved, ready for a switch back.
        assert_eq!(s.folder, "C:\\Users\\me\\OneDrive\\Vindictive");
        assert_eq!(s.dock, Dock::Left);
        assert!(s.always_on_bottom);
        assert_eq!(s.theme, Theme::Nerv);
        assert_eq!(s.language, Language::Zh);
        assert_eq!(s.highlight_words, vec!["deadline"]);
        assert_eq!(s.board_hotkey, "Ctrl+Alt+Shift+Space");
    }

    #[test]
    fn files_with_a_window_mode_load_as_saved() {
        let widget = Settings::from_saved(
            r#"{"folder":"C:/tips","window_mode":"widget","window_notice":false,"density":"compact"}"#,
        )
        .unwrap();
        assert_eq!(widget.window_mode, WindowMode::Widget);
        assert!(!widget.window_notice);
        assert_eq!(widget.density, Density::Compact);
        // Dismissed once: stays dismissed.
        let app = Settings::from_saved(r#"{"window_mode":"app","window_notice":false}"#).unwrap();
        assert!(!app.window_notice);
        // A saved round trip keeps every new key.
        let text = serde_json::to_string_pretty(&widget).unwrap();
        assert_eq!(Settings::from_saved(&text).unwrap(), widget);
        // Not settings at all: no value, so the caller falls back to defaults.
        assert!(Settings::from_saved("{not json").is_none());
        assert!(Settings::from_saved(r#"{"window_mode":"floating"}"#).is_none());
    }

    #[test]
    fn app_mode_turns_the_peek_hotkey_and_layers_off_for_the_window_code() {
        let widget = Settings {
            window_mode: WindowMode::Widget,
            always_on_bottom: true,
            ..Default::default()
        };
        assert_eq!(widget.for_windows(), widget, "widget mode is unchanged");
        let app = Settings {
            window_mode: WindowMode::App,
            always_on_top: true,
            always_on_bottom: false,
            ..Default::default()
        };
        let effective = app.for_windows();
        assert_eq!(effective.board_hotkey, "");
        assert!(!effective.always_on_top && !effective.always_on_bottom);
        assert_eq!(effective.hotkey, app.hotkey, "quick capture stays");
        assert!(app.always_on_top, "the stored value is kept");
    }
}
