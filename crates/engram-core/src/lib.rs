//! Domain model of engram.
//!
//! This crate holds pure logic only: no database, no file system, no UI.
//! Everything here is deterministic and covered by unit and property tests.

pub mod answer;
pub mod exercise;

pub use answer::{normalize, Verdict};
pub use exercise::ExerciseKind;

/// Version of the engram core, taken from the workspace manifest.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
