//! SQLite storage for engram.
//!
//! The database is a single file in the user's data folder. The schema is
//! versioned with `PRAGMA user_version` and upgraded by the embedded
//! migrations in order, each inside its own transaction. Times are stored
//! as Unix seconds in UTC.

mod decks;
mod exercises;
mod media;
mod migrations;
mod reviews;
mod settings;
mod spaces;

pub use decks::Deck;
pub use exercises::StoredExercise;
pub use media::Media;
pub use reviews::{DueItem, LogEntry, ReviewRecord};
pub use spaces::Space;

use engram_core::Issue;
use rusqlite::Connection;
use std::path::Path;

/// Errors from the storage layer.
#[derive(Debug, thiserror::Error)]
pub enum StorageError {
    /// The underlying SQLite call failed.
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    /// The database was written by a newer version of engram.
    #[error(
        "database schema v{found} is newer than this app supports (v{supported}); update engram"
    )]
    SchemaTooNew {
        /// Version found in the file.
        found: u32,
        /// Latest version this build knows.
        supported: u32,
    },
    /// Input did not pass validation.
    #[error("invalid input: {0}")]
    Invalid(&'static str),
    /// A name is already used next to the item being saved.
    #[error("name already exists: {0}")]
    Duplicate(String),
    /// The referenced item does not exist.
    #[error("{0} not found")]
    NotFound(&'static str),
    /// The exercise content is not valid.
    #[error("invalid exercise: {}", .0.iter().map(ToString::to_string).collect::<Vec<_>>().join("; "))]
    InvalidExercise(Vec<Issue>),
    /// Stored JSON could not be read back; the file is damaged or edited by hand.
    #[error("corrupt record: {0}")]
    Corrupt(String),
}

/// Result type of the storage layer.
pub type Result<T> = std::result::Result<T, StorageError>;

/// Case-insensitive key of a name, correct for any alphabet.
pub(crate) fn name_key(name: &str) -> String {
    name.trim().to_lowercase()
}

/// Map a UNIQUE constraint failure to a friendly duplicate error.
pub(crate) fn unique_violation(err: rusqlite::Error, name: &str) -> StorageError {
    match &err {
        rusqlite::Error::SqliteFailure(e, _)
            if e.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
        {
            StorageError::Duplicate(name.to_owned())
        }
        _ => StorageError::Sqlite(err),
    }
}

/// Handle to an engram database.
#[derive(Debug)]
pub struct Storage {
    conn: Connection,
}

impl Storage {
    /// Open or create the database file at `path` and bring its schema up
    /// to date.
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        Self::init(Connection::open(path)?)
    }

    /// Write a consistent copy of the whole database to a new file at `path`.
    pub fn copy_into(&self, path: impl AsRef<Path>) -> Result<()> {
        let path = path.as_ref().to_string_lossy().into_owned();
        self.conn
            .execute("VACUUM INTO ?1", rusqlite::params![path])?;
        Ok(())
    }

    /// Open a fresh database in memory, for tests and previews.
    pub fn open_in_memory() -> Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(mut conn: Connection) -> Result<Self> {
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        migrations::run(&mut conn)?;
        Ok(Self { conn })
    }

    /// Run `f` so that either all of its changes are kept or none: on an
    /// error everything it wrote is rolled back. Calls may nest.
    pub fn atomically<T>(&mut self, f: impl FnOnce(&mut Self) -> Result<T>) -> Result<T> {
        self.conn.execute_batch("SAVEPOINT atomically")?;
        match f(self) {
            Ok(value) => {
                self.conn.execute_batch("RELEASE atomically")?;
                Ok(value)
            }
            Err(e) => {
                self.conn
                    .execute_batch("ROLLBACK TO atomically; RELEASE atomically")?;
                Err(e)
            }
        }
    }

    /// Schema version of the open database.
    pub fn schema_version(&self) -> Result<u32> {
        migrations::current_version(&self.conn)
    }
}

#[cfg(test)]
pub(crate) mod test_util {
    use super::*;
    use engram_core::{DeckId, SpaceId};

    pub fn storage_with_deck() -> (Storage, SpaceId, DeckId) {
        let s = Storage::open_in_memory().unwrap();
        let space = s.create_space("Биология").unwrap();
        let deck = s.create_deck(space.id, None, "Клетка").unwrap();
        (s, space.id, deck.id)
    }
}

#[cfg(test)]
mod tests {
    use super::test_util::storage_with_deck;
    use super::*;

    #[test]
    fn atomically_keeps_all_or_nothing() {
        let (mut s, space, _) = storage_with_deck();
        let err = s
            .atomically(|s| {
                s.create_deck(space, None, "Ткани")?;
                s.atomically(|s| s.create_deck(space, None, "Органы"))?;
                s.create_deck(space, None, "Клетка")
            })
            .unwrap_err();
        assert!(matches!(err, StorageError::Duplicate(_)));
        assert_eq!(s.list_decks(space).unwrap().len(), 1);
        s.atomically(|s| s.create_deck(space, None, "Ткани"))
            .unwrap();
        assert_eq!(s.list_decks(space).unwrap().len(), 2);
    }
}
