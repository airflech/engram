//! Cloze text: `{{c1::answer}}`, `{{c1::answer::hint}}` or `{{answer}}`.

use serde::{Deserialize, Serialize};

/// A piece of cloze text: plain text or a gap to fill.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Segment {
    Text {
        text: String,
    },
    Gap {
        answer: String,
        hint: Option<String>,
        group: u32,
    },
}

/// Why a cloze text cannot be parsed.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ClozeError {
    #[error("в тексте нет ни одного пропуска вида {{{{c1::ответ}}}}")]
    NoGaps,
    #[error("пропуск не закрыт: нет «}}}}» после позиции {0}")]
    Unclosed(usize),
    #[error("пустой пропуск на позиции {0}")]
    Empty(usize),
}

/// Split cloze text into segments.
pub fn parse(input: &str) -> Result<Vec<Segment>, ClozeError> {
    let mut out = Vec::new();
    let mut rest = input;
    let mut offset = 0;
    let mut next_group = 1;
    while let Some(start) = rest.find("{{") {
        if start > 0 {
            out.push(Segment::Text {
                text: rest[..start].to_owned(),
            });
        }
        let after = &rest[start + 2..];
        let end = after
            .find("}}")
            .ok_or_else(|| ClozeError::Unclosed(char_pos(input, offset + start)))?;
        let inner = &after[..end];
        let (group, body) = split_group(inner).unwrap_or((None, inner));
        let mut parts = body.splitn(2, "::");
        let answer = parts.next().unwrap_or_default().trim();
        if answer.is_empty() {
            return Err(ClozeError::Empty(char_pos(input, offset + start)));
        }
        let hint = parts
            .next()
            .map(str::trim)
            .filter(|h| !h.is_empty())
            .map(str::to_owned);
        let group = group.unwrap_or(next_group);
        next_group = next_group.max(group + 1);
        out.push(Segment::Gap {
            answer: answer.to_owned(),
            hint,
            group,
        });
        let consumed = start + 2 + end + 2;
        offset += consumed;
        rest = &rest[consumed..];
    }
    if !rest.is_empty() {
        out.push(Segment::Text {
            text: rest.to_owned(),
        });
    }
    if !out.iter().any(|s| matches!(s, Segment::Gap { .. })) {
        return Err(ClozeError::NoGaps);
    }
    Ok(out)
}

/// Byte offset → character position, for messages people read.
fn char_pos(input: &str, byte: usize) -> usize {
    input[..byte].chars().count()
}

/// `c12::rest` → (12, rest)
fn split_group(inner: &str) -> Option<(Option<u32>, &str)> {
    let rest = inner.strip_prefix('c')?;
    let (num, body) = rest.split_once("::")?;
    let n = num.parse().ok()?;
    Some((Some(n), body))
}

/// Answers of all gaps in order.
pub fn answers(segments: &[Segment]) -> Vec<&str> {
    segments
        .iter()
        .filter_map(|s| match s {
            Segment::Gap { answer, .. } => Some(answer.as_str()),
            Segment::Text { .. } => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn gap(answer: &str, hint: Option<&str>, group: u32) -> Segment {
        Segment::Gap {
            answer: answer.into(),
            hint: hint.map(Into::into),
            group,
        }
    }
    fn text(t: &str) -> Segment {
        Segment::Text { text: t.into() }
    }

    #[test]
    fn parses_numbered_gaps_with_hints() {
        let s = parse("{{c1::Париж}} — столица {{c2::Франции::страна}}.").unwrap();
        assert_eq!(
            s,
            vec![
                gap("Париж", None, 1),
                text(" — столица "),
                gap("Франции", Some("страна"), 2),
                text(".")
            ]
        );
    }

    #[test]
    fn unnumbered_gaps_get_sequential_groups() {
        let s = parse("{{a}} и {{b}}").unwrap();
        assert_eq!(s, vec![gap("a", None, 1), text(" и "), gap("b", None, 2)]);
    }

    #[test]
    fn numbering_continues_after_explicit_groups() {
        let s = parse("{{c3::x}} {{y}}").unwrap();
        assert_eq!(answers(&s), ["x", "y"]);
        assert!(matches!(s[2], Segment::Gap { group: 4, .. }));
    }

    #[test]
    fn rejects_text_without_gaps() {
        assert_eq!(parse("просто текст"), Err(ClozeError::NoGaps));
    }

    #[test]
    fn rejects_unclosed_and_empty_gaps() {
        assert_eq!(parse("abc {{c1::x"), Err(ClozeError::Unclosed(4)));
        assert_eq!(parse("ab {{c1:: }}"), Err(ClozeError::Empty(3)));
        assert_eq!(parse("{{}}"), Err(ClozeError::Empty(0)));
        assert_eq!(
            parse("ёж {{"),
            Err(ClozeError::Unclosed(3)),
            "positions count characters"
        );
    }

    #[test]
    fn error_messages_are_user_facing() {
        assert_eq!(
            ClozeError::NoGaps.to_string(),
            "в тексте нет ни одного пропуска вида {{c1::ответ}}"
        );
    }

    proptest! {
        #[test]
        fn parse_never_panics(s in "\\PC{0,60}") {
            let _ = parse(&s);
        }

        #[test]
        fn text_and_answers_rebuild_the_plain_sentence(words in proptest::collection::vec("[a-zа-я]{1,8}", 1..6)) {
            let mut src = String::new();
            for w in &words {
                src.push_str("{{");
                src.push_str(w);
                src.push_str("}} ");
            }
            let s = parse(&src).unwrap();
            prop_assert_eq!(answers(&s), words.iter().map(String::as_str).collect::<Vec<_>>());
        }
    }
}
