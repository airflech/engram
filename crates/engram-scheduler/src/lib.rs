//! When to show each exercise next.
//!
//! The rest of engram talks to the [`Scheduler`] trait only, so the
//! algorithm can be swapped or tuned (e.g. parameters optimized from the
//! learner's own history) without touching storage or UI.

mod fsrs;

pub use fsrs::{Fsrs, FsrsConfig};

use chrono::{DateTime, Duration, Utc};
use engram_core::Rating;
use serde::{Deserialize, Serialize};

/// Learning phase of an exercise.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    /// Shown for the first time today.
    Learning,
    /// Remembered; shown at growing intervals.
    Review,
    /// Forgotten after being learned; relearning in short steps.
    Relearning,
}

impl Phase {
    pub const fn id(self) -> u8 {
        match self {
            Self::Learning => 1,
            Self::Review => 2,
            Self::Relearning => 3,
        }
    }

    pub const fn from_id(id: u8) -> Option<Self> {
        match id {
            1 => Some(Self::Learning),
            2 => Some(Self::Review),
            3 => Some(Self::Relearning),
            _ => None,
        }
    }
}

/// What the scheduler knows about one exercise after at least one review.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryState {
    /// Days until recall probability drops to 90%.
    pub stability: f64,
    /// 1 (easy) to 10 (hard).
    pub difficulty: f64,
    pub phase: Phase,
    pub due: DateTime<Utc>,
    pub last_review: DateTime<Utc>,
    /// Days between `last_review` and `due` as scheduled.
    pub scheduled_days: u32,
    pub reps: u32,
    /// Times forgotten after being learned.
    pub lapses: u32,
}

/// A spaced-repetition algorithm.
pub trait Scheduler: Send + Sync {
    /// State after answering with `rating` at `now`. `None` means the
    /// exercise has never been reviewed.
    fn review(
        &self,
        state: Option<&MemoryState>,
        rating: Rating,
        now: DateTime<Utc>,
    ) -> MemoryState;

    /// Probability of recalling the exercise at `now`, from 0 to 1.
    fn retrievability(&self, state: &MemoryState, now: DateTime<Utc>) -> f64;

    /// How long until the next review for each possible rating, to show
    /// on rating buttons.
    fn preview(&self, state: Option<&MemoryState>, now: DateTime<Utc>) -> [(Rating, Duration); 4] {
        [Rating::Again, Rating::Hard, Rating::Good, Rating::Easy]
            .map(|r| (r, self.review(state, r, now).due - now))
    }
}
