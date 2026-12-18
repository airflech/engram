//! Spaces: the top level of organization.

use crate::{name_key, unique_violation, Result, Storage, StorageError};
use engram_core::SpaceId;
use rusqlite::params;

/// A top-level area of study, such as a university course or a language.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Space {
    pub id: SpaceId,
    /// Name shown to the user.
    pub name: String,
}

fn clean(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() {
        return Err(StorageError::Invalid("space name must not be empty"));
    }
    Ok(name)
}

impl Storage {
    /// Create a space. The name is trimmed, must not be empty and must be
    /// unique (ignoring case).
    pub fn create_space(&self, name: &str) -> Result<Space> {
        let name = clean(name)?;
        self.conn
            .execute(
                "INSERT INTO spaces (name, name_key) VALUES (?1, ?2)",
                params![name, name_key(name)],
            )
            .map_err(|e| unique_violation(e, name))?;
        Ok(Space {
            id: SpaceId(self.conn.last_insert_rowid()),
            name: name.to_owned(),
        })
    }

    /// All spaces, alphabetically.
    pub fn list_spaces(&self) -> Result<Vec<Space>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name FROM spaces ORDER BY name_key")?;
        let rows = stmt.query_map([], |row| {
            Ok(Space {
                id: SpaceId(row.get(0)?),
                name: row.get(1)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn rename_space(&self, id: SpaceId, name: &str) -> Result<()> {
        let name = clean(name)?;
        let n = self
            .conn
            .execute(
                "UPDATE spaces SET name = ?1, name_key = ?2 WHERE id = ?3",
                params![name, name_key(name), id.0],
            )
            .map_err(|e| unique_violation(e, name))?;
        if n == 0 {
            return Err(StorageError::NotFound("space"));
        }
        Ok(())
    }

    /// Delete a space with all its decks, exercises and history.
    pub fn delete_space(&self, id: SpaceId) -> Result<()> {
        if self
            .conn
            .execute("DELETE FROM spaces WHERE id = ?1", params![id.0])?
            == 0
        {
            return Err(StorageError::NotFound("space"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn created_space_is_listed() {
        let s = Storage::open_in_memory().unwrap();
        let created = s.create_space("  Anatomy ").unwrap();
        assert_eq!(created.name, "Anatomy");
        assert_eq!(s.list_spaces().unwrap(), vec![created]);
    }

    #[test]
    fn spaces_are_sorted_case_insensitively() {
        let s = Storage::open_in_memory().unwrap();
        for name in ["physics", "Biology", "art", "Химия", "анатомия"] {
            s.create_space(name).unwrap();
        }
        let names: Vec<_> = s
            .list_spaces()
            .unwrap()
            .into_iter()
            .map(|x| x.name)
            .collect();
        assert_eq!(names, ["art", "Biology", "physics", "анатомия", "Химия"]);
    }

    #[test]
    fn blank_and_duplicate_names_are_rejected() {
        let s = Storage::open_in_memory().unwrap();
        assert!(matches!(
            s.create_space("   "),
            Err(StorageError::Invalid(_))
        ));
        s.create_space("Химия").unwrap();
        assert!(matches!(s.create_space("химия"), Err(StorageError::Duplicate(n)) if n == "химия"));
        assert!(matches!(
            s.create_space(" ХИМИЯ "),
            Err(StorageError::Duplicate(_))
        ));
    }

    #[test]
    fn rename_and_delete() {
        let s = Storage::open_in_memory().unwrap();
        let a = s.create_space("A").unwrap();
        s.create_space("B").unwrap();
        s.rename_space(a.id, "C").unwrap();
        assert!(matches!(
            s.rename_space(a.id, "B"),
            Err(StorageError::Duplicate(_))
        ));
        assert!(matches!(
            s.rename_space(SpaceId(999), "Z"),
            Err(StorageError::NotFound("space"))
        ));
        s.delete_space(a.id).unwrap();
        assert!(matches!(
            s.delete_space(a.id),
            Err(StorageError::NotFound("space"))
        ));
        assert_eq!(s.list_spaces().unwrap().len(), 1);
    }

    #[test]
    fn deleting_a_space_removes_its_decks() {
        let s = Storage::open_in_memory().unwrap();
        let space = s.create_space("Chemistry").unwrap();
        s.create_deck(space.id, None, "Organic").unwrap();
        s.delete_space(space.id).unwrap();
        let decks: i64 = s
            .conn
            .query_row("SELECT count(*) FROM decks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(decks, 0, "foreign keys must cascade");
    }
}
