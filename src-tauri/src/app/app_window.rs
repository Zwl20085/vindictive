//! App mode: the board as a normal window (frame, taskbar button, minimise
//! and maximise) that opens in front and comes back at the size and place
//! it was left. The window is declared in `tauri.conf.json` as the
//! frameless widget and created hidden; app mode changes its chrome before
//! it is first shown, so the widget's look never flashes. Widget mode keeps
//! the declared window as it is (see `windows::apply_initial`).
//!
//! The size and place are saved to `window.json` in the app data folder
//! (not in `Settings`, which the frontend sends back whole).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use super::settings::Settings;
use super::state::AppState;
use super::{peek, windows};

/// Size of a first app window, in logical pixels, before it is clamped to
/// nine tenths of the work area.
const DEFAULT_SIZE: (f64, f64) = (1200.0, 800.0);
/// Smallest app window, logical pixels (the layout is designed down to 300).
const APP_MIN_SIZE: (f64, f64) = (300.0, 400.0);
/// Smallest widget, logical pixels; matches `minWidth`/`minHeight` in
/// `tauri.conf.json`, restored when switching back to the widget.
const WIDGET_MIN_SIZE: (f64, f64) = (160.0, 200.0);
/// A saved window smaller than this (physical pixels) is not trusted.
const MIN_SAVED: u32 = 100;
/// Windows parks a minimised window at -32000.
const MINIMISED_COORD: i32 = -30000;

/// Where the app window was, in physical pixels: the outer top-left
/// corner and the inner (client) size, plus whether it was maximised.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

/// A monitor's work area: top-left corner and size, physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub origin: (i32, i32),
    pub size: (i32, i32),
}

impl Area {
    fn contains(&self, (x, y): (i32, i32)) -> bool {
        x >= self.origin.0
            && y >= self.origin.1
            && x < self.origin.0 + self.size.0
            && y < self.origin.1 + self.size.1
    }
}

/// Where to put the app window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Placement {
    pub position: (i32, i32),
    pub size: (u32, u32),
    pub maximized: bool,
}

/// Pure placement: the saved geometry when its centre is on one of `areas`
/// (clamped into that area), else `default` (clamped to nine tenths of the
/// primary area) centred on `primary`.
pub fn place(
    saved: Option<WindowGeometry>,
    areas: &[Area],
    primary: Area,
    default: (u32, u32),
) -> Placement {
    let usable = saved.filter(|g| g.width >= MIN_SAVED && g.height >= MIN_SAVED);
    if let Some(g) = usable {
        let centre = (g.x + g.width as i32 / 2, g.y + g.height as i32 / 2);
        if let Some(area) = areas.iter().find(|a| a.contains(centre)) {
            let size = (
                g.width.min(area.size.0.max(1) as u32),
                g.height.min(area.size.1.max(1) as u32),
            );
            let position = windows::clamp_position(
                area.origin,
                area.size,
                (size.0 as i32, size.1 as i32),
                (g.x, g.y),
            );
            return Placement {
                position,
                size,
                maximized: g.maximized,
            };
        }
    }
    let size = (
        default.0.min((primary.size.0.max(1) as u32) * 9 / 10),
        default.1.min((primary.size.1.max(1) as u32) * 9 / 10),
    );
    let position =
        windows::centre_position(primary.origin, primary.size, (size.0 as i32, size.1 as i32));
    Placement {
        position,
        size,
        maximized: false,
    }
}

/// Last place and size seen from window events, not yet saved.
static PENDING: Mutex<Option<WindowGeometry>> = Mutex::new(None);

fn pending() -> std::sync::MutexGuard<'static, Option<WindowGeometry>> {
    PENDING.lock().unwrap_or_else(|p| p.into_inner())
}

/// The app window moved (outer position). Called from the window event, so
/// it only records the value: asking the window from inside a native move
/// loop would need the busy event loop.
pub fn on_moved(x: i32, y: i32) {
    if x <= MINIMISED_COORD || y <= MINIMISED_COORD {
        return;
    }
    let mut p = pending();
    let base = p.unwrap_or_default();
    *p = Some(WindowGeometry { x, y, ..base });
}

/// The app window was resized (inner size). Minimising reports 0 x 0.
pub fn on_resized(width: u32, height: u32) {
    if width == 0 || height == 0 {
        return;
    }
    let mut p = pending();
    let base = p.unwrap_or_default();
    *p = Some(WindowGeometry {
        width,
        height,
        ..base
    });
}

/// Save what the window events recorded. Runs off the main thread (the
/// scheduler, or a task spawned on close), where asking the window whether
/// it is maximised is safe. A maximised window keeps the normal size and
/// place saved before, so un-maximising next time goes back there.
pub fn flush(app: &AppHandle) {
    let Some(seen) = pending().take() else {
        return;
    };
    let state = AppState::from_app(app);
    if state.settings().is_widget() {
        return;
    }
    let maximized = app
        .get_webview_window(windows::MAIN)
        .and_then(|w| w.is_maximized().ok())
        .unwrap_or(false);
    let saved = state.storage().load_window();
    let geometry = match (maximized, saved) {
        (true, Some(before)) => WindowGeometry {
            maximized: true,
            ..before
        },
        (true, None) => WindowGeometry {
            maximized: true,
            ..seen
        },
        (false, _) => WindowGeometry {
            maximized: false,
            ..complete(seen, saved)
        },
    };
    if Some(geometry) == saved {
        return;
    }
    if let Err(e) = state.storage().save_window(&geometry) {
        log::warn!("window size not saved: {e}");
    }
}

/// Fill in what the events did not report (a move without a resize) from
/// the saved geometry.
fn complete(seen: WindowGeometry, saved: Option<WindowGeometry>) -> WindowGeometry {
    let Some(saved) = saved else {
        return seen;
    };
    WindowGeometry {
        width: if seen.width == 0 {
            saved.width
        } else {
            seen.width
        },
        height: if seen.height == 0 {
            saved.height
        } else {
            seen.height
        },
        ..seen
    }
}

fn log_err<E: std::fmt::Display>(what: &str, result: Result<(), E>) {
    if let Err(e) = result {
        log::warn!("app window: {what} failed: {e}");
    }
}

/// Give the board window its app chrome: frame, shadow, taskbar button,
/// minimise and maximise, no window layer.
fn app_chrome(w: &WebviewWindow) {
    log_err("frame", w.set_decorations(true));
    log_err("shadow", w.set_shadow(true));
    log_err("taskbar button", w.set_skip_taskbar(false));
    log_err("resizable", w.set_resizable(true));
    log_err("maximisable", w.set_maximizable(true));
    log_err("minimisable", w.set_minimizable(true));
    log_err(
        "minimum size",
        w.set_min_size(Some(LogicalSize::new(APP_MIN_SIZE.0, APP_MIN_SIZE.1))),
    );
    windows::apply_layer(w, false, false);
}

/// Back to the widget chrome declared in `tauri.conf.json`.
fn widget_chrome(w: &WebviewWindow) {
    if w.is_maximized().unwrap_or(false) {
        log_err("restore", w.unmaximize());
    }
    log_err("frame", w.set_decorations(false));
    log_err("shadow", w.set_shadow(false));
    log_err("taskbar button", w.set_skip_taskbar(true));
    log_err("maximisable", w.set_maximizable(false));
    log_err("minimisable", w.set_minimizable(false));
    log_err(
        "minimum size",
        w.set_min_size(Some(LogicalSize::new(WIDGET_MIN_SIZE.0, WIDGET_MIN_SIZE.1))),
    );
}

fn work_area(m: &tauri::Monitor) -> Area {
    let a = m.work_area();
    Area {
        origin: (a.position.x, a.position.y),
        size: (a.size.width as i32, a.size.height as i32),
    }
}

/// Put the window where `window.json` says, or at a default size centred
/// on the primary monitor.
fn restore_geometry(app: &AppHandle, w: &WebviewWindow) -> Result<(), String> {
    let primary = w
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .or_else(|| w.current_monitor().ok().flatten())
        .ok_or("no monitor found")?;
    let areas: Vec<Area> = w
        .available_monitors()
        .map_err(|e| e.to_string())?
        .iter()
        .map(work_area)
        .collect();
    let scale = primary.scale_factor();
    let default = (
        (DEFAULT_SIZE.0 * scale).round() as u32,
        (DEFAULT_SIZE.1 * scale).round() as u32,
    );
    let saved = AppState::from_app(app).storage().load_window();
    let at = place(saved, &areas, work_area(&primary), default);
    let size = PhysicalSize::new(at.size.0, at.size.1);
    windows::announce_size(app, size.to_logical(w.scale_factor().unwrap_or(scale)));
    w.set_size(size).map_err(|e| e.to_string())?;
    w.set_position(PhysicalPosition::new(at.position.0, at.position.1))
        .map_err(|e| e.to_string())?;
    if at.maximized {
        w.maximize().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Show the app window in front: un-minimise, show, focus.
pub fn bring_to_front(app: &AppHandle) -> Result<(), String> {
    let w = app
        .get_webview_window(windows::MAIN)
        .ok_or("board window missing")?;
    if w.is_minimized().unwrap_or(false) {
        log_err("un-minimise", w.unminimize());
    }
    w.show()
        .and_then(|_| w.set_focus())
        .map_err(|e| e.to_string())
}

/// Turn the board into the app window and show it in front.
pub fn enter(app: &AppHandle) {
    peek::forget();
    let Some(w) = app.get_webview_window(windows::MAIN) else {
        log::warn!("app window: board window missing");
        return;
    };
    app_chrome(&w);
    if let Err(e) = restore_geometry(app, &w) {
        log::warn!("app window: placing it failed: {e}");
    }
    if let Err(e) = bring_to_front(app) {
        log::warn!("app window: showing it failed: {e}");
    }
}

/// Turn the app window back into the widget, as the widget starts up:
/// layer, half-screen size, dock, show.
pub fn leave(app: &AppHandle, settings: &Settings) {
    // Keep where the app window was for the next switch back.
    flush(app);
    let Some(w) = app.get_webview_window(windows::MAIN) else {
        log::warn!("app window: board window missing");
        return;
    };
    widget_chrome(&w);
    windows::start_widget(app, settings);
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRIMARY: Area = Area {
        origin: (0, 0),
        size: (1920, 1040),
    };
    const LEFT: Area = Area {
        origin: (-2560, 0),
        size: (2560, 1400),
    };

    fn geometry(x: i32, y: i32, width: u32, height: u32) -> WindowGeometry {
        WindowGeometry {
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    #[test]
    fn a_first_app_window_is_centred_at_the_default_size() {
        let at = place(None, &[PRIMARY], PRIMARY, (1200, 800));
        assert_eq!(at.size, (1200, 800));
        assert_eq!(at.position, (360, 120));
        assert!(!at.maximized);
        // A small screen gets nine tenths of it.
        let small = Area {
            origin: (0, 0),
            size: (1000, 600),
        };
        let at = place(None, &[small], small, (1200, 800));
        assert_eq!(at.size, (900, 540));
        assert_eq!(at.position, (50, 30));
    }

    #[test]
    fn the_saved_size_and_place_come_back() {
        let saved = geometry(-2000, 100, 1400, 900);
        let at = place(Some(saved), &[PRIMARY, LEFT], PRIMARY, (1200, 800));
        assert_eq!(at.position, (-2000, 100));
        assert_eq!(at.size, (1400, 900));
        let max = WindowGeometry {
            maximized: true,
            ..saved
        };
        assert!(place(Some(max), &[PRIMARY, LEFT], PRIMARY, (1200, 800)).maximized);
    }

    #[test]
    fn a_window_on_a_monitor_that_is_gone_opens_on_the_primary() {
        let saved = geometry(-2000, 100, 1400, 900);
        let at = place(Some(saved), &[PRIMARY], PRIMARY, (1200, 800));
        assert_eq!(at.position, (360, 120));
        assert_eq!(at.size, (1200, 800));
        // Nonsense sizes are not trusted either.
        let tiny = geometry(10, 10, 0, 0);
        assert_eq!(
            place(Some(tiny), &[PRIMARY], PRIMARY, (1200, 800)).size,
            (1200, 800)
        );
    }

    #[test]
    fn a_saved_window_partly_off_screen_is_pulled_in_and_shrunk_to_fit() {
        let saved = geometry(1500, 700, 800, 600);
        let at = place(Some(saved), &[PRIMARY], PRIMARY, (1200, 800));
        assert_eq!(at.position, (1120, 440));
        let huge = geometry(-100, -50, 3000, 2000);
        let at = place(Some(huge), &[PRIMARY], PRIMARY, (1200, 800));
        assert_eq!(at.size, (1920, 1040));
        assert_eq!(at.position, (0, 0));
    }

    #[test]
    fn events_while_minimised_are_ignored_and_moves_keep_the_size() {
        *pending() = None;
        on_moved(-32000, -32000);
        on_resized(0, 0);
        assert_eq!(*pending(), None);
        on_resized(1000, 700);
        on_moved(40, 50);
        assert_eq!(*pending(), Some(geometry(40, 50, 1000, 700)));
        *pending() = None;
        let saved = geometry(0, 0, 1300, 850);
        assert_eq!(
            complete(geometry(5, 6, 0, 0), Some(saved)),
            geometry(5, 6, 1300, 850)
        );
        assert_eq!(complete(geometry(5, 6, 0, 0), None), geometry(5, 6, 0, 0));
    }
}
