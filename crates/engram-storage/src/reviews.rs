//! Review state per exercise and the full history of answers.

use crate::exercises::{decode, from_row, COLUMNS};
use crate::{Result, Storage, StorageError, StoredExercise};
use engram_core::{Confidence, DeckId, ExerciseId, Rating};
use engram_scheduler::{MemoryState, Phase};
use jiff::Timestamp;
use rusqlite::{params, Connection, OptionalExtension, Row};

/// One answer, as kept in the history.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewRecord {
    pub reviewed_at: Timestamp,
    pub rating: Rating,
    pub confidence: Option<Confidence>,
    pub duration_ms: u32,
}

/// One answer in the history of the whole library, for statistics.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LogEntry {
    pub exercise: ExerciseId,
    pub reviewed_at: Timestamp,
    pub rating: Rating,
    pub duration_ms: u32,
    /// The exercise's first answer ever.
    pub first: bool,
}

/// An exercise with its current memory state.
#[derive(Debug, Clone, PartialEq)]
pub struct DueItem {
    pub exercise: StoredExercise,
    pub state: MemoryState,
}

const STATE_COLUMNS: &str = "rs.stability, rs.difficulty, rs.phase, rs.due_at, rs.last_review, rs.scheduled_days, rs.reps, rs.lapses";

fn ts(t: i64) -> Timestamp {
    Timestamp::from_second(t).unwrap_or_default()
}

fn state_from(r: &Row<'_>, at: usize) -> rusqlite::Result<MemoryState> {
    let phase: u8 = r.get(at + 2)?;
    let due: i64 = r.get(at + 3)?;
    Ok(MemoryState {
        stability: r.get(at)?,
        difficulty: r.get(at + 1)?,
        phase: Phase::from_id(phase).unwrap_or(Phase::Learning),
        due: ts(due),
        last_review: ts(r.get::<_, Option<i64>>(at + 4)?.unwrap_or(due)),
        scheduled_days: r.get(at + 5)?,
        reps: r.get(at + 6)?,
        lapses: r.get(at + 7)?,
    })
}

const fn confidence_id(c: Confidence) -> u8 {
    match c {
        Confidence::Guess => 1,
        Confidence::Likely => 2,
        Confidence::Sure => 3,
    }
}

/// `AND e.deck_id IN (...)` for an optional deck filter.
fn deck_filter(decks: Option<&[DeckId]>) -> String {
    decks.map_or_else(String::new, |d| {
        let ids: Vec<String> = d.iter().map(|x| x.0.to_string()).collect();
        format!(" AND e.deck_id IN ({})", ids.join(","))
    })
}

/// Insert or replace the memory state of an exercise.
fn save_state(conn: &Connection, id: ExerciseId, state: &MemoryState) -> Result<()> {
    conn.execute(
        "INSERT INTO review_states (exercise_id, stability, difficulty, phase, due_at, last_review, scheduled_days, reps, lapses)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(exercise_id) DO UPDATE SET stability = excluded.stability, difficulty = excluded.difficulty,
           phase = excluded.phase, due_at = excluded.due_at, last_review = excluded.last_review,
           scheduled_days = excluded.scheduled_days, reps = excluded.reps, lapses = excluded.lapses",
        params![
            id.0,
            state.stability,
            state.difficulty,
            state.phase.id(),
            state.due.as_second(),
            state.last_review.as_second(),
            state.scheduled_days,
            state.reps,
            state.lapses
        ],
    )?;
    Ok(())
}

impl Storage {
    pub fn memory_state(&self, id: ExerciseId) -> Result<Option<MemoryState>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {STATE_COLUMNS} FROM review_states rs WHERE rs.exercise_id = ?1"),
                params![id.0],
                |r| state_from(r, 0),
            )
            .optional()?)
    }

    /// Save the new state and append the answer to the history, atomically.
    pub fn record_review(
        &mut self,
        id: ExerciseId,
        state: &MemoryState,
        record: &ReviewRecord,
    ) -> Result<()> {
        self.atomically(|s| s.record_review_now(id, state, record))
    }

    fn record_review_now(
        &self,
        id: ExerciseId,
        state: &MemoryState,
        record: &ReviewRecord,
    ) -> Result<()> {
        let tx = &self.conn;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM exercises WHERE id = ?1)",
            params![id.0],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(StorageError::NotFound("exercise"));
        }
        save_state(tx, id, state)?;
        tx.execute(
            "INSERT INTO review_logs (exercise_id, reviewed_at, rating, confidence, duration_ms) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                id.0,
                record.reviewed_at.as_second(),
                record.rating.value(),
                record.confidence.map(confidence_id),
                record.duration_ms
            ],
        )?;
        Ok(())
    }

    /// Take back the latest answer to an exercise: drop it from the history
    /// and put back the state from before it, `None` if it was new.
    pub fn undo_review(&mut self, id: ExerciseId, previous: Option<&MemoryState>) -> Result<()> {
        let tx = self.conn.savepoint()?;
        let removed = tx.execute(
            "DELETE FROM review_logs WHERE id = (SELECT max(id) FROM review_logs WHERE exercise_id = ?1)",
            params![id.0],
        )?;
        if removed == 0 {
            return Err(StorageError::NotFound("review"));
        }
        match previous {
            Some(state) => save_state(&tx, id, state)?,
            None => {
                tx.execute(
                    "DELETE FROM review_states WHERE exercise_id = ?1",
                    params![id.0],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// Exercises due at `now`, earliest first.
    pub fn due_exercises(
        &self,
        now: Timestamp,
        decks: Option<&[DeckId]>,
        limit: u32,
    ) -> Result<Vec<DueItem>> {
        self.reviewed(
            &format!(
                "rs.due_at <= ?1{} ORDER BY rs.due_at, e.id LIMIT ?2",
                deck_filter(decks)
            ),
            now,
            limit,
        )
    }

    /// Every reviewed exercise with its state, for statistics.
    pub fn all_reviewed(&self, decks: Option<&[DeckId]>) -> Result<Vec<DueItem>> {
        self.reviewed(
            &format!(
                "?1 IS NOT NULL{} ORDER BY e.id LIMIT ?2",
                deck_filter(decks)
            ),
            Timestamp::now(),
            u32::MAX,
        )
    }

    fn reviewed(&self, filter: &str, now: Timestamp, limit: u32) -> Result<Vec<DueItem>> {
        let sql = format!(
            "SELECT {COLUMNS}, {STATE_COLUMNS} FROM exercises e JOIN review_states rs ON rs.exercise_id = e.id WHERE {filter}"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt
            .query_map(params![now.as_second(), i64::from(limit)], |r| {
                Ok((from_row(r)?, state_from(r, 5)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        rows.into_iter()
            .map(|(row, state)| {
                Ok(DueItem {
                    exercise: decode(row)?,
                    state,
                })
            })
            .collect()
    }

    /// Exercises never reviewed, in the order they were added.
    pub fn new_exercises(
        &self,
        decks: Option<&[DeckId]>,
        limit: u32,
    ) -> Result<Vec<StoredExercise>> {
        let sql = format!(
            "SELECT {COLUMNS} FROM exercises e WHERE NOT EXISTS (SELECT 1 FROM review_states rs WHERE rs.exercise_id = e.id){} ORDER BY e.id LIMIT ?1",
            deck_filter(decks)
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt
            .query_map(params![i64::from(limit)], from_row)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        rows.into_iter().map(decode).collect()
    }

    /// How many exercises were seen for the first time since `since`, for
    /// the daily limit of new material.
    pub fn new_seen_since(&self, since: Timestamp) -> Result<u32> {
        Ok(self.conn.query_row(
            "SELECT count(*) FROM (SELECT exercise_id FROM review_logs GROUP BY exercise_id HAVING min(reviewed_at) >= ?1)",
            params![since.as_second()],
            |r| r.get(0),
        )?)
    }

    /// Every answer given since `since`, oldest first.
    pub fn log_since(&self, since: Timestamp) -> Result<Vec<LogEntry>> {
        let mut stmt = self.conn.prepare(
            "SELECT l.exercise_id, l.reviewed_at, l.rating, l.duration_ms,
                    NOT EXISTS (SELECT 1 FROM review_logs p WHERE p.exercise_id = l.exercise_id
                                AND (p.reviewed_at, p.id) < (l.reviewed_at, l.id))
             FROM review_logs l WHERE l.reviewed_at >= ?1 ORDER BY l.reviewed_at, l.id",
        )?;
        let rows = stmt
            .query_map(params![since.as_second()], |r| {
                Ok(LogEntry {
                    exercise: ExerciseId(r.get(0)?),
                    reviewed_at: ts(r.get(1)?),
                    rating: Rating::from_value(r.get(2)?).unwrap_or(Rating::Again),
                    duration_ms: r.get(3)?,
                    first: r.get(4)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Days with at least one answer, as whole days since `day_start`
    /// (0 is that day, -1 the day before), latest first.
    pub fn active_days(&self, day_start: Timestamp) -> Result<Vec<i64>> {
        let mut stmt = self.conn.prepare(
            // Integer division truncates toward zero; take the remainder off first to round down.
            "SELECT DISTINCT (x - ((x % 86400) + 86400) % 86400) / 86400 AS d
             FROM (SELECT reviewed_at - ?1 AS x FROM review_logs) ORDER BY d DESC",
        )?;
        let rows = stmt
            .query_map(params![day_start.as_second()], |r| r.get(0))?
            .collect::<std::result::Result<Vec<i64>, _>>()?;
        Ok(rows)
    }

    /// Exercises with these ids and their memory state; unknown or never
    /// reviewed ids are left out.
    pub fn reviewed_by_id(&self, ids: &[ExerciseId]) -> Result<Vec<DueItem>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let list: Vec<String> = ids.iter().map(|x| x.0.to_string()).collect();
        self.reviewed(
            &format!(
                "?1 IS NOT NULL AND e.id IN ({}) ORDER BY e.id LIMIT ?2",
                list.join(",")
            ),
            Timestamp::now(),
            u32::MAX,
        )
    }

    /// Ratings of an exercise, oldest first.
    pub fn review_history(&self, id: ExerciseId) -> Result<Vec<ReviewRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT reviewed_at, rating, confidence, duration_ms FROM review_logs WHERE exercise_id = ?1 ORDER BY reviewed_at, id",
        )?;
        let rows = stmt.query_map(params![id.0], |r| {
            let rating: u8 = r.get(1)?;
            let confidence: Option<u8> = r.get(2)?;
            Ok(ReviewRecord {
                reviewed_at: ts(r.get(0)?),
                rating: Rating::from_value(rating).unwrap_or(Rating::Again),
                confidence: confidence.and_then(|c| match c {
                    1 => Some(Confidence::Guess),
                    2 => Some(Confidence::Likely),
                    3 => Some(Confidence::Sure),
                    _ => None,
                }),
                duration_ms: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::storage_with_deck;
    use engram_core::{Content, Exercise};
    use jiff::SignedDuration;

    fn card(n: u32) -> Exercise {
        Exercise {
            content: Content::TrueFalse {
                statement: format!("утверждение {n}"),
                answer: true,
            },
            explanation: None,
            hint: None,
        }
    }

    fn t0() -> Timestamp {
        "2026-12-18T09:00:00Z".parse().unwrap()
    }

    fn state(due: Timestamp) -> MemoryState {
        MemoryState {
            stability: 3.5,
            difficulty: 5.0,
            phase: Phase::Review,
            due,
            last_review: due - SignedDuration::from_hours(24 * 3),
            scheduled_days: 3,
            reps: 2,
            lapses: 0,
        }
    }

    fn record(at: Timestamp, rating: Rating) -> ReviewRecord {
        ReviewRecord {
            reviewed_at: at,
            rating,
            confidence: Some(Confidence::Likely),
            duration_ms: 4200,
        }
    }

    #[test]
    fn history_for_statistics() {
        let (mut s, _, deck) = storage_with_deck();
        let a = s.add_exercise(deck, &card(1), &[]).unwrap();
        let b = s.add_exercise(deck, &card(2), &[]).unwrap();
        let day = SignedDuration::from_hours(24);
        s.record_review(a, &state(t0()), &record(t0() - day * 3, Rating::Good))
            .unwrap();
        s.record_review(a, &state(t0()), &record(t0() - day, Rating::Again))
            .unwrap();
        s.record_review(b, &state(t0()), &record(t0(), Rating::Easy))
            .unwrap();
        let log = s.log_since(t0() - day * 2).unwrap();
        assert_eq!(
            log.iter()
                .map(|l| (l.exercise, l.rating, l.first))
                .collect::<Vec<_>>(),
            [(a, Rating::Again, false), (b, Rating::Easy, true)]
        );
        assert!(s.log_since(t0() - day * 9).unwrap()[0].first);
        assert_eq!(s.active_days(t0()).unwrap(), [0, -1, -3]);
        let items = s.reviewed_by_id(&[b, ExerciseId(99)]).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].exercise.id, b);
        assert_eq!(s.reviewed_by_id(&[]).unwrap(), []);
    }

    #[test]
    fn records_state_and_history() {
        let (mut s, _, deck) = storage_with_deck();
        let id = s.add_exercise(deck, &card(1), &[]).unwrap();
        assert_eq!(s.memory_state(id).unwrap(), None);
        let st = state(t0() + SignedDuration::from_hours(24 * 3));
        s.record_review(id, &st, &record(t0(), Rating::Good))
            .unwrap();
        assert_eq!(s.memory_state(id).unwrap(), Some(st.clone()));
        let mut later = st.clone();
        later.reps = 3;
        s.record_review(
            id,
            &later,
            &ReviewRecord {
                confidence: None,
                ..record(t0() + SignedDuration::from_hours(24 * 3), Rating::Hard)
            },
        )
        .unwrap();
        assert_eq!(
            s.memory_state(id).unwrap().unwrap().reps,
            3,
            "state is replaced"
        );
        let h = s.review_history(id).unwrap();
        assert_eq!(h.len(), 2);
        assert_eq!(h[0], record(t0(), Rating::Good));
        assert_eq!(h[1].confidence, None);
    }

    #[test]
    fn reviewing_a_missing_exercise_fails_without_writing() {
        let (mut s, _, _) = storage_with_deck();
        let err = s
            .record_review(ExerciseId(9), &state(t0()), &record(t0(), Rating::Good))
            .unwrap_err();
        assert!(matches!(err, StorageError::NotFound("exercise")));
    }

    #[test]
    fn due_and_new_queues() {
        let (mut s, space, deck) = storage_with_deck();
        let other = s.create_deck(space, None, "Другое").unwrap().id;
        let due_early = s.add_exercise(deck, &card(1), &[]).unwrap();
        let due_late = s.add_exercise(deck, &card(2), &[]).unwrap();
        let future = s.add_exercise(deck, &card(3), &[]).unwrap();
        let fresh = s.add_exercise(deck, &card(4), &[]).unwrap();
        let elsewhere = s.add_exercise(other, &card(5), &[]).unwrap();
        s.record_review(
            due_late,
            &state(t0() - SignedDuration::from_hours(1)),
            &record(t0(), Rating::Good),
        )
        .unwrap();
        s.record_review(
            due_early,
            &state(t0() - SignedDuration::from_hours(24 * 2)),
            &record(t0(), Rating::Good),
        )
        .unwrap();
        s.record_review(
            future,
            &state(t0() + SignedDuration::from_hours(24)),
            &record(t0(), Rating::Good),
        )
        .unwrap();

        let due: Vec<_> = s
            .due_exercises(t0(), None, 10)
            .unwrap()
            .into_iter()
            .map(|d| d.exercise.id)
            .collect();
        assert_eq!(due, [due_early, due_late]);
        assert_eq!(s.due_exercises(t0(), None, 1).unwrap().len(), 1);
        assert_eq!(s.due_exercises(t0(), Some(&[other]), 10).unwrap(), []);

        let new: Vec<_> = s
            .new_exercises(None, 10)
            .unwrap()
            .into_iter()
            .map(|e| e.id)
            .collect();
        assert_eq!(new, [fresh, elsewhere]);
        let only_other: Vec<_> = s
            .new_exercises(Some(&[other]), 10)
            .unwrap()
            .into_iter()
            .map(|e| e.id)
            .collect();
        assert_eq!(only_other, [elsewhere]);
        assert_eq!(s.all_reviewed(None).unwrap().len(), 3);
        assert_eq!(s.all_reviewed(Some(&[deck])).unwrap().len(), 3);
    }

    #[test]
    fn counts_new_exercises_seen_since_a_time() {
        let (mut s, _, deck) = storage_with_deck();
        let old = s.add_exercise(deck, &card(1), &[]).unwrap();
        let today = s.add_exercise(deck, &card(2), &[]).unwrap();
        s.record_review(
            old,
            &state(t0()),
            &record(t0() - SignedDuration::from_hours(24 * 5), Rating::Good),
        )
        .unwrap();
        s.record_review(
            old,
            &state(t0()),
            &record(t0() + SignedDuration::from_hours(1), Rating::Good),
        )
        .unwrap();
        s.record_review(
            today,
            &state(t0()),
            &record(t0() + SignedDuration::from_hours(2), Rating::Good),
        )
        .unwrap();
        assert_eq!(
            s.new_seen_since(t0()).unwrap(),
            1,
            "a repeat review does not count as new"
        );
    }

    #[test]
    fn undo_puts_back_the_state_and_the_history() {
        let (mut s, _, deck) = storage_with_deck();
        let id = s.add_exercise(deck, &card(1), &[]).unwrap();
        assert!(matches!(
            s.undo_review(id, None),
            Err(StorageError::NotFound(_))
        ));
        s.record_review(id, &state(t0()), &record(t0(), Rating::Good))
            .unwrap();
        let first = s.memory_state(id).unwrap().unwrap();
        let later = t0() + jiff::SignedDuration::from_hours(48);
        s.record_review(id, &state(later), &record(later, Rating::Again))
            .unwrap();

        s.undo_review(id, Some(&first)).unwrap();
        assert_eq!(s.memory_state(id).unwrap(), Some(first));
        let history = s.review_history(id).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].rating, Rating::Good);

        s.undo_review(id, None).unwrap();
        assert_eq!(s.memory_state(id).unwrap(), None);
        assert_eq!(s.new_seen_since(t0()).unwrap(), 0, "it is new again");
    }

    #[test]
    fn deleting_an_exercise_removes_its_history() {
        let (mut s, _, deck) = storage_with_deck();
        let id = s.add_exercise(deck, &card(1), &[]).unwrap();
        s.record_review(id, &state(t0()), &record(t0(), Rating::Good))
            .unwrap();
        s.delete_exercise(id).unwrap();
        let logs: i64 = s
            .conn
            .query_row("SELECT count(*) FROM review_logs", [], |r| r.get(0))
            .unwrap();
        assert_eq!(logs, 0);
    }
}
