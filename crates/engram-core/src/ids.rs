//! Typed ids, so a deck id cannot be passed where an exercise id is expected.

use serde::{Deserialize, Serialize};
use std::fmt;

macro_rules! id {
    ($($(#[$doc:meta])* $name:ident),* $(,)?) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[cfg_attr(feature = "ts", derive(ts_rs::TS))]
        #[serde(transparent)]
        pub struct $name(#[cfg_attr(feature = "ts", ts(type = "number"))] pub i64);

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                self.0.fmt(f)
            }
        }
    )*};
}

id!(
    /// A space: the top level, such as a university course.
    SpaceId,
    /// A deck: a topic inside a space; decks nest.
    DeckId,
    /// One exercise.
    ExerciseId,
    /// Everything an AI program added in one call.
    BatchId,
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_serialize_as_plain_numbers() {
        assert_eq!(serde_json::to_string(&DeckId(7)).unwrap(), "7");
        assert_eq!(
            serde_json::from_str::<ExerciseId>("42").unwrap(),
            ExerciseId(42)
        );
        assert_eq!(SpaceId(3).to_string(), "3");
    }
}
