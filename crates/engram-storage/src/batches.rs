//! Batches: what AI programs added, waiting or already in the library, and
//! the topics they may see.

use crate::{Result, Storage, StorageError};
use engram_core::pack::PackExercise;
use engram_core::{BatchId, DeckId, ExerciseId, SpaceId};
use jiff::Timestamp;
use rusqlite::{params, OptionalExtension};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Batch {
    pub id: BatchId,
    /// What the program calls itself; not verified.
    pub client: String,
    pub created_at: Timestamp,
}

/// Exercises kept out of the library until the learner lets them in.
#[derive(Debug, Clone, PartialEq)]
pub struct Waiting {
    pub space: SpaceId,
    /// Topic to add under; `None` for the top of the space.
    pub deck: Option<DeckId>,
    /// Names of topics below it, created as needed.
    pub path: Vec<String>,
    pub exercises: Vec<PackExercise>,
}

/// What is left in the library of a batch. The flag says whether the
/// learner made the item theirs: answered, edited, moved or renamed it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct BatchContents {
    pub exercises: Vec<(ExerciseId, DeckId, bool)>,
    /// Topics created for it, the deepest first.
    pub decks: Vec<(DeckId, bool)>,
}

fn json<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_string(value).expect("a waiting batch serializes")
}

impl Storage {
    /// Start a batch that brings `exercises` exercises.
    pub fn create_batch(&self, client: &str, exercises: u32, at: Timestamp) -> Result<BatchId> {
        self.conn.execute(
            "INSERT INTO batches (client, exercises, created_at) VALUES (?1, ?2, ?3)",
            params![client, exercises, at.as_second()],
        )?;
        Ok(BatchId(self.conn.last_insert_rowid()))
    }

    /// Forget a batch. What it brought into the library stays.
    pub fn delete_batch(&self, id: BatchId) -> Result<()> {
        if self
            .conn
            .execute("DELETE FROM batches WHERE id = ?1", params![id.0])?
            == 0
        {
            return Err(StorageError::NotFound("batch"));
        }
        Ok(())
    }

    /// Every batch, newest first.
    pub fn list_batches(&self) -> Result<Vec<Batch>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, client, created_at FROM batches ORDER BY id DESC")?;
        let rows = stmt.query_map([], |r| {
            Ok(Batch {
                id: BatchId(r.get(0)?),
                client: r.get(1)?,
                created_at: Timestamp::from_second(r.get(2)?).unwrap_or_default(),
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Batches started since `since` and the exercises they brought.
    pub fn batches_since(&self, since: Timestamp) -> Result<(u32, u32)> {
        Ok(self.conn.query_row(
            "SELECT count(*), ifnull(sum(exercises), 0) FROM batches WHERE created_at >= ?1",
            params![since.as_second()],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }

    /// Note that these exercises and topics came with a batch.
    pub fn assign_batch(
        &self,
        id: BatchId,
        exercises: &[ExerciseId],
        decks: &[DeckId],
    ) -> Result<()> {
        for e in exercises {
            self.conn.execute(
                "UPDATE exercises SET batch_id = ?1 WHERE id = ?2",
                params![id.0, e.0],
            )?;
        }
        for d in decks {
            self.conn.execute(
                "UPDATE decks SET batch_id = ?1 WHERE id = ?2",
                params![id.0, d.0],
            )?;
        }
        Ok(())
    }

    pub fn batch_contents(&self, id: BatchId) -> Result<BatchContents> {
        let mut stmt = self.conn.prepare(
            "SELECT e.id, e.deck_id,
                    e.changed OR EXISTS (SELECT 1 FROM review_logs l WHERE l.exercise_id = e.id)
             FROM exercises e WHERE e.batch_id = ?1 ORDER BY e.id",
        )?;
        let exercises = stmt
            .query_map(params![id.0], |r| {
                Ok((ExerciseId(r.get(0)?), DeckId(r.get(1)?), r.get(2)?))
            })?
            .collect::<std::result::Result<_, _>>()?;
        let mut stmt = self.conn.prepare(
            "WITH RECURSIVE tree(id, depth) AS (
                 SELECT id, 0 FROM decks WHERE parent_id IS NULL
                 UNION ALL
                 SELECT d.id, tree.depth + 1 FROM decks d JOIN tree ON d.parent_id = tree.id
             )
             SELECT d.id, d.changed FROM decks d JOIN tree ON tree.id = d.id
             WHERE d.batch_id = ?1 ORDER BY tree.depth DESC, d.id DESC",
        )?;
        let decks = stmt
            .query_map(params![id.0], |r| Ok((DeckId(r.get(0)?), r.get(1)?)))?
            .collect::<std::result::Result<_, _>>()?;
        Ok(BatchContents { exercises, decks })
    }

    /// Delete a topic if nothing is in it or on its way into it.
    pub fn delete_deck_if_empty(&self, id: DeckId) -> Result<bool> {
        Ok(self.conn.execute(
            "DELETE FROM decks WHERE id = ?1
               AND NOT EXISTS (SELECT 1 FROM exercises WHERE deck_id = ?1)
               AND NOT EXISTS (SELECT 1 FROM decks WHERE parent_id = ?1)
               AND NOT EXISTS (SELECT 1 FROM waiting WHERE deck_id = ?1)",
            params![id.0],
        )? > 0)
    }

    pub fn put_waiting(&self, id: BatchId, waiting: &Waiting) -> Result<()> {
        self.conn.execute(
            "INSERT INTO waiting (batch_id, space_id, deck_id, path, exercises) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                id.0,
                waiting.space.0,
                waiting.deck.map(|d| d.0),
                json(&waiting.path),
                json(&waiting.exercises)
            ],
        )?;
        Ok(())
    }

    pub fn get_waiting(&self, id: BatchId) -> Result<Option<Waiting>> {
        let row: Option<(i64, Option<i64>, String, String)> = self
            .conn
            .query_row(
                "SELECT space_id, deck_id, path, exercises FROM waiting WHERE batch_id = ?1",
                params![id.0],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;
        row.map(|(space, deck, path, exercises)| {
            let corrupt =
                |e: serde_json::Error| StorageError::Corrupt(format!("waiting batch {id}: {e}"));
            Ok(Waiting {
                space: SpaceId(space),
                deck: deck.map(DeckId),
                path: serde_json::from_str(&path).map_err(corrupt)?,
                exercises: serde_json::from_str(&exercises).map_err(corrupt)?,
            })
        })
        .transpose()
    }

    pub fn delete_waiting(&self, id: BatchId) -> Result<()> {
        self.conn
            .execute("DELETE FROM waiting WHERE batch_id = ?1", params![id.0])?;
        Ok(())
    }

    /// Exercises and batches waiting for the learner.
    pub fn count_waiting(&self) -> Result<(u32, u32)> {
        Ok(self.conn.query_row(
            "SELECT count(*), ifnull(sum(json_array_length(exercises)), 0) FROM waiting",
            [],
            |r| Ok((r.get(1)?, r.get(0)?)),
        )?)
    }

    /// Note that a picture came with a batch.
    pub fn assign_batch_media(&self, id: BatchId, name: &str) -> Result<()> {
        self.conn.execute(
            "INSERT OR IGNORE INTO batch_media (batch_id, name) VALUES (?1, ?2)",
            params![id.0, name],
        )?;
        Ok(())
    }

    /// Delete pictures that came with a batch and that nothing shows, and
    /// tags nothing has.
    pub fn clean_after_batch(&self, id: BatchId) -> Result<()> {
        self.conn.execute(
            "DELETE FROM media WHERE name IN (SELECT name FROM batch_media WHERE batch_id = ?1)
               AND NOT EXISTS (SELECT 1 FROM exercises e WHERE instr(e.content, media.name))
               AND NOT EXISTS (SELECT 1 FROM waiting w WHERE instr(w.exercises, media.name))",
            params![id.0],
        )?;
        self.drop_unused_tags()
    }

    /// Topics chosen for AI programs, without their subtopics.
    pub fn shared_decks(&self) -> Result<Vec<DeckId>> {
        let mut stmt = self
            .conn
            .prepare("SELECT deck_id FROM shared_decks ORDER BY deck_id")?;
        let rows = stmt.query_map([], |r| r.get(0).map(DeckId))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Replace the chosen topics; ids of topics that are gone are left out.
    pub fn set_shared_decks(&mut self, decks: &[DeckId]) -> Result<()> {
        self.atomically(|s| {
            s.conn.execute("DELETE FROM shared_decks", [])?;
            for d in decks {
                s.conn.execute(
                    "INSERT OR IGNORE INTO shared_decks SELECT id FROM decks WHERE id = ?1",
                    params![d.0],
                )?;
            }
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::storage_with_deck;
    use engram_core::{Content, Exercise};

    fn card(n: u32) -> PackExercise {
        PackExercise {
            exercise: Exercise {
                content: Content::TrueFalse {
                    statement: format!("утверждение {n}"),
                    answer: true,
                },
                explanation: None,
                hint: None,
            },
            tags: vec!["т".into()],
        }
    }

    fn at() -> Timestamp {
        "2026-12-22T09:00:00Z".parse().unwrap()
    }

    #[test]
    fn a_waiting_batch_round_trips_and_goes_with_its_topic() {
        let (s, space, deck) = storage_with_deck();
        let id = s.create_batch("claude", 2, at()).unwrap();
        let waiting = Waiting {
            space,
            deck: Some(deck),
            path: vec!["Мембрана".into()],
            exercises: vec![card(1), card(2)],
        };
        s.put_waiting(id, &waiting).unwrap();
        assert_eq!(s.get_waiting(id).unwrap(), Some(waiting));
        assert_eq!(s.count_waiting().unwrap(), (2, 1));
        assert_eq!(s.exercise_counts().unwrap().len(), 0);
        assert!(!s.delete_deck_if_empty(deck).unwrap(), "something waits");
        s.delete_deck(deck).unwrap();
        assert_eq!(s.get_waiting(id).unwrap(), None);
    }

    #[test]
    fn what_the_learner_touched_is_told_apart() {
        let (mut s, space, deck) = storage_with_deck();
        let ids: Vec<_> = (0..4)
            .map(|n| s.add_exercise(deck, &card(n).exercise, &[]).unwrap())
            .collect();
        let made = s.create_deck(space, None, "Новая").unwrap().id;
        let inner = s.create_deck(space, Some(made), "Внутри").unwrap().id;
        let batch = s.create_batch("claude", 4, at()).unwrap();
        s.assign_batch(batch, &ids, &[made, inner]).unwrap();
        s.update_exercise(ids[1], &card(9).exercise).unwrap();
        s.set_tags(ids[2], &["x"]).unwrap();
        s.move_exercise(ids[3], made).unwrap();
        s.rename_deck(made, "Моя").unwrap();
        let c = s.batch_contents(batch).unwrap();
        assert_eq!(
            c.exercises.iter().map(|x| x.2).collect::<Vec<_>>(),
            [false, true, true, true]
        );
        assert_eq!(c.decks, [(inner, false), (made, true)]);
        assert_eq!(
            s.batches_since(at()).unwrap(),
            (1, 4),
            "the limit counts them"
        );

        s.delete_batch(batch).unwrap();
        assert_eq!(s.list_exercises(deck).unwrap().len(), 3);
        assert!(matches!(
            s.delete_batch(batch),
            Err(StorageError::NotFound("batch"))
        ));
        let next = s.create_batch("claude", 0, at()).unwrap();
        assert!(next > batch, "ids are not used twice");
    }

    #[test]
    fn a_new_topic_does_not_inherit_the_permission_of_a_deleted_one() {
        let (mut s, space, deck) = storage_with_deck();
        s.set_shared_decks(&[deck, DeckId(99)]).unwrap();
        assert_eq!(s.shared_decks().unwrap(), [deck]);
        s.delete_deck(deck).unwrap();
        let again = s.create_deck(space, None, "Личное").unwrap().id;
        assert_eq!(again, deck, "SQLite gives the id again");
        assert_eq!(s.shared_decks().unwrap(), []);
    }

    #[test]
    fn pictures_go_with_the_batch_unless_something_shows_them() {
        let (mut s, _, deck) = storage_with_deck();
        let png = |n: u8| [b"\x89PNG\r\n\x1a\n".as_slice(), &[n]].concat();
        let batch = s.create_batch("claude", 0, at()).unwrap();
        let mut names = Vec::new();
        for n in 0..2 {
            let (info, new) = s.add_media_once(&png(n)).unwrap();
            assert!(new);
            s.assign_batch_media(batch, &info.name).unwrap();
            names.push(info.name);
        }
        assert!(!s.add_media_once(&png(0)).unwrap().1);
        let mut shown = card(1).exercise;
        shown.hint = Some(format!("![](media:{})", names[0]));
        s.add_exercise(deck, &shown, &[]).unwrap();
        s.clean_after_batch(batch).unwrap();
        assert!(s.get_media(&names[0]).is_ok());
        assert!(s.get_media(&names[1]).is_err());
    }
}
