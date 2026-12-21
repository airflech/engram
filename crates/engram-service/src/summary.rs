//! The Today screen: what is due, how long it takes, what is fading.

use crate::{Engram, Result};
use engram_core::{DeckId, ExerciseId, Ink, SpaceId};
use engram_scheduler::Scheduler;
use engram_storage::{Deck, Storage};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Recall probability below which an exercise counts as fading.
pub const FADING_BELOW: f64 = 0.7;
const FADING_SHOWN: usize = 5;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct TodaySummary {
    /// Reviews due plus new exercises available today.
    pub due_count: u32,
    pub new_count: u32,
    /// Estimated minutes for the whole queue, rounded up.
    pub minutes: u32,
    pub spaces: Vec<SpaceSummary>,
    /// Weakest due exercises, weakest first.
    pub fading: Vec<FadingItem>,
    pub goal: crate::Goal,
    /// Exercises forgotten in the last week and not recalled since.
    pub mistakes: u32,
    /// Every exercise as a stroke of the memory print, topic by topic in
    /// sidebar order.
    pub print: Vec<Mark>,
    /// Additions of AI programs that wait for the learner; not counted above.
    pub waiting: Waiting,
}

/// What waits for the learner to let it into the library.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Waiting {
    pub exercises: u32,
    /// Additions; one may bring a topic and no exercises.
    pub batches: u32,
}

impl Waiting {
    fn of(storage: &Storage) -> Result<Self> {
        let (exercises, batches) = storage.count_waiting()?;
        Ok(Self { exercises, batches })
    }
}

/// One exercise in the memory print.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Mark {
    pub exercise_id: ExerciseId,
    pub deck_id: DeckId,
    /// Recall probability now; `None` until the first review.
    pub retention: Option<f64>,
    pub created_at: Timestamp,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct SpaceSummary {
    pub id: SpaceId,
    pub name: String,
    /// Parents before children, in sidebar order.
    pub decks: Vec<DeckSummary>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DeckSummary {
    pub id: DeckId,
    pub parent_id: Option<DeckId>,
    pub name: String,
    pub depth: u32,
    /// Due reviews and available new exercises in this deck itself.
    pub due: u32,
    /// Exercises in this deck itself, not counting sub-decks.
    pub exercises: u32,
    /// Average recall now over this deck and its sub-decks; `None` until
    /// something in it has been reviewed.
    pub retention: Option<f64>,
    pub ink: Ink,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct FadingItem {
    pub exercise_id: ExerciseId,
    pub prompt: String,
    /// Deck names from the top, e.g. `["Биохимия", "Цикл Кребса"]`.
    pub path: Vec<String>,
    pub deck_id: DeckId,
    pub retention: f64,
    /// Whole days past due; 0 when due today.
    pub overdue_days: u32,
}

fn depth_of(id: DeckId, by_id: &HashMap<DeckId, &Deck>) -> u32 {
    let mut d = 0;
    let mut cur = by_id.get(&id).and_then(|x| x.parent_id);
    while let Some(p) = cur {
        d += 1;
        cur = by_id.get(&p).and_then(|x| x.parent_id);
    }
    d
}

pub(crate) fn path_of(id: DeckId, by_id: &HashMap<DeckId, &Deck>) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = Some(id);
    while let Some(c) = cur {
        let Some(deck) = by_id.get(&c) else { break };
        out.push(deck.name.clone());
        cur = deck.parent_id;
    }
    out.reverse();
    out
}

#[allow(clippy::cast_precision_loss)] // counts of exercises are far below 2^52
pub(crate) fn mean(values: &[f64]) -> Option<f64> {
    (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
}

/// Every exercise in sidebar order of its topic. Within a topic they stay in
/// the order they were added.
fn print_of(
    storage: &Storage,
    decks: &[Deck],
    recall: &HashMap<ExerciseId, f64>,
) -> Result<Vec<Mark>> {
    let place: HashMap<DeckId, usize> = decks.iter().enumerate().map(|(i, d)| (d.id, i)).collect();
    let mut print: Vec<Mark> = storage
        .exercise_origins()?
        .into_iter()
        .map(|(exercise_id, deck_id, created_at)| Mark {
            exercise_id,
            deck_id,
            retention: recall.get(&exercise_id).copied(),
            created_at,
        })
        .collect();
    print.sort_by_key(|m| place.get(&m.deck_id).copied());
    Ok(print)
}

pub(crate) fn build<S: Scheduler>(
    app: &Engram<S>,
    now: Timestamp,
    day_start: Timestamp,
) -> Result<TodaySummary> {
    let storage = app.storage();
    let queue = app.today_queue(now, day_start)?;
    let reviewed = storage.all_reviewed(None)?;
    let counts = storage.exercise_counts()?;

    let mut due_by_deck: HashMap<DeckId, u32> = HashMap::new();
    for item in &queue {
        *due_by_deck.entry(item.exercise.deck_id).or_default() += 1;
    }
    let mut recall_by_deck: HashMap<DeckId, Vec<f64>> = HashMap::new();
    let mut recall: HashMap<ExerciseId, f64> = HashMap::new();
    for r in &reviewed {
        let now_at = app.scheduler.retrievability(&r.state, now);
        recall.insert(r.exercise.id, now_at);
        recall_by_deck
            .entry(r.exercise.deck_id)
            .or_default()
            .push(now_at);
    }

    let mut all_decks: Vec<Deck> = Vec::new();
    let mut spaces = Vec::new();
    for space in storage.list_spaces()? {
        let decks = storage.list_decks(space.id)?;
        all_decks.extend(decks.iter().cloned());
        let by_id: HashMap<DeckId, &Deck> = decks.iter().map(|d| (d.id, d)).collect();
        let summaries = decks
            .iter()
            .map(|d| {
                let subtree = storage.deck_subtree(d.id)?;
                let recalls: Vec<f64> = subtree
                    .iter()
                    .filter_map(|id| recall_by_deck.get(id))
                    .flatten()
                    .copied()
                    .collect();
                Ok(DeckSummary {
                    id: d.id,
                    parent_id: d.parent_id,
                    name: d.name.clone(),
                    depth: depth_of(d.id, &by_id),
                    due: due_by_deck.get(&d.id).copied().unwrap_or(0),
                    exercises: counts.get(&d.id).copied().unwrap_or(0),
                    retention: mean(&recalls),
                    ink: d.ink,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        spaces.push(SpaceSummary {
            id: space.id,
            name: space.name,
            decks: summaries,
        });
    }

    let by_id: HashMap<DeckId, &Deck> = all_decks.iter().map(|d| (d.id, d)).collect();
    let mut fading: Vec<FadingItem> = queue
        .iter()
        .filter_map(|q| {
            q.retrievability
                .filter(|r| *r < FADING_BELOW)
                .map(|r| (q, r))
        })
        .map(|(q, r)| {
            let due = reviewed
                .iter()
                .find(|x| x.exercise.id == q.exercise.id)
                .map_or(now, |x| x.state.due);
            FadingItem {
                exercise_id: q.exercise.id,
                prompt: q.exercise.exercise.content.preview_text(),
                deck_id: q.exercise.deck_id,
                path: path_of(q.exercise.deck_id, &by_id),
                retention: r,
                overdue_days: u32::try_from(
                    due.duration_until(now).as_secs().div_euclid(86_400).max(0),
                )
                .unwrap_or(u32::MAX),
            }
        })
        .collect();
    fading.sort_by(|a, b| {
        a.retention
            .partial_cmp(&b.retention)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    fading.truncate(FADING_SHOWN);

    let new_count = u32::try_from(queue.iter().filter(|q| q.retrievability.is_none()).count())
        .unwrap_or(u32::MAX);
    let due_count = u32::try_from(queue.len()).unwrap_or(u32::MAX);
    let minutes = (due_count * app.settings.seconds_per_exercise).div_ceil(60);
    Ok(TodaySummary {
        due_count,
        new_count,
        minutes,
        spaces,
        fading,
        goal: app.goal(day_start)?,
        mistakes: u32::try_from(app.mistakes(day_start)?.len()).unwrap_or(u32::MAX),
        print: print_of(storage, &all_decks, &recall)?,
        waiting: Waiting::of(storage)?,
    })
}

#[cfg(test)]
mod tests {
    use crate::test_util::*;
    use crate::{Answer, Rating};
    use jiff::SignedDuration;

    #[test]
    fn empty_library_has_nothing_due() {
        let storage = engram_storage::Storage::open_in_memory().unwrap();
        let s = crate::Engram::new(storage)
            .today_summary(t0(), day_start())
            .unwrap();
        assert_eq!((s.due_count, s.new_count, s.minutes), (0, 0, 0));
        assert!(s.spaces.is_empty() && s.fading.is_empty());
    }

    #[test]
    fn summarizes_counts_time_tree_and_fading() {
        let (mut app, a, b) = app();
        let space = app.storage().list_spaces().unwrap()[0].id;
        let krebs = app
            .storage()
            .create_deck(space, Some(b), "Цикл Кребса")
            .unwrap()
            .id;
        let forgotten = app
            .storage_mut()
            .add_exercise(krebs, &card(1), &[])
            .unwrap();
        app.storage_mut().add_exercise(a, &card(2), &[]).unwrap();
        app.storage_mut().add_exercise(a, &card(3), &[]).unwrap();
        app.answer(
            forgotten,
            &Answer::SelfRated {
                rating: Rating::Hard,
            },
            0,
            t0() - SignedDuration::from_hours(24 * 40),
        )
        .unwrap();

        let s = app.today_summary(t0(), day_start()).unwrap();
        assert_eq!(s.due_count, 3);
        assert_eq!(s.new_count, 2);
        assert_eq!(s.minutes, 2, "3 × 25 s rounds up to 2 minutes");

        let decks = &s.spaces[0].decks;
        let names: Vec<_> = decks
            .iter()
            .map(|d| (d.name.as_str(), d.depth, d.due))
            .collect();
        assert_eq!(
            names,
            [
                ("Анатомия", 0, 2),
                ("Биохимия", 0, 0),
                ("Цикл Кребса", 1, 1)
            ]
        );
        assert!(
            decks[0].retention.is_none(),
            "nothing reviewed in Анатомия yet"
        );
        let counts: Vec<_> = decks.iter().map(|d| d.exercises).collect();
        assert_eq!(counts, [2, 0, 1]);
        let bio = decks[1].retention.unwrap();
        assert!(
            (bio - decks[2].retention.unwrap()).abs() < 1e-12,
            "parent averages its sub-decks"
        );

        let print: Vec<_> = s
            .print
            .iter()
            .map(|m| (m.deck_id, m.retention.is_some()))
            .collect();
        assert_eq!(
            print,
            [(a, false), (a, false), (krebs, true)],
            "topic by topic, not in the order added"
        );
        assert_eq!(s.print[2].exercise_id, forgotten);
        assert_eq!(s.print[2].retention, decks[2].retention);

        assert_eq!(s.fading.len(), 1);
        assert_eq!(s.fading[0].deck_id, krebs);
        let f = &s.fading[0];
        assert_eq!(f.exercise_id, forgotten);
        assert_eq!(f.path, ["Биохимия", "Цикл Кребса"]);
        assert_eq!(f.prompt, "вопрос 1");
        assert!(f.retention < super::FADING_BELOW);
        assert!(f.overdue_days > 0);
    }
}
