//! Commands the UI can call.
//!
//! Each command is a one-line wrapper over a plain function in [`ops`]
//! that takes `&mut Engram`, so every behavior is tested without a window.
//! Types crossing the bridge are generated into `ui/src/lib/bindings.ts`
//! by the `bindings_are_up_to_date` test.

use crate::AppState;
use chrono::{DateTime, Utc};
use engram_core::{DeckId, Exercise, ExerciseId, Issue, Rating, SpaceId};
use engram_service::{Answer, AnswerResult, Engram, ServiceError, TodaySummary};
use engram_storage::{StorageError, StoredExercise};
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
    pub created_at: DateTime<Utc>,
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
    fn new(kind: ErrorKind, message: String) -> Self {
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

type Res<T> = Result<T, CommandError>;

/// The use cases behind each command, free of Tauri.
pub mod ops {
    use super::{
        AppInfo, DateTime, DeckId, Engram, Exercise, ExerciseId, ExerciseView, IntervalPreview,
        QueueCard, Res, Utc,
    };

    pub fn app_info(app: &Engram) -> Res<AppInfo> {
        let s = app.storage();
        Ok(AppInfo {
            version: engram_core::VERSION.to_owned(),
            schema_version: s.schema_version()?,
            spaces: u32::try_from(s.list_spaces()?.len()).unwrap_or(u32::MAX),
        })
    }

    pub fn today_queue(
        app: &Engram,
        now: DateTime<Utc>,
        day_start: DateTime<Utc>,
    ) -> Res<Vec<QueueCard>> {
        Ok(app
            .today_queue(now, day_start)?
            .into_iter()
            .map(|q| QueueCard {
                exercise: q.exercise.into(),
                retrievability: q.retrievability,
            })
            .collect())
    }

    pub fn preview_intervals(
        app: &Engram,
        id: ExerciseId,
        now: DateTime<Utc>,
    ) -> Res<Vec<IntervalPreview>> {
        Ok(app
            .preview(id, now)?
            .into_iter()
            .map(|(rating, d)| IntervalPreview {
                rating,
                seconds: u32::try_from(d.num_seconds().max(0)).unwrap_or(u32::MAX),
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

    pub fn set_tags(app: &mut Engram, id: ExerciseId, tags: &[String]) -> Res<()> {
        let tags: Vec<&str> = tags.iter().map(String::as_str).collect();
        Ok(app.storage_mut().set_tags(id, &tags)?)
    }
}

fn with<T>(state: &tauri::State<'_, AppState>, f: impl FnOnce(&mut Engram) -> Res<T>) -> Res<T> {
    let mut app = state
        .app
        .lock()
        .map_err(|_| CommandError::new(ErrorKind::Internal, "state lock poisoned".to_owned()))?;
    f(&mut app)
}

// Tauri hands state and arguments over by value.
#[allow(clippy::needless_pass_by_value)]
mod handlers {
    use super::{
        ops, with, Answer, AnswerResult, AppInfo, AppState, DateTime, DeckId, Exercise, ExerciseId,
        ExerciseView, IntervalPreview, QueueCard, Res, SpaceId, TodaySummary, Utc,
    };
    type State<'a> = tauri::State<'a, AppState>;

    #[tauri::command]
    pub fn app_info(state: State<'_>) -> Res<AppInfo> {
        with(&state, |a| ops::app_info(a))
    }

    #[tauri::command]
    pub fn today_summary(state: State<'_>, day_start: DateTime<Utc>) -> Res<TodaySummary> {
        with(&state, |a| Ok(a.today_summary(Utc::now(), day_start)?))
    }

    #[tauri::command]
    pub fn today_queue(state: State<'_>, day_start: DateTime<Utc>) -> Res<Vec<QueueCard>> {
        with(&state, |a| ops::today_queue(a, Utc::now(), day_start))
    }

    #[tauri::command]
    pub fn answer(
        state: State<'_>,
        id: ExerciseId,
        answer: Answer,
        duration_ms: u32,
    ) -> Res<AnswerResult> {
        with(&state, |a| {
            Ok(a.answer(id, &answer, duration_ms, Utc::now())?)
        })
    }

    #[tauri::command]
    pub fn preview_intervals(state: State<'_>, id: ExerciseId) -> Res<Vec<IntervalPreview>> {
        with(&state, |a| ops::preview_intervals(a, id, Utc::now()))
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

    #[tauri::command]
    pub fn list_tags(state: State<'_>) -> Res<Vec<String>> {
        with(&state, |a| Ok(a.storage().list_tags()?))
    }
}

pub use handlers::*;

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use engram_core::{Confidence, Content, Response};
    use engram_storage::Storage;

    fn now() -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 18, 9, 0, 0).unwrap()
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
    fn info_reflects_storage() {
        let (app, _) = app_with_deck();
        let info = ops::app_info(&app).unwrap();
        assert_eq!(info.version, engram_core::VERSION);
        assert!(info.schema_version >= 2);
        assert_eq!(info.spaces, 1);
        assert_eq!(
            serde_json::to_value(info).unwrap(),
            serde_json::json!({ "version": engram_core::VERSION, "schemaVersion": 2, "spaces": 1 })
        );
    }

    #[test]
    fn study_flow_through_ops() {
        let (mut app, deck) = app_with_deck();
        let id = ops::add_exercise(&mut app, deck, &tf(), &["экзамен".into()]).unwrap();
        let listed = ops::list_exercises(&app, deck).unwrap();
        assert_eq!(listed[0].tags, ["экзамен"]);
        let queue = ops::today_queue(&app, now(), now() - chrono::Duration::hours(9)).unwrap();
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
            c::Issue::decl(&cfg),
            c::ExerciseKind::decl(&cfg),
            c::Response::decl(&cfg),
            c::Outcome::decl(&cfg),
            c::Verdict::decl(&cfg),
            c::Confidence::decl(&cfg),
            c::Rating::decl(&cfg),
            s::Answer::decl(&cfg),
            s::AnswerResult::decl(&cfg),
            s::TodaySummary::decl(&cfg),
            s::SpaceSummary::decl(&cfg),
            s::DeckSummary::decl(&cfg),
            s::FadingItem::decl(&cfg),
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
