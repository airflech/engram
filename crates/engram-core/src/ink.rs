//! The colour a topic is drawn in.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Ink {
    Blue,
    Red,
    Green,
    Violet,
    Amber,
}

impl Ink {
    pub const ALL: [Self; 5] = [
        Self::Blue,
        Self::Red,
        Self::Green,
        Self::Violet,
        Self::Amber,
    ];

    pub const fn name(self) -> &'static str {
        match self {
            Self::Blue => "blue",
            Self::Red => "red",
            Self::Green => "green",
            Self::Violet => "violet",
            Self::Amber => "amber",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|i| i.name() == name)
    }

    /// The colour of a topic nobody chose one for: topics made one after
    /// another differ, and a topic keeps its colour when others come and go.
    pub fn for_id(id: i64) -> Self {
        let i = usize::try_from((id - 1).rem_euclid(5)).unwrap_or(0);
        Self::ALL[i]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_round_trip_and_match_json() {
        for ink in Ink::ALL {
            assert_eq!(Ink::from_name(ink.name()), Some(ink));
            let json = serde_json::to_string(&ink).unwrap();
            assert_eq!(json, format!("\"{}\"", ink.name()));
        }
        assert_eq!(Ink::from_name("pink"), None);
    }

    #[test]
    fn neighbours_differ_and_colours_repeat_after_five() {
        assert_eq!(Ink::for_id(1), Ink::Blue);
        assert_ne!(Ink::for_id(1), Ink::for_id(2));
        assert_eq!(Ink::for_id(6), Ink::for_id(1));
        assert_eq!(Ink::for_id(0), Ink::Amber);
    }
}
