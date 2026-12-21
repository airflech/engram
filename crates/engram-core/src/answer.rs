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

/// The characters of an answer, with the many ways to write one sign made
/// the same: dashes and minuses, `≥` and `>=`, `→` and `->`.
fn plain_signs(input: &str) -> Vec<char> {
    let mut out = Vec::new();
    for c in input.nfkc().flat_map(char::to_lowercase) {
        match c {
            '\u{2010}'..='\u{2015}' | '\u{2212}' => out.push('-'),
            '\u{2044}' | '\u{2215}' => out.push('/'),
            '≤' => out.extend(['<', '=']),
            '≥' => out.extend(['>', '=']),
            '→' => out.extend(['-', '>']),
            '=' if out.last() == Some(&'!') => {
                out.pop();
                out.push('≠');
            }
            c if c.is_whitespace() => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

/// Signs that carry meaning, which [`normalize`] drops.
struct Signs {
    /// Numbers with a minus: a `-` right before a digit and not after a
    /// word or a number, where it is a dash.
    negative: usize,
    marks: Vec<char>,
}

impl Signs {
    fn of(chars: &[char], with_dashes: bool) -> Self {
        let mut signs = Self {
            negative: 0,
            marks: Vec::new(),
        };
        let mut before = None;
        for (i, &c) in chars.iter().enumerate() {
            let of_number = chars.get(i + 1).is_some_and(char::is_ascii_digit)
                && !before.is_some_and(char::is_alphanumeric);
            match c {
                '-' if of_number => signs.negative += 1,
                '+' if of_number => {}
                '-' if with_dashes => signs.marks.push(c),
                '+' | '=' | '<' | '>' | '≠' | '±' | '/' | '%' | '#' | '&' | '√' | '∞' | '°'
                | '€' | '£' | '¥' | '₽' => signs.marks.push(c),
                _ => {}
            }
            if c != ' ' {
                before = Some(c);
            }
        }
        signs
    }
}

/// Whether `part` is `whole` with some of its signs left out.
fn is_part(part: &[char], whole: &[char]) -> bool {
    let mut rest = whole.iter();
    part.iter().all(|c| rest.any(|w| w == c))
}

/// The best verdict two answers can get, judging by their signs alone.
/// `x < 5` is not `x > 5`, but leaving a sign out is mostly how people type.
fn compare_signs(given: &[char], expected: &[char]) -> Verdict {
    let formula = |x: &[char]| x.iter().any(|c| matches!(c, '+' | '=' | '<' | '>'));
    let dashes = formula(given) || formula(expected);
    let (g, e) = (Signs::of(given, dashes), Signs::of(expected, dashes));
    if g.negative != e.negative || !(is_part(&g.marks, &e.marks) || is_part(&e.marks, &g.marks)) {
        return Verdict::Incorrect;
    }
    // «C» for «C++»: the sign is a part of the name.
    let names = |m: &[char]| m.iter().filter(|c| matches!(c, '+' | '#')).count();
    if names(&g.marks) == names(&e.marks) {
        Verdict::Correct
    } else {
        Verdict::AlmostCorrect
    }
}

/// Whether a difference between normalized answers may be a slip of the
/// keys. Another number is another answer, however long the text.
fn is_typo(given: &str, expected: &str) -> bool {
    let digits = |s: &str| s.chars().filter(|c| c.is_numeric()).collect::<String>();
    let (g, e) = (digits(given), digits(expected));
    (g == e || g.is_empty() || e.is_empty())
        && levenshtein(given, expected) <= typo_tolerance(expected)
}

/// Grade a typed answer against any of the accepted answers.
pub fn grade(given: &str, accepted: &[&str]) -> Verdict {
    let given_chars = plain_signs(given);
    let given = normalize(given);
    let mut best = Verdict::Incorrect;
    for expected in accepted {
        let expected_chars = plain_signs(expected);
        let expected = normalize(expected);
        if expected.is_empty() {
            // Only signs, such as `+` or `>=`: compared as they are.
            let signs = |x: &[char]| x.iter().copied().filter(|c| *c != ' ').collect::<Vec<_>>();
            let expected = signs(&expected_chars);
            if !expected.is_empty() && signs(&given_chars) == expected {
                return Verdict::Correct;
            }
            continue;
        }
        if given.is_empty() {
            continue;
        }
        let verdict = match compare_signs(&given_chars, &expected_chars) {
            Verdict::Incorrect => continue,
            v if given == expected => v,
            _ if is_typo(&given, &expected) => Verdict::AlmostCorrect,
            _ => continue,
        };
        if verdict == Verdict::Correct {
            return verdict;
        }
        best = verdict;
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

    #[test]
    fn signs_and_numbers_are_not_typos() {
        for (given, expected, verdict) in [
            ("+", "+", Verdict::Correct),
            ("-", "+", Verdict::Incorrect),
            (">=", "≥", Verdict::Correct),
            (" > ", ">", Verdict::Correct),
            ("<", ">", Verdict::Incorrect),
            ("плюс", "+", Verdict::Incorrect),
            ("-5", "5", Verdict::Incorrect),
            ("5", "-5", Verdict::Incorrect),
            ("−5", "-5", Verdict::Correct),
            ("+5", "5", Verdict::Correct),
            ("x = -5", "x = 5", Verdict::Incorrect),
            ("C#", "C++", Verdict::Incorrect),
            ("C", "C++", Verdict::AlmostCorrect),
            ("c++", "C++", Verdict::Correct),
            ("C", "C", Verdict::Correct),
            ("x>5", "x<5", Verdict::Incorrect),
            ("x > 5", "x>5", Verdict::Correct),
            ("a-b", "a+b", Verdict::Incorrect),
            ("Cl-", "Cl+", Verdict::Incorrect),
            ("100000", "200000", Verdict::Incorrect),
            ("1 января 1943", "1 января 1945", Verdict::Incorrect),
            ("100 000", "100000", Verdict::AlmostCorrect),
            ("1 янворя 1945", "1 января 1945", Verdict::AlmostCorrect),
            ("1941-1945", "1941–1945", Verdict::Correct),
            ("1941 -1945", "1941-1945", Verdict::Correct),
            ("50", "50%", Verdict::Correct),
            ("км ч", "км/ч", Verdict::Correct),
            ("и или", "и/или", Verdict::Correct),
            ("E=mc^2", "E = mc²", Verdict::AlmostCorrect),
            ("ДНК", "**ДНК**", Verdict::Correct),
            ("x^2", "$x^2$", Verdict::Correct),
            ("из за", "из-за", Verdict::Correct),
            ("Привет", "Привет!", Verdict::Correct),
        ] {
            assert_eq!(
                grade(given, &[expected]),
                verdict,
                "«{given}» for «{expected}»"
            );
        }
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
