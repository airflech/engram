//! What AI programs may do with the library, over MCP or otherwise.
//!
//! Every rule the learner relies on lives here, not in the protocol layer:
//! nothing works until the learner turns access on; a program sees only the
//! topics shared with it, and cannot tell a topic it may not see from one
//! that does not exist; it adds, but never deletes, edits or answers; and
//! everything it adds passes the same checks as an import and can be taken
//! back as one batch.

mod add;
mod batches;
mod read;

pub use add::{limits, AddStatus, AddTarget, Added, Addition, NewPicture};
pub use batches::{BatchView, UndoReport, UndoView, WaitingBatch};
pub use read::{Found, Search, SearchResult, SharedSpace, SharedTopic, Topics, Weak, WeakTopic};

use crate::{Engram, Result, ServiceError};
use engram_core::pack::{PackError, PackIssue};
use engram_core::DeckId;
use engram_scheduler::Scheduler;
use engram_storage::{Deck, Space, Storage, StorageError};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

const KEY: &str = "mcp";

/// What the learner allows AI programs.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct McpAccess {
    /// Off until the learner turns it on.
    pub enabled: bool,
    /// Additions wait for the learner before they enter the library.
    pub review_first: bool,
    /// The topics a program works with, each with its subtopics; `None` for
    /// the whole library.
    pub topics: Option<Vec<DeckId>>,
}

/// The part of [`McpAccess`] kept as a setting. The topics are rows of their
/// own, so that they go away together with the topic.
#[derive(Serialize, Deserialize)]
struct Saved {
    enabled: bool,
    review_first: bool,
    chosen_only: bool,
}

/// Why a program did not get what it asked for, worded for the model: it is
/// the one who reads this and tells the learner.
#[derive(Debug, thiserror::Error)]
pub enum AssistantError {
    #[error(
        "Access to Engram is switched off. Ask the user to open Engram, go to Settings → \
         “Connect an AI program” («Настройки» → «Подключить ИИ-программу») and switch it on."
    )]
    Off,
    /// Never says whether the topic exists.
    #[error(
        "There is no such topic, or the user has not shared it with AI programs. \
         Call list_topics to see what is available."
    )]
    NoTopic,
    #[error("There is no such space. Call list_topics to see what is available.")]
    NoSpace,
    #[error(
        "The user shares only chosen topics, so new topics can be added only inside one of them. \
         Pass the topic_id of a shared topic instead of a space_id."
    )]
    TopLevelClosed,
    #[error("Nothing was added: {0}")]
    Invalid(String),
    #[error("Nothing was added. Fix these problems and send the whole addition again:\n{}", list(.0))]
    Exercises(Vec<PackIssue>),
    #[error(
        "Nothing was added: AI programs can add at most {} exercises in {} additions in 24 hours. \
         Tell the user and try again later.",
        limits::EXERCISES_A_DAY,
        limits::ADDITIONS_A_DAY
    )]
    DayLimit,
    #[error("{}", library_problem(.0))]
    Library(#[from] ServiceError),
}

impl From<StorageError> for AssistantError {
    fn from(e: StorageError) -> Self {
        Self::Library(e.into())
    }
}

impl From<PackError> for AssistantError {
    fn from(e: PackError) -> Self {
        Self::Invalid(e.to_string())
    }
}

/// Most problems listed in one answer.
const ISSUES_SHOWN: usize = 30;

fn list(issues: &[PackIssue]) -> String {
    let mut out: Vec<String> = issues
        .iter()
        .take(ISSUES_SHOWN)
        .map(|i| {
            if i.path.is_empty() {
                format!("- {}: {}", i.at, i.message)
            } else {
                format!("- {}, {}: {}", i.at, i.path, i.message)
            }
        })
        .collect();
    if issues.len() > ISSUES_SHOWN {
        out.push(format!("- and {} more", issues.len() - ISSUES_SHOWN));
    }
    out.join("\n")
}

/// Details of a failure may name things the program must not see, so only
/// the two cases the user can act on are told apart.
fn library_problem(e: &ServiceError) -> &'static str {
    match e {
        ServiceError::Storage(StorageError::SchemaTooOld { .. }) => {
            "Engram was updated but not started since. Ask the user to open Engram once, then try again."
        }
        ServiceError::Storage(StorageError::SchemaTooNew { .. }) => {
            "Engram was updated while this program was running. Ask the user to restart this AI program."
        }
        _ => "Engram could not open or change its library. Ask the user to check that Engram itself opens.",
    }
}

pub type AssistantResult<T> = std::result::Result<T, AssistantError>;

fn load(storage: &Storage) -> engram_storage::Result<McpAccess> {
    let Some(saved) = storage.setting::<Saved>(KEY)? else {
        return Ok(McpAccess::default());
    };
    Ok(McpAccess {
        enabled: saved.enabled,
        review_first: saved.review_first,
        topics: saved
            .chosen_only
            .then(|| storage.shared_decks())
            .transpose()?,
    })
}

/// The library as a program may see it. Built anew for every call.
struct Scope {
    spaces: Vec<(Space, Vec<Deck>)>,
    limited: bool,
    review_first: bool,
}

impl Scope {
    /// Fails unless access is on.
    fn open(storage: &Storage) -> AssistantResult<Self> {
        let access = load(storage)?;
        if !access.enabled {
            return Err(AssistantError::Off);
        }
        let limited = access.topics.is_some();
        let visible: Option<HashSet<DeckId>> = access
            .topics
            .map(|chosen| -> engram_storage::Result<_> {
                let mut all = HashSet::new();
                for id in chosen {
                    all.extend(storage.deck_subtree(id)?);
                }
                Ok(all)
            })
            .transpose()?;
        let mut spaces = Vec::new();
        for space in storage.list_spaces()? {
            let mut decks = storage.list_decks(space.id)?;
            if let Some(visible) = &visible {
                decks.retain(|d| visible.contains(&d.id));
                if decks.is_empty() {
                    continue;
                }
                for d in &mut decks {
                    // The topics above a shared one are not shared.
                    d.parent_id = d.parent_id.filter(|p| visible.contains(p));
                }
            }
            spaces.push((space, decks));
        }
        Ok(Self {
            spaces,
            limited,
            review_first: access.review_first,
        })
    }

    fn deck(&self, id: DeckId) -> AssistantResult<(&Space, &Deck)> {
        self.spaces
            .iter()
            .find_map(|(s, decks)| decks.iter().find(|d| d.id == id).map(|d| (s, d)))
            .ok_or(AssistantError::NoTopic)
    }

    fn decks(&self) -> impl Iterator<Item = &Deck> {
        self.spaces.iter().flat_map(|(_, decks)| decks)
    }

    /// Ids to look into: a topic with its subtopics, or everything visible.
    fn ids(&self, storage: &Storage, topic: Option<DeckId>) -> AssistantResult<Vec<DeckId>> {
        match topic {
            Some(id) => {
                self.deck(id)?;
                Ok(storage.deck_subtree(id)?)
            }
            None => Ok(self.decks().map(|d| d.id).collect()),
        }
    }

    /// Name of the space and of the topics down to this one, visible ones only.
    fn path(&self, id: DeckId) -> String {
        let Ok((space, _)) = self.deck(id) else {
            return String::new();
        };
        let by_id = self.decks().map(|d| (d.id, d)).collect();
        let mut names = vec![space.name.clone()];
        names.extend(crate::summary::path_of(id, &by_id));
        names.join(" › ")
    }
}

impl<S: Scheduler> Engram<S> {
    /// What the learner allows AI programs; nothing until they turn it on.
    pub fn mcp_access(&self) -> Result<McpAccess> {
        Ok(load(self.storage())?)
    }

    pub fn set_mcp_access(&mut self, access: &McpAccess) -> Result<()> {
        Ok(self.storage_mut().atomically(|s| {
            // Without a choice the earlier one is kept for when it is back.
            if let Some(topics) = &access.topics {
                s.set_shared_decks(topics)?;
            }
            s.set_setting(
                KEY,
                &Saved {
                    enabled: access.enabled,
                    review_first: access.review_first,
                    chosen_only: access.topics.is_some(),
                },
            )
        })?)
    }

    /// After a backup took the place of the library: an old copy must not
    /// open more than the learner allows now. If it differs from `before`,
    /// or names topics by ids that may mean others there, access goes off.
    pub fn recheck_mcp_access(&mut self, before: &McpAccess) -> Result<()> {
        let restored = self.mcp_access()?;
        if restored.enabled && (restored != *before || restored.topics.is_some()) {
            self.set_mcp_access(&McpAccess {
                enabled: false,
                ..restored
            })?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
