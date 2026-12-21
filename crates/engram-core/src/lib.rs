//! Domain model of engram.
//!
//! This crate holds pure logic only: no database, no file system, no UI.
//! Everything here is deterministic and covered by unit and property tests.

pub mod answer;
pub mod cloze;
pub mod content;
pub mod exercise;
pub mod grade;
pub mod ids;
pub mod ink;
pub mod media;
pub mod pack;

pub use answer::{normalize, Verdict};
pub use content::{Content, Exercise, Issue};
pub use exercise::ExerciseKind;
pub use grade::{grade, rating_for, Confidence, GradeError, Outcome, Rating, Response};
pub use ids::{BatchId, DeckId, ExerciseId, SpaceId};
pub use ink::Ink;
pub use media::{MediaInfo, MediaType};

/// Version of the engram core, taken from the workspace manifest.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
