//! Exercises and their tags.

use crate::{name_key, Result, Storage, StorageError};
use engram_core::{DeckId, Exercise, ExerciseId};
use jiff::Timestamp;
use rusqlite::{params, OptionalExtension, Row};

#[derive(Debug, Clone, PartialEq)]
pub struct StoredExercise {
    pub id: ExerciseId,
    pub deck_id: DeckId,
    pub exercise: Exercise,
    pub tags: Vec<String>,
    pub created_at: Timestamp,
}

pub(crate) const COLUMNS: &str = "e.id, e.deck_id, e.content, e.created_at, \
    (SELECT group_concat(t.name, char(31)) FROM exercise_tags et JOIN tags t ON t.id = et.tag_id WHERE et.exercise_id = e.id ORDER BY t.name)";

pub(crate) fn from_row(r: &Row<'_>) -> rusqlite::Result<(i64, i64, String, i64, Option<String>)> {
    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
}

pub(crate) fn decode(
    (id, deck, json, created, tags): (i64, i64, String, i64, Option<String>),
) -> Result<StoredExercise> {
    let exercise: Exercise = serde_json::from_str(&json)
        .map_err(|e| StorageError::Corrupt(format!("exercise {id}: {e}")))?;
    let mut tags: Vec<String> = tags
        .map(|t| t.split('\u{1f}').map(str::to_owned).collect())
        .unwrap_or_default();
    tags.sort_by_key(|t| name_key(t));
    Ok(StoredExercise {
        id: ExerciseId(id),
        deck_id: DeckId(deck),
        exercise,
        tags,
        created_at: Timestamp::from_second(created).unwrap_or_default(),
    })
}

fn checked(ex: &Exercise) -> Result<String> {
    ex.validate().map_err(StorageError::InvalidExercise)?;
    Ok(serde_json::to_string(ex).expect("exercise serializes"))
}

/// Trim, drop empties and case-insensitive duplicates, keep first spelling.
fn clean_tags<'a>(tags: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        let t = t.trim().trim_start_matches('#').trim();
        if !t.is_empty() && !out.iter().any(|x| name_key(x) == name_key(t)) {
            out.push(t.to_owned());
        }
    }
    out
}

impl Storage {
    /// Validate and add an exercise to a deck.
    pub fn add_exercise(
        &mut self,
        deck: DeckId,
        ex: &Exercise,
        tags: &[&str],
    ) -> Result<ExerciseId> {
        let json = checked(ex)?;
        let tx = self.conn.savepoint()?;
        tx.execute(
            "INSERT INTO exercises (deck_id, kind, content) VALUES (?1, ?2, ?3)",
            params![deck.0, ex.content.kind().id(), json],
        )
        .map_err(|e| match e {
            rusqlite::Error::SqliteFailure(f, _)
                if f.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY =>
            {
                StorageError::NotFound("deck")
            }
            e => StorageError::Sqlite(e),
        })?;
        let id = ExerciseId(tx.last_insert_rowid());
        write_tags(&tx, id, tags)?;
        tx.commit()?;
        Ok(id)
    }

    pub fn get_exercise(&self, id: ExerciseId) -> Result<StoredExercise> {
        let row = self
            .conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM exercises e WHERE e.id = ?1"),
                params![id.0],
                from_row,
            )
            .optional()?
            .ok_or(StorageError::NotFound("exercise"))?;
        decode(row)
    }

    /// Exercises of one deck, oldest first.
    pub fn list_exercises(&self, deck: DeckId) -> Result<Vec<StoredExercise>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLUMNS} FROM exercises e WHERE e.deck_id = ?1 ORDER BY e.id"
        ))?;
        let rows = stmt
            .query_map(params![deck.0], from_row)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        rows.into_iter().map(decode).collect()
    }

    /// Replace the content of an exercise. Its review history is kept.
    pub fn update_exercise(&self, id: ExerciseId, ex: &Exercise) -> Result<()> {
        let json = checked(ex)?;
        let n = self.conn.execute(
            "UPDATE exercises SET kind = ?1, content = ?2, updated_at = unixepoch(), changed = 1 WHERE id = ?3",
            params![ex.content.kind().id(), json, id.0],
        )?;
        if n == 0 {
            return Err(StorageError::NotFound("exercise"));
        }
        Ok(())
    }

    pub fn move_exercise(&self, id: ExerciseId, deck: DeckId) -> Result<()> {
        self.deck_space(deck)?;
        if self.conn.execute(
            "UPDATE exercises SET deck_id = ?1, changed = 1 WHERE id = ?2",
            params![deck.0, id.0],
        )? == 0
        {
            return Err(StorageError::NotFound("exercise"));
        }
        Ok(())
    }

    pub fn delete_exercise(&self, id: ExerciseId) -> Result<()> {
        if self
            .conn
            .execute("DELETE FROM exercises WHERE id = ?1", params![id.0])?
            == 0
        {
            return Err(StorageError::NotFound("exercise"));
        }
        Ok(())
    }

    /// Replace the tags of an exercise.
    pub fn set_tags(&mut self, id: ExerciseId, tags: &[&str]) -> Result<()> {
        self.atomically(|s| s.set_tags_now(id, tags))
    }

    fn set_tags_now(&self, id: ExerciseId, tags: &[&str]) -> Result<()> {
        let tx = &self.conn;
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM exercises WHERE id = ?1)",
            params![id.0],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(StorageError::NotFound("exercise"));
        }
        tx.execute(
            "DELETE FROM exercise_tags WHERE exercise_id = ?1",
            params![id.0],
        )?;
        write_tags(tx, id, tags)?;
        self.drop_unused_tags()?;
        self.conn.execute(
            "UPDATE exercises SET changed = 1 WHERE id = ?1",
            params![id.0],
        )?;
        Ok(())
    }

    pub(crate) fn drop_unused_tags(&self) -> Result<()> {
        self.conn.execute(
            "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM exercise_tags)",
            [],
        )?;
        Ok(())
    }

    /// Number of exercises in each deck that has any.
    pub fn exercise_counts(&self) -> Result<std::collections::HashMap<DeckId, u32>> {
        let mut stmt = self
            .conn
            .prepare("SELECT deck_id, count(*) FROM exercises GROUP BY deck_id")?;
        let rows = stmt.query_map([], |r| Ok((DeckId(r.get(0)?), r.get(1)?)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Every exercise with its deck and when it was added, oldest first.
    pub fn exercise_origins(&self) -> Result<Vec<(ExerciseId, DeckId, Timestamp)>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, deck_id, created_at FROM exercises ORDER BY id")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                ExerciseId(r.get(0)?),
                DeckId(r.get(1)?),
                Timestamp::from_second(r.get(2)?).unwrap_or(Timestamp::UNIX_EPOCH),
            ))
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Every tag in use, alphabetically.
    pub fn list_tags(&self) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT name FROM tags ORDER BY name_key")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}

fn write_tags(tx: &rusqlite::Connection, id: ExerciseId, tags: &[&str]) -> Result<()> {
    for tag in clean_tags(tags.iter().copied()) {
        let key = name_key(&tag);
        tx.execute(
            "INSERT INTO tags (name, name_key) VALUES (?1, ?2) ON CONFLICT DO NOTHING",
            params![tag, key],
        )?;
        tx.execute(
            "INSERT INTO exercise_tags (exercise_id, tag_id) SELECT ?1, id FROM tags WHERE name_key = ?2",
            params![id.0, key],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::storage_with_deck;
    use engram_core::Content;

    fn card(front: &str) -> Exercise {
        Exercise {
            content: Content::Flashcard {
                front: front.into(),
                back: "ответ".into(),
                reversible: false,
            },
            explanation: None,
            hint: None,
        }
    }

    #[test]
    fn add_get_and_list() {
        let (mut s, _, deck) = storage_with_deck();
        let a = s
            .add_exercise(deck, &card("Что такое АТФ?"), &["#экзамен", "энергия"])
            .unwrap();
        let b = s
            .add_exercise(deck, &card("Где синтезируется АТФ?"), &[])
            .unwrap();
        let got = s.get_exercise(a).unwrap();
        assert_eq!(got.exercise, card("Что такое АТФ?"));
        assert_eq!(got.tags, ["экзамен", "энергия"]);
        assert_eq!(got.deck_id, deck);
        let counts = s.exercise_counts().unwrap();
        assert_eq!(counts.get(&deck), Some(&2));
        assert_eq!(counts.len(), 1, "decks without exercises are absent");
        let all: Vec<_> = s
            .list_exercises(deck)
            .unwrap()
            .into_iter()
            .map(|e| e.id)
            .collect();
        assert_eq!(all, [a, b]);
    }

    #[test]
    fn invalid_exercises_are_refused_with_issues() {
        let (mut s, _, deck) = storage_with_deck();
        let err = s.add_exercise(deck, &card(" "), &[]).unwrap_err();
        assert!(matches!(&err, StorageError::InvalidExercise(i) if i[0].path == "front"));
        assert_eq!(
            err.to_string(),
            "invalid exercise: front: не должно быть пустым"
        );
        let id = s.add_exercise(deck, &card("ok"), &[]).unwrap();
        assert!(matches!(
            s.update_exercise(id, &card("")),
            Err(StorageError::InvalidExercise(_))
        ));
    }

    #[test]
    fn missing_rows_are_not_found() {
        let (mut s, _, deck) = storage_with_deck();
        assert!(matches!(
            s.add_exercise(DeckId(999), &card("x"), &[]),
            Err(StorageError::NotFound("deck"))
        ));
        let gone = ExerciseId(999);
        assert!(matches!(
            s.get_exercise(gone),
            Err(StorageError::NotFound("exercise"))
        ));
        assert!(matches!(
            s.update_exercise(gone, &card("x")),
            Err(StorageError::NotFound("exercise"))
        ));
        assert!(matches!(
            s.delete_exercise(gone),
            Err(StorageError::NotFound("exercise"))
        ));
        assert!(matches!(
            s.set_tags(gone, &["a"]),
            Err(StorageError::NotFound("exercise"))
        ));
        assert!(matches!(
            s.move_exercise(gone, deck),
            Err(StorageError::NotFound("exercise"))
        ));
        let id = s.add_exercise(deck, &card("x"), &[]).unwrap();
        assert!(matches!(
            s.move_exercise(id, DeckId(999)),
            Err(StorageError::NotFound("deck"))
        ));
    }

    #[test]
    fn update_move_and_delete() {
        let (mut s, space, deck) = storage_with_deck();
        let other = s.create_deck(space, None, "Ткани").unwrap().id;
        let id = s.add_exercise(deck, &card("a"), &[]).unwrap();
        s.update_exercise(id, &card("b")).unwrap();
        s.move_exercise(id, other).unwrap();
        let got = s.get_exercise(id).unwrap();
        assert_eq!(got.exercise, card("b"));
        assert_eq!(got.deck_id, other);
        s.delete_exercise(id).unwrap();
        assert_eq!(s.list_exercises(other).unwrap(), []);
    }

    #[test]
    fn tags_are_cleaned_replaced_and_pruned() {
        let (mut s, _, deck) = storage_with_deck();
        let id = s
            .add_exercise(deck, &card("a"), &[" Формулы ", "формулы", "", "#Экзамен"])
            .unwrap();
        assert_eq!(s.get_exercise(id).unwrap().tags, ["Формулы", "Экзамен"]);
        s.set_tags(id, &["экзамен"]).unwrap();
        assert_eq!(
            s.list_tags().unwrap(),
            ["Экзамен"],
            "existing spelling kept, unused tag pruned"
        );
        s.set_tags(id, &[]).unwrap();
        assert_eq!(s.list_tags().unwrap(), Vec::<String>::new());
    }

    #[test]
    fn corrupt_json_is_reported_not_panicked() {
        let (mut s, _, deck) = storage_with_deck();
        let id = s.add_exercise(deck, &card("a"), &[]).unwrap();
        s.conn
            .execute(
                "UPDATE exercises SET content = '{\"kind\":\"nope\"}' WHERE id = ?1",
                params![id.0],
            )
            .unwrap();
        assert!(
            matches!(s.get_exercise(id), Err(StorageError::Corrupt(m)) if m.starts_with(&format!("exercise {id}")))
        );
    }
}
