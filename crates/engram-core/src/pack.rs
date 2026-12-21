//! Packs: exercises to share, import and generate with an AI.
//!
//! A pack is JSON: a title and a tree of decks with exercises in the same
//! shape the app stores them. On disk it is either a bare `.json` file
//! or a `.engram` zip with `pack.json` and the pictures in `media/`.
//!
//! Reading is forgiving where an AI is likely to slip (a code fence around
//! the JSON, a missing `format` line) and strict about the exercises: each
//! one is checked on its own, so one mistake does not hide the rest, and
//! every problem names where it is in words a person can act on.

use crate::{Exercise, Issue};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Value of the `format` field.
pub const FORMAT: &str = "engram-pack";
/// Pack format version this build writes and reads.
pub const VERSION: u32 = 1;

/// A pack as written to a file.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
#[cfg_attr(feature = "schema", schemars(title = "engram pack"))]
pub struct Pack {
    /// Always `engram-pack`.
    pub format: String,
    /// Format version, currently 1.
    pub version: u32,
    /// What the pack is about, shown before importing.
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Topics, each with exercises and subtopics.
    pub decks: Vec<PackDeck>,
}

/// A topic of a pack.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct PackDeck {
    pub name: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exercises: Vec<PackExercise>,
    /// Subtopics.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub decks: Vec<PackDeck>,
}

/// An exercise with its tags.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct PackExercise {
    #[serde(flatten)]
    pub exercise: Exercise,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
}

impl Pack {
    pub fn new(title: impl Into<String>, decks: Vec<PackDeck>) -> Self {
        Self {
            format: FORMAT.to_owned(),
            version: VERSION,
            title: title.into(),
            description: None,
            decks,
        }
    }

    /// Pretty JSON for a file.
    pub fn to_json(&self) -> String {
        serde_json::to_string_pretty(self).expect("a pack serializes")
    }
}

/// Why a pack could not be read at all.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum PackError {
    #[error("это не JSON: {message} (строка {line}, позиция {column})")]
    NotJson {
        message: String,
        line: usize,
        column: usize,
    },
    #[error("{0}")]
    Shape(String),
    #[error("пакет записан более новой версией engram (формат {0}); обновите приложение")]
    TooNew(u32),
}

/// One problem in a pack, located for a person.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PackIssue {
    /// Where: "Биохимия › Цикл Кребса, упражнение 3".
    pub at: String,
    /// Field inside the exercise, e.g. `options[1].text`; empty for the whole exercise.
    pub path: String,
    pub message: String,
}

/// A read pack: every exercise that passed, and what is wrong with the rest.
#[derive(Debug, Clone, PartialEq)]
pub struct Checked {
    pub title: String,
    pub description: Option<String>,
    pub decks: Vec<CheckedDeck>,
    pub issues: Vec<PackIssue>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CheckedDeck {
    pub name: String,
    /// Exercises that passed, in pack order.
    pub exercises: Vec<PackExercise>,
    /// How many exercises of this deck were left out for problems.
    pub rejected: usize,
    pub decks: Vec<CheckedDeck>,
}

impl Checked {
    /// Exercises that passed, in all decks.
    pub fn exercise_count(&self) -> usize {
        fn count(d: &CheckedDeck) -> usize {
            d.exercises.len() + d.decks.iter().map(count).sum::<usize>()
        }
        self.decks.iter().map(count).sum()
    }

    /// Every exercise that passed, depth first.
    pub fn exercises(&self) -> Vec<&PackExercise> {
        fn walk<'a>(d: &'a CheckedDeck, out: &mut Vec<&'a PackExercise>) {
            out.extend(&d.exercises);
            for c in &d.decks {
                walk(c, out);
            }
        }
        let mut out = Vec::new();
        for d in &self.decks {
            walk(d, &mut out);
        }
        out
    }
}

/// The JSON object in `text`: inside a code fence, or between the first `{`
/// and the last `}`, so words around it do not matter.
///
/// Only a fence that starts a line counts. JSON strings cannot hold a raw line
/// break, so such a fence is never part of an exercise's own text.
fn json_part(text: &str) -> &str {
    let text = text.trim_start_matches('\u{feff}').trim();
    let mut at = 0;
    let mut body = None;
    for line in text.split_inclusive('\n') {
        let next = at + line.len();
        if line.trim_start().starts_with("```") {
            match body {
                Some(start) => return text[start..at].trim(),
                None => body = Some(next),
            }
        }
        at = next;
    }
    match (text.find('{'), text.rfind('}')) {
        (Some(a), Some(b)) if a < b => &text[a..=b],
        _ => text,
    }
}

/// Russian wording of a serde error about one exercise.
fn explain(err: &serde_json::Error) -> String {
    let raw = err.to_string();
    let msg = raw.split(" at line ").next().unwrap_or(&raw);
    if let Some(rest) = msg.strip_prefix("unknown variant `") {
        let (name, _) = rest.split_once('`').unwrap_or((rest, ""));
        let kinds = crate::ExerciseKind::ALL
            .iter()
            .map(|k| k.id())
            .collect::<Vec<_>>()
            .join(", ");
        return format!("неизвестный тип «{name}»; возможны: {kinds}");
    }
    if let Some(rest) = msg.strip_prefix("missing field `") {
        let (name, _) = rest.split_once('`').unwrap_or((rest, ""));
        return if name == "kind" {
            "нет поля «kind» с типом упражнения".to_owned()
        } else {
            format!("нет поля «{name}»")
        };
    }
    if let Some(rest) = msg.strip_prefix("invalid type: ") {
        let (got, expected) = rest.split_once(", expected ").unwrap_or((rest, "?"));
        return format!("значение неверного типа: {got}, а нужно {expected}");
    }
    msg.to_owned()
}

fn deck_at(path: &[String]) -> String {
    if path.is_empty() {
        "Пакет".to_owned()
    } else {
        path.join(" › ")
    }
}

fn read_deck(
    value: &Value,
    path: &mut Vec<String>,
    n: usize,
    issues: &mut Vec<PackIssue>,
) -> Option<CheckedDeck> {
    let Some(obj) = value.as_object() else {
        issues.push(PackIssue {
            at: format!("{}, тема {n}", deck_at(path)),
            path: String::new(),
            message: "тема должна быть объектом с полем «name»".to_owned(),
        });
        return None;
    };
    let name = obj
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default();
    if name.is_empty() {
        issues.push(PackIssue {
            at: format!("{}, тема {n}", deck_at(path)),
            path: "name".to_owned(),
            message: "у темы нет названия".to_owned(),
        });
        return None;
    }
    path.push(name.to_owned());
    let mut deck = CheckedDeck {
        name: name.to_owned(),
        exercises: Vec::new(),
        rejected: 0,
        decks: Vec::new(),
    };
    for (i, ex) in list(obj.get("exercises"), "exercises", path, issues)
        .iter()
        .enumerate()
    {
        let at = format!("{}, упражнение {}", deck_at(path), i + 1);
        match serde_json::from_value::<PackExercise>((*ex).clone()) {
            Err(e) => {
                deck.rejected += 1;
                issues.push(PackIssue {
                    at,
                    path: String::new(),
                    message: explain(&e),
                });
            }
            Ok(px) => match px.exercise.validate() {
                Err(found) => {
                    deck.rejected += 1;
                    issues.extend(found.into_iter().map(|Issue { path, message }| PackIssue {
                        at: at.clone(),
                        path,
                        message,
                    }));
                }
                Ok(()) => deck.exercises.push(px),
            },
        }
    }
    for (i, d) in list(obj.get("decks"), "decks", path, issues)
        .iter()
        .enumerate()
    {
        if let Some(child) = read_deck(d, path, i + 1, issues) {
            deck.decks.push(child);
        }
    }
    path.pop();
    Some(deck)
}

fn list<'a>(
    value: Option<&'a Value>,
    field: &str,
    path: &[String],
    issues: &mut Vec<PackIssue>,
) -> Vec<&'a Value> {
    match value {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(items)) => items.iter().collect(),
        Some(_) => {
            issues.push(PackIssue {
                at: deck_at(path),
                path: field.to_owned(),
                message: format!("«{field}» должно быть списком"),
            });
            Vec::new()
        }
    }
}

/// Read a pack from text, checking every exercise.
pub fn read(text: &str) -> Result<Checked, PackError> {
    let value: Value = serde_json::from_str(json_part(text)).map_err(|e| PackError::NotJson {
        message: explain(&e),
        line: e.line(),
        column: e.column(),
    })?;
    read_value(&value)
}

/// Read a pack from parsed JSON, checking every exercise.
pub fn read_value(value: &Value) -> Result<Checked, PackError> {
    let obj = value.as_object().ok_or_else(|| {
        PackError::Shape("пакет должен быть объектом JSON с полями «title» и «decks»".to_owned())
    })?;
    match obj.get("format").and_then(Value::as_str) {
        None | Some(FORMAT) => {}
        Some(other) => {
            return Err(PackError::Shape(format!(
                "это не пакет engram: format = «{other}», а нужно «{FORMAT}»"
            )))
        }
    }
    let version = obj.get("version").and_then(Value::as_u64).unwrap_or(1);
    if version > u64::from(VERSION) {
        return Err(PackError::TooNew(
            u32::try_from(version).unwrap_or(u32::MAX),
        ));
    }
    let title = obj
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .unwrap_or("Без названия")
        .to_owned();
    let description = obj
        .get("description")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_owned);
    let mut issues = Vec::new();
    let mut path = Vec::new();
    let decks: Vec<CheckedDeck> = match obj.get("decks") {
        Some(Value::Array(items)) if !items.is_empty() => items
            .iter()
            .enumerate()
            .filter_map(|(i, d)| read_deck(d, &mut path, i + 1, &mut issues))
            .collect(),
        _ => {
            return Err(PackError::Shape(
                "в пакете нет тем: нужен непустой список «decks»".to_owned(),
            ))
        }
    };
    Ok(Checked {
        title,
        description,
        decks,
        issues,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Content;
    use serde_json::json;

    fn tf(statement: &str) -> Value {
        json!({ "kind": "true_false", "statement": statement, "answer": true })
    }

    #[test]
    fn round_trips_through_json() {
        let pack = Pack::new(
            "Химия",
            vec![PackDeck {
                name: "Металлы".into(),
                exercises: vec![PackExercise {
                    exercise: Exercise {
                        content: Content::TrueFalse {
                            statement: "Fe — металл".into(),
                            answer: true,
                        },
                        explanation: None,
                        hint: None,
                    },
                    tags: vec!["школа".into()],
                }],
                decks: vec![],
            }],
        );
        let read = read(&pack.to_json()).unwrap();
        assert_eq!(read.title, "Химия");
        assert_eq!(read.exercises(), vec![&pack.decks[0].exercises[0]]);
        assert_eq!(read.issues, vec![]);
        let v: Value = serde_json::from_str(&pack.to_json()).unwrap();
        assert_eq!(
            v["decks"][0]["exercises"][0],
            json!({ "kind": "true_false", "statement": "Fe — металл", "answer": true, "tags": ["школа"] })
        );
    }

    #[test]
    fn finds_the_json_in_what_an_ai_wrote() {
        let body =
            json!({ "title": "T", "decks": [{ "name": "A", "exercises": [tf("x")] }] }).to_string();
        for text in [
            body.clone(),
            format!("\u{feff}{body}"),
            format!("Вот пакет:\n```json\n{body}\n```\nУдачи!"),
            format!("```\n{body}\n```"),
            format!("Конечно! {body} Готово."),
        ] {
            assert_eq!(read(&text).unwrap().exercise_count(), 1, "{text}");
        }
    }

    #[test]
    fn keeps_code_fences_inside_exercises() {
        let code = "Что выведет код?\n```python\nprint({1: 2})\n```\nПодумайте.";
        let pack = json!({ "title": "T", "decks": [{ "name": "A", "exercises": [tf(code)] }] });
        let line = pack.to_string();
        let pretty = serde_json::to_string_pretty(&pack).unwrap();
        for body in [line, pretty] {
            for text in [
                body.clone(),
                format!("```json\n{body}\n```"),
                format!("```json\r\n{body}\r\n```\r\n"),
                format!("```json\n{body}```"),
                format!("{body}\n```"),
                format!("Конечно! {body} Готово."),
                format!("Вот пакет:\n```json\n{body}\n```\nУдачи!"),
                format!(
                    "Вот {{пакет}}:\n  ```json\n{body}\n  ```\nЗапуск:\n```sh\nf() {{ ls; }}\n```"
                ),
            ] {
                let read = read(&text).unwrap_or_else(|e| panic!("{e}: {text}"));
                let Content::TrueFalse { statement, .. } = &read.exercises()[0].exercise.content
                else {
                    panic!("{text}");
                };
                assert_eq!(statement, code, "{text}");
            }
        }
    }

    #[test]
    fn checks_each_exercise_on_its_own() {
        let text = json!({
            "format": "engram-pack",
            "version": 1,
            "title": "  ",
            "decks": [{
                "name": "Биохимия",
                "exercises": [tf("ok"), { "kind": "flash", "front": "a" }, { "statement": "x" },
                              { "kind": "true_false", "statement": "x", "answer": "да" },
                              { "kind": "multiple_choice", "prompt": "?", "options": [{ "text": "a" }] }],
                "decks": [{ "name": "Цикл Кребса", "exercises": [tf("deep")] }, { "name": "" }, 5]
            }]
        });
        let r = read(&text.to_string()).unwrap();
        assert_eq!(r.title, "Без названия");
        assert_eq!(r.exercise_count(), 2);
        assert_eq!(r.decks[0].rejected, 4);
        assert_eq!(r.decks[0].decks[0].name, "Цикл Кребса");
        let lines: Vec<String> = r
            .issues
            .iter()
            .map(|i| format!("{} | {} | {}", i.at, i.path, i.message))
            .collect();
        assert_eq!(lines[0], "Биохимия, упражнение 2 |  | неизвестный тип «flash»; возможны: flashcard, true_false, multiple_choice, matching, ordering, categorize, cloze, image_occlusion, type_in, free_recall");
        assert_eq!(
            lines[1],
            "Биохимия, упражнение 3 |  | нет поля «kind» с типом упражнения"
        );
        assert!(lines[2].starts_with("Биохимия, упражнение 4 |  | значение неверного типа: string \"да\", а нужно a boolean"), "{}", lines[2]);
        assert!(
            lines[3].starts_with("Биохимия, упражнение 5 | options |"),
            "{}",
            lines[3]
        );
        assert!(lines
            .iter()
            .any(|l| l == "Биохимия, тема 2 | name | у темы нет названия"));
        assert!(lines.iter().any(|l| l.starts_with("Биохимия, тема 3 |")));
    }

    #[test]
    fn the_example_for_ais_is_a_valid_pack() {
        for (file, prompt) in [
            (
                "docs/ai-prompt.md",
                include_str!("../../../docs/ai-prompt.md"),
            ),
            (
                "docs/ai-prompt.en.md",
                include_str!("../../../docs/ai-prompt.en.md"),
            ),
        ] {
            check_example(file, prompt);
        }
    }

    fn check_example(file: &str, prompt: &str) {
        let example = prompt.rsplit("```json").next().unwrap();
        let r = read(example).unwrap();
        assert_eq!(r.issues, vec![], "{file} example");
        assert_eq!(r.exercise_count(), 9);
        let kinds: std::collections::HashSet<_> = r
            .exercises()
            .iter()
            .map(|e| e.exercise.content.kind())
            .collect();
        assert_eq!(
            kinds.len(),
            9,
            "every kind an AI can write appears in the example"
        );
    }

    #[test]
    fn refuses_what_is_not_a_pack() {
        assert!(matches!(
            read("not json"),
            Err(PackError::NotJson { line: 1, .. })
        ));
        assert!(matches!(
            read("[1, 2]"),
            Err(PackError::NotJson { .. } | PackError::Shape(_))
        ));
        assert_eq!(
            read(r#"{"format": "anki", "decks": []}"#)
                .unwrap_err()
                .to_string(),
            "это не пакет engram: format = «anki», а нужно «engram-pack»"
        );
        assert_eq!(
            read(r#"{"version": 2, "decks": []}"#).unwrap_err(),
            PackError::TooNew(2)
        );
        assert!(matches!(
            read(r#"{"title": "x"}"#),
            Err(PackError::Shape(_))
        ));
        assert!(matches!(
            read(r#"{"title": "x", "decks": {}}"#),
            Err(PackError::Shape(_))
        ));
        let r = read(r#"{"decks": [{"name": "A", "exercises": 3, "decks": "x"}]}"#).unwrap();
        assert_eq!(r.issues.len(), 2);
    }
}
