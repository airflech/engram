//! Grading of typed answers.
//!
//! People make small slips when typing from memory: extra spaces, a capital
//! letter, a missing accent, one wrong key. Those should not count as
//! forgetting, so typed answers are normalized and compared with a small
//! tolerance for typos.

use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

/// Result of comparing a typed answer with the expected one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    /// Matches after normalization.
    Correct,
    /// Differs by a small typo; counted as recalled, shown with a hint.
    AlmostCorrect,
    /// Does not match.
    Incorrect,
}

/// Normalize an answer for comparison: Unicode NFKC, lower case, accents
/// stripped, `ё` folded to `е`, punctuation dropped, whitespace collapsed.
pub fn normalize(input: &str) -> String {
    let folded: String = input
        .nfkd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .nfkc()
        .flat_map(char::to_lowercase)
        .map(|c| if c == 'ё' { 'е' } else { c })
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    folded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn is_combining_mark(c: char) -> bool {
    // Combining Diacritical Marks block covers Latin and Cyrillic accents.
    // The breve (U+0306) is kept so that й stays й: it is a separate
    // letter in Russian, not an accented и.
    matches!(c, '\u{0300}'..='\u{036F}') && c != '\u{0306}'
}

/// Grade a typed answer against any of the accepted answers.
pub fn grade(given: &str, accepted: &[&str]) -> Verdict {
    let given = normalize(given);
    if given.is_empty() {
        return Verdict::Incorrect;
    }
    let mut best = Verdict::Incorrect;
    for expected in accepted {
        let expected = normalize(expected);
        if expected.is_empty() {
            continue;
        }
        if given == expected {
            return Verdict::Correct;
        }
        if levenshtein(&given, &expected) <= typo_tolerance(&expected) {
            best = Verdict::AlmostCorrect;
        }
    }
    best
}

/// How many edits still count as a typo: none for short words, where one
/// letter often changes the meaning, then one per six characters.
fn typo_tolerance(expected: &str) -> usize {
    let len = expected.chars().count();
    if len < 5 {
        0
    } else {
        (len / 6).max(1)
    }
}

/// Edit distance between two strings, counted in characters.
pub fn levenshtein(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    let mut curr = vec![0; b.len() + 1];
    for (i, ca) in a.iter().enumerate() {
        curr[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            curr[j + 1] = (prev[j] + cost).min(prev[j + 1] + 1).min(curr[j] + 1);
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn normalize_ignores_case_spaces_and_punctuation() {
        assert_eq!(normalize("  Hello,   World! "), "hello world");
    }

    #[test]
    fn normalize_strips_accents() {
        assert_eq!(normalize("Café crème"), "cafe creme");
    }

    #[test]
    fn normalize_folds_yo_and_keeps_short_i() {
        assert_eq!(normalize("Ёжик"), "ежик");
        assert_eq!(normalize("Йод"), "йод");
    }

    #[test]
    fn exact_answer_is_correct() {
        assert_eq!(grade("Париж", &["Париж"]), Verdict::Correct);
    }

    #[test]
    fn any_accepted_answer_counts() {
        assert_eq!(grade("NYC", &["New York", "NYC"]), Verdict::Correct);
    }

    #[test]
    fn small_typo_in_long_word_is_almost_correct() {
        assert_eq!(
            grade("photosyntesis", &["photosynthesis"]),
            Verdict::AlmostCorrect
        );
    }

    #[test]
    fn typo_in_short_word_is_incorrect() {
        assert_eq!(grade("cat", &["car"]), Verdict::Incorrect);
    }

    #[test]
    fn empty_answer_is_incorrect() {
        assert_eq!(grade("   ", &["anything"]), Verdict::Incorrect);
        assert_eq!(grade("x", &[""]), Verdict::Incorrect);
    }

    #[test]
    fn levenshtein_known_values() {
        assert_eq!(levenshtein("kitten", "sitting"), 3);
        assert_eq!(levenshtein("", "abc"), 3);
        assert_eq!(levenshtein("same", "same"), 0);
    }

    proptest! {
        #[test]
        fn normalize_is_idempotent(s in "\\PC*") {
            let once = normalize(&s);
            prop_assert_eq!(normalize(&once), once);
        }

        #[test]
        fn any_non_empty_answer_matches_itself(s in "[a-zA-Zа-яА-Я0-9 ]{1,40}") {
            prop_assume!(!normalize(&s).is_empty());
            prop_assert_eq!(grade(&s, &[&s]), Verdict::Correct);
        }

        #[test]
        fn levenshtein_is_symmetric(a in "\\PC{0,20}", b in "\\PC{0,20}") {
            prop_assert_eq!(levenshtein(&a, &b), levenshtein(&b, &a));
        }

        #[test]
        fn levenshtein_bounded_by_longer_length(a in "\\PC{0,20}", b in "\\PC{0,20}") {
            let max = a.chars().count().max(b.chars().count());
            prop_assert!(levenshtein(&a, &b) <= max);
        }
    }
}
