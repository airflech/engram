//! The learner's side: let waiting additions in or not, take back a batch.

use super::add::import;
use crate::summary::path_of;
use crate::{Engram, Result};
use engram_core::{BatchId, DeckId, Exercise};
use engram_scheduler::Scheduler;
use engram_storage::{Deck, Space, Storage, StorageError};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// A batch in the library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct BatchView {
    pub id: BatchId,
    /// What the program calls itself; empty if it did not say.
    pub client: String,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub created_at: Timestamp,
    /// Exercises of it still in the library.
    pub exercises: u32,
    /// Topics created for it that are still there.
    pub topics: u32,
    /// Where they are: the space, then topics from the top.
    pub places: Vec<Vec<String>>,
}

/// A batch the learner has not let in yet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct WaitingBatch {
    pub id: BatchId,
    pub client: String,
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub created_at: Timestamp,
    /// Where it goes: the space, then topics from the top.
    pub place: Vec<String>,
    /// How many topics at the end of `place` do not exist yet.
    pub new_topics: u32,
    /// Empty when the program only asked for a topic.
    pub exercises: Vec<Exercise>,
}

/// What taking a batch back removes, or removed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct UndoReport {
    pub exercises: u32,
    pub topics: u32,
    /// Exercises that stay because the learner answered or changed them.
    pub kept: u32,
}

/// Both ways to take a batch back, counted before the learner decides.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct UndoView {
    /// Leaving what the learner answered or changed.
    pub untouched: UndoReport,
    /// Everything, with the answers to it.
    pub everything: UndoReport,
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// Every topic with its space, to word where things are.
struct Places(Vec<(Space, Vec<Deck>)>);

impl Places {
    fn load(storage: &Storage) -> engram_storage::Result<Self> {
        storage
            .list_spaces()?
            .into_iter()
            .map(|s| {
                let decks = storage.list_decks(s.id)?;
                Ok((s, decks))
            })
            .collect::<engram_storage::Result<_>>()
            .map(Self)
    }

    fn of(&self, id: DeckId) -> Vec<String> {
        self.0
            .iter()
            .find(|(_, decks)| decks.iter().any(|d| d.id == id))
            .map(|(space, decks)| {
                let by_id: HashMap<DeckId, &Deck> = decks.iter().map(|d| (d.id, d)).collect();
                let mut path = vec![space.name.clone()];
                path.extend(path_of(id, &by_id));
                path
            })
            .unwrap_or_default()
    }
}

fn take_back(
    storage: &Storage,
    id: BatchId,
    everything: bool,
) -> engram_storage::Result<UndoReport> {
    let contents = storage.batch_contents(id)?;
    let mut report = UndoReport::default();
    for (exercise, _, touched) in contents.exercises {
        if touched && !everything {
            report.kept += 1;
        } else {
            storage.delete_exercise(exercise)?;
            report.exercises += 1;
        }
    }
    for (deck, changed) in contents.decks {
        // A topic with anything else in it stays in either case.
        if (!changed || everything) && storage.delete_deck_if_empty(deck)? {
            report.topics += 1;
        }
    }
    storage.clean_after_batch(id)?;
    storage.delete_batch(id)?;
    Ok(report)
}

impl<S: Scheduler> Engram<S> {
    /// Batches with anything left in the library, newest first.
    pub fn mcp_batches(&self) -> Result<Vec<BatchView>> {
        let storage = self.storage();
        let places = Places::load(storage)?;
        let mut out = Vec::new();
        for batch in storage.list_batches()? {
            let contents = storage.batch_contents(batch.id)?;
            if contents.exercises.is_empty() && contents.decks.is_empty() {
                continue;
            }
            let mut seen = HashSet::new();
            let mut decks: Vec<DeckId> = contents
                .exercises
                .iter()
                .map(|x| x.1)
                .filter(|d| seen.insert(*d))
                .collect();
            if decks.is_empty() {
                decks.extend(contents.decks.first().map(|d| d.0));
            }
            out.push(BatchView {
                id: batch.id,
                client: batch.client,
                created_at: batch.created_at,
                exercises: count(contents.exercises.len()),
                topics: count(contents.decks.len()),
                places: decks.into_iter().map(|d| places.of(d)).collect(),
            });
        }
        Ok(out)
    }

    /// What [`Self::undo_mcp_batch`] would do now. Changes nothing.
    pub fn preview_mcp_undo(&mut self, id: BatchId) -> Result<UndoView> {
        let mut dry = |everything| {
            let mut result = Err(StorageError::NotFound("batch"));
            // Do it for real and roll back, so the numbers cannot differ.
            let _ = self.storage_mut().atomically(|s| {
                result = take_back(s, id, everything);
                Err::<(), _>(StorageError::Invalid("a preview"))
            });
            result
        };
        Ok(UndoView {
            untouched: dry(false)?,
            everything: dry(true)?,
        })
    }

    /// Take a batch back: its exercises, the topics created for it unless
    /// something else is in them, and its pictures. What the learner has
    /// answered or changed stays unless they want `everything` gone.
    pub fn undo_mcp_batch(&mut self, id: BatchId, everything: bool) -> Result<UndoReport> {
        Ok(self
            .storage_mut()
            .atomically(|s| take_back(s, id, everything))?)
    }

    /// Batches that wait for the learner, oldest first.
    pub fn mcp_waiting(&self) -> Result<Vec<WaitingBatch>> {
        let storage = self.storage();
        let places = Places::load(storage)?;
        let mut out = Vec::new();
        for batch in storage.list_batches()?.into_iter().rev() {
            let Some(waiting) = storage.get_waiting(batch.id)? else {
                continue;
            };
            let mut place = match waiting.deck {
                Some(d) => places.of(d),
                None => places
                    .0
                    .iter()
                    .find(|(s, _)| s.id == waiting.space)
                    .map(|(s, _)| vec![s.name.clone()])
                    .unwrap_or_default(),
            };
            let mut at = waiting.deck;
            let mut new_topics = 0;
            for name in &waiting.path {
                if new_topics == 0 {
                    at = crate::packs::child_named(storage, waiting.space, at, name)?;
                }
                if at.is_none() {
                    new_topics += 1;
                }
                place.push(name.clone());
            }
            out.push(WaitingBatch {
                id: batch.id,
                client: batch.client,
                created_at: batch.created_at,
                place,
                new_topics,
                exercises: waiting.exercises.into_iter().map(|x| x.exercise).collect(),
            });
        }
        Ok(out)
    }

    /// Let a waiting batch in, except the exercises at positions `without`.
    /// Returns how many exercises entered the library.
    pub fn accept_mcp_batch(&mut self, id: BatchId, without: &[usize]) -> Result<u32> {
        Ok(self.storage_mut().atomically(|s| {
            let mut waiting = s
                .get_waiting(id)?
                .ok_or(StorageError::NotFound("waiting batch"))?;
            let topic_only = waiting.exercises.is_empty();
            let mut position = 0;
            waiting.exercises.retain(|_| {
                position += 1;
                !without.contains(&(position - 1))
            });
            if waiting.exercises.is_empty() && !topic_only {
                return Err(StorageError::Invalid("no exercises chosen"));
            }
            s.delete_waiting(id)?;
            let added = import(s, id, &waiting, &HashMap::new())?;
            // Pictures of the exercises left out.
            s.clean_after_batch(id)?;
            Ok(added.exercises)
        })?)
    }

    /// Throw a waiting batch away.
    pub fn discard_mcp_batch(&mut self, id: BatchId) -> Result<()> {
        Ok(self.storage_mut().atomically(|s| {
            s.get_waiting(id)?
                .ok_or(StorageError::NotFound("waiting batch"))?;
            s.delete_waiting(id)?;
            s.clean_after_batch(id)?;
            s.delete_batch(id)
        })?)
    }
}
