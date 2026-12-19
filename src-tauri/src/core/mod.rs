//! Pure domain logic: no Tauri, no network, no clock. Everything here takes
//! `now` as a parameter so it can be tested deterministically.

pub mod capture;
pub mod checklist;
mod complete;
pub mod deadline;
pub mod edit;
pub mod frontmatter;
pub mod header;
pub mod nextup;
pub mod plainword;
pub mod recur;
mod rewrite;
pub mod template;
pub mod timeparse;
pub mod tip;
