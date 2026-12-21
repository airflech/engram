//! The day's portion: how much of the work comes up today, and when the
//! learner catches up after a break.
//!
//! Work that does not fit into the portion waits. While it does, new material
//! waits too, and what is still remembered goes first: that clears more of
//! the overdue per day than starting with what is mostly forgotten.

use crate::summary::mean;
use crate::{interleave, Engram, QueueItem, Result};
use engram_core::Rating;
use engram_scheduler::{MemoryState, Scheduler};
use engram_storage::{DueItem, StoredExercise};
use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Portions offered, in minutes a day.
pub const PORTIONS: [u32; 4] = [10, 20, 40, 60];
pub const DEFAULT_PORTION: u32 = 20;
/// Longest portion a learner can ask for.
pub const MAX_PORTION: u32 = 600;
const PORTION_KEY: &str = "portion_minutes";

/// How far ahead catching up is worked out.
const HORIZON_DAYS: i64 = 60;
/// How far back the learner's pace is measured, and how many exercises it takes.
const PACE_DAYS: i64 = 30;
const PACE_FROM: usize = 50;
/// An answer longer than this was a card left open.
const LONGEST_ANSWER_MS: u32 = 120_000;

/// How today's work is portioned out.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Portion {
    /// Minutes a day the learner chose; 0 takes everything at once.
    pub minutes: u32,
    /// There is enough work for the choice to matter.
    pub choosable: bool,
    /// Due exercises left for later, after today's portion.
    pub waiting: u32,
    /// Exercises in one more portion when today's is finished; 0 until then.
    pub more: u32,
    /// Minutes one more portion takes.
    pub more_minutes: u32,
    /// More is due than a whole portion holds, so new material waits.
    pub behind: bool,
    /// Average recall now of everything due; `None` with nothing due.
    pub recall: Option<f64>,
    pub choices: Vec<PortionChoice>,
}

/// One size of the portion and where it leads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct PortionChoice {
    pub minutes: u32,
    /// Days until everything due fits into a portion of this size: 0 is
    /// today, `None` when two months are not enough. Only worked out while
    /// the learner is behind.
    pub days: Option<u32>,
}

/// Everything there is to do today, before it is portioned out.
pub struct Load {
    minutes: u32,
    /// Seconds one exercise takes this learner, repeats included.
    pace: u32,
    /// Different exercises answered today.
    done: usize,
    /// How many exercises a whole portion holds.
    full: usize,
    /// Due reviews with their recall now, weakest first.
    pub due: Vec<(DueItem, f64)>,
    /// New material today's limit still allows; none while behind.
    pub fresh: Vec<StoredExercise>,
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// Exercises that fit into this many minutes, at least one.
const fn fits(minutes: u32, pace: u32) -> usize {
    let n = minutes * 60 / pace;
    if n == 0 {
        1
    } else {
        n as usize
    }
}

impl Load {
    /// What is left of today's portion.
    const fn left(&self) -> usize {
        if self.minutes == 0 {
            self.full
        } else {
            self.full.saturating_sub(self.done)
        }
    }

    fn behind(&self) -> bool {
        self.due.len() > self.full
    }

    pub const fn minutes_for(&self, exercises: u32) -> u32 {
        (exercises * self.pace).div_ceil(60)
    }

    /// The queue for `room` exercises.
    fn queue(&self, room: usize) -> Vec<QueueItem> {
        let review = |(d, r): &(DueItem, f64)| QueueItem {
            exercise: d.exercise.clone(),
            retrievability: Some(*r),
        };
        if self.due.len() > room {
            return interleave(self.due.iter().rev().take(room).map(review).collect());
        }
        let new_room = if self.minutes == 0 {
            usize::MAX
        } else {
            room - self.due.len()
        };
        let mut items: Vec<QueueItem> = self.due.iter().map(review).collect();
        items.extend(self.fresh.iter().take(new_room).map(|e| QueueItem {
            exercise: e.clone(),
            retrievability: None,
        }));
        interleave(items)
    }

    pub fn today(&self) -> Vec<QueueItem> {
        self.queue(self.left())
    }
}

/// Days until everything due fits into a portion of `full` exercises.
///
/// Plays the coming days through: each exercise is recalled as often as its
/// memory predicts. The draws are always the same, so the answer does not
/// change from one look to the next.
fn days_to_catch_up<S: Scheduler>(
    scheduler: &S,
    mut states: Vec<MemoryState>,
    full: usize,
    done: usize,
    now: Timestamp,
) -> Option<u32> {
    let mut seed = 0x9E37_79B9_7F4A_7C15_u64;
    let mut draw = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        #[allow(clippy::cast_precision_loss)] // 53 bits fit exactly.
        let x = (seed >> 11) as f64 / (1_u64 << 53) as f64;
        x
    };
    for day in 0..=HORIZON_DAYS {
        let at = now + SignedDuration::from_hours(24 * day);
        let room = if day == 0 {
            full.saturating_sub(done)
        } else {
            full
        };
        let mut due: Vec<(usize, f64)> = states
            .iter()
            .enumerate()
            .filter(|(_, s)| s.due <= at)
            .map(|(i, s)| (i, scheduler.retrievability(s, at)))
            .collect();
        if due.len() <= room {
            return u32::try_from(day).ok();
        }
        due.sort_by(|a, b| b.1.total_cmp(&a.1));
        for &(i, recall) in &due[..room] {
            let state = &mut states[i];
            if draw() < recall {
                *state = scheduler.review(Some(state), Rating::Good, at);
            } else {
                // Forgotten, then recalled in the same session.
                *state = scheduler.review(Some(state), Rating::Again, at);
                let again = at + SignedDuration::from_mins(10);
                *state = scheduler.review(Some(state), Rating::Good, again);
            }
        }
    }
    None
}

impl<S: Scheduler> Engram<S> {
    /// Minutes a day the learner chose; [`DEFAULT_PORTION`] until then.
    pub fn portion_minutes(&self) -> Result<u32> {
        Ok(self
            .storage()
            .setting(PORTION_KEY)?
            .unwrap_or(DEFAULT_PORTION))
    }

    /// Choose the day's portion; 0 takes everything at once. Capped at
    /// [`MAX_PORTION`].
    pub fn set_portion_minutes(&self, minutes: u32) -> Result<()> {
        Ok(self
            .storage()
            .set_setting(PORTION_KEY, &minutes.min(MAX_PORTION))?)
    }

    /// Seconds an exercise takes this learner in a day, repeats included;
    /// the average from the settings until there is enough to go by.
    fn pace(&self, now: Timestamp) -> Result<u32> {
        let log = self
            .storage()
            .log_since(now - SignedDuration::from_hours(24 * PACE_DAYS))?;
        let seen: HashSet<(i64, i64)> = log
            .iter()
            .map(|l| (l.exercise.0, l.reviewed_at.as_second().div_euclid(86_400)))
            .collect();
        if seen.len() < PACE_FROM {
            return Ok(self.settings.seconds_per_exercise);
        }
        let ms: u64 = log
            .iter()
            .map(|l| u64::from(l.duration_ms.min(LONGEST_ANSWER_MS)))
            .sum();
        let seconds = ms / 1000 / seen.len() as u64;
        Ok(u32::try_from(seconds).unwrap_or(u32::MAX).clamp(5, 120))
    }

    pub(crate) fn load(&self, now: Timestamp, day_start: Timestamp) -> Result<Load> {
        let storage = self.storage();
        let minutes = self.portion_minutes()?;
        let pace = self.pace(now)?;
        let mut due: Vec<(DueItem, f64)> = storage
            .due_exercises(now, None, u32::MAX)?
            .into_iter()
            .map(|d| {
                let recall = self.scheduler.retrievability(&d.state, now);
                (d, recall)
            })
            .collect();
        due.sort_by(|a, b| a.1.total_cmp(&b.1));
        let done = storage
            .log_since(day_start)?
            .iter()
            .map(|l| l.exercise)
            .collect::<HashSet<_>>()
            .len();
        let full = if minutes == 0 {
            self.settings.max_reviews as usize
        } else {
            fits(minutes, pace)
        };
        let fresh = if due.len() > full {
            Vec::new()
        } else {
            storage.new_exercises(None, self.new_budget(day_start)?)?
        };
        Ok(Load {
            minutes,
            pace,
            done,
            full,
            due,
            fresh,
        })
    }

    /// Today's queue: due reviews, weakest memory first, then today's new
    /// material, as far as today's portion goes. When more is due than fits,
    /// what is remembered best goes first and new material waits. Topics are
    /// interleaved so the same deck rarely repeats twice in a row.
    pub fn today_queue(&self, now: Timestamp, day_start: Timestamp) -> Result<Vec<QueueItem>> {
        Ok(self.load(now, day_start)?.today())
    }

    /// One more portion, for a learner who finished today's and wants to go on.
    pub fn more_queue(&self, now: Timestamp, day_start: Timestamp) -> Result<Vec<QueueItem>> {
        let load = self.load(now, day_start)?;
        Ok(load.queue(load.full))
    }

    /// How `load` is portioned out, given the queue made of it and every
    /// exercise `reviewed` so far.
    pub(crate) fn portion(
        &self,
        load: &Load,
        today: &[QueueItem],
        reviewed: &[DueItem],
        now: Timestamp,
    ) -> Portion {
        let reviews = today.iter().filter(|q| q.retrievability.is_some()).count();
        let more = if today.is_empty() && load.left() == 0 {
            count(load.queue(load.full).len())
        } else {
            0
        };
        let behind = load.behind();
        let choices = PORTIONS
            .map(|minutes| PortionChoice {
                minutes,
                days: behind
                    .then(|| {
                        days_to_catch_up(
                            &self.scheduler,
                            reviewed.iter().map(|d| d.state.clone()).collect(),
                            fits(minutes, load.pace),
                            load.done,
                            now,
                        )
                    })
                    .flatten(),
            })
            .to_vec();
        let recalls: Vec<f64> = load.due.iter().map(|(_, r)| *r).collect();
        Portion {
            minutes: load.minutes,
            choosable: load.done + load.due.len() + load.fresh.len() > fits(PORTIONS[0], load.pace),
            waiting: count(load.due.len() - reviews),
            more,
            more_minutes: load.minutes_for(more),
            behind,
            recall: mean(&recalls),
            choices,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::*;
    use crate::Answer;
    use engram_core::ExerciseId;

    const fn days(n: i64) -> SignedDuration {
        SignedDuration::from_hours(24 * n)
    }

    fn rate(app: &mut Engram, id: ExerciseId, rating: Rating, ms: u32, at: Timestamp) {
        app.answer(id, &Answer::SelfRated { rating }, ms, at)
            .unwrap();
    }

    /// `n` exercises answered once, `ago` days before today.
    fn learned(n: usize, ago: i64) -> (Engram, Vec<ExerciseId>) {
        let (mut app, a, b) = app();
        let ids: Vec<ExerciseId> = (0..n)
            .map(|i| {
                let deck = if i % 2 == 0 { a } else { b };
                app.storage_mut().add_exercise(deck, &card(i), &[]).unwrap()
            })
            .collect();
        for (i, id) in ids.iter().enumerate() {
            let rating = if i % 3 == 0 {
                Rating::Hard
            } else {
                Rating::Good
            };
            rate(&mut app, *id, rating, 25_000, t0() - days(ago));
        }
        (app, ids)
    }

    fn portion(app: &Engram) -> Portion {
        app.today_summary(t0(), day_start()).unwrap().portion
    }

    #[test]
    fn a_backlog_comes_in_portions_best_remembered_first() {
        let (mut app, _) = learned(100, 20);
        let deck = app.storage().get_exercise(ExerciseId(1)).unwrap().deck_id;
        app.storage_mut()
            .add_exercise(deck, &card(500), &[])
            .unwrap();
        // 20 minutes at 25 seconds each.
        let q = app.today_queue(t0(), day_start()).unwrap();
        assert_eq!(q.len(), 48);
        assert!(
            q.iter().all(|i| i.retrievability.is_some()),
            "new material waits"
        );
        let kept = q
            .iter()
            .filter_map(|i| i.retrievability)
            .fold(1.0, f64::min);
        let load = app.load(t0(), day_start()).unwrap();
        assert!(load.due[..52].iter().all(|(_, r)| *r <= kept));

        let s = app.today_summary(t0(), day_start()).unwrap();
        assert_eq!((s.due_count, s.new_count, s.minutes), (48, 0, 20));
        assert_eq!(s.portion.waiting, 52);
        assert!(s.portion.behind && s.portion.choosable);
        assert!((0.0..1.0).contains(&s.portion.recall.unwrap()));
        let due: u32 = s.spaces[0].decks.iter().map(|d| d.due).sum();
        assert_eq!(due, 100, "topics still show everything due");
    }

    #[test]
    fn a_finished_portion_offers_one_more() {
        let (mut app, _) = learned(100, 20);
        for q in app.today_queue(t0(), day_start()).unwrap() {
            rate(&mut app, q.exercise.id, Rating::Good, 25_000, t0());
        }
        let s = app.today_summary(t0(), day_start()).unwrap();
        assert_eq!(s.due_count, 0);
        assert_eq!((s.portion.more, s.portion.more_minutes), (48, 20));
        assert_eq!(s.portion.waiting, 52);
        assert_eq!(app.today_queue(t0(), day_start()).unwrap().len(), 0);
        assert_eq!(app.more_queue(t0(), day_start()).unwrap().len(), 48);
        // The next morning brings a portion of its own.
        let tomorrow = day_start() + days(1);
        assert_eq!(app.today_queue(t0() + days(1), tomorrow).unwrap().len(), 48);
    }

    #[test]
    fn everything_at_once_takes_all_and_new_material() {
        let (mut app, _) = learned(100, 20);
        let deck = app.storage().get_exercise(ExerciseId(1)).unwrap().deck_id;
        app.storage_mut()
            .add_exercise(deck, &card(500), &[])
            .unwrap();
        app.set_portion_minutes(0).unwrap();
        assert_eq!(app.today_queue(t0(), day_start()).unwrap().len(), 101);
        let p = portion(&app);
        assert_eq!((p.waiting, p.more, p.behind), (0, 0, false));
        app.set_portion_minutes(9999).unwrap();
        assert_eq!(app.portion_minutes().unwrap(), MAX_PORTION);
    }

    #[test]
    fn new_material_fills_what_reviews_leave_of_the_portion() {
        let (mut app, _) = learned(20, 20);
        let deck = app.storage().get_exercise(ExerciseId(1)).unwrap().deck_id;
        for n in 0..30 {
            app.storage_mut()
                .add_exercise(deck, &card(500 + n), &[])
                .unwrap();
        }
        app.set_portion_minutes(10).unwrap(); // 24 exercises.
        let q = app.today_queue(t0(), day_start()).unwrap();
        assert_eq!(q.len(), 24);
        assert_eq!(q.iter().filter(|i| i.retrievability.is_none()).count(), 4);
        assert!(!portion(&app).behind);
    }

    #[test]
    fn a_little_work_leaves_nothing_to_choose() {
        let (app, _) = learned(5, 20);
        let p = portion(&app);
        assert!(!p.choosable && !p.behind);
        assert_eq!((p.waiting, p.more), (0, 0));
        assert!(p.choices.iter().all(|c| c.days.is_none()));
    }

    #[test]
    fn a_bigger_portion_catches_up_sooner() {
        let (app, _) = learned(300, 30);
        let p = portion(&app);
        assert!(p.behind);
        let took: Vec<u32> = p
            .choices
            .iter()
            .map(|c| c.days.unwrap_or(u32::MAX))
            .collect();
        assert!(took[0] > took[1] && took[1] > took[2], "{took:?}");
        assert!(took[2] > 0);
        assert_eq!(p, portion(&app), "the same on every look");
    }

    #[test]
    fn a_portion_too_small_never_catches_up() {
        let (app, _) = learned(1500, 30);
        let p = portion(&app);
        assert_eq!(p.choices[0].days, None);
    }

    #[test]
    fn the_portion_follows_the_learners_own_pace() {
        let (mut app, ids) = learned(100, 20);
        assert_eq!(app.pace(t0()).unwrap(), 25);
        // A day later each takes a minute, and one card is left open all night.
        let next = t0() - days(19);
        for id in &ids {
            rate(&mut app, *id, Rating::Good, 60_000, next);
        }
        rate(&mut app, ids[0], Rating::Good, 30_000_000, next);
        assert_eq!(app.pace(t0()).unwrap(), 43, "(100×25 + 100×60 + 120) / 200");
        assert_eq!(
            app.pace(t0() + days(40)).unwrap(),
            25,
            "long ago says nothing"
        );
    }
}
