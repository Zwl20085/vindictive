//! Tauri application layer: state, commands, background scheduler, tray,
//! windows. Everything with side effects lives here.

pub mod app_window;
pub mod board;
#[cfg(test)]
mod capabilities;
pub mod commands;
#[cfg(test)]
mod contract;
pub mod editor;
pub mod foreground;
pub mod hotkeys;
pub mod navigation;
pub mod notify;
pub mod overrides;
pub mod peek;
#[cfg(test)]
mod perf;
pub mod scheduler;
pub mod settings;
pub mod state;
pub mod storage;
pub mod tip_actions;
pub mod trash_actions;
pub mod tray;
pub mod undo;
pub mod update_check;
pub mod updater;
pub mod windows;
