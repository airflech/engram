//! Building and ordering the review queue.

use engram_core::DeckId;
use engram_storage::StoredExercise;
use std::collections::VecDeque;

/// One exercise in a session queue.
#[derive(Debug, Clone, PartialEq)]
pub struct QueueItem {
    pub exercise: StoredExercise,
    /// Recall probability now; `None` for new material.
    pub retrievability: Option<f64>,
}

/// Reorder so consecutive items come from different decks where possible,
/// keeping the relative priority within each deck.
///
/// Interleaving topics makes each retrieval harder and memory more durable
/// than reviewing one topic in a block.
pub fn interleave(items: Vec<QueueItem>) -> Vec<QueueItem> {
    // Buckets in order of first appearance; each keeps its priority order.
    let mut buckets: Vec<(DeckId, VecDeque<QueueItem>)> = Vec::new();
    for item in items {
        let deck = item.exercise.deck_id;
        match buckets.iter_mut().find(|(d, _)| *d == deck) {
            Some((_, q)) => q.push_back(item),
            None => buckets.push((deck, VecDeque::from([item]))),
        }
    }
    let total: usize = buckets.iter().map(|(_, q)| q.len()).sum();
    let mut out = Vec::with_capacity(total);
    let mut last: Option<DeckId> = None;
    while out.len() < total {
        // Prefer the fullest bucket that differs from the last deck, so
        // big decks do not end up as a block at the end.
        let pick = buckets
            .iter()
            .enumerate()
            .filter(|(_, (d, q))| !q.is_empty() && Some(*d) != last)
            .max_by_key(|(i, (_, q))| (q.len(), std::cmp::Reverse(*i)))
            .or_else(|| buckets.iter().enumerate().find(|(_, (_, q))| !q.is_empty()))
            .map(|(i, _)| i);
        let Some(i) = pick else { break };
        let (deck, queue) = &mut buckets[i];
        if let Some(item) = queue.pop_front() {
            last = Some(*deck);
            out.push(item);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::*;
    use crate::{Answer, Rating};
    use jiff::SignedDuration;

    fn decks(q: &[QueueItem]) -> Vec<i64> {
        q.iter().map(|i| i.exercise.deck_id.0).collect()
    }

    #[test]
    fn interleave_alternates_decks_and_keeps_order_within_each() {
        let (mut app, a, b) = app();
        let mut ids = Vec::new();
        for n in 0..4 {
            ids.push(app.storage_mut().add_exercise(a, &card(n), &[]).unwrap());
        }
        for n in 4..6 {
            ids.push(app.storage_mut().add_exercise(b, &card(n), &[]).unwrap());
        }
        let items: Vec<QueueItem> = ids
            .iter()
            .map(|id| QueueItem {
                exercise: app.storage().get_exercise(*id).unwrap(),
                retrievability: None,
            })
            .collect();
        let out = interleave(items);
        assert_eq!(decks(&out), [a.0, b.0, a.0, b.0, a.0, a.0]);
        let a_order: Vec<_> = out
            .iter()
            .filter(|i| i.exercise.deck_id == a)
            .map(|i| i.exercise.id)
            .collect();
        assert_eq!(a_order, ids[..4]);
        assert_eq!(interleave(vec![]), []);
    }

    #[test]
    fn queue_puts_weakest_reviews_first_then_new_within_budget() {
        let (mut app, a, b) = app();
        let weak = app.storage_mut().add_exercise(a, &card(1), &[]).unwrap();
        let strong = app.storage_mut().add_exercise(b, &card(2), &[]).unwrap();
        // Review both long ago; the one rated Hard has lower stability now.
        let long_ago = t0() - SignedDuration::from_hours(24 * 30);
        app.answer(
            weak,
            &Answer::SelfRated {
                rating: Rating::Hard,
            },
            0,
            long_ago,
        )
        .unwrap();
        app.answer(
            strong,
            &Answer::SelfRated {
                rating: Rating::Easy,
            },
            0,
            long_ago,
        )
        .unwrap();
        for n in 0..30 {
            app.storage_mut()
                .add_exercise(a, &card(100 + n), &[])
                .unwrap();
        }
        let q = app.today_queue(t0(), day_start()).unwrap();
        assert_eq!(q[0].exercise.id, weak, "lowest recall first");
        assert!(q[0].retrievability.unwrap() < q[1].retrievability.unwrap());
        let new_count = q.iter().filter(|i| i.retrievability.is_none()).count();
        assert_eq!(new_count, 20, "default new-per-day budget");
    }

    #[test]
    fn new_budget_shrinks_as_new_material_is_seen_today() {
        let (mut app, a, _) = app();
        let mut ids = Vec::new();
        for n in 0..25 {
            ids.push(app.storage_mut().add_exercise(a, &card(n), &[]).unwrap());
        }
        for id in &ids[..5] {
            app.answer(
                *id,
                &Answer::SelfRated {
                    rating: Rating::Good,
                },
                0,
                t0(),
            )
            .unwrap();
        }
        let q = app.today_queue(t0(), day_start()).unwrap();
        assert_eq!(q.iter().filter(|i| i.retrievability.is_none()).count(), 15);
    }
}
