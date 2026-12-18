//! FSRS-6 (Free Spaced Repetition Scheduler), implemented in-house.
//!
//! This follows the reference implementation, py-fsrs v6
//! (<https://github.com/open-spaced-repetition/py-fsrs>), with its default
//! parameters, learning steps (1 min, 10 min) and relearning step (10 min).
//! Its unit-test vectors are ported below, so schedules match the reference.
//!
//! Two deliberate differences:
//! - `MemoryState` stores no learning-step index. With fixed steps the index
//!   is fully determined by the gap between the last review and the due time,
//!   so it is recovered from that (see [`current_step`]).
//! - Fuzz is deterministic: the random factor is a hash of the review time and
//!   the card's state, so a preview shows exactly what the review will do.

use crate::{MemoryState, Phase, Scheduler};
use engram_core::Rating;
use jiff::{SignedDuration, Timestamp};

/// FSRS-6 default weights (population-trained), w0..w20.
const W: [f64; 21] = [
    0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
    0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

const STABILITY_MIN: f64 = 0.001;
const DIFFICULTY_MIN: f64 = 1.0;
const DIFFICULTY_MAX: f64 = 10.0;
const SECS_PER_DAY: i64 = 86_400;

/// Short steps for new exercises, in seconds.
const LEARNING_STEPS: &[i64] = &[60, 600];
/// Short steps after a lapse, in seconds.
const RELEARNING_STEPS: &[i64] = &[600];

/// `(start, end, factor)`: each day of the interval within `start..end`
/// widens the fuzz range by `factor` days.
const FUZZ_RANGES: [(f64, f64, f64); 3] = [
    (2.5, 7.0, 0.15),
    (7.0, 20.0, 0.1),
    (20.0, f64::INFINITY, 0.05),
];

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
    desired_retention: f64,
    max_days: u32,
    fuzz: bool,
}

impl Fsrs {
    pub fn new(config: FsrsConfig) -> Self {
        let desired_retention = if config.desired_retention.is_nan() {
            FsrsConfig::default().desired_retention
        } else {
            config.desired_retention.clamp(0.7, 0.97)
        };
        Self {
            desired_retention,
            max_days: config.maximum_interval_days.max(1),
            fuzz: config.fuzz,
        }
    }
}

impl Default for Fsrs {
    fn default() -> Self {
        Self::new(FsrsConfig::default())
    }
}

// --- Memory model -----------------------------------------------------------

/// The forgetting curve's exponent; FSRS-6 trains it as w20.
const DECAY: f64 = -W[20];

/// Chosen so that recall is 90% after `stability` days.
fn factor() -> f64 {
    0.9f64.powf(1.0 / DECAY) - 1.0
}

fn forgetting_curve(elapsed_days: f64, stability: f64) -> f64 {
    (1.0 + factor() * elapsed_days / stability).powf(DECAY)
}

fn rating_value(rating: Rating) -> f64 {
    f64::from(rating.value())
}

fn initial_stability(rating: Rating) -> f64 {
    W[usize::from(rating.value()) - 1].max(STABILITY_MIN)
}

fn initial_difficulty(rating: Rating) -> f64 {
    W[4] - (W[5] * (rating_value(rating) - 1.0)).exp() + 1.0
}

fn next_difficulty(difficulty: f64, rating: Rating) -> f64 {
    let delta = -W[6] * (rating_value(rating) - 3.0);
    let damped = difficulty + (10.0 - difficulty) * delta / 9.0;
    // Mean reversion towards the (unclamped) initial difficulty of Easy.
    let reverted = W[7] * initial_difficulty(Rating::Easy) + (1.0 - W[7]) * damped;
    reverted.clamp(DIFFICULTY_MIN, DIFFICULTY_MAX)
}

/// Stability after a review on the same day as the previous one.
fn short_term_stability(stability: f64, rating: Rating) -> f64 {
    let mut increase =
        (W[17] * (rating_value(rating) - 3.0 + W[18])).exp() * stability.powf(-W[19]);
    if rating != Rating::Again {
        increase = increase.max(1.0);
    }
    (stability * increase).max(STABILITY_MIN)
}

fn recall_stability(difficulty: f64, stability: f64, retrievability: f64, rating: Rating) -> f64 {
    let hard_penalty = if rating == Rating::Hard { W[15] } else { 1.0 };
    let easy_bonus = if rating == Rating::Easy { W[16] } else { 1.0 };
    stability
        * (1.0
            + W[8].exp()
                * (11.0 - difficulty)
                * stability.powf(-W[9])
                * (((1.0 - retrievability) * W[10]).exp() - 1.0)
                * hard_penalty
                * easy_bonus)
}

fn forget_stability(difficulty: f64, stability: f64, retrievability: f64) -> f64 {
    let long_term = W[11]
        * difficulty.powf(-W[12])
        * ((stability + 1.0).powf(W[13]) - 1.0)
        * ((1.0 - retrievability) * W[14]).exp();
    let short_term = stability / (W[17] * W[18]).exp();
    long_term.min(short_term)
}

/// Stability after a review at least a day after the previous one.
fn long_term_stability(
    difficulty: f64,
    stability: f64,
    retrievability: f64,
    rating: Rating,
) -> f64 {
    let next = if rating == Rating::Again {
        forget_stability(difficulty, stability, retrievability)
    } else {
        recall_stability(difficulty, stability, retrievability, rating)
    };
    next.max(STABILITY_MIN)
}

// --- Scheduling -------------------------------------------------------------

/// Where a review sends the exercise.
enum Next {
    /// Stay in (re)learning; due again after this many seconds.
    Step(i64),
    /// Graduate to (or stay in) review at a day interval.
    Review,
}

/// Which step of `steps` an exercise in (re)learning is on. A card on step
/// `i` was last scheduled at least `steps[i]` after its review (Hard keeps the
/// step with a gap between `steps[i]` and `steps[i + 1]`), so the step is the
/// last one not longer than that gap.
fn current_step(steps: &[i64], state: &MemoryState) -> usize {
    let gap = state.last_review.duration_until(state.due).as_secs();
    steps.iter().rposition(|&s| s <= gap).unwrap_or(0)
}

fn step_outcome(steps: &[i64], step: usize, rating: Rating) -> Next {
    match rating {
        Rating::Again => Next::Step(steps[0]),
        Rating::Hard => Next::Step(match (step, steps) {
            (0, [only]) => only * 3 / 2,
            (0, [first, second, ..]) => (first + second) / 2,
            _ => steps[step],
        }),
        Rating::Good if step + 1 < steps.len() => Next::Step(steps[step + 1]),
        Rating::Good | Rating::Easy => Next::Review,
    }
}

impl Fsrs {
    /// Days until recall drops to the desired retention. Halves round to even,
    /// as Python's `round` in the reference does.
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // clamped to 1..=max_days
    fn next_interval(&self, stability: f64) -> u32 {
        let days = stability / factor() * (self.desired_retention.powf(1.0 / DECAY) - 1.0);
        days.round_ties_even().clamp(1.0, f64::from(self.max_days)) as u32
    }

    /// The fuzz range `(min, max)` in days around `interval`.
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // small positive day counts
    fn fuzz_range(&self, interval: u32) -> (u32, u32) {
        let ivl = f64::from(interval);
        let delta = 1.0
            + FUZZ_RANGES
                .iter()
                .map(|&(start, end, f)| f * (ivl.min(end) - start).max(0.0))
                .sum::<f64>();
        let max = (ivl + delta)
            .round_ties_even()
            .min(f64::from(self.max_days)) as u32;
        let min = ((ivl - delta).round_ties_even().max(2.0) as u32).min(max);
        (min, max)
    }

    /// Spread `interval` over its fuzz range; `random` is in `0..1`.
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // within min..=max
    fn fuzz_interval(&self, interval: u32, random: f64) -> u32 {
        if interval < 3 {
            return interval;
        }
        let (min, max) = self.fuzz_range(interval);
        let fuzzed = (random * f64::from(max - min + 1) + f64::from(min)).floor() as u32;
        fuzzed.min(max)
    }
}

/// A reproducible number in `0..1` for one review (`SplitMix64`).
#[allow(clippy::cast_sign_loss, clippy::cast_precision_loss)] // bit mixing; 53 bits fit an f64
fn fuzz_factor(now: Timestamp, reps: u32, stability: f64) -> f64 {
    let mut z = (now.as_millisecond() as u64)
        ^ u64::from(reps).rotate_left(32)
        ^ stability.to_bits().rotate_left(17);
    z = z.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^= z >> 31;
    (z >> 11) as f64 / (1u64 << 53) as f64
}

impl Scheduler for Fsrs {
    #[allow(clippy::cast_precision_loss)] // whole days fit an f64 exactly
    fn review(&self, state: Option<&MemoryState>, rating: Rating, now: Timestamp) -> MemoryState {
        let (stability, difficulty, phase, next, reps, lapses) = match state {
            None => {
                let next = step_outcome(LEARNING_STEPS, 0, rating);
                let phase = match next {
                    Next::Step(_) => Phase::Learning,
                    Next::Review => Phase::Review,
                };
                (
                    initial_stability(rating),
                    initial_difficulty(rating).clamp(DIFFICULTY_MIN, DIFFICULTY_MAX),
                    phase,
                    next,
                    0,
                    0,
                )
            }
            Some(prev) => {
                let days = prev
                    .last_review
                    .duration_until(now)
                    .as_secs()
                    .div_euclid(SECS_PER_DAY);
                let stability = if days < 1 {
                    short_term_stability(prev.stability, rating)
                } else {
                    let r = forgetting_curve(days as f64, prev.stability);
                    long_term_stability(prev.difficulty, prev.stability, r, rating)
                };
                let next = match prev.phase {
                    Phase::Learning => {
                        step_outcome(LEARNING_STEPS, current_step(LEARNING_STEPS, prev), rating)
                    }
                    Phase::Relearning => step_outcome(
                        RELEARNING_STEPS,
                        current_step(RELEARNING_STEPS, prev),
                        rating,
                    ),
                    Phase::Review if rating == Rating::Again => Next::Step(RELEARNING_STEPS[0]),
                    Phase::Review => Next::Review,
                };
                let phase = match (prev.phase, &next) {
                    (Phase::Review, Next::Step(_)) => Phase::Relearning,
                    (_, Next::Review) => Phase::Review,
                    (p, Next::Step(_)) => p,
                };
                let lapsed = prev.phase == Phase::Review && rating == Rating::Again;
                (
                    stability,
                    next_difficulty(prev.difficulty, rating),
                    phase,
                    next,
                    prev.reps,
                    prev.lapses + u32::from(lapsed),
                )
            }
        };
        let reps = reps.saturating_add(1);
        let (due, scheduled_days) = match next {
            Next::Step(secs) => (now + SignedDuration::from_secs(secs), 0),
            Next::Review => {
                let mut days = self.next_interval(stability);
                if self.fuzz {
                    days = self.fuzz_interval(days, fuzz_factor(now, reps, stability));
                }
                (
                    now + SignedDuration::from_secs(i64::from(days) * SECS_PER_DAY),
                    days,
                )
            }
        };
        MemoryState {
            stability,
            difficulty,
            phase,
            due,
            last_review: now,
            scheduled_days,
            reps,
            lapses,
        }
    }

    fn retrievability(&self, state: &MemoryState, now: Timestamp) -> f64 {
        if state.stability <= 0.0 {
            return 0.0;
        }
        let days = state.last_review.duration_until(now).as_secs_f64().max(0.0) / 86_400.0;
        forgetting_curve(days, state.stability).clamp(0.0, 1.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn t0() -> Timestamp {
        "2026-12-18T09:00:00Z".parse().unwrap()
    }

    fn days(n: i64) -> SignedDuration {
        SignedDuration::from_hours(24 * n)
    }

    fn sched() -> Fsrs {
        Fsrs::new(FsrsConfig {
            fuzz: false,
            ..FsrsConfig::default()
        })
    }

    /// Whole days between the review and the due time, as py-fsrs counts.
    fn ivl(s: &MemoryState) -> i64 {
        s.last_review
            .duration_until(s.due)
            .as_secs()
            .div_euclid(SECS_PER_DAY)
    }

    fn gap_secs(s: &MemoryState) -> i64 {
        s.last_review.duration_until(s.due).as_secs()
    }

    fn review_at_due(s: &Fsrs, st: Option<&MemoryState>, r: Rating) -> MemoryState {
        let now = st.map_or_else(t0, |st| st.due);
        s.review(st, r, now)
    }

    /// Reaches the review phase with Good, Good.
    fn graduated(s: &Fsrs) -> MemoryState {
        let st = review_at_due(s, None, Rating::Good);
        review_at_due(s, Some(&st), Rating::Good)
    }

    // ---- Vectors ported from py-fsrs v6 tests/test_basic.py ---------------

    #[test]
    fn reference_interval_history() {
        use Rating::{Again, Good};
        let s = sched();
        let ratings = [
            Good, Good, Good, Good, Good, Good, Again, Again, Good, Good, Good, Good, Good,
        ];
        let mut now: Timestamp = "2022-11-29T12:30:00Z".parse().unwrap();
        let mut st: Option<MemoryState> = None;
        let mut history = Vec::new();
        for r in ratings {
            let next = s.review(st.as_ref(), r, now);
            history.push(ivl(&next));
            now = next.due;
            st = Some(next);
        }
        assert_eq!(history, [0, 2, 11, 46, 163, 498, 0, 0, 2, 4, 7, 12, 21]);
    }

    #[test]
    fn reference_memory_state() {
        use Rating::{Again, Good};
        let s = Fsrs::default(); // fuzz does not touch stability or difficulty
        let mut now: Timestamp = "2022-11-29T12:30:00Z".parse().unwrap();
        let mut st: Option<MemoryState> = None;
        for (r, gap) in [
            (Again, 0),
            (Good, 0),
            (Good, 1),
            (Good, 3),
            (Good, 8),
            (Good, 21),
        ] {
            now += days(gap);
            st = Some(s.review(st.as_ref(), r, now));
        }
        let st = st.unwrap();
        assert!((st.stability - 53.626_91).abs() < 1e-4, "{}", st.stability);
        assert!(
            (st.difficulty - 6.357_486_7).abs() < 1e-4,
            "{}",
            st.difficulty
        );
    }

    #[test]
    fn repeated_easy_reviews_bottom_out_difficulty() {
        let s = sched();
        let mut st: Option<MemoryState> = None;
        for i in 0..10 {
            let now = t0() + SignedDuration::from_micros(i);
            st = Some(s.review(st.as_ref(), Rating::Easy, now));
        }
        assert!((st.unwrap().difficulty - 1.0).abs() < f64::EPSILON);
    }

    #[test]
    fn good_walks_the_learning_steps() {
        let s = sched();
        let st = review_at_due(&s, None, Rating::Good);
        assert_eq!((st.phase, gap_secs(&st)), (Phase::Learning, 600));
        let st = review_at_due(&s, Some(&st), Rating::Good);
        assert_eq!(st.phase, Phase::Review);
        assert!(ivl(&st) >= 1);
    }

    #[test]
    fn again_restarts_the_learning_steps() {
        let s = sched();
        let st = review_at_due(&s, None, Rating::Again);
        assert_eq!((st.phase, gap_secs(&st)), (Phase::Learning, 60));
        let st = review_at_due(&s, Some(&st), Rating::Again);
        assert_eq!((st.phase, gap_secs(&st)), (Phase::Learning, 60));
    }

    #[test]
    fn hard_on_the_first_step_waits_between_steps() {
        let s = sched();
        let st = review_at_due(&s, None, Rating::Hard);
        assert_eq!((st.phase, gap_secs(&st)), (Phase::Learning, 330));
        let st = review_at_due(&s, Some(&st), Rating::Hard);
        assert_eq!((st.phase, gap_secs(&st)), (Phase::Learning, 330));
    }

    #[test]
    fn hard_on_the_second_step_repeats_it() {
        let s = sched();
        let st = review_at_due(&s, None, Rating::Good);
        let st = review_at_due(&s, Some(&st), Rating::Hard);
        assert_eq!((st.phase, gap_secs(&st)), (Phase::Learning, 600));
        let st = review_at_due(&s, Some(&st), Rating::Good);
        assert_eq!(st.phase, Phase::Review);
    }

    #[test]
    fn easy_skips_learning() {
        let st = review_at_due(&sched(), None, Rating::Easy);
        assert_eq!(st.phase, Phase::Review);
        assert!(ivl(&st) >= 1);
    }

    #[test]
    fn lapse_goes_through_relearning() {
        let s = sched();
        let st = graduated(&s);
        let st = review_at_due(&s, Some(&st), Rating::Good);
        assert!(ivl(&st) >= 1);
        let st = review_at_due(&s, Some(&st), Rating::Again);
        assert_eq!(
            (st.phase, gap_secs(&st), st.lapses),
            (Phase::Relearning, 600, 1)
        );
        let st = review_at_due(&s, Some(&st), Rating::Again);
        assert_eq!(
            (st.phase, gap_secs(&st), st.lapses),
            (Phase::Relearning, 600, 1)
        );
        let hard = review_at_due(&s, Some(&st), Rating::Hard);
        assert_eq!((hard.phase, gap_secs(&hard)), (Phase::Relearning, 900));
        let st = review_at_due(&s, Some(&st), Rating::Good);
        assert_eq!(st.phase, Phase::Review);
        assert!(ivl(&st) >= 1);
    }

    #[test]
    fn relearning_a_day_late_uses_long_term_stability() {
        let s = Fsrs::default();
        let st = review_at_due(&s, None, Rating::Easy);
        let st = review_at_due(&s, Some(&st), Rating::Again);
        assert_eq!(st.phase, Phase::Relearning);
        let late = s.review(Some(&st), Rating::Good, st.due + days(1));
        assert_eq!(late.phase, Phase::Review);
    }

    #[test]
    fn fuzz_edges_match_reference() {
        let s = Fsrs::default();
        // A 10-day interval fuzzes to 8..=12 days with equal chances.
        for (random, expected) in [
            (0.0, 8),
            (0.1999, 8),
            (0.2, 9),
            (0.7999, 11),
            (0.8, 12),
            (0.999_999_9, 12),
        ] {
            assert_eq!(s.fuzz_interval(10, random), expected, "random {random}");
        }
        assert_eq!(
            s.fuzz_interval(2, 0.99),
            2,
            "short intervals are not fuzzed"
        );
    }

    #[test]
    fn fuzz_ranges_match_reference() {
        let s = Fsrs::default();
        for (interval, range) in [(3, (2, 4)), (10, (8, 12)), (30, (27, 33)), (100, (93, 107))] {
            assert_eq!(s.fuzz_range(interval), range, "interval {interval}");
        }
    }

    #[test]
    fn stability_never_drops_below_minimum() {
        let s = Fsrs::default();
        let mut st = s.review(None, Rating::Again, t0());
        for _ in 0..1000 {
            st = s.review(Some(&st), Rating::Again, st.due + days(1));
            assert!(st.stability >= STABILITY_MIN);
        }
    }

    #[test]
    fn same_day_success_never_lowers_stability() {
        let s = sched();
        let st = review_at_due(&s, None, Rating::Easy);
        for r in [Rating::Hard, Rating::Good, Rating::Easy] {
            let again = s.review(Some(&st), r, st.last_review + SignedDuration::from_mins(1));
            assert!(again.stability >= st.stability, "{r:?}");
        }
    }

    // ---- engram behaviour --------------------------------------------------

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
        let s = sched();
        let review = graduated(&s);
        for state in [None, Some(&review)] {
            let p = s.preview(state, t0());
            for w in p.windows(2) {
                assert!(
                    w[0].1 <= w[1].1,
                    "{:?} should not be later than {:?}",
                    w[0],
                    w[1]
                );
            }
        }
    }

    #[test]
    fn preview_matches_review_even_with_fuzz() {
        let s = Fsrs::default();
        let mut st = graduated(&s);
        for _ in 0..4 {
            st = review_at_due(&s, Some(&st), Rating::Good);
        }
        let now = st.due;
        for (r, wait) in s.preview(Some(&st), now) {
            assert_eq!(now + wait, s.review(Some(&st), r, now).due);
        }
    }

    #[test]
    fn intervals_grow_with_successful_reviews() {
        let s = sched();
        let mut state = s.review(None, Rating::Good, t0());
        let mut now = state.due;
        let mut last_gap = SignedDuration::ZERO;
        for _ in 0..5 {
            state = s.review(Some(&state), Rating::Good, now);
            let gap = now.duration_until(state.due);
            assert!(gap >= last_gap, "gap shrank: {gap:?} < {last_gap:?}");
            last_gap = gap;
            now = state.due;
        }
        assert_eq!(state.phase, Phase::Review);
        assert!(
            last_gap >= days(7),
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
        assert!(now.duration_until(lapsed.due) < days(i64::from(before)));
    }

    #[test]
    fn retrievability_decays_over_time() {
        let s = sched();
        let state = s.review(None, Rating::Good, t0());
        let r0 = s.retrievability(&state, t0());
        let r1 = s.retrievability(&state, t0() + days(1));
        let r30 = s.retrievability(&state, t0() + days(30));
        assert!((r0 - 1.0).abs() < 1e-9);
        assert!(r1 < r0 && r30 < r1);
        assert!(r30 > 0.0);
    }

    #[test]
    fn retrievability_is_ninety_percent_after_stability_days() {
        let s = sched();
        let mut state = graduated(&s);
        state.stability = 10.0;
        let r = s.retrievability(&state, state.last_review + days(10));
        assert!((r - 0.9).abs() < 1e-9, "{r}");
    }

    #[test]
    fn retrievability_handles_degenerate_states() {
        let s = sched();
        let mut state = s.review(None, Rating::Good, t0());
        state.stability = 0.0;
        assert!(s.retrievability(&state, t0()).abs() < f64::EPSILON);
        state.stability = 1.0;
        assert!(
            (s.retrievability(&state, t0() - days(3)) - 1.0).abs() < 1e-9,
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
    fn desired_retention_is_clamped() {
        let cfg = |r| {
            Fsrs::new(FsrsConfig {
                desired_retention: r,
                ..FsrsConfig::default()
            })
            .desired_retention
        };
        assert!((cfg(0.1) - 0.7).abs() < f64::EPSILON);
        assert!((cfg(1.0) - 0.97).abs() < f64::EPSILON);
        assert!((cfg(f64::NAN) - 0.9).abs() < f64::EPSILON);
    }

    #[test]
    fn phase_ids_round_trip() {
        for p in [Phase::Learning, Phase::Review, Phase::Relearning] {
            assert_eq!(Phase::from_id(p.id()), Some(p));
        }
        assert_eq!(Phase::from_id(0), None);
    }

    #[test]
    fn maximum_interval_is_respected_for_every_rating() {
        for fuzz in [false, true] {
            let s = Fsrs::new(FsrsConfig {
                maximum_interval_days: 10,
                fuzz,
                ..FsrsConfig::default()
            });
            let mut st = s.review(None, Rating::Easy, t0());
            assert!(st.scheduled_days <= 10, "first Easy");
            for r in [
                Rating::Easy,
                Rating::Good,
                Rating::Easy,
                Rating::Hard,
                Rating::Easy,
            ] {
                st = review_at_due(&s, Some(&st), r);
                assert!(
                    st.scheduled_days <= 10 && ivl(&st) <= 10,
                    "{r:?}, fuzz {fuzz}"
                );
            }
        }
    }

    #[test]
    fn zero_maximum_interval_still_moves_forward() {
        let s = Fsrs::new(FsrsConfig {
            maximum_interval_days: 0,
            fuzz: false,
            ..FsrsConfig::default()
        });
        assert_eq!(s.review(None, Rating::Easy, t0()).scheduled_days, 1);
    }

    proptest! {
        #[test]
        fn any_rating_sequence_keeps_state_sane(
            ratings in proptest::collection::vec(1u8..=4, 1..25),
            waits in proptest::collection::vec(0i64..200_000, 25),
        ) {
            let s = Fsrs::default();
            let mut now = t0();
            let mut st: Option<MemoryState> = None;
            for (r, wait) in ratings.into_iter().zip(waits) {
                let next = s.review(st.as_ref(), Rating::from_value(r).unwrap(), now);
                prop_assert!(next.due > now);
                prop_assert!(next.stability.is_finite() && next.stability >= STABILITY_MIN);
                prop_assert!((1.0..=10.0).contains(&next.difficulty));
                prop_assert!(next.scheduled_days <= 36_500);
                // Review on time, or late by up to a couple of days.
                now = next.due + SignedDuration::from_secs(wait);
                st = Some(next);
            }
        }
    }
}
