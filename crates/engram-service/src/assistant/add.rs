//! What a program can add: topics and exercises, never anything else.

use super::{AssistantError, AssistantResult, Scope};
use crate::packs::{child_named, with_pictures, Importer};
use crate::Engram;
use engram_core::pack::{self, CheckedDeck};
use engram_core::{BatchId, DeckId, SpaceId};
use engram_scheduler::Scheduler;
use engram_storage::{Storage, StorageError, Waiting};
use jiff::{SignedDuration, Timestamp};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;

/// Limits on one addition and on a day. Text from a model is untrusted:
/// these keep a mistake or a hostile document from flooding the library.
pub mod limits {
    pub const EXERCISES: usize = 100;
    pub const EXERCISES_A_DAY: u32 = 1_000;
    pub const ADDITIONS_A_DAY: u32 = 200;
    /// Characters in one piece of text.
    pub const TEXT: usize = 10_000;
    /// Options, pairs, items and so on in one exercise.
    pub const PARTS: usize = 50;
    pub const TAGS: usize = 20;
    /// Characters in a topic name or a tag.
    pub const NAME: usize = 120;
    /// Topics created one inside another.
    pub const DEPTH: usize = 6;
    pub const PICTURES: usize = 5;
    pub const PICTURE_BYTES: usize = 1024 * 1024;
    /// Characters kept of what the program calls itself.
    pub const CLIENT: usize = 60;
}

/// Where an addition goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AddTarget {
    Topic(DeckId),
    /// The top level of a space; needs topic names in [`Addition::path`].
    Space(SpaceId),
}

/// A picture sent along; exercises refer to it by `name`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewPicture {
    pub name: String,
    pub bytes: Vec<u8>,
}

/// Exercises to add to one topic. With no exercises it creates the topic.
#[derive(Debug, Clone, PartialEq)]
pub struct Addition {
    /// What the program calls itself.
    pub client: String,
    pub target: AddTarget,
    /// Names of topics below the target, created unless they exist.
    pub path: Vec<String>,
    /// Exercises as in a pack.
    pub exercises: Vec<Value>,
    pub pictures: Vec<NewPicture>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AddStatus {
    /// In the library.
    Added,
    /// Waits for the learner's approval.
    WaitingForApproval,
    /// Everything was there already.
    AlreadyThere,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Added {
    pub status: AddStatus,
    /// The topic it went to; absent while it waits.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub topic_id: Option<DeckId>,
    pub exercises: u32,
    /// Exercises left out because the topic has the same ones.
    pub duplicates: u32,
    pub topics_created: u32,
}

fn invalid(message: impl Into<String>) -> AssistantError {
    AssistantError::Invalid(message.into())
}

/// One line without control characters, or nothing if it is blank.
fn clean_line(text: &str, max: usize) -> Option<String> {
    let line: String = text
        .chars()
        .filter(|c| !c.is_control())
        .take(max)
        .collect::<String>()
        .trim()
        .to_owned();
    (!line.is_empty()).then_some(line)
}

fn check_path(path: &[String]) -> AssistantResult<Vec<String>> {
    if path.len() > limits::DEPTH {
        return Err(invalid(format!(
            "at most {} topics can be nested in one addition",
            limits::DEPTH
        )));
    }
    path.iter()
        .map(|name| {
            if name.chars().count() > limits::NAME {
                return Err(invalid(format!(
                    "a topic name is longer than {} characters",
                    limits::NAME
                )));
            }
            clean_line(name, limits::NAME).ok_or_else(|| invalid("a topic name is empty"))
        })
        .collect()
}

/// Sizes first, before anything is parsed further.
fn check_size(value: &Value, field: &str) -> Result<(), String> {
    match value {
        Value::String(s) if s.chars().count() > limits::TEXT => Err(format!(
            "“{field}” is longer than {} characters",
            limits::TEXT
        )),
        Value::Array(items) => {
            let (max, what) = if field == "tags" {
                (limits::TAGS, "tags")
            } else {
                (limits::PARTS, "items")
            };
            if items.len() > max {
                return Err(format!("“{field}” has more than {max} {what}"));
            }
            if field == "tags" {
                let long = |t: &Value| t.as_str().is_some_and(|t| t.chars().count() > limits::NAME);
                if items.iter().any(long) {
                    return Err(format!("a tag is longer than {} characters", limits::NAME));
                }
            }
            items.iter().try_for_each(|x| check_size(x, field))
        }
        Value::Object(map) => map.iter().try_for_each(|(k, x)| check_size(x, k)),
        _ => Ok(()),
    }
}

fn check_pictures(pictures: Vec<NewPicture>) -> AssistantResult<HashMap<String, Vec<u8>>> {
    if pictures.len() > limits::PICTURES {
        return Err(invalid(format!(
            "at most {} pictures can be sent at once",
            limits::PICTURES
        )));
    }
    let mut out = HashMap::new();
    for p in pictures {
        if p.bytes.len() > limits::PICTURE_BYTES {
            return Err(invalid("a picture is larger than 1 MB"));
        }
        if engram_core::MediaType::sniff(&p.bytes).is_none() {
            return Err(invalid(
                "a picture is not a PNG, JPEG, WebP or GIF file encoded in base64",
            ));
        }
        out.insert(
            p.name.trim().trim_start_matches("media/").to_owned(),
            p.bytes,
        );
    }
    Ok(out)
}

/// `leaf` inside the topics named in `path`.
pub(super) fn nested(path: &[String], leaf: CheckedDeck) -> CheckedDeck {
    let mut deck = leaf;
    for (i, name) in path.iter().enumerate().rev() {
        deck.name.clone_from(name);
        if i > 0 {
            deck = CheckedDeck {
                name: String::new(),
                exercises: Vec::new(),
                rejected: 0,
                decks: vec![deck],
            };
        }
    }
    deck
}

/// The topic at the end of `path`, if all of it exists.
fn find(
    storage: &Storage,
    space: SpaceId,
    start: Option<DeckId>,
    path: &[String],
) -> engram_storage::Result<Option<DeckId>> {
    let mut at = start;
    for name in path {
        at = child_named(storage, space, at, name)?;
        if at.is_none() {
            return Ok(None);
        }
    }
    Ok(at)
}

/// Put checked exercises into the library as part of `batch`.
pub(super) fn import(
    storage: &mut Storage,
    batch: BatchId,
    waiting: &Waiting,
    media: &HashMap<String, Vec<u8>>,
) -> engram_storage::Result<Added> {
    let leaf = CheckedDeck {
        name: String::new(),
        exercises: waiting.exercises.clone(),
        rejected: 0,
        decks: Vec::new(),
    };
    let mut importer = Importer::new(storage, media, waiting.space);
    if waiting.path.is_empty() {
        let deck = waiting.deck.ok_or(StorageError::NotFound("deck"))?;
        importer.fill(deck, &leaf)?;
    } else {
        importer.deck(waiting.deck, &nested(&waiting.path, leaf))?;
    }
    let (report, exercises, decks, pictures) = (
        importer.report,
        importer.exercises,
        importer.decks,
        importer.pictures,
    );
    storage.assign_batch(batch, &exercises, &decks)?;
    for name in &pictures {
        storage.assign_batch_media(batch, name)?;
    }
    let nothing = exercises.is_empty() && decks.is_empty();
    if nothing {
        storage.clean_after_batch(batch)?;
        storage.delete_batch(batch)?;
    }
    Ok(Added {
        status: if nothing {
            AddStatus::AlreadyThere
        } else {
            AddStatus::Added
        },
        topic_id: find(storage, waiting.space, waiting.deck, &waiting.path)?,
        exercises: report.exercises_added,
        duplicates: report.duplicates,
        topics_created: report.decks_created,
    })
}

/// Keep checked exercises aside until the learner lets them in.
fn wait(
    storage: &mut Storage,
    batch: BatchId,
    mut waiting: Waiting,
    media: &HashMap<String, Vec<u8>>,
) -> engram_storage::Result<Added> {
    let mut importer = Importer::new(storage, media, waiting.space);
    for px in &mut waiting.exercises {
        px.exercise = importer.with_stored_pictures(&px.exercise)?;
    }
    let pictures = importer.pictures;
    for name in &pictures {
        storage.assign_batch_media(batch, name)?;
    }
    storage.put_waiting(batch, &waiting)?;
    Ok(Added {
        status: AddStatus::WaitingForApproval,
        topic_id: None,
        exercises: u32::try_from(waiting.exercises.len()).unwrap_or(u32::MAX),
        duplicates: 0,
        topics_created: 0,
    })
}

impl<S: Scheduler> Engram<S> {
    /// Add topics and exercises as one batch, all or nothing: with one bad
    /// exercise nothing is added, so that the corrected addition is again a
    /// single batch.
    pub fn assistant_add(&mut self, addition: Addition, now: Timestamp) -> AssistantResult<Added> {
        self.storage_mut().write(|storage| {
            let scope = Scope::open(storage)?;
            let (space, deck, name) = match addition.target {
                AddTarget::Topic(id) => {
                    let (space, deck) = scope.deck(id)?;
                    (space.id, Some(id), deck.name.clone())
                }
                AddTarget::Space(_) if scope.limited => return Err(AssistantError::TopLevelClosed),
                AddTarget::Space(id) => {
                    let (space, _) = scope
                        .spaces
                        .iter()
                        .find(|(s, _)| s.id == id)
                        .ok_or(AssistantError::NoSpace)?;
                    (space.id, None, space.name.clone())
                }
            };
            let path = check_path(&addition.path)?;
            if deck.is_none() && path.is_empty() {
                return Err(invalid("name a topic: a space holds topics, not exercises"));
            }
            if path.is_empty() && addition.exercises.is_empty() {
                return Err(invalid("the list of exercises is empty"));
            }
            if addition.exercises.len() > limits::EXERCISES {
                return Err(invalid(format!(
                    "at most {} exercises can be added at once; split them into several additions",
                    limits::EXERCISES
                )));
            }
            for (i, e) in addition.exercises.iter().enumerate() {
                check_size(e, "exercise")
                    .map_err(|m| invalid(format!("exercise {}: {m}", i + 1)))?;
            }
            let media = check_pictures(addition.pictures)?;
            let file = with_pictures(
                pack::read_value(&json!({
                    "title": name,
                    "decks": [{
                        "name": path.last().unwrap_or(&name),
                        "exercises": addition.exercises,
                    }],
                }))?,
                media,
            );
            if !file.checked.issues.is_empty() {
                return Err(AssistantError::Exercises(file.checked.issues));
            }
            let waiting = Waiting {
                space,
                deck,
                exercises: file
                    .checked
                    .decks
                    .into_iter()
                    .flat_map(|d| d.exercises)
                    .collect(),
                path,
            };
            if waiting.exercises.is_empty() {
                // Only a topic is asked for: nothing to do if it is there.
                if let Some(id) = find(storage, space, deck, &waiting.path)? {
                    return Ok(Added {
                        status: AddStatus::AlreadyThere,
                        topic_id: Some(id),
                        exercises: 0,
                        duplicates: 0,
                        topics_created: 0,
                    });
                }
            }

            let count = u32::try_from(waiting.exercises.len()).unwrap_or(u32::MAX);
            let (batches, today) = storage.batches_since(now - SignedDuration::from_hours(24))?;
            if batches >= limits::ADDITIONS_A_DAY
                || today.saturating_add(count) > limits::EXERCISES_A_DAY
            {
                return Err(AssistantError::DayLimit);
            }
            let client = clean_line(&addition.client, limits::CLIENT).unwrap_or_default();
            let batch = storage.create_batch(&client, count, now)?;
            Ok(if scope.review_first {
                wait(storage, batch, waiting, &file.media)?
            } else {
                import(storage, batch, &waiting, &file.media)?
            })
        })
    }
}
