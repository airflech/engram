//! Commands the UI can call.
//!
//! Each command is a one-line wrapper over a plain function in [`ops`]
//! that takes `&mut Engram`, so every behavior is tested without a window.
//! Types crossing the bridge are generated into `ui/src/lib/bindings.ts`
//! by the `bindings_are_up_to_date` test.

use crate::AppState;
use engram_core::{DeckId, Exercise, ExerciseId, Ink, Issue, MediaInfo, Rating, SpaceId};
use engram_service::{
    Answer, AnswerResult, Engram, ExportTarget, ImportPreview, ImportReport, ImportTarget,
    PackFile, QueueItem, ServiceError, Stats, TodaySummary,
};
use engram_storage::{StorageError, StoredExercise};
use jiff::Timestamp;
use serde::Serialize;

/// What the UI shows about the running app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub schema_version: u32,
    pub spaces: u32,
}

/// An exercise as the UI sees it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ExerciseView {
    pub id: ExerciseId,
    pub deck_id: DeckId,
    pub exercise: Exercise,
    pub tags: Vec<String>,
    pub created_at: Timestamp,
}

impl From<StoredExercise> for ExerciseView {
    fn from(s: StoredExercise) -> Self {
        Self {
            id: s.id,
            deck_id: s.deck_id,
            exercise: s.exercise,
            tags: s.tags,
            created_at: s.created_at,
        }
    }
}

/// One card of a study session.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct QueueCard {
    pub exercise: ExerciseView,
    /// Recall probability now; `null` for new material.
    pub retrievability: Option<f64>,
}

/// When a rating button would bring the exercise back.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct IntervalPreview {
    pub rating: Rating,
    pub seconds: u32,
}

/// What went wrong, in a form the UI can branch on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    NotFound,
    Duplicate,
    Invalid,
    InvalidExercise,
    WrongAnswerType,
    /// A file to import could not be read; `message` says why, for the learner.
    BadPack,
    /// The address of an AI service is wrong or unsafe.
    AiAddress,
    AiUnreachable,
    /// The AI service did not accept the key, or it is gone.
    AiKey,
    /// The AI service has no such model, or this is not an AI service.
    AiNotFound,
    /// Too many requests or no funds left.
    AiLimit,
    AiRefused,
    AiCutOff,
    AiService,
    /// The learner stopped it.
    Stopped,
    Internal,
}

/// Error returned by every command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CommandError {
    pub kind: ErrorKind,
    /// Developer-facing detail; the UI words its own message from `kind`.
    pub message: String,
    /// Field-level problems for `invalid_exercise`.
    pub issues: Vec<Issue>,
}

impl CommandError {
    pub(crate) fn new(kind: ErrorKind, message: String) -> Self {
        Self {
            kind,
            message,
            issues: Vec::new(),
        }
    }
}

impl From<StorageError> for CommandError {
    fn from(e: StorageError) -> Self {
        let kind = match &e {
            StorageError::NotFound(_) => ErrorKind::NotFound,
            StorageError::Duplicate(_) => ErrorKind::Duplicate,
            StorageError::Invalid(_) => ErrorKind::Invalid,
            StorageError::InvalidExercise(issues) => {
                return Self {
                    kind: ErrorKind::InvalidExercise,
                    message: e.to_string(),
                    issues: issues.clone(),
                };
            }
            StorageError::Sqlite(_)
            | StorageError::SchemaTooNew { .. }
            | StorageError::SchemaTooOld { .. }
            | StorageError::Corrupt(_) => ErrorKind::Internal,
        };
        Self::new(kind, e.to_string())
    }
}

impl From<ServiceError> for CommandError {
    fn from(e: ServiceError) -> Self {
        match e {
            ServiceError::Storage(s) => s.into(),
            ServiceError::Grade(g) => Self::new(ErrorKind::WrongAnswerType, g.to_string()),
        }
    }
}

impl From<engram_service::backups::BackupError> for CommandError {
    fn from(e: engram_service::backups::BackupError) -> Self {
        use engram_service::backups::BackupError as B;
        match e {
            B::Storage(s) => s.into(),
            B::NotFound(_) => Self::new(ErrorKind::NotFound, e.to_string()),
            B::NotABackup(_) => Self::new(ErrorKind::Invalid, e.to_string()),
            B::Io(_) => Self::new(ErrorKind::Internal, e.to_string()),
        }
    }
}

impl From<engram_core::pack::PackError> for CommandError {
    fn from(e: engram_core::pack::PackError) -> Self {
        Self::new(ErrorKind::BadPack, e.to_string())
    }
}

pub(crate) type Res<T> = Result<T, CommandError>;

/// The use cases behind each command, free of Tauri.
pub mod ops {
    use super::{
        AppInfo, DeckId, Engram, Exercise, ExerciseId, ExerciseView, IntervalPreview, MediaInfo,
        PackFile, QueueCard, QueueItem, Res, Timestamp,
    };
    use engram_storage::StorageError;

    pub fn add_media(app: &Engram, bytes: &[u8]) -> Res<MediaInfo> {
        Ok(app.storage().add_media(bytes)?)
    }

    /// Put a backup in place of the library. A backup of the library as it
    /// is comes first, so a restore can itself be undone.
    pub fn restore_backup(
        app: &mut Engram,
        dir: &std::path::Path,
        db: &std::path::Path,
        name: &str,
        now: Timestamp,
    ) -> Res<()> {
        use engram_service::backups;
        backups::create_beside(app.storage(), dir, now, Some(name))?;
        let access = app.mcp_access()?;
        // Close the library so its file can be replaced.
        drop(std::mem::replace(
            app,
            Engram::new(engram_storage::Storage::open_in_memory()?),
        ));
        let restored = backups::restore(dir, name, db);
        *app = Engram::new(engram_storage::Storage::open(db)?);
        restored?;
        Ok(app.recheck_mcp_access(&access)?)
    }

    /// Answer to a request on the `media:` protocol, as status, content
    /// type and body. `path` is the request path: `/<name>`.
    pub fn media_response(app: &Engram, path: &str) -> (u16, &'static str, Vec<u8>) {
        match app.storage().get_media(path.trim_start_matches('/')) {
            Ok(m) => (200, m.media_type.mime(), m.bytes),
            Err(StorageError::NotFound(_)) => (404, "text/plain", Vec::new()),
            Err(_) => (500, "text/plain", Vec::new()),
        }
    }

    pub fn app_info(app: &Engram) -> Res<AppInfo> {
        let s = app.storage();
        Ok(AppInfo {
            version: engram_core::VERSION.to_owned(),
            schema_version: s.schema_version()?,
            spaces: u32::try_from(s.list_spaces()?.len()).unwrap_or(u32::MAX),
        })
    }

    pub fn cards(items: Vec<QueueItem>) -> Vec<QueueCard> {
        items
            .into_iter()
            .map(|q| QueueCard {
                exercise: q.exercise.into(),
                retrievability: q.retrievability,
            })
            .collect()
    }

    /// Today's portion, or with `more` another one after it.
    pub fn today_queue(
        app: &Engram,
        now: Timestamp,
        day_start: Timestamp,
        more: bool,
    ) -> Res<Vec<QueueCard>> {
        Ok(cards(if more {
            app.more_queue(now, day_start)?
        } else {
            app.today_queue(now, day_start)?
        }))
    }

    pub fn preview_intervals(
        app: &Engram,
        id: ExerciseId,
        now: Timestamp,
    ) -> Res<Vec<IntervalPreview>> {
        Ok(app
            .preview(id, now)?
            .into_iter()
            .map(|(rating, d)| IntervalPreview {
                rating,
                seconds: u32::try_from(d.as_secs().max(0)).unwrap_or(u32::MAX),
            })
            .collect())
    }

    pub fn list_exercises(app: &Engram, deck: DeckId) -> Res<Vec<ExerciseView>> {
        Ok(app
            .storage()
            .list_exercises(deck)?
            .into_iter()
            .map(Into::into)
            .collect())
    }

    pub fn add_exercise(
        app: &mut Engram,
        deck: DeckId,
        exercise: &Exercise,
        tags: &[String],
    ) -> Res<ExerciseId> {
        let tags: Vec<&str> = tags.iter().map(String::as_str).collect();
        Ok(app.storage_mut().add_exercise(deck, exercise, &tags)?)
    }

    /// Read a file to import, by what its name says it is: an Anki deck,
    /// a table of flashcards, or an engram pack (`.engram` or `.json`).
    pub fn read_import(bytes: &[u8], file_name: &str) -> Res<PackFile> {
        let path = std::path::Path::new(file_name);
        let title = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Импорт")
            .trim();
        let title = if title.is_empty() {
            "Импорт"
        } else {
            title
        };
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        Ok(match ext.as_str() {
            "apkg" | "colpkg" => engram_service::read_anki(bytes, title)?,
            "csv" | "tsv" | "txt" => {
                let text = std::str::from_utf8(bytes).map_err(|_| {
                    engram_core::pack::PackError::Shape(
                        "таблица не в кодировке UTF-8: сохраните её как «CSV UTF-8»".to_owned(),
                    )
                })?;
                engram_service::read_csv(text, title)?
            }
            _ => engram_service::read_pack(bytes)?,
        })
    }

    /// Decode a `%`-escaped file name, as `encodeURIComponent` writes it.
    pub fn file_name_from_header(raw: &str) -> String {
        let bytes = raw.as_bytes();
        let mut out = Vec::with_capacity(bytes.len());
        let mut i = 0;
        while i < bytes.len() {
            let hex = bytes
                .get(i + 1..i + 3)
                .and_then(|h| std::str::from_utf8(h).ok())
                .and_then(|h| u8::from_str_radix(h, 16).ok());
            match (bytes[i], hex) {
                (b'%', Some(b)) => {
                    out.push(b);
                    i += 3;
                }
                (b, _) => {
                    out.push(b);
                    i += 1;
                }
            }
        }
        String::from_utf8_lossy(&out).into_owned()
    }

    pub fn set_tags(app: &mut Engram, id: ExerciseId, tags: &[String]) -> Res<()> {
        let tags: Vec<&str> = tags.iter().map(String::as_str).collect();
        Ok(app.storage_mut().set_tags(id, &tags)?)
    }
}

pub(crate) fn with<T>(
    state: &tauri::State<'_, AppState>,
    f: impl FnOnce(&mut Engram) -> Res<T>,
) -> Res<T> {
    let mut app = state
        .app
        .lock()
        .map_err(|_| CommandError::new(ErrorKind::Internal, "state lock poisoned".to_owned()))?;
    f(&mut app)
}

fn pending<T>(
    state: &tauri::State<'_, AppState>,
    f: impl FnOnce(&mut Option<PackFile>) -> T,
) -> Res<T> {
    let mut p = state
        .pending
        .lock()
        .map_err(|_| CommandError::new(ErrorKind::Internal, "state lock poisoned".to_owned()))?;
    Ok(f(&mut p))
}

// Tauri hands state and arguments over by value.
#[allow(clippy::needless_pass_by_value)]
mod handlers {
    use super::pending;
    use super::{
        ops, with, Answer, AnswerResult, AppInfo, AppState, CommandError, DeckId, ErrorKind,
        Exercise, ExerciseId, ExerciseView, ExportTarget, ImportPreview, ImportReport,
        ImportTarget, Ink, IntervalPreview, MediaInfo, QueueCard, Res, SpaceId, Stats, Timestamp,
        TodaySummary,
    };
    use crate::ai::{self, AiSetup};
    use engram_ai::Service;
    use tauri::ipc::{InvokeBody, Request};
    type State<'a> = tauri::State<'a, AppState>;

    #[tauri::command]
    pub fn app_info(state: State<'_>) -> Res<AppInfo> {
        with(&state, |a| ops::app_info(a))
    }

    #[tauri::command]
    pub fn today_summary(state: State<'_>, day_start: Timestamp) -> Res<TodaySummary> {
        with(
            &state,
            |a| Ok(a.today_summary(Timestamp::now(), day_start)?),
        )
    }

    #[tauri::command]
    pub fn today_queue(state: State<'_>, day_start: Timestamp, more: bool) -> Res<Vec<QueueCard>> {
        with(&state, |a| {
            ops::today_queue(a, Timestamp::now(), day_start, more)
        })
    }

    /// Every exercise of a topic and its subtopics, for review before an exam.
    #[tauri::command]
    pub fn deck_queue(state: State<'_>, deck_id: DeckId) -> Res<Vec<QueueCard>> {
        with(&state, |a| {
            Ok(ops::cards(a.deck_queue(deck_id, Timestamp::now())?))
        })
    }

    /// Exercises forgotten in the last week and not recalled since.
    #[tauri::command]
    pub fn mistakes_queue(state: State<'_>, day_start: Timestamp) -> Res<Vec<QueueCard>> {
        with(&state, |a| {
            Ok(ops::cards(a.mistakes_queue(Timestamp::now(), day_start)?))
        })
    }

    #[tauri::command]
    pub fn stats(state: State<'_>, day_start: Timestamp) -> Res<Stats> {
        with(&state, |a| Ok(a.stats(day_start)?))
    }

    #[tauri::command]
    pub fn list_backups(state: State<'_>) -> Res<Vec<engram_service::backups::Backup>> {
        Ok(engram_service::backups::list(&state.backups)?)
    }

    #[tauri::command]
    pub fn create_backup(state: State<'_>) -> Res<engram_service::backups::Backup> {
        with(&state, |a| {
            Ok(engram_service::backups::create(
                a.storage(),
                &state.backups,
                Timestamp::now(),
            )?)
        })
    }

    #[tauri::command]
    pub fn restore_backup(state: State<'_>, name: String) -> Res<()> {
        with(&state, |a| {
            ops::restore_backup(a, &state.backups, &state.db, &name, Timestamp::now())
        })
    }

    #[tauri::command]
    pub fn set_daily_goal(state: State<'_>, goal: u32) -> Res<()> {
        with(&state, |a| Ok(a.set_daily_goal(goal)?))
    }

    #[tauri::command]
    pub fn new_per_day(state: State<'_>) -> Res<u32> {
        with(&state, |a| Ok(a.new_per_day()?))
    }

    #[tauri::command]
    pub fn set_new_per_day(state: State<'_>, count: u32) -> Res<()> {
        with(&state, |a| Ok(a.set_new_per_day(count)?))
    }

    /// Minutes a day to review; 0 takes everything at once.
    #[tauri::command]
    pub fn set_portion(state: State<'_>, minutes: u32) -> Res<()> {
        with(&state, |a| Ok(a.set_portion_minutes(minutes)?))
    }

    #[tauri::command]
    pub fn undo_answer(state: State<'_>, id: ExerciseId) -> Res<()> {
        with(&state, |a| Ok(a.undo_answer(id)?))
    }

    #[tauri::command]
    pub fn answer(
        state: State<'_>,
        id: ExerciseId,
        answer: Answer,
        duration_ms: u32,
    ) -> Res<AnswerResult> {
        with(&state, |a| {
            Ok(a.answer(id, &answer, duration_ms, Timestamp::now())?)
        })
    }

    #[tauri::command]
    pub fn preview_intervals(state: State<'_>, id: ExerciseId) -> Res<Vec<IntervalPreview>> {
        with(&state, |a| ops::preview_intervals(a, id, Timestamp::now()))
    }

    #[tauri::command]
    pub fn create_space(state: State<'_>, name: String) -> Res<SpaceId> {
        with(&state, |a| Ok(a.storage().create_space(&name)?.id))
    }

    #[tauri::command]
    pub fn rename_space(state: State<'_>, id: SpaceId, name: String) -> Res<()> {
        with(&state, |a| Ok(a.storage().rename_space(id, &name)?))
    }

    #[tauri::command]
    pub fn delete_space(state: State<'_>, id: SpaceId) -> Res<()> {
        with(&state, |a| Ok(a.storage().delete_space(id)?))
    }

    #[tauri::command]
    pub fn create_deck(
        state: State<'_>,
        space_id: SpaceId,
        parent_id: Option<DeckId>,
        name: String,
    ) -> Res<DeckId> {
        with(&state, |a| {
            Ok(a.storage().create_deck(space_id, parent_id, &name)?.id)
        })
    }

    #[tauri::command]
    pub fn rename_deck(state: State<'_>, id: DeckId, name: String) -> Res<()> {
        with(&state, |a| Ok(a.storage().rename_deck(id, &name)?))
    }

    #[tauri::command]
    pub fn set_deck_ink(state: State<'_>, id: DeckId, ink: Ink) -> Res<()> {
        with(&state, |a| Ok(a.storage().set_deck_ink(id, ink)?))
    }

    #[tauri::command]
    pub fn move_deck(state: State<'_>, id: DeckId, parent_id: Option<DeckId>) -> Res<()> {
        with(&state, |a| Ok(a.storage().move_deck(id, parent_id)?))
    }

    #[tauri::command]
    pub fn delete_deck(state: State<'_>, id: DeckId) -> Res<()> {
        with(&state, |a| Ok(a.storage().delete_deck(id)?))
    }

    #[tauri::command]
    pub fn list_exercises(state: State<'_>, deck_id: DeckId) -> Res<Vec<ExerciseView>> {
        with(&state, |a| ops::list_exercises(a, deck_id))
    }

    #[tauri::command]
    pub fn get_exercise(state: State<'_>, id: ExerciseId) -> Res<ExerciseView> {
        with(&state, |a| Ok(a.storage().get_exercise(id)?.into()))
    }

    #[tauri::command]
    pub fn add_exercise(
        state: State<'_>,
        deck_id: DeckId,
        exercise: Exercise,
        tags: Vec<String>,
    ) -> Res<ExerciseId> {
        with(&state, |a| ops::add_exercise(a, deck_id, &exercise, &tags))
    }

    #[tauri::command]
    pub fn update_exercise(state: State<'_>, id: ExerciseId, exercise: Exercise) -> Res<()> {
        with(&state, |a| {
            Ok(a.storage().update_exercise(id, &exercise)?)
        })
    }

    #[tauri::command]
    pub fn move_exercise(state: State<'_>, id: ExerciseId, deck_id: DeckId) -> Res<()> {
        with(&state, |a| Ok(a.storage().move_exercise(id, deck_id)?))
    }

    #[tauri::command]
    pub fn delete_exercise(state: State<'_>, id: ExerciseId) -> Res<()> {
        with(&state, |a| Ok(a.storage().delete_exercise(id)?))
    }

    #[tauri::command]
    pub fn set_tags(state: State<'_>, id: ExerciseId, tags: Vec<String>) -> Res<()> {
        with(&state, |a| ops::set_tags(a, id, &tags))
    }

    /// Store a picture sent as the raw request body.
    #[tauri::command]
    pub fn add_media(state: State<'_>, request: Request<'_>) -> Res<MediaInfo> {
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err(CommandError::new(
                ErrorKind::Invalid,
                "send the picture as raw bytes".to_owned(),
            ));
        };
        with(&state, |a| ops::add_media(a, bytes))
    }

    /// Read a file to import (raw body, name in `x-file-name`) and keep it
    /// until [`import_pending`]; returns what it holds.
    #[tauri::command]
    pub fn read_import(state: State<'_>, request: Request<'_>) -> Res<ImportPreview> {
        let InvokeBody::Raw(bytes) = request.body() else {
            return Err(CommandError::new(
                ErrorKind::Invalid,
                "send the file as raw bytes".to_owned(),
            ));
        };
        let name = request
            .headers()
            .get("x-file-name")
            .and_then(|v| v.to_str().ok())
            .map(ops::file_name_from_header)
            .unwrap_or_default();
        let file = ops::read_import(bytes, &name)?;
        let preview = engram_service::preview(&file);
        pending(&state, |p| *p = Some(file))?;
        Ok(preview)
    }

    /// Same as [`read_import`] for pasted pack text.
    #[tauri::command]
    pub fn read_import_text(state: State<'_>, text: String) -> Res<ImportPreview> {
        let file = engram_service::read_pack(text.as_bytes())?;
        let preview = engram_service::preview(&file);
        pending(&state, |p| *p = Some(file))?;
        Ok(preview)
    }

    /// Import the file last read.
    #[tauri::command]
    pub fn import_pending(state: State<'_>, target: ImportTarget) -> Res<ImportReport> {
        let file = pending(&state, Option::take)?.ok_or_else(|| {
            CommandError::new(ErrorKind::NotFound, "nothing read to import".to_owned())
        })?;
        let report = with(&state, |a| Ok(a.import(&file, &target)?));
        if report.is_err() {
            // Nothing was added: keep the file for another try, e.g. under another name.
            pending(&state, |p| *p = Some(file))?;
        }
        report
    }

    /// Ask where to save and write a `.engram` pack; `None` if cancelled.
    #[tauri::command]
    pub async fn export_pack(
        app: tauri::AppHandle,
        state: State<'_>,
        target: ExportTarget,
    ) -> Res<Option<String>> {
        use tauri_plugin_dialog::DialogExt;
        let (title, bytes) = with(&state, |a| Ok(a.export(target)?))?;
        let safe: String = title
            .chars()
            .map(|c| {
                if r#"/\:*?"<>|"#.contains(c) || c.is_control() {
                    '_'
                } else {
                    c
                }
            })
            .collect();
        let Some(path) = app
            .dialog()
            .file()
            .set_file_name(format!("{}.engram", safe.trim()))
            .add_filter("Пакет Engram", &["engram"])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = path
            .into_path()
            .map_err(|e| CommandError::new(ErrorKind::Internal, e.to_string()))?;
        std::fs::write(&path, bytes)
            .map_err(|e| CommandError::new(ErrorKind::Internal, e.to_string()))?;
        Ok(path.file_name().map(|n| n.to_string_lossy().into_owned()))
    }

    #[tauri::command]
    pub fn ai_setup(state: State<'_>) -> Res<Option<AiSetup>> {
        with(&state, |a| ai::setup(a))
    }

    /// Models a service offers, tried with the typed key or the saved one.
    #[tauri::command]
    pub async fn ai_models(
        state: State<'_>,
        service: Service,
        key: Option<String>,
    ) -> Res<Vec<String>> {
        let saved = with(&state, |a| ai::setup(a))?;
        let key = state.ai.key_for(&service, key.as_deref(), saved.as_ref())?;
        Ok(state.ai.client.models(&service, key.as_deref()).await?)
    }

    /// Choose the model; false if the key will be forgotten on exit because
    /// the system has nowhere safe to keep it.
    #[tauri::command]
    pub async fn save_ai(
        state: State<'_>,
        service: Service,
        model: String,
        key: Option<String>,
    ) -> Res<bool> {
        let saved = with(&state, |a| ai::setup(a))?;
        let (setup, kept) = state
            .ai
            .save(&service, &model, key.as_deref(), saved.as_ref())?;
        with(&state, |a| ai::store(a, Some(&setup)))?;
        Ok(kept)
    }

    #[tauri::command]
    pub async fn forget_ai(state: State<'_>) -> Res<()> {
        let saved = with(&state, |a| ai::setup(a))?;
        with(&state, |a| ai::store(a, None))?;
        state.ai.forget(saved.as_ref());
        Ok(())
    }

    /// Have the chosen model write a pack and keep it until
    /// [`import_pending`]; `progress` gets the number of exercises so far.
    #[tauri::command]
    pub async fn ai_generate(
        state: State<'_>,
        prompt: String,
        progress: tauri::ipc::Channel<u32>,
    ) -> Res<ImportPreview> {
        let setup = with(&state, |a| ai::setup(a))?
            .ok_or_else(|| CommandError::new(ErrorKind::NotFound, "no AI model chosen".into()))?;
        let key = state.ai.key(&setup)?;
        let mut shown = 0;
        let answer = state.ai.client.ask(
            &setup.service,
            key.as_deref(),
            &setup.model,
            &prompt,
            move |text| {
                let now = ai::written(text);
                if now > shown {
                    shown = now;
                    let _ = progress.send(now);
                }
            },
        );
        let text = tokio::select! {
            text = answer => text?,
            () = state.ai.stop.notified() => {
                return Err(CommandError::new(ErrorKind::Stopped, "stopped".into()));
            }
        };
        let file = engram_service::read_pack(text.as_bytes())?;
        let preview = engram_service::preview(&file);
        pending(&state, |p| *p = Some(file))?;
        Ok(preview)
    }

    #[tauri::command]
    pub fn ai_stop(state: State<'_>) {
        state.ai.stop.notify_waiters();
    }

    #[tauri::command]
    pub fn list_tags(state: State<'_>) -> Res<Vec<String>> {
        with(&state, |a| Ok(a.storage().list_tags()?))
    }
}

pub use handlers::*;

#[cfg(test)]
mod tests {
    use super::*;
    use engram_core::{Confidence, Content, Response};
    use engram_storage::Storage;

    fn now() -> Timestamp {
        "2026-12-18T09:00:00Z".parse().unwrap()
    }

    fn app_with_deck() -> (Engram, DeckId) {
        let app = Engram::new(Storage::open_in_memory().unwrap());
        let space = app.storage().create_space("Мед").unwrap().id;
        let deck = app
            .storage()
            .create_deck(space, None, "Анатомия")
            .unwrap()
            .id;
        (app, deck)
    }

    #[test]
    fn restores_a_backup_and_keeps_the_library_before_it() {
        let tmp = tempfile::tempdir().unwrap();
        let db = tmp.path().join("engram.db");
        let dir = tmp.path().join("backups");
        let mut app = Engram::new(Storage::open(&db).unwrap());
        app.storage().create_space("Мед").unwrap();
        let first = engram_service::backups::create(app.storage(), &dir, now()).unwrap();
        app.storage().create_space("Языки").unwrap();
        let later = now() + jiff::SignedDuration::from_hours(1);
        ops::restore_backup(&mut app, &dir, &db, &first.name, later).unwrap();
        assert_eq!(app.storage().list_spaces().unwrap().len(), 1);
        // The library as it was before the restore is a backup too.
        let all = engram_service::backups::list(&dir).unwrap();
        assert_eq!(all.len(), 2);
        let err = ops::restore_backup(&mut app, &dir, &db, "nope.db", later).unwrap_err();
        assert_eq!(err.kind, ErrorKind::NotFound);
        assert_eq!(app.storage().list_spaces().unwrap().len(), 1);
    }

    #[test]
    fn the_oldest_backup_can_be_restored_when_the_folder_is_full() {
        use engram_service::backups;
        let tmp = tempfile::tempdir().unwrap();
        let db = tmp.path().join("engram.db");
        let dir = tmp.path().join("backups");
        let mut app = Engram::new(Storage::open(&db).unwrap());
        app.storage().create_space("Мед").unwrap();
        let hours = |n| now() + jiff::SignedDuration::from_hours(n);
        let oldest = backups::create(app.storage(), &dir, now()).unwrap();
        app.storage().create_space("Языки").unwrap();
        for n in 1..14 {
            backups::create(app.storage(), &dir, hours(n)).unwrap();
        }
        assert_eq!(backups::list(&dir).unwrap().len(), backups::KEEP);
        ops::restore_backup(&mut app, &dir, &db, &oldest.name, hours(20)).unwrap();
        assert_eq!(app.storage().list_spaces().unwrap().len(), 1);
        assert!(dir.join(&oldest.name).exists());
    }

    #[test]
    fn an_old_backup_does_not_open_the_library_to_programs_again() {
        use engram_service::assistant::McpAccess;
        let tmp = tempfile::tempdir().unwrap();
        let db = tmp.path().join("engram.db");
        let dir = tmp.path().join("backups");
        let mut app = Engram::new(Storage::open(&db).unwrap());
        let on = McpAccess {
            enabled: true,
            ..McpAccess::default()
        };
        app.set_mcp_access(&on).unwrap();
        let open = engram_service::backups::create(app.storage(), &dir, now()).unwrap();
        let hours = |n| now() + jiff::SignedDuration::from_hours(n);
        ops::restore_backup(&mut app, &dir, &db, &open.name, hours(1)).unwrap();
        assert!(app.mcp_access().unwrap().enabled, "nothing changed since");
        app.set_mcp_access(&McpAccess::default()).unwrap();
        ops::restore_backup(&mut app, &dir, &db, &open.name, hours(2)).unwrap();
        assert!(!app.mcp_access().unwrap().enabled);
    }

    fn tf() -> Exercise {
        Exercise {
            content: Content::TrueFalse {
                statement: "Сердце — мышца".into(),
                answer: true,
            },
            explanation: None,
            hint: None,
        }
    }

    #[test]
    fn pictures_round_trip_through_the_protocol() {
        let (app, _) = app_with_deck();
        let png = b"\x89PNG\r\n\x1a\n0000";
        let info = ops::add_media(&app, png).unwrap();
        assert_eq!(
            ops::media_response(&app, &format!("/{}", info.name)),
            (200, "image/png", png.to_vec())
        );
        let missing = format!("/{}.png", "0".repeat(64));
        assert_eq!(ops::media_response(&app, &missing).0, 404);
        assert_eq!(ops::media_response(&app, "/../engram.db").0, 404);
        let err = ops::add_media(&app, b"text").unwrap_err();
        assert_eq!(err.kind, ErrorKind::Invalid);
    }

    #[test]
    fn info_reflects_storage() {
        let (app, _) = app_with_deck();
        let info = ops::app_info(&app).unwrap();
        assert_eq!(info.version, engram_core::VERSION);
        assert!(info.schema_version >= 2);
        assert_eq!(info.spaces, 1);
        assert_eq!(
            serde_json::to_value(info).unwrap(),
            serde_json::json!({ "version": engram_core::VERSION, "schemaVersion": 7, "spaces": 1 })
        );
    }

    #[test]
    fn study_flow_through_ops() {
        let (mut app, deck) = app_with_deck();
        let id = ops::add_exercise(&mut app, deck, &tf(), &["экзамен".into()]).unwrap();
        let listed = ops::list_exercises(&app, deck).unwrap();
        assert_eq!(listed[0].tags, ["экзамен"]);
        let queue = ops::today_queue(
            &app,
            now(),
            now() - jiff::SignedDuration::from_hours(9),
            false,
        )
        .unwrap();
        assert_eq!(queue.len(), 1);
        assert_eq!(queue[0].retrievability, None);
        let previews = ops::preview_intervals(&app, id, now()).unwrap();
        assert_eq!(previews.len(), 4);
        assert!(previews[0].seconds <= previews[3].seconds);
        let result = app
            .answer(
                id,
                &Answer::Response {
                    response: Response::TrueFalse { answer: true },
                    confidence: Some(Confidence::Sure),
                },
                1500,
                now(),
            )
            .unwrap();
        assert!(result.next_due > now());
        ops::set_tags(&mut app, id, &[]).unwrap();
        assert_eq!(
            ops::list_exercises(&app, deck).unwrap()[0].tags,
            Vec::<String>::new()
        );
    }

    #[test]
    fn errors_map_to_kinds_the_ui_can_branch_on() {
        let (mut app, deck) = app_with_deck();
        let mut bad = tf();
        bad.content = Content::TrueFalse {
            statement: " ".into(),
            answer: true,
        };
        let e = ops::add_exercise(&mut app, deck, &bad, &[]).unwrap_err();
        assert_eq!(e.kind, ErrorKind::InvalidExercise);
        assert_eq!(e.issues[0].path, "statement");

        let e: CommandError = app.storage().create_space("мед").unwrap_err().into();
        assert_eq!(e.kind, ErrorKind::Duplicate);
        let e: CommandError = app.storage().create_space(" ").unwrap_err().into();
        assert_eq!(e.kind, ErrorKind::Invalid);
        let e = ops::list_exercises(&app, deck)
            .map(|_| ())
            .and_then(|()| ops::preview_intervals(&app, ExerciseId(1), now()).map(|_| ()));
        assert!(
            e.is_ok(),
            "preview of an unknown id still previews a new card"
        );
        let e: CommandError = app
            .answer(
                ExerciseId(99),
                &Answer::SelfRated {
                    rating: Rating::Good,
                },
                0,
                now(),
            )
            .unwrap_err()
            .into();
        assert_eq!(e.kind, ErrorKind::NotFound);

        let id = ops::add_exercise(&mut app, deck, &tf(), &[]).unwrap();
        let wrong = Answer::Response {
            response: Response::TypeIn { answer: "x".into() },
            confidence: None,
        };
        let e: CommandError = app.answer(id, &wrong, 0, now()).unwrap_err().into();
        assert_eq!(e.kind, ErrorKind::WrongAnswerType);
        assert_eq!(
            serde_json::to_value(&e).unwrap()["kind"],
            serde_json::json!("wrong_answer_type")
        );
        let e: CommandError = StorageError::Corrupt("x".into()).into();
        assert_eq!(e.kind, ErrorKind::Internal);
    }

    /// The JSON Schema of packs, for people and AIs writing them.
    /// Regenerate with `UPDATE_BINDINGS=1 cargo test -p engram-app bindings`.
    #[test]
    fn bindings_pack_schema_is_up_to_date() {
        let schema = schemars::schema_for!(engram_core::pack::Pack);
        let out = serde_json::to_string_pretty(&schema).unwrap() + "\n";
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../docs/pack.schema.json");
        if std::env::var_os("UPDATE_BINDINGS").is_some() {
            std::fs::write(&path, &out).unwrap();
        }
        let current = std::fs::read_to_string(&path)
            .unwrap_or_default()
            .replace("\r\n", "\n");
        assert!(current == out, "docs/pack.schema.json is stale; run UPDATE_BINDINGS=1 cargo test -p engram-app bindings");
    }

    #[test]
    fn reads_imports_by_file_name() {
        let pack = r#"{"title": "T", "decks": [{"name": "A", "exercises": [{"kind": "true_false", "statement": "x", "answer": true}]}]}"#;
        assert_eq!(
            ops::read_import(pack.as_bytes(), "a.json")
                .unwrap()
                .checked
                .exercise_count(),
            1
        );
        assert_eq!(
            ops::read_import(pack.as_bytes(), "").unwrap().checked.title,
            "T"
        );
        let csv = ops::read_import("a;b".as_bytes(), "Слова.csv").unwrap();
        assert_eq!(csv.checked.title, "Слова");
        let e = ops::read_import(&[0xff], "x.tsv").unwrap_err();
        assert_eq!(e.kind, ErrorKind::BadPack);
        assert!(e.message.contains("UTF-8"));
        assert_eq!(
            ops::read_import(b"x", "d.apkg").unwrap_err().kind,
            ErrorKind::BadPack
        );
        assert_eq!(
            ops::file_name_from_header("%D0%9A%20x%zz.csv%"),
            "К x%zz.csv%"
        );
    }

    /// Regenerate with `UPDATE_BINDINGS=1 cargo test -p engram-app bindings`.
    #[test]
    fn bindings_are_up_to_date() {
        use engram_core as c;
        use engram_service as s;
        use ts_rs::TS;

        let cfg = ts_rs::Config::new();
        let mut decls: Vec<String> = vec![
            c::SpaceId::decl(&cfg),
            c::DeckId::decl(&cfg),
            c::ExerciseId::decl(&cfg),
            c::Exercise::decl(&cfg),
            c::Content::decl(&cfg),
            c::content::ChoiceOption::decl(&cfg),
            c::content::Pair::decl(&cfg),
            c::content::Category::decl(&cfg),
            c::content::Region::decl(&cfg),
            c::MediaType::decl(&cfg),
            c::MediaInfo::decl(&cfg),
            c::Issue::decl(&cfg),
            c::pack::PackIssue::decl(&cfg),
            s::ImportPreview::decl(&cfg),
            s::PreviewDeck::decl(&cfg),
            s::ImportTarget::decl(&cfg),
            s::ImportReport::decl(&cfg),
            s::ExportTarget::decl(&cfg),
            s::Stats::decl(&cfg),
            engram_service::backups::Backup::decl(&cfg),
            c::BatchId::decl(&cfg),
            s::assistant::McpAccess::decl(&cfg),
            s::assistant::BatchView::decl(&cfg),
            s::assistant::WaitingBatch::decl(&cfg),
            s::assistant::UndoReport::decl(&cfg),
            s::assistant::UndoView::decl(&cfg),
            s::Waiting::decl(&cfg),
            engram_mcp::Connection::decl(&cfg),
            s::Goal::decl(&cfg),
            s::Maturity::decl(&cfg),
            c::ExerciseKind::decl(&cfg),
            c::Response::decl(&cfg),
            c::Outcome::decl(&cfg),
            c::Verdict::decl(&cfg),
            c::Confidence::decl(&cfg),
            c::Rating::decl(&cfg),
            s::Answer::decl(&cfg),
            s::AnswerResult::decl(&cfg),
            s::TodaySummary::decl(&cfg),
            s::Portion::decl(&cfg),
            s::PortionChoice::decl(&cfg),
            s::SpaceSummary::decl(&cfg),
            c::Ink::decl(&cfg),
            s::Mark::decl(&cfg),
            s::DeckSummary::decl(&cfg),
            s::FadingItem::decl(&cfg),
            engram_ai::Protocol::decl(&cfg),
            engram_ai::Service::decl(&cfg),
            crate::ai::AiSetup::decl(&cfg),
            AppInfo::decl(&cfg),
            ExerciseView::decl(&cfg),
            QueueCard::decl(&cfg),
            IntervalPreview::decl(&cfg),
            ErrorKind::decl(&cfg),
            CommandError::decl(&cfg),
        ];
        decls.sort();
        let mut out = String::from(
            "// Generated from the Rust types by `UPDATE_BINDINGS=1 cargo test -p engram-app bindings`.\n// Do not edit by hand.\n\n",
        );
        for d in decls {
            out.push_str("export ");
            out.push_str(&d);
            out.push_str("\n\n");
        }
        let out = out.trim_end().to_owned() + "\n";
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../ui/src/lib/bindings.ts");
        if std::env::var_os("UPDATE_BINDINGS").is_some() {
            std::fs::write(&path, &out).unwrap();
        }
        let current = std::fs::read_to_string(&path)
            .unwrap_or_default()
            .replace("\r\n", "\n");
        assert!(
            current == out,
            "ui/src/lib/bindings.ts is stale; run UPDATE_BINDINGS=1 cargo test -p engram-app bindings"
        );
    }
}
