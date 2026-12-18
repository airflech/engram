//! Spaces: the top level of organization.

use crate::{Result, Storage, StorageError};
use rusqlite::params;

/// A top-level area of study, such as a university course or a language.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Space {
    /// Database id.
    pub id: i64,
    /// Name shown to the user.
    pub name: String,
}

impl Storage {
    /// Create a space. The name is trimmed and must not be empty.
    pub fn create_space(&self, name: &str) -> Result<Space> {
        let name = name.trim();
        if name.is_empty() {
            return Err(StorageError::Invalid("space name must not be empty"));
        }
        self.conn
            .execute("INSERT INTO spaces (name) VALUES (?1)", params![name])?;
        Ok(Space {
            id: self.conn.last_insert_rowid(),
            name: name.to_owned(),
        })
    }

    /// All spaces, alphabetically.
    pub fn list_spaces(&self) -> Result<Vec<Space>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name FROM spaces ORDER BY name COLLATE NOCASE")?;
        let rows = stmt.query_map([], |row| {
            Ok(Space {
                id: row.get(0)?,
                name: row.get(1)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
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
        for name in ["physics", "Biology", "art"] {
            s.create_space(name).unwrap();
        }
        let names: Vec<_> = s
            .list_spaces()
            .unwrap()
            .into_iter()
            .map(|x| x.name)
            .collect();
        assert_eq!(names, ["art", "Biology", "physics"]);
    }

    #[test]
    fn blank_name_is_rejected() {
        let s = Storage::open_in_memory().unwrap();
        assert!(matches!(
            s.create_space("   "),
            Err(StorageError::Invalid(_))
        ));
    }

    #[test]
    fn deleting_a_space_removes_its_decks() {
        let s = Storage::open_in_memory().unwrap();
        let space = s.create_space("Chemistry").unwrap();
        s.conn
            .execute(
                "INSERT INTO decks (space_id, name) VALUES (?1, 'Organic')",
                params![space.id],
            )
            .unwrap();
        s.conn
            .execute("DELETE FROM spaces WHERE id = ?1", params![space.id])
            .unwrap();
        let decks: i64 = s
            .conn
            .query_row("SELECT count(*) FROM decks", [], |r| r.get(0))
            .unwrap();
        assert_eq!(decks, 0, "foreign keys must cascade");
    }
}
