//! Exercise kinds supported by engram.

use serde::{Deserialize, Serialize};
use std::fmt;
use std::str::FromStr;

/// Every kind of exercise the app knows how to show and grade.
///
/// Kinds are ordered from recognition to free recall: later kinds demand
/// more effort from memory and therefore strengthen it more.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ExerciseKind {
    /// Question on the front, answer on the back.
    Flashcard,
    /// Text with hidden parts to recall.
    Cloze,
    /// Pick one or several correct options.
    MultipleChoice,
    /// Judge a statement as true or false.
    TrueFalse,
    /// Type the answer from memory.
    TypeIn,
    /// Put items in the right order.
    Ordering,
    /// Connect pairs.
    Matching,
    /// Sort items into categories.
    Categorize,
    /// Recall labels hidden on an image.
    ImageOcclusion,
    /// Explain in your own words, then compare with a reference.
    FreeRecall,
}

impl ExerciseKind {
    /// All kinds, in order from recognition to free recall.
    pub const ALL: [Self; 10] = [
        Self::Flashcard,
        Self::TrueFalse,
        Self::MultipleChoice,
        Self::Matching,
        Self::Ordering,
        Self::Categorize,
        Self::Cloze,
        Self::ImageOcclusion,
        Self::TypeIn,
        Self::FreeRecall,
    ];

    /// Stable identifier used in the database and in import packs.
    pub const fn id(self) -> &'static str {
        match self {
            Self::Flashcard => "flashcard",
            Self::Cloze => "cloze",
            Self::MultipleChoice => "multiple_choice",
            Self::TrueFalse => "true_false",
            Self::TypeIn => "type_in",
            Self::Ordering => "ordering",
            Self::Matching => "matching",
            Self::Categorize => "categorize",
            Self::ImageOcclusion => "image_occlusion",
            Self::FreeRecall => "free_recall",
        }
    }

    /// Whether the answer is produced from memory rather than recognized
    /// among given options (the generation effect).
    pub const fn is_generative(self) -> bool {
        matches!(
            self,
            Self::Cloze | Self::TypeIn | Self::ImageOcclusion | Self::FreeRecall
        )
    }
}

impl fmt::Display for ExerciseKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.id())
    }
}

/// Error returned when a string does not name a known exercise kind.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("unknown exercise kind: {0:?}")]
pub struct UnknownKind(pub String);

impl FromStr for ExerciseKind {
    type Err = UnknownKind;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Self::ALL
            .into_iter()
            .find(|k| k.id() == s)
            .ok_or_else(|| UnknownKind(s.to_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_round_trips_through_its_id() {
        for kind in ExerciseKind::ALL {
            assert_eq!(kind.id().parse::<ExerciseKind>(), Ok(kind));
            assert_eq!(kind.to_string(), kind.id());
        }
    }

    #[test]
    fn serde_uses_the_same_id_as_the_database() {
        for kind in ExerciseKind::ALL {
            let json = serde_json::to_string(&kind).unwrap();
            assert_eq!(json, format!("\"{}\"", kind.id()));
        }
    }

    #[test]
    fn ids_are_unique() {
        let mut ids: Vec<_> = ExerciseKind::ALL.iter().map(|k| k.id()).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), ExerciseKind::ALL.len());
    }

    #[test]
    fn unknown_kind_is_rejected() {
        assert_eq!(
            "essay".parse::<ExerciseKind>(),
            Err(UnknownKind("essay".into()))
        );
    }

    #[test]
    fn generative_kinds_are_those_answered_from_memory() {
        assert!(ExerciseKind::TypeIn.is_generative());
        assert!(ExerciseKind::FreeRecall.is_generative());
        assert!(!ExerciseKind::MultipleChoice.is_generative());
        assert!(!ExerciseKind::TrueFalse.is_generative());
    }
}
