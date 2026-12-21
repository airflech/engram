//! Decks: topics inside a space, nested to any depth.

use crate::{name_key, unique_violation, Result, Storage, StorageError};
use engram_core::{DeckId, Ink, SpaceId};
use rusqlite::{params, OptionalExtension};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Deck {
    pub id: DeckId,
    pub space_id: SpaceId,
    /// `None` for a top-level deck of the space.
    pub parent_id: Option<DeckId>,
    pub name: String,
    pub position: i64,
    pub ink: Ink,
}

fn clean(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() {
        return Err(StorageError::Invalid("deck name must not be empty"));
    }
    Ok(name)
}

const SUBTREE: &str = "WITH RECURSIVE sub(id) AS (SELECT ?1 UNION ALL SELECT d.id FROM decks d JOIN sub ON d.parent_id = sub.id)";

impl Storage {
    pub(crate) fn deck_space(&self, id: DeckId) -> Result<SpaceId> {
        self.conn
            .query_row(
                "SELECT space_id FROM decks WHERE id = ?1",
                params![id.0],
                |r| r.get(0),
            )
            .optional()?
            .map(SpaceId)
            .ok_or(StorageError::NotFound("deck"))
    }

    /// The position after the last child of `parent`.
    fn last_position(&self, space: SpaceId, parent: Option<DeckId>) -> Result<i64> {
        Ok(self.conn.query_row(
            "SELECT ifnull(max(position) + 1, 0) FROM decks WHERE space_id = ?1 AND parent_id IS ?2",
            params![space.0, parent.map(|p| p.0)],
            |r| r.get(0),
        )?)
    }

    /// Create a deck at the end of its siblings.
    pub fn create_deck(&self, space: SpaceId, parent: Option<DeckId>, name: &str) -> Result<Deck> {
        let name = clean(name)?;
        if let Some(p) = parent {
            if self.deck_space(p)? != space {
                return Err(StorageError::Invalid(
                    "parent deck belongs to another space",
                ));
            }
        }
        let position = self.last_position(space, parent)?;
        self.conn
            .execute(
                "INSERT INTO decks (space_id, parent_id, name, name_key, position) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![space.0, parent.map(|p| p.0), name, name_key(name), position],
            )
            .map_err(|e| match e {
                rusqlite::Error::SqliteFailure(f, _) if f.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY => {
                    StorageError::NotFound("space")
                }
                e => unique_violation(e, name),
            })?;
        let id = self.conn.last_insert_rowid();
        Ok(Deck {
            id: DeckId(id),
            space_id: space,
            parent_id: parent,
            name: name.to_owned(),
            position,
            ink: Ink::for_id(id),
        })
    }

    /// All decks of a space, parents before children, siblings in order.
    /// The id keeps siblings of one position apart, each with its own children.
    pub fn list_decks(&self, space: SpaceId) -> Result<Vec<Deck>> {
        let mut stmt = self.conn.prepare(
            "WITH RECURSIVE tree(id, path) AS (
                 SELECT id, printf('%08d-%012d', position, id) FROM decks WHERE space_id = ?1 AND parent_id IS NULL
                 UNION ALL
                 SELECT d.id, tree.path || '/' || printf('%08d-%012d', d.position, d.id) FROM decks d JOIN tree ON d.parent_id = tree.id
             )
             SELECT d.id, d.space_id, d.parent_id, d.name, d.position, d.ink
             FROM tree JOIN decks d ON d.id = tree.id ORDER BY tree.path",
        )?;
        let rows = stmt.query_map(params![space.0], |r| {
            let id: i64 = r.get(0)?;
            let ink: Option<String> = r.get(5)?;
            Ok(Deck {
                id: DeckId(id),
                space_id: SpaceId(r.get(1)?),
                parent_id: r.get::<_, Option<i64>>(2)?.map(DeckId),
                name: r.get(3)?,
                position: r.get(4)?,
                ink: ink
                    .and_then(|x| Ink::from_name(&x))
                    .unwrap_or_else(|| Ink::for_id(id)),
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn rename_deck(&self, id: DeckId, name: &str) -> Result<()> {
        let name = clean(name)?;
        let n = self
            .conn
            .execute(
                "UPDATE decks SET name = ?1, name_key = ?2, changed = 1 WHERE id = ?3",
                params![name, name_key(name), id.0],
            )
            .map_err(|e| unique_violation(e, name))?;
        if n == 0 {
            return Err(StorageError::NotFound("deck"));
        }
        Ok(())
    }

    /// Choose the colour of a deck.
    pub fn set_deck_ink(&self, id: DeckId, ink: Ink) -> Result<()> {
        let n = self.conn.execute(
            "UPDATE decks SET ink = ?1, changed = 1 WHERE id = ?2",
            params![ink.name(), id.0],
        )?;
        if n == 0 {
            return Err(StorageError::NotFound("deck"));
        }
        Ok(())
    }

    /// Move a deck under another parent (or to the top) in the same space,
    /// after the decks already there.
    pub fn move_deck(&self, id: DeckId, new_parent: Option<DeckId>) -> Result<()> {
        let space = self.deck_space(id)?;
        if let Some(p) = new_parent {
            if self.deck_space(p)? != space {
                return Err(StorageError::Invalid("cannot move a deck to another space"));
            }
            if self.deck_subtree(id)?.contains(&p) {
                return Err(StorageError::Invalid("cannot move a deck inside itself"));
            }
        }
        let position = self.last_position(space, new_parent)?;
        self.conn
            .execute(
                "UPDATE decks SET parent_id = ?1, position = ?2, changed = 1 WHERE id = ?3",
                params![new_parent.map(|p| p.0), position, id.0],
            )
            .map_err(|e| unique_violation(e, "deck"))?;
        Ok(())
    }

    /// Delete a deck, its sub-decks and their exercises.
    pub fn delete_deck(&self, id: DeckId) -> Result<()> {
        if self
            .conn
            .execute("DELETE FROM decks WHERE id = ?1", params![id.0])?
            == 0
        {
            return Err(StorageError::NotFound("deck"));
        }
        Ok(())
    }

    /// The deck and every deck below it.
    pub fn deck_subtree(&self, id: DeckId) -> Result<Vec<DeckId>> {
        let mut stmt = self
            .conn
            .prepare(&format!("{SUBTREE} SELECT id FROM sub"))?;
        let rows = stmt.query_map(params![id.0], |r| r.get(0).map(DeckId))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(decks: &[Deck]) -> Vec<&str> {
        decks.iter().map(|d| d.name.as_str()).collect()
    }

    #[test]
    fn decks_list_as_a_tree_in_order() {
        let s = Storage::open_in_memory().unwrap();
        let sp = s.create_space("Мед").unwrap().id;
        let anat = s.create_deck(sp, None, "Анатомия").unwrap();
        let bio = s.create_deck(sp, None, "Биохимия").unwrap();
        s.create_deck(sp, Some(anat.id), "Кости").unwrap();
        s.create_deck(sp, Some(bio.id), "Кребс").unwrap();
        s.create_deck(sp, Some(anat.id), "Мышцы").unwrap();
        assert_eq!(
            names(&s.list_decks(sp).unwrap()),
            ["Анатомия", "Кости", "Мышцы", "Биохимия", "Кребс"]
        );
        assert_eq!(anat.position, 0);
        assert_eq!(bio.position, 1);
    }

    #[test]
    fn a_deck_keeps_the_chosen_colour() {
        let s = Storage::open_in_memory().unwrap();
        let sp = s.create_space("S").unwrap().id;
        let a = s.create_deck(sp, None, "A").unwrap();
        let b = s.create_deck(sp, None, "B").unwrap();
        assert_ne!(a.ink, b.ink);
        s.set_deck_ink(a.id, Ink::Amber).unwrap();
        s.rename_deck(a.id, "Z").unwrap();
        let inks: Vec<_> = s.list_decks(sp).unwrap().iter().map(|d| d.ink).collect();
        assert_eq!(inks, [Ink::Amber, b.ink]);
        assert!(matches!(
            s.set_deck_ink(DeckId(999), Ink::Red),
            Err(StorageError::NotFound("deck"))
        ));
    }

    #[test]
    fn sibling_names_are_unique_but_cousins_may_repeat() {
        let s = Storage::open_in_memory().unwrap();
        let sp = s.create_space("S").unwrap().id;
        let a = s.create_deck(sp, None, "A").unwrap();
        let b = s.create_deck(sp, None, "B").unwrap();
        s.create_deck(sp, Some(a.id), "Итоги").unwrap();
        s.create_deck(sp, Some(b.id), "Итоги").unwrap();
        assert!(matches!(
            s.create_deck(sp, None, "a"),
            Err(StorageError::Duplicate(_))
        ));
        assert!(matches!(
            s.create_deck(sp, Some(a.id), "итоги"),
            Err(StorageError::Duplicate(_))
        ));
        assert!(matches!(
            s.rename_deck(b.id, "A"),
            Err(StorageError::Duplicate(_))
        ));
    }

    #[test]
    fn rejects_bad_parents_and_missing_space() {
        let s = Storage::open_in_memory().unwrap();
        let one = s.create_space("1").unwrap().id;
        let two = s.create_space("2").unwrap().id;
        let d = s.create_deck(one, None, "D").unwrap();
        assert!(matches!(
            s.create_deck(two, Some(d.id), "X"),
            Err(StorageError::Invalid(_))
        ));
        assert!(matches!(
            s.create_deck(one, Some(DeckId(999)), "X"),
            Err(StorageError::NotFound("deck"))
        ));
        assert!(matches!(
            s.create_deck(SpaceId(999), None, "X"),
            Err(StorageError::NotFound("space"))
        ));
        assert!(matches!(
            s.create_deck(one, None, " "),
            Err(StorageError::Invalid(_))
        ));
    }

    #[test]
    #[allow(clippy::many_single_char_names)] // a, b, c read as tree levels
    fn moving_keeps_the_tree_acyclic() {
        let s = Storage::open_in_memory().unwrap();
        let sp = s.create_space("S").unwrap().id;
        let a = s.create_deck(sp, None, "A").unwrap();
        let b = s.create_deck(sp, Some(a.id), "B").unwrap();
        let c = s.create_deck(sp, Some(b.id), "C").unwrap();
        assert!(matches!(
            s.move_deck(a.id, Some(c.id)),
            Err(StorageError::Invalid(_))
        ));
        assert!(matches!(
            s.move_deck(a.id, Some(a.id)),
            Err(StorageError::Invalid(_))
        ));
        s.move_deck(c.id, None).unwrap();
        assert_eq!(s.deck_subtree(a.id).unwrap(), [a.id, b.id]);
        let other = s.create_space("O").unwrap().id;
        let x = s.create_deck(other, None, "X").unwrap();
        assert!(matches!(
            s.move_deck(c.id, Some(x.id)),
            Err(StorageError::Invalid(_))
        ));
        assert!(matches!(
            s.move_deck(DeckId(999), None),
            Err(StorageError::NotFound("deck"))
        ));
    }

    #[test]
    fn deleting_a_deck_removes_its_subtree() {
        let s = Storage::open_in_memory().unwrap();
        let sp = s.create_space("S").unwrap().id;
        let a = s.create_deck(sp, None, "A").unwrap();
        s.create_deck(sp, Some(a.id), "B").unwrap();
        s.create_deck(sp, None, "C").unwrap();
        s.delete_deck(a.id).unwrap();
        assert_eq!(names(&s.list_decks(sp).unwrap()), ["C"]);
        assert!(matches!(
            s.delete_deck(a.id),
            Err(StorageError::NotFound("deck"))
        ));
        assert!(matches!(
            s.rename_deck(a.id, "Z"),
            Err(StorageError::NotFound("deck"))
        ));
    }

    #[test]
    fn a_moved_deck_comes_last_and_keeps_its_children_together() {
        use crate::test_util::storage_with_deck;
        let (s, space, a) = storage_with_deck();
        let b = s.create_deck(space, None, "Ткани").unwrap().id;
        s.create_deck(space, Some(a), "Ядро").unwrap();
        let inner = s.create_deck(space, Some(b), "Кость").unwrap().id;
        s.create_deck(space, Some(inner), "Остеон").unwrap();
        s.move_deck(inner, None).unwrap();
        assert_eq!(
            names(&s.list_decks(space).unwrap()),
            ["Клетка", "Ядро", "Ткани", "Кость", "Остеон"]
        );
    }

    #[test]
    fn decks_moved_by_older_versions_still_list_as_a_tree() {
        use crate::test_util::storage_with_deck;
        let (s, space, a) = storage_with_deck();
        let b = s.create_deck(space, None, "Ткани").unwrap().id;
        s.create_deck(space, Some(a), "Ядро").unwrap();
        s.create_deck(space, Some(b), "Кость").unwrap();
        // Moving used to leave the position as it was, so siblings could tie.
        s.conn.execute("UPDATE decks SET position = 0", []).unwrap();
        assert_eq!(
            names(&s.list_decks(space).unwrap()),
            ["Клетка", "Ядро", "Ткани", "Кость"]
        );
    }
}
