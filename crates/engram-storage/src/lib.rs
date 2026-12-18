//! SQLite storage for engram.
//!
//! The database is a single file in the user's data folder. The schema is
//! versioned with `PRAGMA user_version` and upgraded by the embedded
//! migrations in order, each inside its own transaction.

mod migrations;
mod spaces;

pub use spaces::Space;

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
}

/// Result type of the storage layer.
pub type Result<T> = std::result::Result<T, StorageError>;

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

    /// Schema version of the open database.
    pub fn schema_version(&self) -> Result<u32> {
        migrations::current_version(&self.conn)
    }
}
