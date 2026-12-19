//! Vindictive: a tile board of what to do next.

pub mod app;
pub mod cli;
pub mod core;
pub mod sync;

use tauri::{Manager, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

use app::overrides::Overrides;
use app::settings::Settings;
use app::state::AppState;
use app::storage::Storage;
use app::{
    app_window, commands, hotkeys, peek, scheduler, tip_actions, trash_actions, tray, update_check,
    windows,
};
use sync::folder;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin: a second launch exits at once and the
        // running copy shows its board instead (lifted, if it lives on the
        // bottom layer).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Err(e) = peek::reveal(app) {
                log::warn!("second launch: {e}");
            }
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .targets([
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                        file_name: None,
                    }),
                ])
                .build(),
        )
        .plugin(app::navigation::guard())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        hotkeys::on_shortcut(app, shortcut);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let overrides = Overrides::from_process();
            overrides.mark_process();
            let data_dir = overrides.data_dir_or(app.path().app_data_dir()?);
            if overrides.data_dir.is_some() {
                log::info!("sandbox run: app data in {}", data_dir.display());
            }
            if Overrides::ignored_tips_dir(|name| std::env::var(name).ok()) {
                log::warn!("VINDICTIVE_TIPS_DIR is ignored without VINDICTIVE_DATA_DIR");
            }
            // Managed first: the board window may ask for state right away.
            app.manage(AppState::load(Storage::new(data_dir)));
            let state = app.state::<AppState>();
            if let Some(dir) = &overrides.tips_dir {
                use_tips_dir_for_this_run(&state, dir);
            } else if !state.settings().is_configured() {
                choose_default_folder(app.handle(), &state);
            }
            let settings = state.settings();

            let handle = app.handle().clone();
            tray::build(&handle)?;
            windows::apply_initial(&handle, &settings);
            scheduler::start(handle.clone());
            update_check::start(handle);
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            (windows::MAIN, WindowEvent::CloseRequested { api, .. }) => {
                // Closing the board hides it; the tray keeps the app alive.
                // A lifted board is dropped back first, so it never comes
                // back stuck on top.
                api.prevent_close();
                // The app window's size and place are saved off this thread.
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn(async move { app_window::flush(&app) });
                if let Err(e) = windows::hide_main(window.app_handle()) {
                    log::warn!("close: {e}");
                }
            }
            (windows::MAIN, WindowEvent::Focused(true)) => peek::on_focus(),
            (windows::MAIN, WindowEvent::Focused(false)) => {
                peek::on_blur(window.app_handle(), true);
            }
            (windows::MAIN, WindowEvent::Moved(at)) => {
                peek::on_interaction();
                if in_app_mode(window.app_handle()) {
                    app_window::on_moved(at.x, at.y);
                }
            }
            (windows::MAIN, WindowEvent::Resized(size)) => {
                peek::on_interaction();
                if in_app_mode(window.app_handle()) {
                    app_window::on_resized(size.width, size.height);
                }
            }
            (windows::CAPTURE, WindowEvent::Focused(false)) => {
                windows::on_capture_blur(window.app_handle());
                // A capture opened over a lifted board hands focus on; if it
                // went to another app, the peek ends here.
                peek::on_blur(window.app_handle(), false);
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_state,
            commands::sync_now,
            commands::mark_done,
            commands::reopen,
            commands::snooze,
            trash_actions::delete_tip,
            trash_actions::list_trash,
            trash_actions::restore_tip,
            trash_actions::empty_trash,
            commands::edit_local,
            commands::reveal_tip,
            commands::open_folder,
            commands::pick_folder,
            commands::set_color,
            commands::set_size,
            commands::set_order,
            tip_actions::set_pinned,
            tip_actions::set_stage,
            tip_actions::check_item,
            tip_actions::undo,
            commands::update_tip,
            commands::fit_window,
            commands::create_tip,
            commands::create_tip_full,
            commands::save_settings,
            commands::fetch_image,
            commands::enrich_tip,
            commands::fetch_weather,
            commands::show_capture,
            commands::hide_capture,
            commands::dock_window,
            commands::dismiss_window_notice,
            commands::frontend_log,
            commands::quit,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Vindictive");
}

/// True when the board is the app window (not the widget). False until the
/// state exists: window events can arrive before `setup` has run.
fn in_app_mode(app: &tauri::AppHandle) -> bool {
    app.try_state::<AppState>()
        .is_some_and(|state| !state.settings().is_widget())
}

/// `VINDICTIVE_TIPS_DIR`: the tips folder for this run, in memory only.
fn use_tips_dir_for_this_run(state: &AppState, dir: &std::path::Path) {
    match commands::ensure_folder(dir) {
        Ok(path) => {
            log::info!("tips folder for this run: {}", path.display());
            state.with(|i| i.settings.folder = path.display().to_string());
        }
        Err(e) => log::warn!("{e}"),
    }
}

/// First start (or first start after the GitHub era): use `Vindictive` in
/// OneDrive, or in Documents without OneDrive, so there is nothing to set up.
fn choose_default_folder(app: &tauri::AppHandle, state: &AppState) {
    let documents = app
        .path()
        .document_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."));
    let target = folder::default_folder(folder::onedrive_root().as_deref(), &documents);
    match commands::ensure_folder(&target) {
        Ok(path) => {
            let settings = Settings {
                folder: path.display().to_string(),
                ..state.settings()
            };
            match state.set_settings(settings) {
                Ok(()) => log::info!("tips folder: {}", path.display()),
                Err(e) => log::warn!("tips folder not saved: {e}"),
            }
        }
        Err(e) => log::warn!("{e}"),
    }
}
