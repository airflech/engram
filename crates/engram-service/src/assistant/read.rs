//! What a program can see: topics, exercises, weak spots.

use super::{AssistantResult, Scope};
use crate::summary::{mean, FADING_BELOW};
use crate::Engram;
use engram_core::{normalize, DeckId, Exercise, ExerciseId, SpaceId};
use engram_scheduler::Scheduler;
use engram_storage::StoredExercise;
use jiff::Timestamp;
use serde::Serialize;
use std::collections::HashMap;

/// Most topics and exercises in one answer, and the size after which an
/// answer is cut: more would only drown a model.
const TOPICS_SHOWN: usize = 1_000;
pub(super) const ITEMS_SHOWN: usize = 50;
const ITEMS_DEFAULT: usize = 20;
const BYTES_SHOWN: usize = 60_000;
const WEAK_TOPICS_SHOWN: usize = 10;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Topics {
    pub spaces: Vec<SharedSpace>,
    /// The learner shares chosen topics only.
    pub limited_to_chosen_topics: bool,
    /// Additions wait for the learner's approval.
    pub additions_wait_for_approval: bool,
    #[serde(skip_serializing_if = "is_zero")]
    pub topics_not_shown: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SharedSpace {
    pub space_id: SpaceId,
    pub name: String,
    pub topics: Vec<SharedTopic>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SharedTopic {
    pub topic_id: DeckId,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_topic_id: Option<DeckId>,
    pub name: String,
    /// Exercises in the topic itself, not counting subtopics.
    pub exercises: u32,
}

/// What to look for.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Search {
    /// Words that must all occur; empty for every exercise.
    pub query: String,
    pub topic: Option<DeckId>,
    pub offset: usize,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SearchResult {
    /// Exercises that match, shown or not.
    pub total: usize,
    pub exercises: Vec<Found>,
    /// Where the next page starts, if there is one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_offset: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Found {
    pub exercise_id: ExerciseId,
    pub topic_id: DeckId,
    pub topic: String,
    /// Chance to recall it now, in percent; absent until the first review.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recall_percent: Option<u8>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// Absent when it is too long to show.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exercise: Option<Exercise>,
}

/// What is being forgotten.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Weak {
    /// Exercises with less than a 70% chance to be recalled.
    pub total: usize,
    /// The weakest first.
    pub exercises: Vec<Found>,
    /// Topics with such exercises, the most first.
    pub topics: Vec<WeakTopic>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WeakTopic {
    pub topic_id: DeckId,
    pub topic: String,
    pub fading_exercises: usize,
    /// Average over the exercises of this topic reviewed so far.
    pub recall_percent: u8,
}

#[allow(clippy::trivially_copy_pass_by_ref)] // The signature serde asks for.
const fn is_zero(n: &usize) -> bool {
    *n == 0
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // 0 to 100.
fn percent(recall: f64) -> u8 {
    (recall.clamp(0.0, 1.0) * 100.0).round() as u8
}

/// Everything a learner can read in an exercise, in one line for searching.
fn text_of(e: &StoredExercise) -> String {
    fn walk(v: &serde_json::Value, out: &mut String) {
        match v {
            serde_json::Value::String(s) => {
                out.push_str(s);
                out.push(' ');
            }
            serde_json::Value::Array(items) => items.iter().for_each(|x| walk(x, out)),
            serde_json::Value::Object(map) => map
                .iter()
                .filter(|(k, _)| k.as_str() != "kind")
                .for_each(|(_, x)| walk(x, out)),
            _ => {}
        }
    }
    let mut out = e.tags.join(" ");
    out.push(' ');
    walk(
        &serde_json::to_value(&e.exercise).unwrap_or_default(),
        &mut out,
    );
    normalize(&out)
}

fn found(scope: &Scope, e: StoredExercise, recall: Option<f64>) -> Found {
    Found {
        exercise_id: e.id,
        topic_id: e.deck_id,
        topic: scope.path(e.deck_id),
        recall_percent: recall.map(percent),
        tags: e.tags,
        exercise: Some(e.exercise),
    }
}

/// As many items as fit an answer; one too long by itself is only named.
fn fitting(items: impl Iterator<Item = Found>) -> Vec<Found> {
    let mut out = Vec::new();
    let mut bytes = 0;
    for mut item in items {
        let size = |f: &Found| serde_json::to_string(f).map_or(0, |s| s.len());
        if size(&item) > BYTES_SHOWN / 2 {
            item.exercise = None;
            item.tags.clear();
        }
        bytes += size(&item);
        if bytes > BYTES_SHOWN && !out.is_empty() {
            break;
        }
        out.push(item);
    }
    out
}

impl<S: Scheduler> Engram<S> {
    /// Fails unless the learner turned access on.
    pub fn assistant_gate(&self) -> AssistantResult<()> {
        self.storage().read(|s| Scope::open(s).map(|_| ()))
    }

    /// Spaces and topics the program may see.
    pub fn assistant_topics(&self) -> AssistantResult<Topics> {
        self.storage().read(|storage| {
            let scope = Scope::open(storage)?;
            let counts = storage.exercise_counts()?;
            let mut left = TOPICS_SHOWN;
            let spaces = scope
                .spaces
                .iter()
                .map(|(space, decks)| {
                    let topics: Vec<SharedTopic> = decks
                        .iter()
                        .take(left)
                        .map(|d| SharedTopic {
                            topic_id: d.id,
                            parent_topic_id: d.parent_id,
                            name: d.name.clone(),
                            exercises: counts.get(&d.id).copied().unwrap_or(0),
                        })
                        .collect();
                    left -= topics.len();
                    SharedSpace {
                        space_id: space.id,
                        name: space.name.clone(),
                        topics,
                    }
                })
                .collect();
            Ok(Topics {
                spaces,
                limited_to_chosen_topics: scope.limited,
                additions_wait_for_approval: scope.review_first,
                topics_not_shown: scope.decks().count().saturating_sub(TOPICS_SHOWN),
            })
        })
    }

    /// Recall now of every reviewed exercise in `decks`.
    fn recall_in(
        &self,
        decks: &[DeckId],
        now: Timestamp,
    ) -> AssistantResult<Vec<(StoredExercise, f64)>> {
        Ok(self
            .storage()
            .all_reviewed(Some(decks))?
            .into_iter()
            .map(|d| {
                let recall = self.scheduler.retrievability(&d.state, now);
                (d.exercise, recall)
            })
            .collect())
    }

    /// Exercises of visible topics that contain every word of the query.
    pub fn assistant_search(
        &self,
        search: &Search,
        now: Timestamp,
    ) -> AssistantResult<SearchResult> {
        self.storage().read(|storage| {
            let scope = Scope::open(storage)?;
            let decks = scope.ids(storage, search.topic)?;
            let query = normalize(&search.query);
            let words: Vec<&str> = query.split_whitespace().collect();
            let mut matching = Vec::new();
            for deck in &decks {
                matching.extend(storage.list_exercises(*deck)?.into_iter().filter(|e| {
                    if words.is_empty() {
                        // Nothing asked, not something without a single letter.
                        return search.query.trim().is_empty();
                    }
                    let text = text_of(e);
                    words.iter().all(|w| text.contains(w))
                }));
            }
            let recall: HashMap<ExerciseId, f64> = self
                .recall_in(&decks, now)?
                .into_iter()
                .map(|(e, r)| (e.id, r))
                .collect();
            let total = matching.len();
            let limit = search.limit.unwrap_or(ITEMS_DEFAULT).clamp(1, ITEMS_SHOWN);
            let exercises = fitting(matching.into_iter().skip(search.offset).take(limit).map(
                |e| {
                    let r = recall.get(&e.id).copied();
                    found(&scope, e, r)
                },
            ));
            let next = search.offset.saturating_add(exercises.len());
            Ok(SearchResult {
                total,
                next_offset: (next < total && !exercises.is_empty()).then_some(next),
                exercises,
            })
        })
    }

    /// What is being forgotten in visible topics, due or not.
    pub fn assistant_weak(
        &self,
        topic: Option<DeckId>,
        limit: Option<usize>,
        now: Timestamp,
    ) -> AssistantResult<Weak> {
        self.storage().read(|storage| {
            let scope = Scope::open(storage)?;
            let decks = scope.ids(storage, topic)?;
            let reviewed = self.recall_in(&decks, now)?;

            let mut by_topic: HashMap<DeckId, Vec<f64>> = HashMap::new();
            for (e, r) in &reviewed {
                by_topic.entry(e.deck_id).or_default().push(*r);
            }
            let mut topics: Vec<WeakTopic> = by_topic
                .into_iter()
                .map(|(id, recalls)| WeakTopic {
                    topic_id: id,
                    topic: scope.path(id),
                    fading_exercises: recalls.iter().filter(|r| **r < FADING_BELOW).count(),
                    recall_percent: percent(mean(&recalls).unwrap_or(1.0)),
                })
                .filter(|t| t.fading_exercises > 0)
                .collect();
            topics.sort_by_key(|t| (std::cmp::Reverse(t.fading_exercises), t.topic_id));
            topics.truncate(WEAK_TOPICS_SHOWN);

            let mut fading: Vec<(StoredExercise, f64)> = reviewed
                .into_iter()
                .filter(|(_, r)| *r < FADING_BELOW)
                .collect();
            fading.sort_by(|a, b| a.1.total_cmp(&b.1));
            let total = fading.len();
            let limit = limit.unwrap_or(ITEMS_DEFAULT).clamp(1, ITEMS_SHOWN);
            let exercises = fitting(
                fading
                    .into_iter()
                    .take(limit)
                    .map(|(e, r)| found(&scope, e, Some(r))),
            );
            Ok(Weak {
                total,
                exercises,
                topics,
            })
        })
    }
}
