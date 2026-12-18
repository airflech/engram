//! FSRS (Free Spaced Repetition Scheduler) via `rs-fsrs`.

use crate::{MemoryState, Phase, Scheduler};
use chrono::{DateTime, Utc};
use engram_core::Rating;
use rs_fsrs::{Card, Parameters, State, FSRS};

/// Settings a learner may change.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FsrsConfig {
    /// Target probability of recall at review time, 0.7–0.97. Higher means
    /// more reviews and better memory.
    pub desired_retention: f64,
    /// Longest gap between reviews, in days.
    pub maximum_interval_days: u32,
    /// Spread due dates slightly so reviews do not pile up on one day.
    pub fuzz: bool,
}

impl Default for FsrsConfig {
    fn default() -> Self {
        Self {
            desired_retention: 0.9,
            maximum_interval_days: 36_500,
            fuzz: true,
        }
    }
}

/// FSRS with default (population-trained) weights.
#[derive(Debug, Clone)]
pub struct Fsrs {
    inner: FSRS,
    max_days: u32,
}

impl Fsrs {
    pub fn new(config: FsrsConfig) -> Self {
        let params = Parameters {
            request_retention: config.desired_retention.clamp(0.7, 0.97),
            maximum_interval: i32::try_from(config.maximum_interval_days).unwrap_or(i32::MAX),
            enable_fuzz: config.fuzz,
            ..Parameters::default()
        };
        Self {
            inner: FSRS::new(params),
            max_days: config.maximum_interval_days,
        }
    }
}

impl Default for Fsrs {
    fn default() -> Self {
        Self::new(FsrsConfig::default())
    }
}

fn to_card(s: &MemoryState) -> Card {
    Card {
        due: s.due,
        stability: s.stability,
        difficulty: s.difficulty,
        elapsed_days: 0, // recomputed by rs-fsrs from last_review
        scheduled_days: i64::from(s.scheduled_days),
        reps: i32::try_from(s.reps).unwrap_or(i32::MAX),
        lapses: i32::try_from(s.lapses).unwrap_or(i32::MAX),
        state: match s.phase {
            Phase::Learning => State::Learning,
            Phase::Review => State::Review,
            Phase::Relearning => State::Relearning,
        },
        last_review: s.last_review,
    }
}

fn from_card(c: &Card) -> MemoryState {
    MemoryState {
        stability: c.stability,
        difficulty: c.difficulty,
        phase: match c.state {
            State::New | State::Learning => Phase::Learning,
            State::Review => Phase::Review,
            State::Relearning => Phase::Relearning,
        },
        due: c.due,
        last_review: c.last_review,
        scheduled_days: u32::try_from(c.scheduled_days.max(0)).unwrap_or(u32::MAX),
        reps: u32::try_from(c.reps.max(0)).unwrap_or(u32::MAX),
        lapses: u32::try_from(c.lapses.max(0)).unwrap_or(u32::MAX),
    }
}

const fn to_rating(r: Rating) -> rs_fsrs::Rating {
    match r {
        Rating::Again => rs_fsrs::Rating::Again,
        Rating::Hard => rs_fsrs::Rating::Hard,
        Rating::Good => rs_fsrs::Rating::Good,
        Rating::Easy => rs_fsrs::Rating::Easy,
    }
}

impl Scheduler for Fsrs {
    fn review(
        &self,
        state: Option<&MemoryState>,
        rating: Rating,
        now: DateTime<Utc>,
    ) -> MemoryState {
        let card = state.map_or_else(
            || Card {
                due: now,
                last_review: now,
                ..Card::default()
            },
            to_card,
        );
        let mut next = from_card(&self.inner.next(card, now, to_rating(rating)).card);
        // rs-fsrs leaves the Easy bonus unclamped; enforce the learner's cap here.
        if next.scheduled_days > self.max_days {
            next.scheduled_days = self.max_days;
            next.due = now + chrono::Duration::days(i64::from(self.max_days));
        }
        next
    }

    #[allow(clippy::cast_precision_loss)] // seconds since review fit an f64 exactly for millennia
    fn retrievability(&self, state: &MemoryState, now: DateTime<Utc>) -> f64 {
        if state.stability <= 0.0 {
            return 0.0;
        }
        let days = ((now - state.last_review).num_seconds().max(0) as f64) / 86_400.0;
        Parameters::forgetting_curve(days, state.stability).clamp(0.0, 1.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, TimeZone};
    use proptest::prelude::*;

    fn t0() -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 18, 9, 0, 0).unwrap()
    }

    fn sched() -> Fsrs {
        Fsrs::new(FsrsConfig {
            fuzz: false,
            ..FsrsConfig::default()
        })
    }

    #[test]
    fn first_review_starts_learning_or_review() {
        let s = sched().review(None, Rating::Good, t0());
        assert_eq!(s.reps, 1);
        assert_eq!(s.lapses, 0);
        assert!(s.due > t0());
        assert!(s.stability > 0.0);
        assert!((1.0..=10.0).contains(&s.difficulty));
    }

    #[test]
    fn better_ratings_never_schedule_sooner() {
        let p = sched().preview(None, t0());
        for w in p.windows(2) {
            assert!(
                w[0].1 <= w[1].1,
                "{:?} should not be later than {:?}",
                w[0],
                w[1]
            );
        }
    }

    #[test]
    fn intervals_grow_with_successful_reviews() {
        let s = sched();
        let mut state = s.review(None, Rating::Good, t0());
        let mut now = state.due;
        let mut last_gap = Duration::zero();
        for _ in 0..5 {
            state = s.review(Some(&state), Rating::Good, now);
            let gap = state.due - now;
            assert!(gap >= last_gap, "gap shrank: {gap} < {last_gap}");
            last_gap = gap;
            now = state.due;
        }
        assert_eq!(state.phase, Phase::Review);
        assert!(
            last_gap >= Duration::days(7),
            "after 6 good reviews the gap is a week or more"
        );
    }

    #[test]
    fn forgetting_counts_a_lapse_and_shortens_the_interval() {
        let s = sched();
        let mut state = s.review(None, Rating::Good, t0());
        for _ in 0..3 {
            let now = state.due;
            state = s.review(Some(&state), Rating::Good, now);
        }
        let before = state.scheduled_days;
        let now = state.due;
        let lapsed = s.review(Some(&state), Rating::Again, now);
        assert_eq!(lapsed.lapses, 1);
        assert_eq!(lapsed.phase, Phase::Relearning);
        assert!(lapsed.due - now < Duration::days(i64::from(before)));
    }

    #[test]
    fn retrievability_decays_over_time() {
        let s = sched();
        let state = s.review(None, Rating::Good, t0());
        let r0 = s.retrievability(&state, t0());
        let r1 = s.retrievability(&state, t0() + Duration::days(1));
        let r30 = s.retrievability(&state, t0() + Duration::days(30));
        assert!((r0 - 1.0).abs() < 1e-9);
        assert!(r1 < r0 && r30 < r1);
        assert!(r30 > 0.0);
    }

    #[test]
    fn retrievability_handles_degenerate_states() {
        let s = sched();
        let mut state = s.review(None, Rating::Good, t0());
        state.stability = 0.0;
        assert!(s.retrievability(&state, t0()).abs() < f64::EPSILON);
        state.stability = 1.0;
        assert!(
            (s.retrievability(&state, t0() - Duration::days(3)) - 1.0).abs() < 1e-9,
            "clock skew"
        );
    }

    #[test]
    fn higher_desired_retention_means_shorter_intervals() {
        let lax = Fsrs::new(FsrsConfig {
            desired_retention: 0.8,
            fuzz: false,
            ..FsrsConfig::default()
        });
        let strict = Fsrs::new(FsrsConfig {
            desired_retention: 0.95,
            fuzz: false,
            ..FsrsConfig::default()
        });
        let run = |s: &Fsrs| {
            let mut st = s.review(None, Rating::Good, t0());
            for _ in 0..3 {
                let now = st.due;
                st = s.review(Some(&st), Rating::Good, now);
            }
            st.scheduled_days
        };
        assert!(run(&strict) < run(&lax));
    }

    #[test]
    fn phase_ids_round_trip() {
        for p in [Phase::Learning, Phase::Review, Phase::Relearning] {
            assert_eq!(Phase::from_id(p.id()), Some(p));
        }
        assert_eq!(Phase::from_id(0), None);
    }

    #[test]
    fn maximum_interval_is_respected() {
        let s = Fsrs::new(FsrsConfig {
            maximum_interval_days: 10,
            fuzz: false,
            ..FsrsConfig::default()
        });
        let mut st = s.review(None, Rating::Easy, t0());
        for _ in 0..8 {
            let now = st.due;
            st = s.review(Some(&st), Rating::Easy, now);
        }
        assert!(st.scheduled_days <= 10);
    }

    proptest! {
        #[test]
        fn any_rating_sequence_keeps_state_sane(ratings in proptest::collection::vec(1u8..=4, 1..25)) {
            let s = Fsrs::default();
            let mut now = t0();
            let mut st: Option<MemoryState> = None;
            for r in ratings {
                let next = s.review(st.as_ref(), Rating::from_value(r).unwrap(), now);
                prop_assert!(next.due >= now);
                prop_assert!(next.stability.is_finite() && next.stability > 0.0);
                prop_assert!((1.0..=10.0).contains(&next.difficulty));
                now = next.due;
                st = Some(next);
            }
        }
    }
}
