//! Use cases of engram.
//!
//! Each public method is one thing a learner does ("start today's review",
//! "answer this exercise"). The desktop shell calls only this crate, never
//! storage or the scheduler directly, so every rule lives in one tested
//! place.

mod anki;
pub mod assistant;
pub mod backups;
mod packs;
mod queue;
mod stats;
mod summary;

pub use anki::read_anki;
pub use assistant::{BatchView, McpAccess, UndoReport, UndoView, WaitingBatch};
pub use packs::{
    preview, read_csv, read_pack, ExportTarget, ImportPreview, ImportReport, ImportTarget,
    PackFile, PreviewDeck,
};
pub use queue::{interleave, QueueItem};
pub use stats::{Goal, Maturity, Stats, ACTIVITY_DAYS, DEFAULT_GOAL, FORECAST_DAYS, MAX_GOAL};
pub use summary::{DeckSummary, FadingItem, Mark, SpaceSummary, TodaySummary, Waiting};

use engram_core::{
    grade, rating_for, Confidence, ExerciseId, GradeError, Outcome, Rating, Response,
};
use engram_scheduler::{Fsrs, MemoryState, Scheduler};
use engram_storage::{ReviewRecord, Storage, StorageError};
use jiff::{tz::TimeZone, SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};

#[derive(Debug, thiserror::Error)]
pub enum ServiceError {
    #[error(transparent)]
    Storage(#[from] StorageError),
    #[error(transparent)]
    Grade(#[from] GradeError),
}

pub type Result<T> = std::result::Result<T, ServiceError>;

const NEW_PER_DAY_KEY: &str = "new_per_day";
/// Most new exercises a learner can ask for in a day.
pub const MAX_NEW_PER_DAY: u32 = 1000;

/// Defaults that shape the daily queue; the learner can change `new_per_day`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct StudySettings {
    /// New exercises introduced per day.
    pub new_per_day: u32,
    /// Upper bound of reviews in one queue.
    pub max_reviews: u32,
    /// Average seconds per exercise, for the time estimate.
    pub seconds_per_exercise: u32,
}

impl Default for StudySettings {
    fn default() -> Self {
        Self {
            new_per_day: 20,
            max_reviews: 500,
            seconds_per_exercise: 25,
        }
    }
}

/// How the learner answered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Answer {
    /// Auto-graded exercise: the response and the confidence given before checking.
    Response {
        response: Response,
        confidence: Option<Confidence>,
    },
    /// Self-graded exercise (flashcard, free recall, occlusion): the learner's own rating.
    SelfRated { rating: Rating },
}

/// What happened after an answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct AnswerResult {
    /// Automatic grading, if the kind is auto-graded.
    pub outcome: Option<Outcome>,
    pub rating: Rating,
    pub next_due: Timestamp,
}

/// The application: storage plus a scheduler plus settings.
pub struct Engram<S: Scheduler = Fsrs> {
    storage: Storage,
    scheduler: S,
    settings: StudySettings,
    /// Answers since the start with the memory state before each, for undo.
    answered: Vec<(ExerciseId, Option<MemoryState>)>,
    /// Where the learner is; the computer's own time zone when `None`.
    zone: Option<TimeZone>,
}

impl<S: Scheduler> std::fmt::Debug for Engram<S> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Engram")
            .field("settings", &self.settings)
            .finish_non_exhaustive()
    }
}

impl Engram<Fsrs> {
    pub fn new(storage: Storage) -> Self {
        Self::with_scheduler(storage, Fsrs::default(), StudySettings::default())
    }
}

impl<S: Scheduler> Engram<S> {
    pub const fn with_scheduler(storage: Storage, scheduler: S, settings: StudySettings) -> Self {
        Self {
            storage,
            scheduler,
            settings,
            answered: Vec::new(),
            zone: None,
        }
    }

    pub const fn storage(&self) -> &Storage {
        &self.storage
    }

    pub fn storage_mut(&mut self) -> &mut Storage {
        &mut self.storage
    }

    pub const fn settings(&self) -> StudySettings {
        self.settings
    }

    /// New exercises introduced per day; the default until the learner sets it.
    pub fn new_per_day(&self) -> Result<u32> {
        Ok(self
            .storage
            .setting(NEW_PER_DAY_KEY)?
            .unwrap_or(self.settings.new_per_day))
    }

    /// Set how many new exercises come up a day; 0 leaves only reviews.
    /// Capped at [`MAX_NEW_PER_DAY`].
    pub fn set_new_per_day(&self, count: u32) -> Result<()> {
        Ok(self
            .storage
            .set_setting(NEW_PER_DAY_KEY, &count.min(MAX_NEW_PER_DAY))?)
    }

    /// Start of the learner's day in UTC. Day boundaries follow the
    /// caller's clock; the shell passes local midnight.
    fn new_budget(&self, day_start: Timestamp) -> Result<u32> {
        let seen = self.storage.new_seen_since(day_start)?;
        Ok(self.new_per_day()?.saturating_sub(seen))
    }

    /// Today's queue: due reviews, weakest memory first, then today's new
    /// material; topics interleaved so the same deck rarely repeats twice
    /// in a row.
    pub fn today_queue(&self, now: Timestamp, day_start: Timestamp) -> Result<Vec<QueueItem>> {
        let mut due: Vec<QueueItem> = self
            .storage
            .due_exercises(now, None, self.settings.max_reviews)?
            .into_iter()
            .map(|d| QueueItem {
                retrievability: Some(self.scheduler.retrievability(&d.state, now)),
                exercise: d.exercise,
            })
            .collect();
        due.sort_by(|a, b| {
            a.retrievability
                .partial_cmp(&b.retrievability)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let fresh = self
            .storage
            .new_exercises(None, self.new_budget(day_start)?)?
            .into_iter()
            .map(|e| QueueItem {
                exercise: e,
                retrievability: None,
            });
        due.extend(fresh);
        Ok(interleave(due))
    }

    /// Record an answer and schedule the next review.
    pub fn answer(
        &mut self,
        id: ExerciseId,
        answer: &Answer,
        duration_ms: u32,
        now: Timestamp,
    ) -> Result<AnswerResult> {
        let stored = self.storage.get_exercise(id)?;
        let (outcome, rating, confidence) = match answer {
            Answer::Response {
                response,
                confidence,
            } => {
                let o = grade(&stored.exercise.content, response)?;
                (Some(o), rating_for(o.verdict, *confidence), *confidence)
            }
            Answer::SelfRated { rating } => (None, *rating, None),
        };
        let previous = self.storage.memory_state(id)?;
        let next = self.scheduler.review(previous.as_ref(), rating, now);
        let next_due = next.due;
        self.storage.record_review(
            id,
            &next,
            &ReviewRecord {
                reviewed_at: now,
                rating,
                confidence,
                duration_ms,
            },
        )?;
        self.answered.push((id, previous));
        Ok(AnswerResult {
            outcome,
            rating,
            next_due,
        })
    }

    /// Take back the last answer, which must be to `id`: the exercise is
    /// scheduled as before it and the statistics forget it. Can be repeated
    /// for earlier answers, up to the start of the app.
    pub fn undo_answer(&mut self, id: ExerciseId) -> Result<()> {
        match self.answered.last() {
            Some((last, previous)) if *last == id => {
                self.storage.undo_review(id, previous.as_ref())?;
                self.answered.pop();
                Ok(())
            }
            _ => Err(StorageError::NotFound("answer").into()),
        }
    }

    /// When each rating button would schedule the exercise next.
    pub fn preview(&self, id: ExerciseId, now: Timestamp) -> Result<[(Rating, SignedDuration); 4]> {
        let state: Option<MemoryState> = self.storage.memory_state(id)?;
        Ok(self.scheduler.preview(state.as_ref(), now))
    }

    /// Numbers and lists for the Today screen.
    pub fn today_summary(&self, now: Timestamp, day_start: Timestamp) -> Result<TodaySummary> {
        summary::build(self, now, day_start)
    }
}

#[cfg(test)]
pub(crate) mod test_util {
    use super::*;
    use engram_core::{Content, DeckId, Exercise};

    pub fn t0() -> Timestamp {
        "2026-12-18T09:00:00Z".parse().unwrap()
    }

    pub fn day_start() -> Timestamp {
        "2026-12-18T00:00:00Z".parse().unwrap()
    }

    pub fn tf(n: usize, answer: bool) -> Exercise {
        Exercise {
            content: Content::TrueFalse {
                statement: format!("утверждение {n}"),
                answer,
            },
            explanation: None,
            hint: None,
        }
    }

    pub fn card(n: usize) -> Exercise {
        Exercise {
            content: Content::Flashcard {
                front: format!("вопрос {n}"),
                back: "ответ".into(),
                reversible: false,
            },
            explanation: None,
            hint: None,
        }
    }

    /// App with two decks in one space.
    pub fn app() -> (Engram, DeckId, DeckId) {
        let storage = Storage::open_in_memory().unwrap();
        let space = storage.create_space("Мед").unwrap().id;
        let a = storage.create_deck(space, None, "Анатомия").unwrap().id;
        let b = storage.create_deck(space, None, "Биохимия").unwrap().id;
        (Engram::new(storage), a, b)
    }
}

#[cfg(test)]
mod tests {
    use super::test_util::*;
    use super::*;
    use engram_core::Verdict;

    #[test]
    fn answering_grades_rates_and_schedules() {
        let (mut app, a, _) = app();
        let id = app
            .storage_mut()
            .add_exercise(a, &tf(1, true), &[])
            .unwrap();
        let r = app
            .answer(
                id,
                &Answer::Response {
                    response: Response::TrueFalse { answer: true },
                    confidence: Some(Confidence::Sure),
                },
                3000,
                t0(),
            )
            .unwrap();
        assert_eq!(r.outcome.unwrap().verdict, Verdict::Correct);
        assert_eq!(r.rating, Rating::Easy);
        assert!(r.next_due > t0());
        let history = app.storage().review_history(id).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].confidence, Some(Confidence::Sure));
        assert_eq!(history[0].duration_ms, 3000);
    }

    #[test]
    fn answers_can_be_taken_back_last_first() {
        let (mut app, a, _) = app();
        let x = app.storage_mut().add_exercise(a, &card(1), &[]).unwrap();
        let y = app.storage_mut().add_exercise(a, &card(2), &[]).unwrap();
        let rate = |rating| Answer::SelfRated { rating };
        app.answer(x, &rate(Rating::Good), 1000, t0()).unwrap();
        let before = app.storage().memory_state(x).unwrap();
        app.answer(x, &rate(Rating::Again), 1000, t0()).unwrap();
        app.answer(y, &rate(Rating::Easy), 1000, t0()).unwrap();

        assert!(app.undo_answer(x).is_err(), "y was answered after x");
        app.undo_answer(y).unwrap();
        assert_eq!(app.storage().memory_state(y).unwrap(), None);
        app.undo_answer(x).unwrap();
        assert_eq!(app.storage().memory_state(x).unwrap(), before);
        app.undo_answer(x).unwrap();
        assert_eq!(app.today_queue(t0(), day_start()).unwrap().len(), 2);
        assert!(app.undo_answer(x).is_err(), "nothing left to take back");
    }

    #[test]
    fn the_learner_sets_how_much_new_material_comes_a_day() {
        let (mut app, a, _) = app();
        for n in 0..5 {
            app.storage_mut().add_exercise(a, &card(n), &[]).unwrap();
        }
        assert_eq!(app.new_per_day().unwrap(), 20);
        app.set_new_per_day(3).unwrap();
        assert_eq!(app.today_queue(t0(), day_start()).unwrap().len(), 3);
        app.set_new_per_day(0).unwrap();
        assert_eq!(app.today_queue(t0(), day_start()).unwrap().len(), 0);
        app.set_new_per_day(9999).unwrap();
        assert_eq!(app.new_per_day().unwrap(), MAX_NEW_PER_DAY);
    }

    #[test]
    fn wrong_answers_come_back_sooner() {
        let (mut app, a, _) = app();
        let right = app
            .storage_mut()
            .add_exercise(a, &tf(1, true), &[])
            .unwrap();
        let wrong = app
            .storage_mut()
            .add_exercise(a, &tf(2, true), &[])
            .unwrap();
        let answer = |v| Answer::Response {
            response: Response::TrueFalse { answer: v },
            confidence: None,
        };
        let r1 = app.answer(right, &answer(true), 1000, t0()).unwrap();
        let r2 = app.answer(wrong, &answer(false), 1000, t0()).unwrap();
        assert_eq!(r2.rating, Rating::Again);
        assert!(r2.next_due < r1.next_due);
    }

    #[test]
    fn self_rated_kinds_take_the_learners_rating() {
        let (mut app, a, _) = app();
        let id = app.storage_mut().add_exercise(a, &card(1), &[]).unwrap();
        let r = app
            .answer(
                id,
                &Answer::SelfRated {
                    rating: Rating::Hard,
                },
                2000,
                t0(),
            )
            .unwrap();
        assert_eq!(r.outcome, None);
        assert_eq!(r.rating, Rating::Hard);
        let err = app
            .answer(
                id,
                &Answer::Response {
                    response: Response::TypeIn { answer: "x".into() },
                    confidence: None,
                },
                0,
                t0(),
            )
            .unwrap_err();
        assert!(matches!(err, ServiceError::Grade(GradeError::SelfRated)));
    }

    #[test]
    fn auto_graded_kinds_may_be_rated_by_the_learner() {
        // The session falls back to self-rating for kinds without their own fields yet.
        let (mut app, a, _) = app();
        let id = app
            .storage_mut()
            .add_exercise(a, &tf(1, true), &[])
            .unwrap();
        let r = app
            .answer(
                id,
                &Answer::SelfRated {
                    rating: Rating::Good,
                },
                1000,
                t0(),
            )
            .unwrap();
        assert_eq!((r.outcome, r.rating), (None, Rating::Good));
    }

    #[test]
    fn missing_exercise_is_a_storage_error() {
        let (mut app, _, _) = app();
        let err = app
            .answer(
                ExerciseId(9),
                &Answer::SelfRated {
                    rating: Rating::Good,
                },
                0,
                t0(),
            )
            .unwrap_err();
        assert!(matches!(
            err,
            ServiceError::Storage(StorageError::NotFound("exercise"))
        ));
        assert!(
            app.preview(ExerciseId(9), t0()).unwrap()[0].1 > SignedDuration::ZERO,
            "preview of unseen state works"
        );
    }

    #[test]
    fn preview_orders_ratings() {
        let (mut app, a, _) = app();
        let id = app.storage_mut().add_exercise(a, &card(1), &[]).unwrap();
        let p = app.preview(id, t0()).unwrap();
        assert_eq!(
            p.map(|x| x.0),
            [Rating::Again, Rating::Hard, Rating::Good, Rating::Easy]
        );
        assert!(p[0].1 <= p[3].1);
    }

    #[test]
    fn debug_hides_storage() {
        let (app, _, _) = app();
        assert!(format!("{app:?}").starts_with("Engram { settings"));
    }
}
