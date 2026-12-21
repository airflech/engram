//! SQLite storage for engram.
//!
//! The database is a single file in the user's data folder. The schema is
//! versioned with `PRAGMA user_version` and upgraded by the embedded
//! migrations in order, each inside its own transaction. Times are stored
//! as Unix seconds in UTC.

mod batches;
mod decks;
mod exercises;
mod media;
mod migrations;
mod reviews;
mod settings;
mod spaces;

pub use batches::{Batch, BatchContents, Waiting};
pub use decks::Deck;
pub use exercises::StoredExercise;
pub use media::Media;
pub use reviews::{DueItem, LogEntry, ReviewRecord};
pub use spaces::Space;

use engram_core::Issue;
use rusqlite::{Connection, OpenFlags};
use std::cmp::Ordering;
use std::path::Path;
use std::time::Duration;

/// How long to wait for another process that is writing.
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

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
    /// The database was last opened by an older version of engram.
    #[error("database schema v{found} is older than this app needs (v{needed}); open engram once")]
    SchemaTooOld {
        /// Version found in the file.
        found: u32,
        /// Version this build works with.
        needed: u32,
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

    /// Open a database that the app created, without creating or upgrading
    /// anything: for a second process beside the app.
    pub fn open_existing(path: impl AsRef<Path>) -> Result<Self> {
        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        conn.busy_timeout(BUSY_TIMEOUT)?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        let (found, needed) = (migrations::current_version(&conn)?, migrations::LATEST);
        match found.cmp(&needed) {
            Ordering::Less => Err(StorageError::SchemaTooOld { found, needed }),
            Ordering::Greater => Err(StorageError::SchemaTooNew {
                found,
                supported: needed,
            }),
            Ordering::Equal => Ok(Self { conn }),
        }
    }

    /// Whether the file at `path` is a whole database of the app, of any version.
    pub fn check_copy(path: impl AsRef<Path>) -> Result<()> {
        let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let tables: u32 = conn.query_row(
            "SELECT count(*) FROM sqlite_master
             WHERE type = 'table' AND name IN ('spaces', 'decks', 'exercises')",
            [],
            |r| r.get(0),
        )?;
        if tables != 3 || migrations::current_version(&conn)? == 0 {
            return Err(StorageError::Invalid("not a library"));
        }
        let state: String = conn.query_row("PRAGMA quick_check(1)", [], |r| r.get(0))?;
        if state != "ok" {
            return Err(StorageError::Invalid("the library is damaged"));
        }
        Ok(())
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
        conn.busy_timeout(BUSY_TIMEOUT)?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        migrations::run(&mut conn)?;
        Ok(Self { conn })
    }

    /// Run `f` so that either all of its changes are kept or none: on an
    /// error everything it wrote is rolled back. Calls may nest.
    pub fn atomically<T>(&mut self, f: impl FnOnce(&mut Self) -> Result<T>) -> Result<T> {
        self.write(f)
    }

    /// [`Self::atomically`] for callers with an error type of their own.
    pub fn write<T, E: From<StorageError>>(
        &mut self,
        f: impl FnOnce(&mut Self) -> std::result::Result<T, E>,
    ) -> std::result::Result<T, E> {
        // Take the write lock before reading: a transaction that reads first
        // fails at once if another process writes in between, however long
        // the busy timeout is.
        let (begin, commit, rollback) = if self.conn.is_autocommit() {
            ("BEGIN IMMEDIATE", "COMMIT", "ROLLBACK")
        } else {
            (
                "SAVEPOINT atomically",
                "RELEASE atomically",
                "ROLLBACK TO atomically; RELEASE atomically",
            )
        };
        self.run(begin)?;
        let result = f(self).and_then(|value| Ok(self.run(commit).map(|()| value)?));
        if result.is_err() {
            // The reason of the failure matters more than that of the rollback.
            let _ = self.run(rollback);
        }
        result
    }

    /// Run `f` on one unchanging view of the database, whatever other
    /// processes write meanwhile.
    pub fn read<T, E: From<StorageError>>(
        &self,
        f: impl FnOnce(&Self) -> std::result::Result<T, E>,
    ) -> std::result::Result<T, E> {
        self.run("BEGIN")?;
        let result = f(self);
        self.run("COMMIT")?;
        result
    }

    fn run(&self, sql: &str) -> Result<()> {
        Ok(self.conn.execute_batch(sql)?)
    }

    /// A number that changes when another process writes to the database,
    /// and never for changes made through this handle.
    pub fn outside_changes(&self) -> Result<u32> {
        Ok(self
            .conn
            .pragma_query_value(None, "data_version", |r| r.get(0))?)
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

    #[test]
    fn a_second_process_neither_creates_nor_upgrades() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("engram.db");
        assert!(Storage::open_existing(&path).is_err());
        assert!(!path.exists());

        let app = Storage::open(&path).unwrap();
        assert!(Storage::open_existing(&path).is_ok());
        for (version, newer) in [
            (migrations::LATEST - 1, false),
            (migrations::LATEST + 1, true),
        ] {
            app.conn
                .pragma_update(None, "user_version", version)
                .unwrap();
            let e = Storage::open_existing(&path).unwrap_err();
            assert_eq!(matches!(e, StorageError::SchemaTooNew { .. }), newer);
            assert_eq!(matches!(e, StorageError::SchemaTooOld { .. }), !newer);
            assert_eq!(app.schema_version().unwrap(), version, "left as it was");
        }
    }

    #[test]
    fn two_processes_write_in_turn() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("engram.db");
        let space = Storage::open(&path).unwrap().create_space("S").unwrap().id;
        let writers: Vec<_> = (0..4)
            .map(|w| {
                let path = path.clone();
                std::thread::spawn(move || {
                    let mut s = Storage::open_existing(&path).unwrap();
                    for n in 0..10 {
                        s.atomically(|s| {
                            // Read, then write: the order that fails without the lock.
                            let before = s.list_decks(space)?.len();
                            s.create_deck(space, None, &format!("{w}-{n}"))?;
                            assert_eq!(s.list_decks(space)?.len(), before + 1);
                            Ok(())
                        })
                        .unwrap();
                    }
                })
            })
            .collect();
        for w in writers {
            w.join().unwrap();
        }
        let s = Storage::open(&path).unwrap();
        assert_eq!(s.list_decks(space).unwrap().len(), 40);
    }

    #[test]
    fn only_changes_from_outside_are_noticed() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("engram.db");
        let app = Storage::open(&path).unwrap();
        let server = Storage::open_existing(&path).unwrap();
        let start = app.outside_changes().unwrap();
        app.create_space("Своё").unwrap();
        assert_eq!(app.outside_changes().unwrap(), start);
        server.create_space("Чужое").unwrap();
        assert_ne!(app.outside_changes().unwrap(), start);
    }

    #[test]
    fn a_read_sees_one_moment() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("engram.db");
        let app = Storage::open(&path).unwrap();
        let server = Storage::open_existing(&path).unwrap();
        server
            .read(|s| {
                assert_eq!(s.list_spaces()?.len(), 0);
                app.create_space("S")?;
                assert_eq!(s.list_spaces()?.len(), 0);
                Ok::<_, StorageError>(())
            })
            .unwrap();
        assert_eq!(server.list_spaces().unwrap().len(), 1);
    }
}
