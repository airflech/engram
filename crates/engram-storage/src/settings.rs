//! Learner settings as JSON values by key.

use crate::{Result, Storage, StorageError};
use rusqlite::{params, OptionalExtension};
use serde::{de::DeserializeOwned, Serialize};

impl Storage {
    /// The value stored under `key`, if any.
    pub fn setting<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM settings WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        raw.map(|v| {
            serde_json::from_str(&v)
                .map_err(|e| StorageError::Corrupt(format!("setting {key}: {e}")))
        })
        .transpose()
    }

    /// Store `value` under `key`, replacing what was there.
    pub fn set_setting<T: Serialize>(&self, key: &str, value: &T) -> Result<()> {
        let json = serde_json::to_string(value).expect("a setting serializes");
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, json],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_round_trip_and_replace() {
        let s = Storage::open_in_memory().unwrap();
        assert_eq!(s.setting::<u32>("goal").unwrap(), None);
        s.set_setting("goal", &20u32).unwrap();
        s.set_setting("goal", &30u32).unwrap();
        assert_eq!(s.setting::<u32>("goal").unwrap(), Some(30));
        s.set_setting("name", &"x").unwrap();
        assert!(matches!(
            s.setting::<u32>("name"),
            Err(StorageError::Corrupt(_))
        ));
    }
}
