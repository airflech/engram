//! Embedded, ordered schema migrations.

use crate::{Result, StorageError};
use rusqlite::Connection;

/// Migrations in order; the schema version is the index of the last one
/// applied, counted from 1. Never edit a released migration: add a new one.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/0001_initial.sql"),
    include_str!("../migrations/0002_scheduler_state.sql"),
    include_str!("../migrations/0003_media.sql"),
    include_str!("../migrations/0004_settings.sql"),
    include_str!("../migrations/0005_deck_ink.sql"),
    include_str!("../migrations/0006_batches.sql"),
    include_str!("../migrations/0007_portion.sql"),
];

/// Latest schema version this build knows.
#[allow(clippy::cast_possible_truncation)] // A handful of migrations, never 2^32.
pub const LATEST: u32 = MIGRATIONS.len() as u32;

pub fn current_version(conn: &Connection) -> Result<u32> {
    Ok(conn.pragma_query_value(None, "user_version", |row| row.get(0))?)
}

pub fn run(conn: &mut Connection) -> Result<()> {
    let found = current_version(conn)?;
    if found > LATEST {
        return Err(StorageError::SchemaTooNew {
            found,
            supported: LATEST,
        });
    }
    for (version, sql) in (1u32..).zip(MIGRATIONS).skip(found as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Storage;

    #[test]
    fn fresh_database_reaches_latest_version() {
        let storage = Storage::open_in_memory().unwrap();
        assert_eq!(storage.schema_version().unwrap(), LATEST);
    }

    #[test]
    fn running_twice_is_a_no_op() {
        let mut conn = Connection::open_in_memory().unwrap();
        run(&mut conn).unwrap();
        run(&mut conn).unwrap();
        assert_eq!(current_version(&conn).unwrap(), LATEST);
    }

    #[test]
    fn newer_schema_is_refused() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", LATEST + 1)
            .unwrap();
        let err = run(&mut conn).unwrap_err();
        assert!(matches!(err, StorageError::SchemaTooNew { .. }));
    }

    #[test]
    fn upgrades_a_version_1_database_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("v1.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(MIGRATIONS[0]).unwrap();
            conn.pragma_update(None, "user_version", 1).unwrap();
            conn.execute("INSERT INTO spaces (name) VALUES ('Old')", [])
                .unwrap();
        }
        let s = Storage::open(&path).unwrap();
        assert_eq!(s.schema_version().unwrap(), LATEST);
        assert_eq!(
            s.list_spaces().unwrap()[0].name,
            "Old",
            "data survives the upgrade"
        );
    }

    #[test]
    fn a_library_in_use_keeps_taking_everything_at_once() {
        let upgraded = |fill: &str| {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("v6.db");
            {
                let conn = Connection::open(&path).unwrap();
                for sql in &MIGRATIONS[..6] {
                    conn.execute_batch(sql).unwrap();
                }
                conn.pragma_update(None, "user_version", 6).unwrap();
                conn.execute_batch(fill).unwrap();
            }
            let s = Storage::open(&path).unwrap();
            s.setting::<u32>("portion_minutes").unwrap()
        };
        let topic = "INSERT INTO spaces (id, name) VALUES (1, 'S');
                     INSERT INTO decks (id, space_id, name) VALUES (1, 1, 'D');";
        let card = "INSERT INTO exercises (deck_id, kind, content) VALUES (1, 'flashcard', '{}');";
        assert_eq!(upgraded(&format!("{topic}{card}")), Some(0));
        assert_eq!(upgraded(topic), None, "nothing to be used to yet");
        assert_eq!(upgraded(""), None);
    }

    #[test]
    fn database_file_survives_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("engram.db");
        {
            let s = Storage::open(&path).unwrap();
            s.create_space("Biology").unwrap();
        }
        let s = Storage::open(&path).unwrap();
        assert_eq!(s.schema_version().unwrap(), LATEST);
        assert_eq!(s.list_spaces().unwrap().len(), 1);
    }
}
