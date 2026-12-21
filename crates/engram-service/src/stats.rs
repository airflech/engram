//! Statistics, the daily goal, and the queues for exam review and mistakes.

use crate::{interleave, Engram, QueueItem, Result};
use engram_core::{DeckId, ExerciseId, Rating};
use engram_scheduler::{Phase, Scheduler};
use engram_storage::{LogEntry, Storage};
use jiff::{tz::TimeZone, SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// Days of activity shown: half a year.
pub const ACTIVITY_DAYS: u32 = 26 * 7;
/// Days ahead in the forecast.
pub const FORECAST_DAYS: u32 = 14;
/// How far back recall is measured.
const RECALL_DAYS: i64 = 30;
/// How far back a forgotten exercise counts as a mistake to work on.
const MISTAKE_DAYS: i64 = 7;
/// Stability from which a memory counts as mature, as in Anki.
const MATURE_DAYS: f64 = 21.0;
/// Most exercises in one exam review.
const EXAM_LIMIT: usize = 300;

const GOAL_KEY: &str = "daily_goal";
pub const DEFAULT_GOAL: u32 = 20;
pub const MAX_GOAL: u32 = 1000;

/// Today's progress towards the daily goal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    /// Answers a day the learner aims for; 0 when no goal is set.
    pub daily: u32,
    /// Answers given today.
    pub done: u32,
    /// Days with at least one answer in the current run, up to today. One
    /// missed day a week does not end it; see [`streaks`].
    pub streak: u32,
}

/// How settled the library is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Maturity {
    /// Never answered.
    pub new: u32,
    /// Seen for the first time recently or forgotten: in short steps.
    pub learning: u32,
    /// Remembered for less than three weeks.
    pub young: u32,
    /// Remembered for three weeks or more.
    pub mature: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    /// Answers per day, oldest first; the last entry is today.
    pub activity: Vec<u32>,
    pub goal: Goal,
    pub longest_streak: u32,
    /// Answers and minutes spent over the days in `activity`.
    pub reviews: u32,
    pub minutes: u32,
    /// Share of answers in the last 30 days that were remembered, not
    /// counting first sight; `None` with nothing to measure.
    pub recall: Option<f64>,
    /// Exercises due each day from today, today including the overdue.
    pub forecast: Vec<u32>,
    pub maturity: Maturity,
    /// Exercises forgotten in the last week and not recalled since.
    pub mistakes: u32,
}

/// The learner's days, counted from the midnight today began with.
struct Days {
    start: Timestamp,
    zone: TimeZone,
}

impl Days {
    /// Whole days from today to `t`: 0 for today, -1 for the day before. A
    /// day of a clock change is shorter or longer, so the clocks of both
    /// moments are compared and not the time between them.
    fn of(&self, t: Timestamp) -> i64 {
        let shift = self.zone.to_offset(t).seconds() - self.zone.to_offset(self.start).seconds();
        (t.as_second() + i64::from(shift) - self.start.as_second()).div_euclid(86_400)
    }

    /// A moment no later than the start of day `n`, for reading the log;
    /// what is read too much is told apart by [`Days::of`].
    fn before(&self, n: i64) -> Timestamp {
        self.start + days(n) - SignedDuration::from_hours(3)
    }

    /// Days with at least one answer, latest first.
    fn active(&self, storage: &Storage) -> Result<Vec<i64>> {
        let mut found: Vec<i64> = storage
            .active_quarters()?
            .into_iter()
            .map(|t| self.of(t))
            .collect();
        found.dedup();
        Ok(found)
    }
}

fn days(n: i64) -> SignedDuration {
    SignedDuration::from_hours(24 * n)
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// A streak forgives one missed day in this many.
const FORGIVEN_EVERY: i64 = 7;

/// The current streak and the longest one, from active days latest first.
///
/// A single missed day does not end a streak when the learner is back the
/// day after and no other day was missed within a week of it. Losing a long
/// streak to one busy day puts people off for good. Missed days do not count
/// towards the length.
fn streaks(active: &[i64]) -> (u32, u32) {
    let days: Vec<i64> = active.iter().copied().filter(|&d| d <= 0).collect();
    // Runs of days, latest first: earliest day so far, length, last day forgiven.
    let mut runs: Vec<(i64, u32, Option<i64>)> = Vec::new();
    for &d in &days {
        // Yesterday was missed and today is not over: that uses up the pardon.
        let mut missed = (runs.is_empty() && d == -2).then_some(-1);
        if let Some((earliest, len, forgiven)) = runs.last_mut() {
            let gap = d + 1;
            if *earliest == gap {
                *earliest = d;
                *len += 1;
                continue;
            }
            if *earliest == d + 2 && forgiven.map_or(true, |f| f - gap >= FORGIVEN_EVERY) {
                *earliest = d;
                *len += 1;
                *forgiven = Some(gap);
                continue;
            }
            missed = None;
        }
        runs.push((d, 1, missed));
    }
    let current = match (days.first(), runs.first()) {
        (Some(&latest), Some(&(_, len, _))) if latest >= -2 => len,
        _ => 0,
    };
    (
        current,
        runs.iter().map(|&(_, len, _)| len).max().unwrap_or(0),
    )
}

/// Exercises forgotten in `log` and not recalled on a later day.
fn unresolved(log: &[LogEntry], today: &Days) -> Vec<ExerciseId> {
    let mut last_forgot: HashMap<ExerciseId, i64> = HashMap::new();
    let mut recalled_after: HashSet<ExerciseId> = HashSet::new();
    for l in log {
        let day = today.of(l.reviewed_at);
        if day <= -MISTAKE_DAYS {
            continue;
        }
        if l.rating == Rating::Again {
            last_forgot.insert(l.exercise, day);
            recalled_after.remove(&l.exercise);
        } else if last_forgot.get(&l.exercise).is_some_and(|&d| day > d) {
            recalled_after.insert(l.exercise);
        }
    }
    let mut out: Vec<ExerciseId> = last_forgot
        .into_keys()
        .filter(|id| !recalled_after.contains(id))
        .collect();
    out.sort_by_key(|id| id.0);
    out
}

impl<S: Scheduler> Engram<S> {
    fn days(&self, day_start: Timestamp) -> Days {
        Days {
            start: day_start,
            zone: self.zone.clone().unwrap_or_else(TimeZone::system),
        }
    }

    /// The daily goal; [`DEFAULT_GOAL`] until the learner sets one.
    pub fn daily_goal(&self) -> Result<u32> {
        Ok(self.storage().setting(GOAL_KEY)?.unwrap_or(DEFAULT_GOAL))
    }

    /// Set the daily goal; 0 turns it off. Capped at [`MAX_GOAL`].
    pub fn set_daily_goal(&self, goal: u32) -> Result<()> {
        Ok(self.storage().set_setting(GOAL_KEY, &goal.min(MAX_GOAL))?)
    }

    /// Today's progress towards the goal.
    pub fn goal(&self, day_start: Timestamp) -> Result<Goal> {
        let done = count(self.storage().log_since(day_start)?.len());
        let (streak, _) = streaks(&self.days(day_start).active(self.storage())?);
        Ok(Goal {
            daily: self.daily_goal()?,
            done,
            streak,
        })
    }

    /// Exercises forgotten in the last week and not recalled on a later day.
    pub fn mistakes(&self, day_start: Timestamp) -> Result<Vec<ExerciseId>> {
        let today = self.days(day_start);
        let log = self.storage().log_since(today.before(1 - MISTAKE_DAYS))?;
        Ok(unresolved(&log, &today))
    }

    /// The mistakes to work on, weakest first.
    pub fn mistakes_queue(&self, now: Timestamp, day_start: Timestamp) -> Result<Vec<QueueItem>> {
        let ids = self.mistakes(day_start)?;
        let mut items: Vec<QueueItem> = self
            .storage()
            .reviewed_by_id(&ids)?
            .into_iter()
            .map(|d| QueueItem {
                retrievability: Some(self.scheduler.retrievability(&d.state, now)),
                exercise: d.exercise,
            })
            .collect();
        items.sort_by(|a, b| {
            a.retrievability
                .partial_cmp(&b.retrievability)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        Ok(items)
    }

    /// Every exercise of a topic and its subtopics, due or not, for review
    /// before an exam: weakest memory first, then material never seen.
    /// Answers count as usual, so the schedule takes the review into account.
    pub fn deck_queue(&self, deck: DeckId, now: Timestamp) -> Result<Vec<QueueItem>> {
        let storage = self.storage();
        let known = storage.list_spaces()?.iter().any(|sp| {
            storage
                .list_decks(sp.id)
                .is_ok_and(|ds| ds.iter().any(|d| d.id == deck))
        });
        if !known {
            return Err(engram_storage::StorageError::NotFound("deck").into());
        }
        let decks = storage.deck_subtree(deck)?;
        let mut items: Vec<QueueItem> = storage
            .all_reviewed(Some(&decks))?
            .into_iter()
            .map(|d| QueueItem {
                retrievability: Some(self.scheduler.retrievability(&d.state, now)),
                exercise: d.exercise,
            })
            .collect();
        items.sort_by(|a, b| {
            a.retrievability
                .partial_cmp(&b.retrievability)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        items.extend(
            storage
                .new_exercises(Some(&decks), u32::MAX)?
                .into_iter()
                .map(|exercise| QueueItem {
                    exercise,
                    retrievability: None,
                }),
        );
        items.truncate(EXAM_LIMIT);
        Ok(interleave(items))
    }

    /// Everything the statistics screen shows.
    pub fn stats(&self, day_start: Timestamp) -> Result<Stats> {
        let storage = self.storage();
        let today = self.days(day_start);
        let first_day = -(i64::from(ACTIVITY_DAYS) - 1);
        let mut log = storage.log_since(today.before(first_day))?;
        log.retain(|l| today.of(l.reviewed_at) >= first_day);
        let mut activity = vec![0u32; ACTIVITY_DAYS as usize];
        let mut ms: u64 = 0;
        for l in &log {
            if let Ok(i) = usize::try_from(today.of(l.reviewed_at) - first_day) {
                if let Some(slot) = activity.get_mut(i) {
                    *slot += 1;
                    ms += u64::from(l.duration_ms);
                }
            }
        }

        let measured: Vec<&LogEntry> = log
            .iter()
            .filter(|l| !l.first && today.of(l.reviewed_at) > -RECALL_DAYS)
            .collect();
        let recall = (!measured.is_empty()).then(|| {
            #[allow(clippy::cast_precision_loss)] // Counts far below 2^52.
            let r = measured
                .iter()
                .filter(|l| l.rating != Rating::Again)
                .count() as f64
                / measured.len() as f64;
            r
        });

        let reviewed = storage.all_reviewed(None)?;
        let mut forecast = vec![0u32; FORECAST_DAYS as usize];
        let mut maturity = Maturity::default();
        for item in &reviewed {
            let day = today.of(item.state.due).max(0);
            if let Some(slot) = usize::try_from(day).ok().and_then(|d| forecast.get_mut(d)) {
                *slot += 1;
            }
            match item.state.phase {
                Phase::Learning | Phase::Relearning => maturity.learning += 1,
                Phase::Review if item.state.stability >= MATURE_DAYS => maturity.mature += 1,
                Phase::Review => maturity.young += 1,
            }
        }
        maturity.new = count(storage.new_exercises(None, u32::MAX)?.len());
        let (_, longest_streak) = streaks(&today.active(storage)?);

        Ok(Stats {
            activity,
            goal: self.goal(day_start)?,
            longest_streak,
            reviews: count(log.len()),
            minutes: u32::try_from(ms.div_ceil(60_000)).unwrap_or(u32::MAX),
            recall,
            forecast,
            maturity,
            mistakes: count(self.mistakes(day_start)?.len()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::*;
    use crate::Answer;

    fn rate(app: &mut Engram, id: ExerciseId, rating: Rating, at: Timestamp) {
        app.answer(id, &Answer::SelfRated { rating }, 30_000, at)
            .unwrap();
    }

    #[test]
    fn counts_activity_recall_forecast_and_maturity() {
        let (mut app, chem, phys) = app();
        let store = app.storage_mut();
        let x = store.add_exercise(chem, &card(1), &[]).unwrap();
        let y = store.add_exercise(chem, &card(2), &[]).unwrap();
        store.add_exercise(phys, &card(3), &[]).unwrap();
        let today = day_start();
        rate(
            &mut app,
            x,
            Rating::Good,
            today - days(3) + SignedDuration::from_hours(10),
        );
        rate(
            &mut app,
            x,
            Rating::Again,
            today - days(1) + SignedDuration::from_hours(10),
        );
        rate(&mut app, x, Rating::Good, t0());
        rate(&mut app, y, Rating::Easy, t0());

        let st = app.stats(today).unwrap();
        assert_eq!(st.activity.len(), ACTIVITY_DAYS as usize);
        assert_eq!(&st.activity[st.activity.len() - 4..], [1, 0, 1, 2]);
        assert_eq!((st.reviews, st.minutes), (4, 2));
        // First sights do not count: of two later answers, one was remembered.
        assert_eq!(st.recall, Some(0.5));
        assert_eq!(st.forecast.len(), FORECAST_DAYS as usize);
        assert_eq!(st.forecast.iter().sum::<u32>(), 2);
        assert_eq!(st.maturity.new, 1);
        assert_eq!(
            st.maturity.learning + st.maturity.young + st.maturity.mature,
            2
        );
        assert_eq!(
            st.goal,
            Goal {
                daily: DEFAULT_GOAL,
                done: 2,
                streak: 3
            }
        );
        assert_eq!(st.longest_streak, 3, "one missed day is forgiven");
        // Forgotten yesterday, recalled today: no longer a mistake.
        assert_eq!(st.mistakes, 0);
    }

    #[test]
    fn mistakes_stay_until_recalled_on_a_later_day() {
        let (mut app, a, _) = app();
        let x = app.storage_mut().add_exercise(a, &card(1), &[]).unwrap();
        let y = app.storage_mut().add_exercise(a, &card(2), &[]).unwrap();
        let old = app.storage_mut().add_exercise(a, &card(3), &[]).unwrap();
        rate(&mut app, old, Rating::Again, day_start() - days(8));
        rate(&mut app, x, Rating::Again, t0());
        rate(
            &mut app,
            x,
            Rating::Good,
            t0() + SignedDuration::from_mins(10),
        );
        rate(&mut app, y, Rating::Good, t0());
        rate(
            &mut app,
            y,
            Rating::Again,
            t0() + SignedDuration::from_mins(5),
        );
        assert_eq!(app.mistakes(day_start()).unwrap(), [x, y]);
        let q = app.mistakes_queue(t0(), day_start()).unwrap();
        assert_eq!(q.len(), 2);
        assert!(q[0].retrievability <= q[1].retrievability);
        assert_eq!(app.today_summary(t0(), day_start()).unwrap().mistakes, 2);
        let tomorrow = day_start() + days(1);
        rate(
            &mut app,
            x,
            Rating::Hard,
            tomorrow + SignedDuration::from_hours(9),
        );
        assert_eq!(app.mistakes(tomorrow).unwrap(), [y]);
    }

    #[test]
    fn exam_review_takes_a_whole_topic_weakest_first() {
        let (mut app, a, b) = app();
        let space = app.storage().list_spaces().unwrap()[0].id;
        let s = app.storage_mut();
        let sub = s.create_deck(space, Some(a), "Кости").unwrap().id;
        let strong = s.add_exercise(a, &card(1), &[]).unwrap();
        let weak = s.add_exercise(sub, &card(2), &[]).unwrap();
        let fresh = s.add_exercise(sub, &card(3), &[]).unwrap();
        s.add_exercise(b, &card(4), &[]).unwrap();
        rate(&mut app, strong, Rating::Easy, t0() - days(2));
        rate(&mut app, weak, Rating::Again, t0() - days(2));
        let q = app.deck_queue(a, t0()).unwrap();
        let ids: Vec<ExerciseId> = q.iter().map(|i| i.exercise.id).collect();
        assert_eq!(ids.len(), 3);
        assert_eq!(
            ids.iter().copied().collect::<HashSet<_>>(),
            HashSet::from([strong, weak, fresh])
        );
        assert!(app.deck_queue(DeckId(99), t0()).is_err());
    }

    #[test]
    fn goal_is_stored_and_capped() {
        let (app, _, _) = app();
        assert_eq!(app.daily_goal().unwrap(), DEFAULT_GOAL);
        app.set_daily_goal(0).unwrap();
        assert_eq!(app.goal(day_start()).unwrap().daily, 0);
        app.set_daily_goal(5000).unwrap();
        assert_eq!(app.daily_goal().unwrap(), MAX_GOAL);
    }

    #[test]
    fn streaks_run_up_to_today_or_yesterday() {
        assert_eq!(streaks(&[]), (0, 0));
        assert_eq!(streaks(&[0, -1, -2, -5, -6]), (3, 3));
        assert_eq!(streaks(&[-1, -2, -5, -6, -7]), (2, 3));
        assert_eq!(streaks(&[-3, -4]), (0, 2));
        // Answers dated after today's start (a clock moved back) do not count.
        assert_eq!(streaks(&[1, 0]), (1, 1));
    }

    #[test]
    fn a_streak_forgives_one_missed_day_a_week() {
        assert_eq!(streaks(&[0, -2, -3]), (3, 3));
        // Missed yesterday: today still saves it.
        assert_eq!(streaks(&[-2, -3]), (2, 2));
        // Every other day is not a streak.
        assert_eq!(streaks(&[0, -2, -4, -6]), (2, 2));
        assert_eq!(streaks(&[-2, -4, -5]), (1, 2));
        // Missed days -1 and -8, a week apart.
        assert_eq!(streaks(&[0, -2, -3, -4, -5, -6, -7, -9]).0, 8);
        assert_eq!(streaks(&[0, -2, -3, -4, -5, -6, -8]).0, 6);
    }

    #[test]
    fn days_round_down() {
        let start: Timestamp = "2026-12-18T00:00:00Z".parse().unwrap();
        let today = Days {
            start,
            zone: TimeZone::UTC,
        };
        assert_eq!(today.of(start), 0);
        assert_eq!(today.of(start + SignedDuration::from_hours(23)), 0);
        assert_eq!(today.of(start - SignedDuration::from_secs(1)), -1);
    }

    #[test]
    fn a_clock_change_moves_no_answer_to_another_day() {
        let (mut app, chem, _) = app();
        let x = app.storage_mut().add_exercise(chem, &card(1), &[]).unwrap();
        app.zone = Some(TimeZone::get("Europe/Berlin").unwrap());
        // Berlin: on 31 October 2027 the clock goes back an hour.
        // Every day at 00:30, from 29 October to 1 November.
        for at in [
            "2027-10-28T22:30:00Z",
            "2027-10-29T22:30:00Z",
            "2027-10-30T22:30:00Z",
            "2027-10-31T23:30:00Z",
        ] {
            rate(&mut app, x, Rating::Good, at.parse().unwrap());
        }
        let st = app.stats("2027-10-31T23:00:00Z".parse().unwrap()).unwrap();
        assert_eq!(&st.activity[st.activity.len() - 5..], [0, 1, 1, 1, 1]);
        assert_eq!((st.goal.streak, st.longest_streak), (4, 4));
        assert_eq!(st.reviews, 4);
    }
}
