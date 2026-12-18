//! Grading a learner's response and turning it into a scheduler rating.

use crate::answer::{self, Verdict};
use crate::cloze;
use crate::content::Content;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// What the learner answered. Indices refer to the order in the content.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Response {
    Cloze {
        answers: Vec<String>,
    },
    MultipleChoice {
        selected: Vec<usize>,
    },
    TrueFalse {
        answer: bool,
    },
    TypeIn {
        answer: String,
    },
    /// Item indices in the order the learner put them.
    Ordering {
        order: Vec<usize>,
    },
    /// For each left item, the index of the chosen right item.
    Matching {
        chosen: Vec<usize>,
    },
    /// For each item (categories flattened in order), the chosen category.
    Categorize {
        placement: Vec<usize>,
    },
}

/// Result of automatic grading.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Outcome {
    pub verdict: Verdict,
    /// Parts answered right, e.g. gaps or pairs.
    pub correct: u32,
    pub total: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum GradeError {
    #[error("ответ не подходит к этому типу упражнения")]
    KindMismatch,
    #[error("это упражнение оценивается самостоятельно")]
    SelfRated,
    #[error("в упражнении ошибка: {0}")]
    BrokenContent(String),
}

/// Grade a response. Flashcards, free recall and image occlusion are rated
/// by the learner after seeing the answer and return `SelfRated`.
pub fn grade(content: &Content, response: &Response) -> Result<Outcome, GradeError> {
    match (content, response) {
        (
            Content::Flashcard { .. } | Content::FreeRecall { .. } | Content::ImageOcclusion { .. },
            _,
        ) => Err(GradeError::SelfRated),
        (Content::Cloze { text }, Response::Cloze { answers }) => {
            let segments =
                cloze::parse(text).map_err(|e| GradeError::BrokenContent(e.to_string()))?;
            let verdicts: Vec<Verdict> = cloze::answers(&segments)
                .iter()
                .enumerate()
                .map(|(i, expected)| {
                    answers.get(i).map_or(Verdict::Incorrect, |given| {
                        answer::grade(given, &[expected])
                    })
                })
                .collect();
            Ok(combine(&verdicts))
        }
        (Content::MultipleChoice { options, .. }, Response::MultipleChoice { selected }) => {
            let right: HashSet<usize> = options
                .iter()
                .enumerate()
                .filter(|(_, o)| o.correct)
                .map(|(i, _)| i)
                .collect();
            let picked: HashSet<usize> = selected.iter().copied().collect();
            let ok = right == picked;
            Ok(Outcome {
                verdict: verdict(ok),
                correct: u32::from(ok),
                total: 1,
            })
        }
        (Content::TrueFalse { answer, .. }, Response::TrueFalse { answer: given }) => {
            let ok = answer == given;
            Ok(Outcome {
                verdict: verdict(ok),
                correct: u32::from(ok),
                total: 1,
            })
        }
        (Content::TypeIn { answers, .. }, Response::TypeIn { answer: given }) => {
            let accepted: Vec<&str> = answers.iter().map(String::as_str).collect();
            Ok(combine(&[answer::grade(given, &accepted)]))
        }
        (Content::Ordering { items, .. }, Response::Ordering { order }) => {
            let flags: Vec<bool> = (0..items.len()).map(|i| order.get(i) == Some(&i)).collect();
            Ok(from_flags(&flags))
        }
        (Content::Matching { pairs, .. }, Response::Matching { chosen }) => {
            let flags: Vec<bool> = (0..pairs.len())
                .map(|i| chosen.get(i) == Some(&i))
                .collect();
            Ok(from_flags(&flags))
        }
        (Content::Categorize { categories, .. }, Response::Categorize { placement }) => {
            let expected = categories
                .iter()
                .enumerate()
                .flat_map(|(c, cat)| cat.items.iter().map(move |_| c));
            let flags: Vec<bool> = expected
                .enumerate()
                .map(|(i, c)| placement.get(i) == Some(&c))
                .collect();
            Ok(from_flags(&flags))
        }
        _ => Err(GradeError::KindMismatch),
    }
}

const fn verdict(ok: bool) -> Verdict {
    if ok {
        Verdict::Correct
    } else {
        Verdict::Incorrect
    }
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn from_flags(flags: &[bool]) -> Outcome {
    let correct = flags.iter().filter(|f| **f).count();
    Outcome {
        verdict: verdict(!flags.is_empty() && correct == flags.len()),
        correct: count(correct),
        total: count(flags.len()),
    }
}

/// All parts right → correct; only typos → almost; any miss → incorrect.
fn combine(parts: &[Verdict]) -> Outcome {
    let correct = parts.iter().filter(|v| **v != Verdict::Incorrect).count();
    let verdict = if parts.is_empty() || parts.contains(&Verdict::Incorrect) {
        Verdict::Incorrect
    } else if parts.contains(&Verdict::AlmostCorrect) {
        Verdict::AlmostCorrect
    } else {
        Verdict::Correct
    };
    Outcome {
        verdict,
        correct: count(correct),
        total: count(parts.len()),
    }
}

/// How the learner rated their own certainty before seeing the result.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Confidence {
    Guess,
    Likely,
    Sure,
}

/// Rating passed to the spaced-repetition scheduler (FSRS grades 1–4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Rating {
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

impl Rating {
    pub const fn value(self) -> u8 {
        self as u8
    }

    pub const fn from_value(v: u8) -> Option<Self> {
        match v {
            1 => Some(Self::Again),
            2 => Some(Self::Hard),
            3 => Some(Self::Good),
            4 => Some(Self::Easy),
            _ => None,
        }
    }
}

/// Turn an automatic verdict and the learner's confidence into a rating.
///
/// A correct guess is not real recall, so it schedules like a hard one; a
/// confident correct answer earns the longer interval.
pub const fn rating_for(verdict: Verdict, confidence: Option<Confidence>) -> Rating {
    match (verdict, confidence) {
        (Verdict::Incorrect, _) => Rating::Again,
        (Verdict::AlmostCorrect, _) | (Verdict::Correct, Some(Confidence::Guess)) => Rating::Hard,
        (Verdict::Correct, Some(Confidence::Sure)) => Rating::Easy,
        (Verdict::Correct, _) => Rating::Good,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::content::{Category, ChoiceOption, Pair};

    fn s(v: &str) -> String {
        v.to_owned()
    }

    fn outcome(verdict: Verdict, correct: u32, total: u32) -> Outcome {
        Outcome {
            verdict,
            correct,
            total,
        }
    }

    #[test]
    fn self_rated_kinds_are_not_auto_graded() {
        let c = Content::Flashcard {
            front: s("a"),
            back: s("b"),
            reversible: false,
        };
        assert_eq!(
            grade(&c, &Response::TypeIn { answer: s("b") }),
            Err(GradeError::SelfRated)
        );
    }

    #[test]
    fn mismatched_response_is_an_error() {
        let c = Content::TrueFalse {
            statement: s("x"),
            answer: true,
        };
        assert_eq!(
            grade(&c, &Response::TypeIn { answer: s("да") }),
            Err(GradeError::KindMismatch)
        );
    }

    #[test]
    fn cloze_grades_each_gap() {
        let c = Content::Cloze {
            text: s("{{c1::Париж}} — столица {{c2::Франции}}"),
        };
        let r = |a: &[&str]| Response::Cloze {
            answers: a.iter().map(|x| s(x)).collect(),
        };
        assert_eq!(
            grade(&c, &r(&["париж", "Франции"])),
            Ok(outcome(Verdict::Correct, 2, 2))
        );
        assert_eq!(
            grade(&c, &r(&["Париж", "Франци"])),
            Ok(outcome(Verdict::AlmostCorrect, 2, 2))
        );
        assert_eq!(
            grade(&c, &r(&["Лион", "Франции"])),
            Ok(outcome(Verdict::Incorrect, 1, 2))
        );
        assert_eq!(
            grade(&c, &r(&["Париж"])),
            Ok(outcome(Verdict::Incorrect, 1, 2)),
            "missing gap"
        );
    }

    #[test]
    fn broken_cloze_is_reported() {
        let c = Content::Cloze {
            text: s("без пропусков"),
        };
        assert!(matches!(
            grade(&c, &Response::Cloze { answers: vec![] }),
            Err(GradeError::BrokenContent(_))
        ));
    }

    #[test]
    fn multiple_choice_needs_the_exact_set() {
        let c = Content::MultipleChoice {
            prompt: s("p"),
            options: vec![
                ChoiceOption {
                    text: s("a"),
                    correct: true,
                },
                ChoiceOption {
                    text: s("b"),
                    correct: false,
                },
                ChoiceOption {
                    text: s("c"),
                    correct: true,
                },
            ],
        };
        let r = |v: Vec<usize>| Response::MultipleChoice { selected: v };
        assert_eq!(
            grade(&c, &r(vec![2, 0])),
            Ok(outcome(Verdict::Correct, 1, 1))
        );
        assert_eq!(
            grade(&c, &r(vec![0])),
            Ok(outcome(Verdict::Incorrect, 0, 1))
        );
        assert_eq!(
            grade(&c, &r(vec![0, 1, 2])),
            Ok(outcome(Verdict::Incorrect, 0, 1))
        );
    }

    #[test]
    fn true_false_and_type_in() {
        let tf = Content::TrueFalse {
            statement: s("x"),
            answer: false,
        };
        assert_eq!(
            grade(&tf, &Response::TrueFalse { answer: false }),
            Ok(outcome(Verdict::Correct, 1, 1))
        );
        assert_eq!(
            grade(&tf, &Response::TrueFalse { answer: true }),
            Ok(outcome(Verdict::Incorrect, 0, 1))
        );
        let ti = Content::TypeIn {
            prompt: s("p"),
            answers: vec![s("митохондрия"), s("митохондрии")],
        };
        assert_eq!(
            grade(
                &ti,
                &Response::TypeIn {
                    answer: s("Митохондрии")
                }
            ),
            Ok(outcome(Verdict::Correct, 1, 1))
        );
        assert_eq!(
            grade(
                &ti,
                &Response::TypeIn {
                    answer: s("митохондря")
                }
            ),
            Ok(outcome(Verdict::AlmostCorrect, 1, 1))
        );
    }

    #[test]
    fn ordering_counts_items_in_place() {
        let c = Content::Ordering {
            prompt: s("p"),
            items: vec![s("a"), s("b"), s("c")],
        };
        let r = |v: Vec<usize>| Response::Ordering { order: v };
        assert_eq!(
            grade(&c, &r(vec![0, 1, 2])),
            Ok(outcome(Verdict::Correct, 3, 3))
        );
        assert_eq!(
            grade(&c, &r(vec![0, 2, 1])),
            Ok(outcome(Verdict::Incorrect, 1, 3))
        );
        assert_eq!(grade(&c, &r(vec![])), Ok(outcome(Verdict::Incorrect, 0, 3)));
    }

    #[test]
    fn matching_counts_pairs() {
        let c = Content::Matching {
            prompt: s("p"),
            pairs: vec![
                Pair {
                    left: s("a"),
                    right: s("1"),
                },
                Pair {
                    left: s("b"),
                    right: s("2"),
                },
            ],
        };
        assert_eq!(
            grade(&c, &Response::Matching { chosen: vec![0, 1] }),
            Ok(outcome(Verdict::Correct, 2, 2))
        );
        assert_eq!(
            grade(&c, &Response::Matching { chosen: vec![1, 0] }),
            Ok(outcome(Verdict::Incorrect, 0, 2))
        );
    }

    #[test]
    fn categorize_checks_each_item() {
        let c = Content::Categorize {
            prompt: s("p"),
            categories: vec![
                Category {
                    name: s("A"),
                    items: vec![s("x"), s("y")],
                },
                Category {
                    name: s("B"),
                    items: vec![s("z")],
                },
            ],
        };
        let r = |v: Vec<usize>| Response::Categorize { placement: v };
        assert_eq!(
            grade(&c, &r(vec![0, 0, 1])),
            Ok(outcome(Verdict::Correct, 3, 3))
        );
        assert_eq!(
            grade(&c, &r(vec![0, 1, 1])),
            Ok(outcome(Verdict::Incorrect, 2, 3))
        );
    }

    #[test]
    fn empty_parts_never_count_as_correct() {
        assert_eq!(from_flags(&[]).verdict, Verdict::Incorrect);
        assert_eq!(combine(&[]).verdict, Verdict::Incorrect);
    }

    #[test]
    fn rating_reflects_verdict_and_confidence() {
        use Confidence::{Guess, Likely, Sure};
        assert_eq!(rating_for(Verdict::Incorrect, Some(Sure)), Rating::Again);
        assert_eq!(rating_for(Verdict::AlmostCorrect, Some(Sure)), Rating::Hard);
        assert_eq!(rating_for(Verdict::Correct, Some(Guess)), Rating::Hard);
        assert_eq!(rating_for(Verdict::Correct, Some(Likely)), Rating::Good);
        assert_eq!(rating_for(Verdict::Correct, None), Rating::Good);
        assert_eq!(rating_for(Verdict::Correct, Some(Sure)), Rating::Easy);
    }

    #[test]
    fn rating_values_round_trip() {
        for r in [Rating::Again, Rating::Hard, Rating::Good, Rating::Easy] {
            assert_eq!(Rating::from_value(r.value()), Some(r));
        }
        assert_eq!(Rating::from_value(0), None);
        assert_eq!(Rating::from_value(5), None);
    }
}
