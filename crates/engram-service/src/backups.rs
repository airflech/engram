//! Copies of the whole library, kept in a folder beside the database.
//!
//! The library is one SQLite file with pictures inside, so a backup is a
//! consistent copy of that file, made with `VACUUM INTO` while the app runs.

use engram_storage::{Storage, StorageError};
use jiff::{civil::DateTime, tz::TimeZone, SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

/// Automatic backups made, at most one a day.
pub const AUTO_EVERY: SignedDuration = SignedDuration::from_hours(24);
/// Backups kept; older ones are removed when a new one is made.
pub const KEEP: usize = 14;

const PREFIX: &str = "engram-";
const SUFFIX: &str = ".db";
/// A copy being made; not a backup until it gets its own name.
const PARTIAL: &str = "engram-partial.tmp";
const STAMP: &str = "%Y%m%d-%H%M%S";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    /// File name inside the backup folder; identifies the backup.
    pub name: String,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub created_at: Timestamp,
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub bytes: u64,
}

#[derive(Debug, thiserror::Error)]
pub enum BackupError {
    #[error("no backup named {0}")]
    NotFound(String),
    #[error("{0} is not a backup of engram")]
    NotABackup(String),
    #[error(transparent)]
    Storage(#[from] StorageError),
    #[error("backup folder: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, BackupError>;

/// When a backup was made, from its file name.
fn created_at(name: &str) -> Option<Timestamp> {
    let stamp = name.strip_prefix(PREFIX)?.strip_suffix(SUFFIX)?;
    // A second backup in the same second gets a "-2" after the stamp.
    let stamp = stamp.get(..15)?;
    DateTime::strptime(STAMP, stamp)
        .ok()?
        .to_zoned(TimeZone::UTC)
        .ok()
        .map(|z| z.timestamp())
}

/// Backups in `dir`, newest first; other files are ignored.
pub fn list(dir: &Path) -> Result<Vec<Backup>> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    let mut out = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        if let Some(at) = created_at(&name) {
            out.push(Backup {
                bytes: entry.metadata()?.len(),
                created_at: at,
                name,
            });
        }
    }
    out.sort_by(|a, b| b.created_at.cmp(&a.created_at).then(b.name.cmp(&a.name)));
    Ok(out)
}

/// Copy the library into `dir` and keep only the newest [`KEEP`] backups.
pub fn create(storage: &Storage, dir: &Path, now: Timestamp) -> Result<Backup> {
    create_beside(storage, dir, now, None)
}

/// [`create`] that never removes the backup named `spared`: the learner is
/// about to restore it.
pub fn create_beside(
    storage: &Storage,
    dir: &Path,
    now: Timestamp,
    spared: Option<&str>,
) -> Result<Backup> {
    fs::create_dir_all(dir)?;
    let stamp = now.strftime(STAMP).to_string();
    let mut name = format!("{PREFIX}{stamp}{SUFFIX}");
    let mut n = 2;
    while dir.join(&name).exists() {
        name = format!("{PREFIX}{stamp}-{n}{SUFFIX}");
        n += 1;
    }
    let path = dir.join(&name);
    // Under another name until it is whole: a copy cut short by a full disk
    // must not pass for the newest backup.
    let partial = dir.join(PARTIAL);
    let _ = fs::remove_file(&partial);
    let copied = storage
        .copy_into(&partial)
        .map_err(BackupError::from)
        .and_then(|()| Ok(fs::rename(&partial, &path)?));
    if copied.is_err() {
        let _ = fs::remove_file(&partial);
    }
    copied?;
    prune(dir, now, KEEP, &[Some(name.as_str()), spared])?;
    Ok(Backup {
        bytes: fs::metadata(&path)?.len(),
        created_at: created_at(&name).unwrap_or(now),
        name,
    })
}

/// A backup if the newest one is older than [`AUTO_EVERY`] or there is none.
/// Those dated later than `now` were made while the clock was wrong and say nothing.
pub fn auto(storage: &Storage, dir: &Path, now: Timestamp) -> Result<Option<Backup>> {
    let due = list(dir)?
        .iter()
        .find(|b| b.created_at <= now)
        .map_or(true, |b| now.duration_since(b.created_at) >= AUTO_EVERY);
    due.then(|| create(storage, dir, now)).transpose()
}

/// Remove all but the newest `keep` backups and the `spared` ones. Those
/// dated later than `now` go first: they were made before, by a wrong clock.
fn prune(dir: &Path, now: Timestamp, keep: usize, spared: &[Option<&str>]) -> Result<()> {
    let mut all = list(dir)?;
    all.sort_by_key(|b| b.created_at > now);
    for old in all.into_iter().skip(keep) {
        if !spared.contains(&Some(old.name.as_str())) {
            fs::remove_file(dir.join(old.name))?;
        }
    }
    Ok(())
}

/// The path of a listed backup; anything else, a path included, is refused.
fn path_of(dir: &Path, name: &str) -> Result<PathBuf> {
    if created_at(name).is_none() || name.contains(['/', '\\']) {
        return Err(BackupError::NotFound(name.to_owned()));
    }
    let path = dir.join(name);
    if !path.is_file() {
        return Err(BackupError::NotFound(name.to_owned()));
    }
    Ok(path)
}

/// Put backup `name` in place of the database at `db`.
///
/// The caller closes its connection to `db` first and reopens it after.
/// The backup is checked by opening a copy, so a damaged file never
/// replaces a working library; the backup itself is left untouched.
pub fn restore(dir: &Path, name: &str, db: &Path) -> Result<()> {
    let source = path_of(dir, name)?;
    let staged = db.with_extension("restoring");
    fs::copy(&source, &staged)?;
    // Checked before opening, which would turn an empty file into an empty library.
    let checked = Storage::check_copy(&staged).and_then(|()| Storage::open(&staged).map(drop));
    if let Err(e) = checked {
        let _ = fs::remove_file(&staged);
        return Err(match e {
            StorageError::SchemaTooNew { .. } => e.into(),
            _ => BackupError::NotABackup(name.to_owned()),
        });
    }
    for side in ["db-wal", "db-shm"] {
        let _ = fs::remove_file(db.with_extension(side));
    }
    for side in ["restoring-wal", "restoring-shm"] {
        let _ = fs::remove_file(db.with_extension(side));
    }
    fs::rename(&staged, db)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use engram_core::{Content, Exercise};

    fn t(s: &str) -> Timestamp {
        s.parse().unwrap()
    }

    fn library(path: &Path, exercises: u32) -> Storage {
        let mut s = Storage::open(path).unwrap();
        let space = s.create_space("Школа").unwrap();
        let deck = s.create_deck(space.id, None, "Химия").unwrap();
        for n in 0..exercises {
            let e = Exercise {
                content: Content::TrueFalse {
                    statement: format!("утверждение {n}"),
                    answer: true,
                },
                explanation: None,
                hint: None,
            };
            s.add_exercise(deck.id, &e, &[]).unwrap();
        }
        s
    }

    fn count(s: &Storage) -> u32 {
        s.exercise_counts().unwrap().values().sum()
    }

    #[test]
    fn names_carry_the_time_and_others_are_ignored() {
        assert_eq!(
            created_at("engram-20261218-093005.db"),
            Some(t("2026-12-18T09:30:05Z"))
        );
        assert_eq!(
            created_at("engram-20261218-093005-2.db"),
            Some(t("2026-12-18T09:30:05Z"))
        );
        assert_eq!(created_at("engram.db"), None);
        assert_eq!(created_at("engram-2026.db"), None);
        assert_eq!(created_at("notes-20261218-093005.db"), None);
    }

    #[test]
    fn creates_lists_and_prunes() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        let s = library(&tmp.path().join("engram.db"), 2);
        assert_eq!(list(&dir).unwrap(), []);
        let first = create(&s, &dir, t("2026-12-18T09:00:00Z")).unwrap();
        let twin = create(&s, &dir, t("2026-12-18T09:00:00Z")).unwrap();
        assert_ne!(first.name, twin.name);
        assert!(first.bytes > 0);
        fs::write(dir.join("readme.txt"), "x").unwrap();
        for h in 1..=KEEP {
            let h = i64::try_from(h).unwrap();
            create(
                &s,
                &dir,
                t("2026-12-18T09:00:00Z") + SignedDuration::from_hours(h),
            )
            .unwrap();
        }
        let all = list(&dir).unwrap();
        assert_eq!(all.len(), KEEP);
        assert!(all.windows(2).all(|w| w[0].created_at >= w[1].created_at));
        assert!(all.iter().all(|b| b.name != first.name));
        assert!(dir.join("readme.txt").exists());
    }

    #[test]
    fn makes_one_automatic_backup_a_day() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        let s = library(&tmp.path().join("engram.db"), 1);
        let now = t("2026-12-18T09:00:00Z");
        assert!(auto(&s, &dir, now).unwrap().is_some());
        assert!(auto(&s, &dir, now + SignedDuration::from_hours(23))
            .unwrap()
            .is_none());
        assert!(auto(&s, &dir, now + SignedDuration::from_hours(24))
            .unwrap()
            .is_some());
        assert_eq!(list(&dir).unwrap().len(), 2);
    }

    #[test]
    fn restores_a_backup_in_place() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        let db = tmp.path().join("engram.db");
        let s = library(&db, 3);
        let backup = create(&s, &dir, t("2026-12-18T09:00:00Z")).unwrap();
        // More changes after the backup, then the app closes the library.
        s.create_space("Физика").unwrap();
        drop(s);
        restore(&dir, &backup.name, &db).unwrap();
        let back = Storage::open(&db).unwrap();
        assert_eq!(count(&back), 3);
        assert_eq!(back.list_spaces().unwrap().len(), 1);
        assert!(dir.join(&backup.name).exists());
    }

    #[test]
    fn refuses_unknown_paths_and_damaged_files() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        let db = tmp.path().join("engram.db");
        drop(library(&db, 2));
        fs::create_dir_all(&dir).unwrap();
        assert!(matches!(
            restore(&dir, "../engram.db", &db),
            Err(BackupError::NotFound(_))
        ));
        assert!(matches!(
            restore(&dir, "engram-20261218-093005.db", &db),
            Err(BackupError::NotFound(_))
        ));
        fs::write(dir.join("engram-20261218-093005.db"), b"not sqlite at all").unwrap();
        assert!(matches!(
            restore(&dir, "engram-20261218-093005.db", &db),
            Err(BackupError::NotABackup(_))
        ));
        assert_eq!(count(&Storage::open(&db).unwrap()), 2);
    }

    #[test]
    fn refuses_empty_cut_off_and_foreign_files() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        let db = tmp.path().join("engram.db");
        let s = library(&db, 300);
        let good = create(&s, &dir, t("2026-12-18T09:00:00Z")).unwrap();
        drop(s);
        let bytes = fs::read(dir.join(&good.name)).unwrap();
        let foreign = tmp.path().join("foreign.db");
        rusqlite::Connection::open(&foreign)
            .unwrap()
            .execute_batch("CREATE TABLE notes (x)")
            .unwrap();
        let mut scratched = bytes.clone();
        let half = scratched.len() / 2;
        scratched[half..half + 8192].fill(0x5A);
        for (what, broken) in [
            ("empty", Vec::new()),
            ("cut off", bytes[..bytes.len() / 2].to_vec()),
            ("scratched", scratched),
            ("foreign", fs::read(&foreign).unwrap()),
        ] {
            fs::write(dir.join("engram-20261218-093005.db"), broken).unwrap();
            let r = restore(&dir, "engram-20261218-093005.db", &db);
            assert!(matches!(r, Err(BackupError::NotABackup(_))), "{what}");
            assert_eq!(count(&Storage::open(&db).unwrap()), 300, "{what}");
        }
        restore(&dir, &good.name, &db).unwrap();
        assert_eq!(count(&Storage::open(&db).unwrap()), 300);
    }

    #[test]
    fn a_failed_copy_leaves_nothing_behind() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        let db = tmp.path().join("engram.db");
        drop(library(&db, 300));
        let mut bytes = fs::read(&db).unwrap();
        let half = bytes.len() / 2;
        bytes[half..half + 8192].fill(0x5A);
        fs::write(&db, bytes).unwrap();
        let s = Storage::open(&db).unwrap();
        assert!(create(&s, &dir, t("2026-12-18T09:00:00Z")).is_err());
        assert_eq!(list(&dir).unwrap(), []);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    }

    #[test]
    fn a_backup_from_the_future_does_not_stop_automatic_ones() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("backups");
        let s = library(&tmp.path().join("engram.db"), 1);
        let now = t("2026-12-18T09:00:00Z");
        // The computer's clock was wrong for a while.
        for h in 0..14 {
            create(
                &s,
                &dir,
                t("2031-01-01T00:00:00Z") + SignedDuration::from_hours(h),
            )
            .unwrap();
        }
        let made = auto(&s, &dir, now).unwrap().expect("a backup is due");
        assert!(dir.join(&made.name).exists());
        assert!(auto(&s, &dir, now + SignedDuration::from_hours(1))
            .unwrap()
            .is_none());
        // The misdated ones give way first, not the real ones.
        let next = auto(&s, &dir, now + SignedDuration::from_hours(24));
        assert!(next.unwrap().is_some());
        assert!(dir.join(&made.name).exists());
        assert_eq!(list(&dir).unwrap().len(), KEEP);
    }
}
