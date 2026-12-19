//! Data sources: the local tips folder, plus arXiv, Crossref and Open-Meteo.
//! Parsing functions are pure and tested; the async fetchers are thin.

mod conflicts;
pub mod folder;
pub mod meta;
mod net;
pub mod par;
mod rename;
pub mod trash;
pub mod weather;
